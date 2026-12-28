/**
 * Reads HTTP response bodies with an inactivity deadline. A body that stops
 * making progress fails within the deadline, while a large download that keeps
 * arriving is never cut off by a total-duration limit.
 */
import { Readable } from 'node:stream';

/**
 * A body read ended without the transfer completing: it stalled past the
 * deadline or the stream failed. Callers retry the whole request, so this is a
 * transport failure, not an integrity failure.
 */
export class ResponseBodyError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'ResponseBodyError';
  }
}

const STALLED = 'GitHub response body stalled before it completed';
const FAILED = 'GitHub response body failed before it completed';

function isNodeBody(body: unknown): body is Readable {
  return body instanceof Readable;
}

function isWebBody(body: unknown): body is ReadableStream<Uint8Array> {
  return (
    typeof ReadableStream !== 'undefined' && body instanceof ReadableStream
  );
}

function readNodeBody(stream: Readable, timeoutMs: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let settled = false;
    let timer: NodeJS.Timeout | undefined;

    const finish = (error?: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stream.removeListener('data', onData);
      stream.removeListener('end', onEnd);
      stream.removeListener('error', onError);
      if (error !== undefined) {
        stream.destroy();
        reject(error);
        return;
      }
      resolve(Buffer.concat(chunks));
    };

    const arm = (): void => {
      clearTimeout(timer);
      timer = setTimeout(
        () => finish(new ResponseBodyError(STALLED)),
        timeoutMs,
      );
    };

    const onData = (chunk: Buffer | string): void => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      arm();
    };
    const onEnd = (): void => finish();
    const onError = (error: unknown): void =>
      finish(new ResponseBodyError(FAILED, error));

    arm();
    stream.on('data', onData);
    stream.on('end', onEnd);
    stream.on('error', onError);
  });
}

function readWebChunk(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  timeoutMs: number,
): Promise<ReadableStreamReadResult<Uint8Array> | 'timeout'> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve('timeout');
    }, timeoutMs);
    reader.read().then(
      (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(result);
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function readWebBody(
  stream: ReadableStream<Uint8Array>,
  timeoutMs: number,
): Promise<Buffer> {
  const reader = stream.getReader();
  const chunks: Buffer[] = [];
  try {
    for (;;) {
      const result = await readWebChunk(reader, timeoutMs);
      if (result === 'timeout') throw new ResponseBodyError(STALLED);
      if (result.done) return Buffer.concat(chunks);
      chunks.push(Buffer.from(result.value));
    }
  } catch (error) {
    try {
      void reader.cancel().catch(() => undefined);
    } catch {
      // Already closed or locked; nothing else to release.
    }
    if (error instanceof ResponseBodyError) throw error;
    throw new ResponseBodyError(FAILED, error);
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // A pending read still owns the lock; it resolves after cancellation.
    }
  }
}

/**
 * Reads the whole body as bytes. Streams are bounded by inactivity; responses
 * without a stream body (test doubles and bodyless replies) fall back to the
 * platform reader, which has no transfer to stall.
 */
export async function readBodyBytes(
  res: Response,
  timeoutMs: number,
): Promise<Buffer> {
  const body: unknown = res.body;
  if (isNodeBody(body)) return readNodeBody(body, timeoutMs);
  if (isWebBody(body)) return readWebBody(body, timeoutMs);
  if (typeof res.arrayBuffer === 'function') {
    return Buffer.from(await res.arrayBuffer());
  }
  if (typeof res.text === 'function') {
    return Buffer.from(await res.text(), 'utf8');
  }
  return Buffer.alloc(0);
}

/** Reads the whole body as UTF-8 text. */
export async function readBodyText(
  res: Response,
  timeoutMs: number,
): Promise<string> {
  const body: unknown = res.body;
  if (!isNodeBody(body) && !isWebBody(body) && typeof res.text === 'function') {
    return res.text();
  }
  return (await readBodyBytes(res, timeoutMs)).toString('utf8');
}

/** Reads and parses the whole body as JSON. */
export async function readBodyJson<T>(
  res: Response,
  timeoutMs: number,
): Promise<T> {
  const body: unknown = res.body;
  if (!isNodeBody(body) && !isWebBody(body) && typeof res.json === 'function') {
    return (await res.json()) as T;
  }
  const text = (await readBodyBytes(res, timeoutMs)).toString('utf8');
  return JSON.parse(text) as T;
}
