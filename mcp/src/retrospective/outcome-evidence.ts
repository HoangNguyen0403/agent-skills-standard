import { z } from "zod";

/**
 * Frozen projection contract for attempt-level outcome evidence.
 *
 * Supported hosts emit no typed check, attempt, retry or verification records.
 * Their only explicit correlation is a tool call id joining an invocation to
 * its result, plus `isError`. This module therefore accepts two inputs:
 *
 * - `ObservedInvocation`: an explicitly correlated tool invocation result.
 *   `ok` means the invocation succeeded, never that its underlying check
 *   passed.
 * - `OutcomeDeclaration`: a bounded record from a future opt-in typed
 *   producer. It is the only source allowed to state a check outcome, a retry
 *   target or a verification target.
 *
 * No field carries command text, message text, raw output, paths or free-form
 * labels. Refs are opaque, bounded identifiers. Correlation is never inferred
 * from prose, timestamps, shared tool names or user-role rows.
 */
export const OUTCOME_EVIDENCE_REVISION = "outcome-evidence-v1";
export const MAX_OUTCOME_ATTEMPTS = 256;
export const MAX_OUTCOME_REF_LENGTH = 128;

const OPAQUE_REF = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export const OUTCOME_SOURCES = [
  "observed-tool-result",
  "agent-declaration",
  "attributed-correction",
  "unknown",
] as const;
export type OutcomeSource = (typeof OUTCOME_SOURCES)[number];

export const CHECK_OUTCOMES = ["passed", "failed", "unknown"] as const;
export type CheckOutcome = (typeof CHECK_OUTCOMES)[number];

export const INVOCATION_RESULTS = ["ok", "error", "missing"] as const;
export type InvocationResult = (typeof INVOCATION_RESULTS)[number];

const opaqueRefSchema = z
  .string()
  .min(1)
  .max(MAX_OUTCOME_REF_LENGTH)
  .regex(OPAQUE_REF, "Expected a bounded opaque identifier");

const invocationSchema = z.strictObject({
  attemptRef: opaqueRefSchema,
  result: z.enum(INVOCATION_RESULTS),
});

/**
 * A typed producer record. `retryOf` and `verifies` name an earlier
 * `attemptRef` explicitly; they are never derived from order or similarity.
 * A record may declare one relationship only, so a retry cannot silently
 * become a verification.
 */
export const outcomeDeclarationSchema = z
  .strictObject({
    checkRef: opaqueRefSchema,
    attemptRef: opaqueRefSchema,
    outcome: z.enum(["passed", "failed"]),
    retryOf: opaqueRefSchema.optional(),
    verifies: opaqueRefSchema.optional(),
    source: z.enum(["agent-declaration", "attributed-correction"]),
  })
  .superRefine((value, context) => {
    if (value.retryOf === value.attemptRef) {
      context.addIssue({
        code: "custom",
        path: ["retryOf"],
        message: "An attempt cannot retry itself",
      });
    }
    if (value.verifies === value.attemptRef) {
      context.addIssue({
        code: "custom",
        path: ["verifies"],
        message: "An attempt cannot verify itself",
      });
    }
    if (value.retryOf !== undefined && value.verifies !== undefined) {
      context.addIssue({
        code: "custom",
        path: ["verifies"],
        message: "A record may declare a retry or a verification, not both",
      });
    }
  });

export type OutcomeDeclaration = z.infer<typeof outcomeDeclarationSchema>;

export type ObservedInvocation = z.infer<typeof invocationSchema>;

/** One attempt that carries a declared outcome or a referenced invocation. */
export type ProjectedOutcomeAttempt = {
  attemptRef: string;
  /** Opaque host-derived actor reference; never a human identity. */
  actorRef: string;
  checkRef: string | null;
  retryOf: string | null;
  verifies: string | null;
  source: OutcomeSource;
  invocation: InvocationResult;
  /** `unknown` unless a typed producer declared a check outcome. */
  outcome: CheckOutcome;
};

export type InvocationCounts = {
  ok: number;
  error: number;
  missing: number;
};

export type OutcomeCapture =
  "declared" | "invocation-only" | "empty" | "unavailable";

