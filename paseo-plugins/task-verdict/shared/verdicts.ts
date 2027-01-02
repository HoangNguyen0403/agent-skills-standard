export type VerdictValue = "accepted" | "needs_fix" | "failed";

export interface VerdictRecord {
  readonly v: 1;
  readonly id: string;
  readonly at: string;
  readonly value: VerdictValue;
  readonly agentId: string;
  readonly workspaceId: string;
}

export interface VerdictChangeRecord {
  readonly v: 1;
  readonly id: string;
  readonly at: string;
  readonly target: string;
  readonly value: VerdictValue;
}

export interface VerdictReasonRecord {
  readonly v: 1;
  readonly id: string;
  readonly at: string;
  readonly target: string;
  readonly reason: string;
}

export type VerdictRecordLine =
  VerdictRecord | VerdictChangeRecord | VerdictReasonRecord;

export interface VerdictHistoryEntry {
  readonly at: string;
  readonly value: VerdictValue;
}

export interface ResolvedVerdict {
  readonly id: string;
  readonly at: string;
  readonly value: VerdictValue;
  readonly agentId: string;
  readonly workspaceId: string;
  readonly reason?: string;
  history: VerdictHistoryEntry[];
}

export interface ChatVerdictState {
  readonly agentId: string;
  verdicts: ResolvedVerdict[];
  readonly lastVerdict: ResolvedVerdict | null;
  readonly latestLineId: string | null;
}

export interface DerivedTask {
  readonly status: "accepted" | "failed";
  readonly startedAfter: string | null;
  readonly endedAt: string;
  readonly verdictId: string;
  readonly correctionRounds: number;
}

export interface DerivedTasksSummary {
  readonly tasks: readonly DerivedTask[];
  readonly openState: "not_rated" | "in_correction";
  readonly openCorrectionRounds: number;
}

export interface MainChatCandidate {
  readonly parentAgentId?: string | null;
  readonly background?: boolean;
}

export const VERDICT_LABELS: Record<VerdictValue, string> = {
  accepted: "Accepted",
  needs_fix: "Needs fix",
  failed: "Failed",
};

/**
 * Main chats have an empty parentAgentId and background === false.
 * Workers and hidden background helpers are excluded.
 */
export function isMainChat(
  snapshot: MainChatCandidate | null | undefined,
): boolean {
  if (!snapshot) return false;
  const hasParent =
    typeof snapshot.parentAgentId === "string" &&
    snapshot.parentAgentId.length > 0;
  return !hasParent && snapshot.background === false;
}

export function isVerdictValue(value: unknown): value is VerdictValue {
  return value === "accepted" || value === "needs_fix" || value === "failed";
}

export function isVerdictRecord(
  line: VerdictRecordLine,
): line is VerdictRecord {
  return "agentId" in line;
}

export function isVerdictChangeRecord(
  line: VerdictRecordLine,
): line is VerdictChangeRecord {
  return "target" in line && "value" in line;
}

export function isVerdictReasonRecord(
  line: VerdictRecordLine,
): line is VerdictReasonRecord {
  return "target" in line && "reason" in line;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

export function parseVerdictLine(rawLine: string): VerdictRecordLine | null {
  const trimmed = rawLine.trim();
  if (!trimmed) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return null;
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.v !== 1 || !isNonEmptyString(obj.id) || !isNonEmptyString(obj.at)) {
    return null;
  }

  if (
    isNonEmptyString(obj.agentId) &&
    isNonEmptyString(obj.workspaceId) &&
    isVerdictValue(obj.value) &&
    obj.target === undefined &&
    obj.reason === undefined
  ) {
    return {
      v: 1,
      id: obj.id,
      at: obj.at,
      value: obj.value,
      agentId: obj.agentId,
      workspaceId: obj.workspaceId,
    };
  }

  if (
    isNonEmptyString(obj.target) &&
    isVerdictValue(obj.value) &&
    obj.agentId === undefined &&
    obj.workspaceId === undefined &&
    obj.reason === undefined
  ) {
    return {
      v: 1,
      id: obj.id,
      at: obj.at,
      target: obj.target,
      value: obj.value,
    };
  }

  if (
    isNonEmptyString(obj.target) &&
    typeof obj.reason === "string" &&
    obj.value === undefined &&
    obj.agentId === undefined &&
    obj.workspaceId === undefined
  ) {
    return {
      v: 1,
      id: obj.id,
      at: obj.at,
      target: obj.target,
      reason: obj.reason,
    };
  }

  return null;
}

/**
 * Derives the current verdict state for a single main chat from append-only records.
 * "lastVerdict" is the newest verdict line for the chat, with any changes/reasons applied.
 */
export function deriveChatState(
  records: readonly VerdictRecordLine[],
  agentId: string,
): ChatVerdictState {
  const byId = new Map<
    string,
    {
      id: string;
      at: string;
      value: VerdictValue;
      agentId: string;
      workspaceId: string;
      reason?: string;
      history: VerdictHistoryEntry[];
    }
  >();
  const orderedIds: string[] = [];
  let latestLineId: string | null = null;

  for (const record of records) {
    if (isVerdictRecord(record)) {
      if (record.agentId !== agentId) continue;
      byId.set(record.id, {
        id: record.id,
        at: record.at,
        value: record.value,
        agentId: record.agentId,
        workspaceId: record.workspaceId,
        history: [{ at: record.at, value: record.value }],
      });
      orderedIds.push(record.id);
      latestLineId = record.id;
      continue;
    }

    const target = byId.get(record.target);
    if (!target) continue;

    if (isVerdictChangeRecord(record)) {
      target.value = record.value;
      target.history.push({ at: record.at, value: record.value });
      latestLineId = record.id;
    } else if (isVerdictReasonRecord(record)) {
      target.reason = record.reason;
      latestLineId = record.id;
    }
  }

  const verdicts: ResolvedVerdict[] = orderedIds.map((id) => {
    const entry = byId.get(id)!;
    return {
      id: entry.id,
      at: entry.at,
      value: entry.value,
      agentId: entry.agentId,
      workspaceId: entry.workspaceId,
      ...(entry.reason !== undefined ? { reason: entry.reason } : {}),
      history: entry.history,
    };
  });

  const lastVerdict =
    verdicts.length > 0 ? verdicts[verdicts.length - 1] : null;

  return {
    agentId,
    verdicts,
    lastVerdict,
    latestLineId,
  };
}

/**
 * Derives closed tasks and open correction/unrated state from a chat's resolved verdicts.
 */
export function deriveTasks(
  verdicts: readonly ResolvedVerdict[],
): DerivedTasksSummary {
  const tasks: DerivedTask[] = [];
  let openCorrectionRounds = 0;
  let lastClosedAt: string | null = null;

  for (const verdict of verdicts) {
    if (verdict.value === "needs_fix") {
      openCorrectionRounds += 1;
      continue;
    }

    tasks.push({
      status: verdict.value,
      startedAfter: lastClosedAt,
      endedAt: verdict.at,
      verdictId: verdict.id,
      correctionRounds: openCorrectionRounds,
    });
    openCorrectionRounds = 0;
    lastClosedAt = verdict.at;
  }

  const lastVerdict =
    verdicts.length > 0 ? verdicts[verdicts.length - 1] : null;
  const openState =
    lastVerdict?.value === "needs_fix" ? "in_correction" : "not_rated";

  return {
    tasks,
    openState,
    openCorrectionRounds:
      openState === "in_correction" ? openCorrectionRounds : 0,
  };
}
