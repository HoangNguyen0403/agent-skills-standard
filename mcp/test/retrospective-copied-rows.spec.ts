import { describe, expect, it } from "vitest";
import { createCopiedRows } from "../src/retrospective/copied-rows";

const baseMs = Date.parse("2026-12-01T09:00:00.000Z");
const at = (minutes: number): string =>
  new Date(baseMs + minutes * 60_000).toISOString();

function sessionHeader(timestamp: unknown, id = "fork-session"): unknown {
  return { type: "session", version: 3, id, timestamp };
}

function assistant(
  timestamp: unknown,
  calls: Array<{ id: string; type?: "toolCall" | "tool_use" }>,
): unknown {
  return {
    type: "message",
    timestamp,
    message: {
      role: "assistant",
      content: calls.map((call) => ({
        type: call.type ?? "toolCall",
        id: call.id,
        name: "read",
      })),
    },
  };
}

function toolResult(timestamp: unknown, toolCallId: string): unknown {
  return {
    type: "message",
    timestamp,
    message: { role: "toolResult", toolCallId, toolName: "read" },
  };
}

function executionStart(timestamp: unknown, toolCallId: string): unknown {
  return {
    type: "custom",
    timestamp,
    customType: "tool_execution_start",
    data: { toolCallId, toolName: "read" },
  };
}

