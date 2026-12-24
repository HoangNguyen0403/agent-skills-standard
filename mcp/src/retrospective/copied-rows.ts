import {
  permissionActorKey,
  permissionRequestIdentity,
} from "./permission-requests";
import { toEpochMillis } from "./row-time";

/** One session file's copied-row test, asked once per row in file order. */
export type CopiedRows = {
  /** Asked once per row, in file order, before anything else looks at the row. */
  isCopied(row: unknown): boolean;
  /**
   * Told about every new row that counts: a call in it is new, also with a used
   * ID, and so is a request in it.
   */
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

/** The call ID rule the readers use: `id`, otherwise `toolCallId`. */
function partCallId(part: Record<string, unknown>): string | null {
  if (typeof part.id === "string") return part.id;
  return typeof part.toolCallId === "string" ? part.toolCallId : null;
}

/** The call IDs an assistant row starts, whichever way it names them. */
function startedCalls(row: Record<string, unknown>): string[] {
  const message = row.message;
  if (
    row.type !== "message" ||
    !isObject(message) ||
    message.role !== "assistant" ||
    !Array.isArray(message.content)
  ) {
    return [];
  }
  const calls: string[] = [];
  for (const part of message.content) {
    if (
      !isObject(part) ||
      (part.type !== "toolCall" && part.type !== "tool_use")
    ) {
      continue;
    }
    const callId = partCallId(part);
    if (callId !== null) calls.push(callId);
  }
  return calls;
}

/** The call ID a result row names. A result names a call but never starts one. */
function resultCall(row: Record<string, unknown>): string | null {
  const message = row.message;
  if (
    !isObject(message) ||
    message.role !== "toolResult" ||
    typeof message.toolCallId !== "string"
  ) {
    return null;
  }
  return message.toolCallId;
}

/** What a `custom` row points at: its call and, for an approval, its request. */
type CustomNames = {
  readonly call: string | null;
  readonly request: string | null;
};

/**
 * The names by which a `custom` row points at what it belongs to: the call it
 * starts or answers, and, for an approval, the request. The request carries the
 * same identity the counting gives it, so both files agree on "the same
 * request", also when the agent ID is missing or not valid. A request ID the
 * counting would refuse gives no name.
 */
function customNames(row: Record<string, unknown>): CustomNames {
  const none: CustomNames = { call: null, request: null };
  if (row.type !== "custom" || !isObject(row.data)) return none;
  if (
    row.customType !== "tool_execution_start" &&
    row.customType !== "tool_approval_requested" &&
    row.customType !== "tool_approval_resolved"
  ) {
    return none;
  }
  const data = row.data;
  const requestId = data.requestId;
  return {
    call: typeof data.toolCallId === "string" ? data.toolCallId : null,
    request:
      row.customType !== "tool_execution_start" &&
      typeof requestId === "string" &&
      /^[A-Za-z0-9-]{1,64}$/.test(requestId)
        ? permissionRequestIdentity(
            permissionActorKey(data.agentId, ""),
            requestId,
          )
        : null,
  };
}

/**
 * In an OMP session file, a row older than the start time in the file's first
 * logical row is treated as a copy from an earlier session. Copied rows are
 * skipped before anything is counted. The start time comes only from a `session` row
 * that is the first logical row (after an optional `title` row), and only from
 * its own timestamp; any other first row leaves nothing copied.
 *
 * A call or request is known by its name. A request name holds a `\u0000`, so it
 * can never meet a call ID.
 */
export function createCopiedRows(): CopiedRows {
  let startMillis: number | null = null;
  let firstLogicalRowSeen = false;
  const copied = new Set<string>();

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
        for (const name of startedCalls(row)) copied.add(name);
        const names = customNames(row);
        if (names.call !== null) copied.add(names.call);
        if (names.request !== null) copied.add(names.request);
        return true;
      }
      if (copied.size === 0) return false;
      // Only a call decides for a result or a start row.
      const resultOf = resultCall(row);
      if (resultOf !== null && copied.has(resultOf)) return true;
      const names = customNames(row);
      if (names.call !== null && copied.has(names.call)) {
        // A skipped request makes its request copied, because its answer may
        // name only the request. A skipped answer must not: no further answer
        // to that call can come.
        if (
          row.customType === "tool_approval_requested" &&
          names.request !== null
        ) {
          copied.add(names.request);
        }
        return true;
      }
      // A new request that names another call is new, also when its request ID
      // was used before the fork; `noteCounted` makes the request new as well.
      if (
        row.customType === "tool_approval_requested" &&
        names.call !== null &&
        names.request !== null
      ) {
        return false;
      }
      return names.request !== null && copied.has(names.request);
    },
    noteCounted(row: unknown): void {
      if (copied.size === 0 || !isObject(row)) return;
      for (const call of startedCalls(row)) copied.delete(call);
      if (row.customType !== "tool_approval_requested") return;
      const names = customNames(row);
      if (names.request !== null) copied.delete(names.request);
    },
  };
}
