import { PassThrough, type Readable } from "node:stream";
import {
  CLIENT_INFO_META_KEY,
  SUPPORTED_PROTOCOL_VERSIONS,
  type JSONRPCMessage,
  type Transport,
} from "@modelcontextprotocol/server";
import {
  StdioServerTransport,
  serveStdio,
  type ServeStdioOptions,
  type StdioServerHandle,
} from "@modelcontextprotocol/server/stdio";
import type { ResolvedConfig } from "./config";
import { buildServer } from "./server";
import { clientNameOf } from "./services/ClientIdentity";
import { isProcessSharingClient } from "./services/SessionScope";
import type { SessionTracker } from "./services/SessionTracker";
import type { FolderIdentity } from "./retrospective/project-identity";

/**
 * Bound for a client that closed stdin with a request still unanswered. The
 * stdio binding expects prompt exit on EOF, so a wedged handler must not keep
 * the process alive indefinitely.
 */
const DRAIN_TIMEOUT_MS = 5_000;

const DRAIN_RETRY_MS = 50;

const SUBSCRIPTION_ID_META_KEY = "io.modelcontextprotocol/subscriptionId";

function requestIdKey(id: string | number): string {
  return `${typeof id}:${String(id)}`;
}

function requestKey(message: JSONRPCMessage): string | undefined {
  if ("method" in message && "id" in message && message.id !== undefined) {
    return requestIdKey(message.id);
  }
  return undefined;
}

function responseKey(message: JSONRPCMessage): string | undefined {
  if (!("method" in message) && "id" in message && message.id !== undefined) {
    return requestIdKey(message.id);
  }
  return undefined;
}

function cancelledRequestId(
  message: JSONRPCMessage,
): string | number | undefined {
  if (!("method" in message) || message.method !== "notifications/cancelled") {
    return undefined;
  }
  const params = message.params as { requestId?: unknown } | undefined;
  const id = params?.requestId;
  return typeof id === "string" || typeof id === "number" ? id : undefined;
}

function acknowledgedSubscriptionId(
  message: JSONRPCMessage,
): string | number | undefined {
  if (
    !("method" in message) ||
    message.method !== "notifications/subscriptions/acknowledged"
  ) {
    return undefined;
  }
  const params = message.params as
    { _meta?: Record<string, unknown> } | undefined;
  const id = params?._meta?.[SUBSCRIPTION_ID_META_KEY];
  return typeof id === "string" || typeof id === "number" ? id : undefined;
}

export interface DrainingTransportOptions {
  /** Readable side fed by the client, usually `process.stdin`. */
  input: Readable;
  /** Transport that receives the inbound stream and writes the outbound one. */
  inner: Transport;
  /** Forwards one input chunk to the inner transport's stdin. */
  writeToInner: (chunk: Buffer | string) => void;
  /** Signals EOF to the inner transport's stdin. */
  endInner: () => void;
  /** Runs once when the connection reaches its real close. */
  onClose?: () => void;
  /** Backstop for an unanswered request after EOF. Defaults to 5 s. */
  drainTimeoutMs?: number;
}

export interface DrainingStdioOptions {
  /** Runs once when the transport reaches its real close. */
  onClose?: () => void;
}

/**
 * `serveStdio` pumps inbound messages asynchronously, while the stdio
 * transport aborts in-flight requests as soon as stdin ends. A client that
 * pipes one request and closes stdin (the packaged-bin smoke test) would lose
 * that response. This transport holds the end-of-file from the transport until
 * every observed request has been answered, then closes normally.
 */
export function createDrainingTransport(
  options: DrainingTransportOptions,
): Transport {
  const { input, inner } = options;
  const pendingRequests = new Set<string>();
  let inputClosed = false;
  let ending = false;
  let closed = false;
  let closeNotified = false;
  let drainTimer: NodeJS.Timeout | undefined;
  let backstopTimer: NodeJS.Timeout | undefined;

  const notifyClosed = (): void => {
    if (closeNotified) return;
    closeNotified = true;
    options.onClose?.();
  };

  const clearTimers = (): void => {
    clearTimeout(drainTimer);
    clearTimeout(backstopTimer);
    drainTimer = undefined;
    backstopTimer = undefined;
  };

  const removeInputListeners = (): void => {
    input.off("data", onData);
    input.off("end", onEnd);
    input.off("close", onEnd);
    input.off("error", onInputError);
  };

  const endInput = (force = false): void => {
    if (ending || closed) return;
    if (!force && pendingRequests.size > 0) {
      armBackstop();
      armDrain();
      return;
    }
    ending = true;
    clearTimers();
    removeInputListeners();
    options.endInner();
  };

  const maybeEndInput = (): void => {
    if (!inputClosed || closed || pendingRequests.size > 0) return;
    setImmediate(endInput);
  };

  const armDrain = (): void => {
    if (drainTimer !== undefined) return;
    drainTimer = setTimeout(() => {
      drainTimer = undefined;
      endInput();
    }, DRAIN_RETRY_MS);
    drainTimer.unref?.();
  };

  const armBackstop = (): void => {
    if (backstopTimer !== undefined) return;
    backstopTimer = setTimeout(
      () => endInput(true),
      options.drainTimeoutMs ?? DRAIN_TIMEOUT_MS,
    );
    backstopTimer.unref?.();
  };

  const settleKey = (key: string): void => {
    if (!pendingRequests.delete(key)) return;
    if (pendingRequests.size > 0) return;
    clearTimers();
    maybeEndInput();
  };

  const settle = (id: string | number): void => {
    settleKey(requestIdKey(id));
  };

  function onData(chunk: Buffer | string): void {
    options.writeToInner(chunk);
  }

  function onEnd(): void {
    if (inputClosed || closed) return;
    inputClosed = true;
    if (pendingRequests.size > 0) {
      armDrain();
      armBackstop();
      return;
    }
    maybeEndInput();
  }

  function onInputError(error: Error): void {
    transport.onerror?.(error);
  }

  const transport: Transport = {
    async start() {
      input.on("data", onData);
      input.on("end", onEnd);
      input.on("close", onEnd);
      input.on("error", onInputError);
      if (input.readableEnded || input.destroyed) {
        setImmediate(onEnd);
      }
      await inner.start();
    },

    async close() {
      if (closed) return;
      closed = true;
      clearTimers();
      removeInputListeners();
      try {
        await inner.close();
      } finally {
        notifyClosed();
      }
    },

    async send(message, sendOptions) {
      const key = responseKey(message);
      const acknowledged = acknowledgedSubscriptionId(message);
      try {
        await inner.send(message, sendOptions);
      } finally {
        if (key !== undefined) settleKey(key);
        if (acknowledged !== undefined) settle(acknowledged);
      }
    },
  };

  inner.onmessage = (message, extra) => {
    const key = requestKey(message);
    if (key !== undefined) pendingRequests.add(key);
    const cancelled = cancelledRequestId(message);
    if (cancelled !== undefined) settle(cancelled);
    transport.onmessage?.(message, extra);
  };
  inner.onerror = (error) => transport.onerror?.(error);
  inner.onclose = () => {
    notifyClosed();
    transport.onclose?.();
  };

  return transport;
}