describe("copied-row filter", () => {
  it("marks rows older than the start time, and not the start time itself", () => {
    const copiedRows = createCopiedRows();
    copiedRows.isCopied(sessionHeader(at(10)));
    expect(copiedRows.isCopied({ type: "message", timestamp: at(5) })).toBe(
      true,
    );
    expect(copiedRows.isCopied({ type: "message", timestamp: at(10) })).toBe(
      false,
    );
  });

  it("keeps rows without a time and falls back to message.timestamp", () => {
    const copiedRows = createCopiedRows();
    copiedRows.isCopied(sessionHeader(at(10)));
    expect(copiedRows.isCopied({ type: "message" })).toBe(false);
    expect(
      copiedRows.isCopied({
        type: "message",
        message: { role: "user", timestamp: at(5) },
      }),
    ).toBe(true);
    // The row's own timestamp wins over an older message timestamp.
    expect(
      copiedRows.isCopied({
        type: "message",
        timestamp: at(20),
        message: { role: "user", timestamp: at(4) },
      }),
    ).toBe(false);
  });

  it("takes the start time from the first logical row after a title row", () => {
    const copiedRows = createCopiedRows();
    expect(copiedRows.isCopied({ type: "title", v: 1, timestamp: at(0) })).toBe(
      false,
    );
    copiedRows.isCopied(sessionHeader(at(10)));
    expect(copiedRows.isCopied({ type: "message", timestamp: at(5) })).toBe(
      true,
    );
  });

  it("does not let a later session row or a missing start time mark copies", () => {
    const laterSession = createCopiedRows();
    laterSession.isCopied(sessionHeader(at(10)));
    laterSession.isCopied(sessionHeader(at(100)));
    expect(laterSession.isCopied({ type: "message", timestamp: at(50) })).toBe(
      false,
    );
    expect(laterSession.isCopied({ type: "message", timestamp: at(5) })).toBe(
      true,
    );

    const noStart = createCopiedRows();
    noStart.isCopied({ type: "session", version: 3, id: "fork-session" });
    expect(noStart.isCopied({ type: "message", timestamp: at(5) })).toBe(false);

    const unusableStart = createCopiedRows();
    unusableStart.isCopied(sessionHeader("not-a-time"));
    expect(unusableStart.isCopied({ type: "message", timestamp: at(5) })).toBe(
      false,
    );
  });

  it("skips a new result whose toolCall was copied", () => {
    const copiedRows = createCopiedRows();
    copiedRows.isCopied(sessionHeader(at(10)));
    expect(copiedRows.isCopied(assistant(at(5), [{ id: "call-1" }]))).toBe(
      true,
    );
    expect(copiedRows.isCopied(toolResult(at(40), "call-1"))).toBe(true);
    expect(copiedRows.isCopied(executionStart(at(41), "call-1"))).toBe(true);
  });

  it("collects tool_use parts and tool_execution_start rows as copied calls", () => {
    const copiedRows = createCopiedRows();
    copiedRows.isCopied(sessionHeader(at(10)));
    expect(
      copiedRows.isCopied(assistant(at(5), [{ id: "call-2", type: "tool_use" }])),
    ).toBe(true);
    expect(copiedRows.isCopied(toolResult(at(40), "call-2"))).toBe(true);

    const started = createCopiedRows();
    started.isCopied(sessionHeader(at(10)));
    expect(started.isCopied(executionStart(at(5), "call-3"))).toBe(true);
    expect(started.isCopied(toolResult(at(40), "call-3"))).toBe(true);
  });

  it("takes no start time from a first row that is not a session row, or from its message time", () => {
    const firstMessage = createCopiedRows();
    firstMessage.isCopied({
      type: "message",
      timestamp: at(30),
      message: { role: "assistant" },
    });
    expect(firstMessage.isCopied({ type: "message", timestamp: at(5) })).toBe(
      false,
    );

    const messageTimeOnly = createCopiedRows();
    messageTimeOnly.isCopied({
      type: "session",
      version: 3,
      id: "fork-session",
      message: { timestamp: at(30) },
    });
    expect(
      messageTimeOnly.isCopied({ type: "message", timestamp: at(5) }),
    ).toBe(false);
  });

  it("uses part.toolCallId when part.id is absent", () => {
    const copiedRows = createCopiedRows();
    copiedRows.isCopied(sessionHeader(at(10)));
    const callPart = (timestamp: string): unknown => ({
      type: "message",
      timestamp,
      message: {
        role: "assistant",
        content: [{ type: "toolCall", toolCallId: "call-5", name: "read" }],
      },
    });
    expect(copiedRows.isCopied(callPart(at(5)))).toBe(true);
    expect(copiedRows.isCopied(toolResult(at(40), "call-5"))).toBe(true);
    const reusedCall = callPart(at(50));
    expect(copiedRows.isCopied(reusedCall)).toBe(false);
    expect(copiedRows.isCopied(toolResult(at(51), "call-5"))).toBe(true);
    copiedRows.noteCounted(reusedCall);
    expect(copiedRows.isCopied(toolResult(at(52), "call-5"))).toBe(false);
  });

  it("does not remember toolCall parts outside assistant messages", () => {
    for (const role of ["user", "toolResult"]) {
      const copiedRows = createCopiedRows();
      copiedRows.isCopied(sessionHeader(at(10)));
      expect(
        copiedRows.isCopied({
          type: "message",
          timestamp: at(5),
          message: {
            role,
            content: [{ type: "toolCall", id: `call-${role}` }],
          },
        }),
      ).toBe(true);
      expect(copiedRows.isCopied(toolResult(at(40), `call-${role}`))).toBe(
        false,
      );
    }
  });

  it("does not inspect parts when no copied call is remembered", () => {
    const copiedRows = createCopiedRows();
    copiedRows.isCopied(sessionHeader(at(10)));
    expect(
      copiedRows.isCopied({
        type: "message",
        timestamp: at(40),
        message: {
          role: "assistant",
          get content(): never {
            throw new Error("parts were inspected");
          },
        },
      }),
    ).toBe(false);
  });

  it("makes reused call IDs new only after noteCounted", () => {
    const copiedRows = createCopiedRows();
    copiedRows.isCopied(sessionHeader(at(10)));
    expect(copiedRows.isCopied(assistant(at(5), [{ id: "call-4" }]))).toBe(
      true,
    );
    const reusedCall = assistant(at(40), [{ id: "call-4" }]);
    expect(copiedRows.isCopied(reusedCall)).toBe(false);
    expect(copiedRows.isCopied(toolResult(at(41), "call-4"))).toBe(true);
    copiedRows.noteCounted(reusedCall);
    expect(copiedRows.isCopied(toolResult(at(42), "call-4"))).toBe(false);
  });
});
