import { toEpochMillis } from "./row-time";

/** One session file's copied-row test, asked once per row in file order. */
export type CopiedRows = {
  /** Asked once per row, in file order, before anything else looks at the row. */
  isCopied(row: unknown): boolean;
  /** Told about every new row that counts: a call in it is new, also with a used ID. */
  noteCounted(row: unknown): void;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A row's time is its own timestamp, otherwise its message's. */
function rowMillis(row: Record<string, unknown>): number | null {
  const own = toEpochMillis(row.timestamp);
  if (own !== null) return own;
  return isObject(row.message) ? toEpochMillis(row.message.timestamp) : null;
}

function assistantCallParts(row: Record<string, unknown>): unknown[] | null {
  const message = row.message;
  if (
    row.type !== "message" ||
    !isObject(message) ||
    message.role !== "assistant" ||
    !Array.isArray(message.content)
  ) {
    return null;
  }
  return message.content;
}

/** The call ID rule the readers use: `id`, otherwise `toolCallId`. */
function partCallId(part: Record<string, unknown>): string | null {
  if (typeof part.id === "string") return part.id;
  return typeof part.toolCallId === "string" ? part.toolCallId : null;
}

/**
 * The call a `custom` row belongs to: an execution start, an approval request
 * or its answer. Each of them names the call in `data.toolCallId`.
 */
function customCallId(row: Record<string, unknown>): string | null {
  if (row.type !== "custom") return null;
  if (
    row.customType !== "tool_execution_start" &&
    row.customType !== "tool_approval_requested" &&
    row.customType !== "tool_approval_resolved"
  ) {
    return null;
  }
  return isObject(row.data) && typeof row.data.toolCallId === "string"
    ? row.data.toolCallId
    : null;
}

function rememberCopiedCalls(
  row: Record<string, unknown>,
  copiedCallIds: Set<string>,
): void {
  const parts = assistantCallParts(row);
  if (parts !== null) {
    for (const part of parts) {
      if (
        !isObject(part) ||
        (part.type !== "toolCall" && part.type !== "tool_use")
      ) {
        continue;
      }
      const callId = partCallId(part);
      if (callId !== null) copiedCallIds.add(callId);
    }
  }
  const callId = customCallId(row);
  if (callId !== null) copiedCallIds.add(callId);
}

/**
 * A new assistant row that reuses a copied call ID starts a new call, so that
 * call and its later result are not skipped.
 */
function forgetReusedCalls(
  row: Record<string, unknown>,
  copiedCallIds: Set<string>,
): void {
  const parts = assistantCallParts(row);
  if (parts === null) return;
  for (const part of parts) {
    if (
      !isObject(part) ||
      (part.type !== "toolCall" && part.type !== "tool_use")
    ) {
      continue;
    }
    const callId = partCallId(part);
    if (callId !== null) copiedCallIds.delete(callId);
  }
}

/**
 * A new result, execution start or approval row whose call was copied is
 * skipped too: it belongs to the copied call even when the row itself is new.
 */
function belongsToCopiedCall(
  row: Record<string, unknown>,
  copiedCallIds: Set<string>,
): boolean {
  const message = row.message;
  if (isObject(message) && message.role === "toolResult") {
    return (
      typeof message.toolCallId === "string" &&
      copiedCallIds.has(message.toolCallId)
    );
  }
  const callId = customCallId(row);
  return callId !== null && copiedCallIds.has(callId);
}

/**
 * In an OMP session file, a row older than the start time in the file's first
 * logical row is treated as a copy from an earlier session. Copied rows are
 * skipped before anything is counted. The start time comes only from a `session` row
 * that is the first logical row (after an optional `title` row), and only from
 * its own timestamp; any other first row leaves nothing copied.
 */
export function createCopiedRows(): CopiedRows {
  let startMillis: number | null = null;
  let firstLogicalRowSeen = false;
  const copiedCallIds = new Set<string>();

  return {
    isCopied(row: unknown): boolean {
      if (!isObject(row)) return false;
      if (!firstLogicalRowSeen) {
        if (row.type === "title" && row.v === 1) return false;
        firstLogicalRowSeen = true;
        startMillis =
          row.type === "session" ? toEpochMillis(row.timestamp) : null;
        return false;
      }
      const millis = rowMillis(row);
      if (startMillis !== null && millis !== null && millis < startMillis) {
        rememberCopiedCalls(row, copiedCallIds);
        return true;
      }
      if (copiedCallIds.size === 0) return false;
      return belongsToCopiedCall(row, copiedCallIds);
    },
    noteCounted(row: unknown): void {
      if (copiedCallIds.size === 0 || !isObject(row)) return;
      forgetReusedCalls(row, copiedCallIds);
    },
  };
}