export type OutcomeEvidence = {
  revision: typeof OUTCOME_EVIDENCE_REVISION;
  /** Opaque binding to one host session tree. Links never cross trees. */
  treeRef: string;
  /**
   * `declared` means at least one valid typed producer record exists.
   * `invocation-only` means invocations were observed but no check outcome was
   * declared. `empty` means the store was readable but held no matching record,
   * not zero failures. `unavailable` means no measurement was possible.
   */
  capture: OutcomeCapture;
  /** Declared attempts plus invocation targets named by a declaration. */
  attempts: ProjectedOutcomeAttempt[];
  /** Every valid invocation, including ones not retained in `attempts`. */
  invocationCounts: InvocationCounts;
  /** Invalid, duplicate or over-limit records omitted from `attempts`. */
  omitted: number;
};

export type RetryLink = {
  treeRef: string;
  attemptRef: string;
  checkRef: string | null;
  retryOf: string;
  retryActorRef: string;
  targetActorRef: string | null;
  targetOutcome: CheckOutcome | null;
  /** Null when either check reference is unknown. */
  sameCheck: boolean | null;
};

/**
 * `check-mismatch` and `unresolved` are legacy wire values. `linkVerifications`
 * never emits them: non-matching, absent or ambiguous check references are not
 * linked at all. `independent` is structural (distinct trusted actor with a
 * matching check), not proof of an independent tool-observed verification.
 */
export type VerificationIndependence =
  "independent" | "same-actor" | "check-mismatch" | "unresolved";

export type VerificationLink = {
  treeRef: string;
  attemptRef: string;
  checkRef: string | null;
  verifies: string;
  verifierActorRef: string;
  targetActorRef: string | null;
  targetOutcome: CheckOutcome | null;
  independence: VerificationIndependence;
  outcome: "passed" | "failed";
};

export type OutcomeProjectionInput = {
  /** Opaque host-derived binding for the session tree. */
  treeRef: string;
  /** Opaque host-derived actor reference for this session/node. */
  actorRef: string;
  invocations?: readonly unknown[];
  declarations?: readonly unknown[];
  /** Maximum retained attempts; invalid values throw. */
  limit?: number;
};

export function isOpaqueOutcomeRef(value: unknown): value is string {
  return typeof value === "string" && OPAQUE_REF.test(value);
}