export function createDrainingStdioTransport(
  options: DrainingStdioOptions = {},
): Transport {
  const innerInput = new PassThrough();
  const inner = new StdioServerTransport(innerInput, process.stdout);
  let paused = false;
  innerInput.on("drain", () => {
    if (!paused) return;
    paused = false;
    process.stdin.resume();
  });
  return createDrainingTransport({
    input: process.stdin,
    inner,
    writeToInner: (chunk) => {
      if (!innerInput.write(chunk)) {
        paused = true;
        process.stdin.pause();
      }
    },
    endInner: () => innerInput.end(),
    onClose: options.onClose,
  });
}

export interface StdioServerOptions {
  /** Bring your own transport, used by tests and alternate stdio streams. */
  transport?: Transport;
  /** Runs once when the connection reaches its real close. */
  onClose?: () => void;
  onError?: (error: Error) => void;
  startFolder?: FolderIdentity | null;
}

/**
 * Whether a `server/discover` request comes from a client that shares server
 * processes; `undefined` for every other message.
 */
function discoverFromSharedClient(
  message: JSONRPCMessage,
): boolean | undefined {
  if (
    !("method" in message) ||
    message.method !== "server/discover" ||
    !("id" in message) ||
    message.id === undefined
  ) {
    return undefined;
  }
  const params = message.params as
    { _meta?: Record<string, unknown> } | undefined;
  const clientName = clientNameOf(params?._meta?.[CLIENT_INFO_META_KEY]);
  return isProcessSharingClient(clientName);
}

/**
 * The server keeps one list per process, so a host that shares processes must
 * not treat it as stateless: its `server/discover` answer offers only the
 * handshake revisions. Answering with a result rather than an error keeps a
 * host working that already remembers the stateless revision (an upgraded
 * server behind the same command).
 */
function createProtocolScopeTransport(inner: Transport): Transport {
  // One stdio connection has one client, and only the `server/discover` answer
  // carries `supportedVersions`, so a flag is enough; a cancelled request
  // leaves nothing behind.
  let sharedClient = false;

  function scopedAnswer(message: JSONRPCMessage): JSONRPCMessage {
    if (!sharedClient) return message;
    if (!("result" in message)) return message;
    const result = message.result as { supportedVersions?: unknown };
    if (!Array.isArray(result.supportedVersions)) return message;
    return {
      ...message,
      result: {
        ...message.result,
        supportedVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
      },
    };
  }

  const transport: Transport = {
    start: () => inner.start(),
    close: () => inner.close(),
    send: (message, sendOptions) =>
      inner.send(scopedAnswer(message), sendOptions),
  };

  inner.onmessage = (message, extra) => {
    const shared = discoverFromSharedClient(message);
    if (shared !== undefined) sharedClient = shared;
    transport.onmessage?.(message, extra);
  };
  inner.onerror = (error) => transport.onerror?.(error);
  inner.onclose = () => transport.onclose?.();

  return transport;
}

/**
 * Serves MCP over stdio with the SDK's era negotiation: 2025-era clients keep
 * the existing surface, while 2026-07-28 clients get `server/discover` and the
 * modern result fields on the Skills extension.
 */
export function createStdioServer(
  config: ResolvedConfig,
  tracker: SessionTracker,
  options: StdioServerOptions = {},
): StdioServerHandle {
  if (options.transport && options.onClose) {
    throw new TypeError(
      "onClose cannot be combined with a caller-supplied transport; wire the transport's own close event instead.",
    );
  }
  const transport =
    options.transport ??
    createProtocolScopeTransport(
      createDrainingStdioTransport({ onClose: options.onClose }),
    );
  const serveOptions: ServeStdioOptions = {
    transport,
    onerror:
      options.onError ??
      ((error) => {
        process.stderr.write(`[ags-mcp] stdio error: ${error.message}\n`);
      }),
  };
  return serveStdio(
    () =>
      buildServer(config, {
        tracker,
        transport: "stdio",
        startFolder: options.startFolder ?? null,
      }),
    serveOptions,
  );
}
