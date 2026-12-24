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
      copiedRows.isCopied(
        assistant(at(5), [{ id: "call-2", type: "tool_use" }]),
      ),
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

  it("knows an approval request and an answer to it by agent and request ID", () => {
    const approval = (
      timestamp: unknown,
      requestId: string,
      agentId: string,
    ): unknown => ({
      type: "custom",
      timestamp,
      customType: "tool_approval_resolved",
      data: { requestId, agentId, approved: true },
    });
    const request = (
      timestamp: unknown,
      requestId: string,
      agentId: string,
      toolCallId?: string,
    ): unknown => ({
      type: "custom",
      timestamp,
      customType: "tool_approval_requested",
      data: {
        requestId,
        agentId,
        toolName: "bash",
        ...(toolCallId === undefined ? {} : { toolCallId }),
      },
    });

    const copiedRows = createCopiedRows();
    copiedRows.isCopied(sessionHeader(at(10)));
    // Copied without any call ID: only the request names it. The IDs are valid
    // actor IDs, or the counting would see one unknown actor in both.
    expect(copiedRows.isCopied(request(at(5), "req-1", "agent-alpha-1"))).toBe(
      true,
    );
    // Its later answer is skipped, also without a call ID.
    expect(
      copiedRows.isCopied(approval(at(40), "req-1", "agent-alpha-1")),
    ).toBe(true);
    // Another agent using the same request ID is a different request.
    expect(copiedRows.isCopied(approval(at(41), "req-1", "agent-beta-2"))).toBe(
      false,
    );
    // Without a usable agent ID both rows are the same unknown actor, exactly
    // as the counting treats them, so the answer is still a copy.
    const unnamed = createCopiedRows();
    unnamed.isCopied(sessionHeader(at(10)));
    unnamed.isCopied({
      type: "custom",
      timestamp: at(5),
      customType: "tool_approval_requested",
      data: { requestId: "req-2", toolName: "bash" },
    });
    expect(
      unnamed.isCopied({
        type: "custom",
        timestamp: at(42),
        customType: "tool_approval_resolved",
        data: { requestId: "req-2", agentId: "x", approved: true },
      }),
    ).toBe(true);
  });

  it("gives no name to a request ID the counting would refuse", () => {
    const approval = (
      timestamp: unknown,
      toolCallId: string,
      requestId: string,
    ): unknown => ({
      type: "custom",
      timestamp,
      customType: "tool_approval_resolved",
      data: { toolCallId, requestId, agentId: "agent-alpha-1", approved: true },
    });

    const copiedRows = createCopiedRows();
    copiedRows.isCopied(sessionHeader(at(10)));
    expect(
      copiedRows.isCopied({
        type: "custom",
        timestamp: at(5),
        customType: "tool_approval_requested",
        data: {
          toolCallId: "call-bad-1",
          requestId: "not valid!",
          agentId: "agent-alpha-1",
          toolName: "bash",
        },
      }),
    ).toBe(true);
    // The refused request ID names nothing, so another call with the same bad
    // request is not a copy of the first.
    expect(
      copiedRows.isCopied(approval(at(40), "call-bad-2", "not valid!")),
    ).toBe(false);
    // An approval for the copied call itself is a copy.
    expect(
      copiedRows.isCopied(approval(at(41), "call-bad-1", "not valid!")),
    ).toBe(true);
  });

  it("does not skip a new request for a call ID that was used again", () => {
    const copiedRows = createCopiedRows();
    copiedRows.isCopied(sessionHeader(at(10)));
    expect(
      copiedRows.isCopied({
        type: "custom",
        timestamp: at(5),
        customType: "tool_approval_requested",
        data: {
          requestId: "req-old",
          agentId: "agent-a",
          toolCallId: "call-9",
        },
      }),
    ).toBe(true);
    const reusedCall = assistant(at(40), [{ id: "call-9" }]);
    expect(copiedRows.isCopied(reusedCall)).toBe(false);
    copiedRows.noteCounted(reusedCall);
    // The call is new again, so an approval for it is new too, even though the
    // request ID is new as well.
    expect(
      copiedRows.isCopied({
        type: "custom",
        timestamp: at(41),
        customType: "tool_approval_requested",
        data: {
          requestId: "req-new",
          agentId: "agent-a",
          toolCallId: "call-9",
        },
      }),
    ).toBe(false);
  });

  describe("an approval row after the fork", () => {
    type Step = {
      /** The copied part, or the part after the fork. */
      after: boolean;
      call?: string;
      request?: string;
      agent?: string;
      kind?: "requested" | "answered";
    };

    const rowOf = (step: Step): unknown => {
      const data = {
        ...(step.call === undefined ? {} : { toolCallId: step.call }),
        ...(step.request === undefined ? {} : { requestId: step.request }),
        toolName: "bash",
        ...(step.agent === undefined ? {} : { agentId: step.agent }),
      };
      const timestamp = at(step.after ? 40 : 5);
      if (step.call !== undefined && step.kind === undefined) {
        return {
          type: "message",
          timestamp,
          message: {
            role: "assistant",
            content: [{ type: "toolCall", id: step.call, name: "bash" }],
          },
        };
      }
      return {
        type: "custom",
        timestamp,
        customType:
          step.kind === "answered"
            ? "tool_approval_resolved"
            : "tool_approval_requested",
        data,
      };
    };

    const cases: Array<{ name: string; steps: Step[]; skipped: boolean[] }> = [
      {
        name: "a copied request alone skips its answer",
        steps: [
          { after: false, kind: "requested", request: "r1" },
          { after: true, kind: "answered", request: "r1" },
        ],
        skipped: [true, true],
      },
      {
        name: "a copied request with a call skips its answer",
        steps: [
          { after: false, kind: "requested", call: "c1", request: "r1" },
          { after: true, kind: "answered", request: "r1" },
        ],
        skipped: [true, true],
      },
      {
        name: "a copied call skips its request and the answer that names the request",
        steps: [
          { after: false, call: "c1" },
          { after: true, kind: "requested", call: "c1", request: "r1" },
          { after: true, kind: "answered", request: "r1" },
        ],
        skipped: [true, true, true],
      },
      {
        name: "a copied request skips an answer whose call is unknown",
        steps: [
          { after: false, kind: "requested", request: "r1" },
          { after: true, kind: "answered", call: "c9", request: "r1" },
        ],
        skipped: [true, true],
      },
      {
        name: "a call used again makes its request and the answer new",
        steps: [
          { after: false, call: "c1" },
          { after: false, kind: "requested", call: "c1", request: "r1" },
          { after: false, kind: "answered", call: "c1", request: "r1" },
          { after: true, call: "c1" },
          { after: true, kind: "requested", call: "c1", request: "r1" },
          { after: true, kind: "answered", call: "c1", request: "r1" },
        ],
        skipped: [true, true, true, false, false, false],
      },
      {
        name: "another call with the same request ID makes the request new",
        steps: [
          { after: false, call: "c1" },
          { after: false, kind: "requested", call: "c1", request: "r1" },
          { after: true, kind: "requested", call: "c2", request: "r1" },
          { after: true, kind: "answered", call: "c2", request: "r1" },
        ],
        skipped: [true, true, false, false],
      },
      {
        name: "an answer that names only a request made new is new",
        steps: [
          { after: false, call: "c1" },
          { after: false, kind: "requested", call: "c1", request: "r1" },
          { after: true, kind: "requested", call: "c2", request: "r1" },
          { after: true, kind: "answered", request: "r1" },
        ],
        skipped: [true, true, false, false],
      },
      {
        name: "a skipped answer does not make its request copied again",
        steps: [
          { after: false, kind: "requested", call: "c1", request: "r1" },
          { after: true, kind: "requested", call: "c2", request: "r1" },
          { after: true, kind: "answered", call: "c1", request: "r1" },
          { after: true, kind: "answered", call: "c2", request: "r1" },
        ],
        skipped: [true, false, true, false],
      },
      {
        name: "a copied request without a call skips the same request and its answer",
        steps: [
          { after: false, kind: "requested", request: "r1" },
          { after: true, kind: "requested", request: "r1" },
          { after: true, kind: "answered", request: "r1" },
        ],
        skipped: [true, true, true],
      },
      {
        name: "a request of another agent is another request",
        steps: [
          {
            after: false,
            kind: "requested",
            request: "r1",
            agent: "agent-alpha-1",
          },
          {
            after: true,
            kind: "requested",
            request: "r1",
            agent: "agent-beta-2",
          },
          {
            after: true,
            kind: "answered",
            request: "r1",
            agent: "agent-beta-2",
          },
        ],
        skipped: [true, false, false],
      },
    ];

    it.each(cases)("$name", ({ steps, skipped }) => {
      const copiedRows = createCopiedRows();
      copiedRows.isCopied(sessionHeader(at(10)));
      steps.forEach((step, index) => {
        const row = rowOf(step);
        const isCopied = copiedRows.isCopied(row);
        expect(isCopied, `step ${index + 1}`).toBe(skipped[index]);
        // The aggregate tells every row that counts, and only those.
        if (!isCopied) copiedRows.noteCounted(row);
      });
    });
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