export function parseOutcomeDeclaration(
  raw: unknown,
): OutcomeDeclaration | null {
  const parsed = outcomeDeclarationSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function assertLimit(limit: number): void {
  if (!Number.isSafeInteger(limit) || limit < 0) {
    throw new RangeError("limit must be a nonnegative safe integer");
  }
}

/**
 * Projects validated invocations and declarations into a bounded record set.
 * Invalid or duplicate records are counted in `omitted`, never guessed.
 */
export function projectOutcomeEvidence(
  input: OutcomeProjectionInput,
): OutcomeEvidence {
  if (!isOpaqueOutcomeRef(input.treeRef)) {
    throw new RangeError("treeRef must be a bounded opaque identifier");
  }
  if (!isOpaqueOutcomeRef(input.actorRef)) {
    throw new RangeError("actorRef must be a bounded opaque identifier");
  }
  const limit = input.limit ?? MAX_OUTCOME_ATTEMPTS;
  assertLimit(limit);

  let omitted = 0;
  const invocations = new Map<string, ObservedInvocation>();
  for (const raw of input.invocations ?? []) {
    const parsed = invocationSchema.safeParse(raw);
    if (!parsed.success || invocations.has(parsed.data.attemptRef)) {
      omitted += 1;
      continue;
    }
    invocations.set(parsed.data.attemptRef, parsed.data);
  }

  const declarations = new Map<string, OutcomeDeclaration>();
  for (const raw of input.declarations ?? []) {
    const parsed = outcomeDeclarationSchema.safeParse(raw);
    if (!parsed.success || declarations.has(parsed.data.attemptRef)) {
      omitted += 1;
      continue;
    }
    declarations.set(parsed.data.attemptRef, parsed.data);
  }

  const invocationCounts: InvocationCounts = { ok: 0, error: 0, missing: 0 };
  for (const invocation of invocations.values()) {
    invocationCounts[invocation.result] += 1;
  }

  const declared = [...declarations.values()].sort((left, right) =>
    left.attemptRef.localeCompare(right.attemptRef),
  );
  const referenced = new Set<string>();
  for (const declaration of declared) {
    if (declaration.retryOf !== undefined) {
      referenced.add(declaration.retryOf);
    }
    if (declaration.verifies !== undefined) {
      referenced.add(declaration.verifies);
    }
  }

  const kept: ProjectedOutcomeAttempt[] = declared.map((declaration) => {
    const invocation = invocations.get(declaration.attemptRef);
    return {
      attemptRef: declaration.attemptRef,
      actorRef: input.actorRef,
      checkRef: declaration.checkRef,
      retryOf: declaration.retryOf ?? null,
      verifies: declaration.verifies ?? null,
      source: declaration.source,
      invocation: invocation?.result ?? "missing",
      outcome: declaration.outcome,
    };
  });

  for (const attemptRef of [...referenced].sort()) {
    if (declarations.has(attemptRef)) continue;
    const invocation = invocations.get(attemptRef);
    if (invocation === undefined) continue;
    kept.push({
      attemptRef,
      actorRef: input.actorRef,
      checkRef: null,
      retryOf: null,
      verifies: null,
      source: "observed-tool-result",
      invocation: invocation.result,
      outcome: "unknown",
    });
  }

  let attempts = kept;
  if (kept.length > limit) {
    attempts = kept.slice(0, limit);
    omitted += kept.length - limit;
  }

  const capture: OutcomeCapture =
    declared.length > 0
      ? "declared"
      : invocations.size > 0
        ? "invocation-only"
        : "empty";

  return {
    revision: OUTCOME_EVIDENCE_REVISION,
    treeRef: input.treeRef,
    capture,
    attempts,
    invocationCounts,
    omitted,
  };
}

/** One validated store record, already bound to a trusted actor by the store. */
export type TrustedOutcomeRecord = {
  actorRef: string;
  checkRef: string;
  attemptRef: string;
  outcome: "passed" | "failed";
  retryOf: string | null;
  verifies: string | null;
};

/**
 * Projects records from several bound actors into one tree-scoped evidence
 * set. Every record keeps its own trusted actor reference; only explicit
 * cross-attempt references can link them later.
 */
export function projectOutcomeRecords(input: {
  treeRef: string;
  records: readonly TrustedOutcomeRecord[];
}): OutcomeEvidence {
  if (!isOpaqueOutcomeRef(input.treeRef)) {
    throw new RangeError("treeRef must be a bounded opaque identifier");
  }
  const groups = new Map<string, OutcomeDeclaration[]>();
  let omitted = 0;
  for (const record of input.records) {
    if (!isOpaqueOutcomeRef(record.actorRef)) {
      omitted += 1;
      continue;
    }
    const declaration: OutcomeDeclaration = {
      checkRef: record.checkRef,
      attemptRef: record.attemptRef,
      outcome: record.outcome,
      source: "agent-declaration",
      ...(record.retryOf === null ? {} : { retryOf: record.retryOf }),
      ...(record.verifies === null ? {} : { verifies: record.verifies }),
    };
    const existing = groups.get(record.actorRef);
    if (existing === undefined) {
      groups.set(record.actorRef, [declaration]);
    } else {
      existing.push(declaration);
    }
  }

  const attempts: ProjectedOutcomeAttempt[] = [];
  for (const [actorRef, declarations] of groups) {
    const projected = projectOutcomeEvidence({
      treeRef: input.treeRef,
      actorRef,
      declarations,
    });
    attempts.push(...projected.attempts);
    omitted += projected.omitted;
  }
  attempts.sort((left, right) =>
    left.actorRef === right.actorRef
      ? left.attemptRef.localeCompare(right.attemptRef)
      : left.actorRef.localeCompare(right.actorRef),
  );

  return {
    revision: OUTCOME_EVIDENCE_REVISION,
    treeRef: input.treeRef,
    capture: attempts.length > 0 ? "declared" : "empty",
    attempts,
    invocationCounts: { ok: 0, error: 0, missing: 0 },
    omitted,
  };
}

type AttemptIndexEntry = {
  actorRefs: Set<string>;
  record: ProjectedOutcomeAttempt;
};

function attemptKey(treeRef: string, attemptRef: string): string {
  return `${treeRef}\u0000${attemptRef}`;
}

function indexAttempts(
  projections: readonly OutcomeEvidence[],
): Map<string, AttemptIndexEntry> {
  const index = new Map<string, AttemptIndexEntry>();
  for (const projection of projections) {
    for (const attempt of projection.attempts) {
      const key = attemptKey(projection.treeRef, attempt.attemptRef);
      const entry = index.get(key);
      if (entry === undefined) {
        index.set(key, {
          actorRefs: new Set([attempt.actorRef]),
          record: attempt,
        });
      } else {
        entry.actorRefs.add(attempt.actorRef);
      }
    }
  }
  return index;
}

function resolveTarget(
  index: Map<string, AttemptIndexEntry>,
  treeRef: string,
  attemptRef: string,
): AttemptIndexEntry | null {
  const entry = index.get(attemptKey(treeRef, attemptRef));
  if (entry === undefined || entry.actorRefs.size !== 1) return null;
  return entry;
}

function sameCheck(left: string | null, right: string | null): boolean | null {
  if (left === null || right === null) return null;
  return left === right;
}

/**
 * Resolves explicit retry edges across actor projections. A target that is
 * absent or claimed by more than one actor stays unresolved.
 */
export function linkRetries(
  projections: readonly OutcomeEvidence[],
): RetryLink[] {
  const index = indexAttempts(projections);
  const links = new Map<string, RetryLink>();
  for (const projection of projections) {
    for (const attempt of projection.attempts) {
      if (attempt.retryOf === null) continue;
      const key = attemptKey(
        projection.treeRef,
        `${attempt.attemptRef}\u0000${attempt.retryOf}`,
      );
      if (links.has(key)) continue;
      const target = resolveTarget(index, projection.treeRef, attempt.retryOf);
      links.set(key, {
        treeRef: projection.treeRef,
        attemptRef: attempt.attemptRef,
        checkRef: attempt.checkRef,
        retryOf: attempt.retryOf,
        retryActorRef: attempt.actorRef,
        targetActorRef: target?.record.actorRef ?? null,
        targetOutcome: target?.record.outcome ?? null,
        sameCheck:
          target === null
            ? null
            : sameCheck(attempt.checkRef, target.record.checkRef),
      });
    }
  }
  return [...links.values()].sort((left, right) =>
    left.attemptRef.localeCompare(right.attemptRef),
  );
}

/**
 * Resolves explicit verification edges only when the target attempt is found
 * and both records carry the same non-null check reference. Missing,
 * ambiguous or mismatched checks are not linked. A distinct actor alone is
 * never enough. The emitted link is a declared structural relationship, not
 * proof of an independent tool-observed verification.
 */
export function linkVerifications(
  projections: readonly OutcomeEvidence[],
): VerificationLink[] {
  const index = indexAttempts(projections);
  const links = new Map<string, VerificationLink>();
  for (const projection of projections) {
    for (const attempt of projection.attempts) {
      if (attempt.verifies === null) continue;
      if (attempt.outcome !== "passed" && attempt.outcome !== "failed") {
        continue;
      }
      const key = attemptKey(
        projection.treeRef,
        `${attempt.attemptRef}\u0000${attempt.verifies}`,
      );
      if (links.has(key)) continue;
      const target = resolveTarget(index, projection.treeRef, attempt.verifies);
      if (target === null) continue;
      if (sameCheck(attempt.checkRef, target.record.checkRef) !== true) {
        continue;
      }
      links.set(key, {
        treeRef: projection.treeRef,
        attemptRef: attempt.attemptRef,
        checkRef: attempt.checkRef,
        verifies: attempt.verifies,
        verifierActorRef: attempt.actorRef,
        targetActorRef: target.record.actorRef,
        targetOutcome: target.record.outcome,
        independence:
          target.record.actorRef === attempt.actorRef
            ? "same-actor"
            : "independent",
        outcome: attempt.outcome,
      });
    }
  }
  return [...links.values()].sort((left, right) =>
    left.attemptRef.localeCompare(right.attemptRef),
  );
}
