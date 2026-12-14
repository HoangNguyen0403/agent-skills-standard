import { once } from "node:events";
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import type { JSONRPCMessage, Transport } from "@modelcontextprotocol/server";
import type { ResolvedConfig } from "../src/config";
import { SessionTracker } from "../src/services/SessionTracker";
import { createDrainingTransport, createStdioServer } from "../src/stdio";

const SUBSCRIPTION_ID_META_KEY = "io.modelcontextprotocol/subscriptionId";

class FakeInner implements Transport {
  onmessage?: Transport["onmessage"];
  onerror?: Transport["onerror"];
  onclose?: Transport["onclose"];
  readonly sent: JSONRPCMessage[] = [];
  closed = 0;

  async start(): Promise<void> {}

  async close(): Promise<void> {
    this.closed += 1;
    this.onclose?.();
  }

  async send(message: JSONRPCMessage): Promise<void> {
    this.sent.push(message);
  }

  receive(message: JSONRPCMessage): void {
    this.onmessage?.(message, undefined);
  }

  endInput(): void {
    this.closed += 1;
    this.onclose?.();
  }
}

function request(id: number, method = "tools/call"): JSONRPCMessage {
  return { jsonrpc: "2.0", id, method, params: {} };
}

function result(id: number): JSONRPCMessage {
  return { jsonrpc: "2.0", id, result: {} };
}

function cancelled(requestId: number): JSONRPCMessage {
  return {
    jsonrpc: "2.0",
    method: "notifications/cancelled",
    params: { requestId },
  };
}

function acknowledged(subscriptionId: number): JSONRPCMessage {
  return {
    jsonrpc: "2.0",
    method: "notifications/subscriptions/acknowledged",
    params: {
      notifications: {},
      _meta: { [SUBSCRIPTION_ID_META_KEY]: subscriptionId },
    },
  };
}

function buildTransport(options: { drainTimeoutMs?: number } = {}) {
  const input = new PassThrough();
  const inner = new FakeInner();
  let closeCalls = 0;
  const transport = createDrainingTransport({
    input,
    inner,
    writeToInner: () => undefined,
    endInner: () => inner.endInput(),
    onClose: () => {
      closeCalls += 1;
    },
    drainTimeoutMs: options.drainTimeoutMs ?? 60_000,
  });
  return {
    input,
    inner,
    transport,
    closeCalls: () => closeCalls,
  };
}

async function closeInput(input: PassThrough): Promise<void> {
  const ended = once(input, "end");
  input.end();
  await ended;
}

async function flush(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
}

async function delay(ms: number): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
}

const CONFIG: ResolvedConfig = {
  projectRoot: "/tmp/ags-stdio-drain",
  skillsDir: null,
  setup: {
    kind: "no-skills-dir",
    projectRoot: "/tmp/ags-stdio-drain",
    candidates: [],
  },
};

describe("createDrainingTransport", () => {
  it("holds EOF while a request is pending and ends after the reply", async () => {
    const { input, inner, transport, closeCalls } = buildTransport();
    await transport.start();

    inner.receive(request(1));
    await closeInput(input);
    await delay(80);
    expect(inner.closed).toBe(0);

    await transport.send(result(1));
    await flush();

    expect(inner.closed).toBe(1);
    expect(closeCalls()).toBe(1);
  });

  it("fires the backstop for a request that never gets a reply", async () => {
    const { input, inner, transport } = buildTransport({
      drainTimeoutMs: 120,
    });
    await transport.start();

    inner.receive(request(1));
    await closeInput(input);
    await delay(80);
    expect(inner.closed).toBe(0);

    await vi.waitFor(() => expect(inner.closed).toBe(1), { timeout: 1_000 });
  });

  it("waits for every reply even when replies arrive out of order", async () => {
    const { input, inner, transport } = buildTransport();
    await transport.start();

    inner.receive(request(1));
    inner.receive(request(2));
    await closeInput(input);
    await delay(80);
    expect(inner.closed).toBe(0);

    await transport.send(result(2));
    await flush();
    expect(inner.closed).toBe(0);

    await transport.send(result(1));
    await vi.waitFor(() => expect(inner.closed).toBe(1), { timeout: 1_000 });
  });

  it("does not gate EOF on notifications", async () => {
    const { input, inner, transport } = buildTransport();
    await transport.start();

    inner.receive({
      jsonrpc: "2.0",
      method: "notifications/progress",
      params: { progressToken: "p", progress: 1 },
    });
    await closeInput(input);

    await vi.waitFor(() => expect(inner.closed).toBe(1), { timeout: 1_000 });
  });

  it("settles a cancelled request and releases the drain gate", async () => {
    const { input, inner, transport } = buildTransport();
    await transport.start();

    inner.receive(request(1));
    await closeInput(input);
    await delay(80);
    expect(inner.closed).toBe(0);

    inner.receive(cancelled(1));
    await vi.waitFor(() => expect(inner.closed).toBe(1), { timeout: 1_000 });
  });

  it("settles a subscriptions/listen request at its acknowledgment", async () => {
    const { input, inner, transport } = buildTransport();
    await transport.start();

    inner.receive(request(7, "subscriptions/listen"));
    await closeInput(input);
    await delay(80);
    expect(inner.closed).toBe(0);

    await transport.send(acknowledged(7));
    await vi.waitFor(() => expect(inner.closed).toBe(1), { timeout: 1_000 });
  });

  it("notifies close exactly once on repeated close", async () => {
    const { inner, transport, closeCalls } = buildTransport();
    await transport.start();

    await transport.close();
    await transport.close();

    expect(inner.closed).toBe(1);
    expect(closeCalls()).toBe(1);
  });

  it("forwards each outbound message exactly once", async () => {
    const { inner, transport } = buildTransport();
    await transport.start();

    await transport.send(result(1));
    await transport.send(result(2));

    expect(inner.sent).toEqual([result(1), result(2)]);
  });

  it("rejects onClose combined with a caller-supplied transport", () => {
    expect(() =>
      createStdioServer(CONFIG, new SessionTracker(), {
        transport: new FakeInner(),
        onClose: () => undefined,
      }),
    ).toThrow(/onClose/);
  });
});
