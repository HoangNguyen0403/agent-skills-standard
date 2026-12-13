import { PassThrough } from "node:stream";
import type { JSONRPCMessage, Transport } from "@modelcontextprotocol/server";
import {
  StdioServerTransport,
  serveStdio,
  type ServeStdioOptions,
  type StdioServerHandle,
} from "@modelcontextprotocol/server/stdio";
import type { ResolvedConfig } from "./config";
import { buildServer } from "./server";
import type { SessionTracker } from "./services/SessionTracker";

/**
 * Bound for a client that closed stdin with a request still unanswered. The
 * stdio binding expects prompt exit on EOF, so a wedged handler must not keep
 * the process alive indefinitely.
 */
const DRAIN_TIMEOUT_MS = 5_000;

function requestKey(message: JSONRPCMessage): string | undefined {
  if ("method" in message && "id" in message) {
    return `${typeof message.id}:${String(message.id)}`;
  }
  return undefined;
}

function responseKey(message: JSONRPCMessage): string | undefined {
  if (!("method" in message) && "id" in message) {
    return `${typeof message.id}:${String(message.id)}`;
  }
  return undefined;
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
export function createDrainingStdioTransport(
  options: DrainingStdioOptions = {},
): Transport {
  const stdin = new PassThrough();
  const inner = new StdioServerTransport(stdin, process.stdout);
  const pendingRequests = new Set<string>();
  let inputClosed = false;
  let ending = false;
  let closed = false;
  let closeNotified = false;
  let drainTimer: NodeJS.Timeout | undefined;

  const notifyClosed = (): void => {
    if (closeNotified) return;
    closeNotified = true;
    options.onClose?.();
  };

  const removeProcessListeners = (): void => {
    process.stdin.off("data", onData);
    process.stdin.off("end", onEnd);
    process.stdin.off("close", onEnd);
    process.stdin.off("error", onProcessError);
  };

  const endInput = (): void => {
    if (ending || closed) return;
    ending = true;
    clearTimeout(drainTimer);
    removeProcessListeners();
    stdin.end();
  };

  const maybeEndInput = (): void => {
    if (!inputClosed || closed || pendingRequests.size > 0) return;
    setImmediate(endInput);
  };

  function onData(chunk: Buffer | string): void {
    if (!stdin.write(chunk)) process.stdin.pause();
  }

  function onEnd(): void {
    if (inputClosed || closed) return;
    inputClosed = true;
    if (pendingRequests.size > 0) {
      drainTimer = setTimeout(endInput, DRAIN_TIMEOUT_MS);
      drainTimer.unref?.();
      return;
    }
    maybeEndInput();
  }

  function onProcessError(error: Error): void {
    transport.onerror?.(error);
  }

  const onStdinDrain = (): void => {
    process.stdin.resume();
  };

  const transport: Transport = {
    async start() {
      process.stdin.on("data", onData);
      process.stdin.on("end", onEnd);
      process.stdin.on("close", onEnd);
      process.stdin.on("error", onProcessError);
      stdin.on("drain", onStdinDrain);
      if (process.stdin.readableEnded || process.stdin.destroyed) {
        setImmediate(onEnd);
      }
      await inner.start();
    },

    async close() {
      if (closed) return;
      closed = true;
      clearTimeout(drainTimer);
      removeProcessListeners();
      stdin.off("drain", onStdinDrain);
      await inner.close();
      stdin.destroy();
    },

    async send(message) {
      const key = responseKey(message);
      try {
        await inner.send(message);
      } finally {
        if (key !== undefined) {
          pendingRequests.delete(key);
          maybeEndInput();
        }
      }
    },
  };

  inner.onmessage = (message) => {
    const key = requestKey(message);
    if (key !== undefined) pendingRequests.add(key);
    transport.onmessage?.(message);
  };
  inner.onerror = (error) => transport.onerror?.(error);
  inner.onclose = () => {
    notifyClosed();
    transport.onclose?.();
  };

  return transport;
}

export interface StdioServerOptions {
  /** Bring your own transport, used by tests and alternate stdio streams. */
  transport?: Transport;
  /** Runs once when the connection reaches its real close. */
  onClose?: () => void;
  onError?: (error: Error) => void;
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
  const transport =
    options.transport ??
    createDrainingStdioTransport({ onClose: options.onClose });
  const serveOptions: ServeStdioOptions = {
    transport,
    onerror:
      options.onError ??
      ((error) => {
        process.stderr.write(`[ags-mcp] stdio error: ${error.message}\n`);
      }),
  };
  return serveStdio(
    () => buildServer(config, { tracker, transport: "stdio" }),
    serveOptions,
  );
}
