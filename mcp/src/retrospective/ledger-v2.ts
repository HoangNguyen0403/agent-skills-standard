import { z } from "zod";
import { timestampSchema } from "./contracts";
import { FORM_TEXTS, MAX_LISTED_QUESTION_FORMS } from "./question-forms";

export type TreeCoverage = {
  state: "complete" | "partial" | "not-measured";
  agentsCreated: number;
  agentsRead: number;
  unlinked: number;
  task: { created: number; read: number };
  hostAgents: {
    created: number;
    read: number;
    source: "agent-records" | "call-count";
    truncated: boolean;
  };
};

export type LedgerActivity = {
  userRows: {
    total: number;
    steering: number;
    permissionNotifications: number;
    byAttribution: Array<{ key: string; count: number }>;
    /** Absent on ledgers written before automatic-message separation. */
    human?: number;
    automatic?: number;
    humanSteering?: number;
    automaticSteering?: number;
  };
  userRowsPer100TurnsTenths: number | null;
  stopReasons: Array<{ reason: string; count: number }>;
};

export type LedgerFailureRuns = {
  minLength: number;
  runs: number;
  longest: { length: number; tool: string; agent: string } | null;
  tools: Array<{ tool: string; runs: number; longest: number }>;
  truncated: boolean;
};

export type LedgerTime = {
  wallSeconds: number | null;
  main: {
    idleGapMinSeconds: number;
    idleGaps: number;
    longestGapSeconds: number;
    idleSeconds: number;
  } | null;
  permissionLatency: {
    timed: number;
    medianSeconds: number;
    maxSeconds: number;
  } | null;
};

export type LedgerDecisionItem = {
  at: string;
  agent: string;
  basis: "rule" | "default-pending-review";
  impact: "high" | "medium" | "low";
  reversible: boolean;
  ruleRef: string | null;
  label: string;
};

export type LedgerDecisions = {
  total: number;
  byBasis: { rule: number; defaultPendingReview: number };
  byImpact: Record<
    "high" | "medium" | "low",
    { rule: number; defaultPendingReview: number }
  >;
  irreversible: number;
  rejected: number;
  unconfirmed: number;
  /** Optional: pre-field ledgers do not record eval-embedded decision payloads. */
  unmeasuredEvalDecisions?: number;
  ruleRefs: Array<{ ref: string; count: number }>;
  otherRuleRefs: number;
  items: LedgerDecisionItem[];
  itemsOmitted: number;
};

const count = z.number().int().nonnegative();

const storedTreeCoverageSchema = z.strictObject({
  state: z.enum(["complete", "partial", "not-measured"]),
  agentsCreated: count,
  agentsRead: count,
  unlinked: count,
  task: z.strictObject({ created: count, read: count }),
  hostAgents: z.strictObject({
    created: count,
    read: count,
    source: z.enum(["agent-records", "call-count"]),
    truncated: z.boolean(),
  }),
});

const storedActivitySchema = z
  .strictObject({
    userRows: z.strictObject({
      total: count,
      steering: count,
      permissionNotifications: count,
      byAttribution: z
        .array(z.strictObject({ key: z.string().min(1).max(32), count }))
        .max(256),
      // Optional so ledgers written before automatic-message separation stay valid.
      human: count.optional(),
      automatic: count.optional(),
      humanSteering: count.optional(),
      automaticSteering: count.optional(),
    }),
    userRowsPer100TurnsTenths: count.nullable(),
    stopReasons: z
      .array(z.strictObject({ reason: z.string().min(1).max(48), count }))
      .max(9),
  })
  .nullable();

const storedFailureRunsSchema = z
  .strictObject({
    minLength: count,
    runs: count,
    longest: z
      .strictObject({
        length: count,
        tool: z.string().min(1).max(48),
        agent: z.string().min(1),
      })
      .nullable(),
    tools: z
      .array(
        z.strictObject({
          tool: z.string().min(1).max(48),
          runs: count,
          longest: count,
        }),
      )
      .max(5),
    truncated: z.boolean(),
  })
  .nullable();

const storedTimeSchema = z
  .strictObject({
    wallSeconds: count.nullable(),
    main: z
      .strictObject({
        idleGapMinSeconds: count,
        idleGaps: count,
        longestGapSeconds: count,
        idleSeconds: count,
      })
      .nullable(),
    permissionLatency: z
      .strictObject({
        timed: count,
        medianSeconds: count,
        maxSeconds: count,
      })
      .nullable(),
  })
  .nullable();

const safeRuleRef = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,95}$/;
const storedDecisionItemSchema = z.strictObject({
  at: z.string().min(1),
  agent: z.string().min(1),
  basis: z.enum(["rule", "default-pending-review"]),
  impact: z.enum(["high", "medium", "low"]),
  reversible: z.boolean(),
  ruleRef: z.string().regex(safeRuleRef).nullable(),
  label: z.string().min(1).max(120),
});

const storedDecisionsSchema = z
  .strictObject({
    total: count,
    byBasis: z.strictObject({ rule: count, defaultPendingReview: count }),
    byImpact: z.strictObject({
      high: z.strictObject({ rule: count, defaultPendingReview: count }),
      medium: z.strictObject({ rule: count, defaultPendingReview: count }),
      low: z.strictObject({ rule: count, defaultPendingReview: count }),
    }),
    irreversible: count,
    rejected: count,
    unconfirmed: count,
    unmeasuredEvalDecisions: count.optional(),
    ruleRefs: z
      .array(z.strictObject({ ref: z.string().regex(safeRuleRef), count }))
      .max(20),
    otherRuleRefs: count,
    items: z.array(storedDecisionItemSchema).max(200),
    itemsOmitted: count,
  })
  .nullable();

const VERSION_VALUE = /^[vV]?[0-9][0-9A-Za-z.+_-]{0,63}$/;
const SKILL_METADATA_ID =
  /^[A-Za-z0-9][A-Za-z0-9._-]{0,47}\/[A-Za-z0-9][A-Za-z0-9._-]{0,47}$/;
const WORKFLOW_METADATA_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const TOOL_METADATA_ID = /^[A-Za-z0-9._:-]{1,48}$/;
const BOUNDED_REF = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,127}$/;

const storedVersionedMetadataSchema = (id: RegExp) =>
  z.strictObject({
    id: z.string().regex(id),
    version: z.string().regex(VERSION_VALUE).nullable(),
  });

const storedOutcomeEvidenceSchema = z
  .strictObject({
    state: z.enum([
      "not-measured",
      "measured-empty",
      "invocation-only",
      "declared",
    ]),
    capture: z
      .enum(["declared", "invocation-only", "empty", "unavailable"])
      .nullable(),
    attempts: count,
    omitted: count,
    complete: z.boolean(),
    declared: z.strictObject({
      passed: count,
      failed: count,
      unknown: count,
    }),
    sources: z.strictObject({
      observed: count,
      agentDeclaration: count,
      attributedCorrection: count,
      unknown: count,
    }),
    invocations: z.strictObject({
      ok: count,
      error: count,
      missing: count,
    }),
    retries: z.strictObject({
      total: count,
      sameCheck: count,
      differentCheck: count,
      unresolvedCheck: count,
    }),
    verifications: z.strictObject({
      total: count,
      separateActor: count,
      sameActor: count,
      checkMismatch: count,
      unresolved: count,
      declaredPassed: count,
      declaredFailed: count,
    }),
  })
  .optional();

const storedVersionsSchema = z
  .strictObject({
    state: z.enum(["measured", "not-measured"]),
    collectionMode: z.enum(["native-files", "tracker-only"]),
    server: z.string().regex(VERSION_VALUE).nullable(),
    workflows: z
      .array(storedVersionedMetadataSchema(WORKFLOW_METADATA_ID))
      .max(64),
    skills: z.array(storedVersionedMetadataSchema(SKILL_METADATA_ID)).max(64),
    tools: z.array(storedVersionedMetadataSchema(TOOL_METADATA_ID)).max(64),
    omitted: count,
  })
  .optional();

const storedEvidenceCoverageSchema = z
  .strictObject({
    root: z.enum(["unverified-root", "not-applicable"]),
    confidence: z.enum(["complete", "partial", "not-measured"]),
    provenance: z.enum([
      "observed-native",
      "declared",
      "inferred",
      "not-measured",
    ]),
    known: z.boolean(),
    state: z.enum(["complete", "partial", "not-measured"]),
    descendants: z.strictObject({
      created: count,
      read: count,
      gapped: count,
      unlinked: count,
      restricted: count,
      unavailable: count,
      missing: count,
      remote: count,
    }),
    hostAgents: z.strictObject({
      created: count,
      read: count,
      gapped: count,
      source: z.enum(["agent-records", "call-count"]),
      truncated: z.boolean(),
    }),
    collection: z
      .strictObject({
        enumeration: z.enum(["complete", "partial", "not-measured"]),
        selection: z.enum(["host-provided", "explicit-local"]),
        source: z.enum(["agent-records", "header-links", "call-count", "none"]),
        expected: count,
        readable: count,
        missing: count,
        restricted: count,
        unavailable: count,
        ambiguous: count,
        truncatedBranches: count,
      })
      .optional(),
    partialReasons: z
      .array(
        z.enum([
          "size-ceiling",
          "time-ceiling",
          "unreadable-lines",
          "unknown-time-exclusions",
          "inventory-gap",
          "host-inventory-truncated",
          "coverage-partial",
          "agent-records-not-read",
        ]),
      )
      .max(8),
    captureFailures: z.strictObject({
      restrictedActors: count,
      unavailableActors: count,
      missingActors: count,
      remoteActors: count,
      unlinkedActors: count,
      truncatedHostInventory: z.boolean(),
      skippedLines: count,
    }),
  })
  .optional();

const IMPROVEMENT_RULES = [
  "guardrail-answers",
  "cost-concentration",
  "unguarded-edits",
  "lookup-misses",
  "human-intervention",
  "repeated-permission-requests",
  "agent-error-concentration",
  "coverage-gap",
  "permission-timing-unmeasured",
  "tracker-not-measured",
  "failure-run",
  "decision-review-backlog",
] as const;

const storedCandidateSchema = z.strictObject({
  id: z.string().regex(/^[0-9a-f]{16}$/),
  rule: z.enum(IMPROVEMENT_RULES),
  level: z.enum(["act", "watch"]),
  situation: z.strictObject({
    rule: z.enum(IMPROVEMENT_RULES),
    values: z.record(
      z.string().regex(/^[A-Za-z0-9._:-]{1,48}$/),
      z.number().int(),
    ),
    evidence: z.array(z.string().regex(BOUNDED_REF)).max(64),
    claimIds: z.array(z.string().regex(BOUNDED_REF)).max(16),
  }),
  provenance: z.enum(["measured", "partial", "not-measured"]),
  scope: z.strictObject({
    evidenceMode: z.enum(["native-files", "tracker-only"]),
    coverage: z.enum(["complete", "partial"]),
    treeState: z.enum(["complete", "partial", "not-measured"]),
    comparable: z.boolean(),
    key: z.string().regex(/^[A-Za-z0-9._:|-]{1,128}$/),
  }),
  prevention: z.enum([
    "permission-policy-review",
    "orchestration-routing-review",
    "guard-required-before-edit",
    "skill-trigger-review",
    "clarification-contract-review",
    "permission-allowlist-review",
    "agent-route-isolation",
    "session-linkage-repair",
    "permission-timestamp-capture",
    "tracker-session-binding",
    "tool-setup-review",
    "decision-review-queue",
  ]),
  heldOutCheck: z.enum([
    "repeated-permission-request",
    "delegated-cost-share",
    "unguarded-edit-reproduction",
    "lookup-keyword-miss",
    "human-intervention-reduction",
    "repeated-request-prevention",
    "agent-error-reproduction",
    "unread-child-coverage",
    "permission-latency-measured",
    "tracker-window-match",
    "failure-run-recovery",
    "pending-decision-resolution",
  ]),
  observations: z.number().int().positive(),
  status: z.literal("proposed"),
  adoption: z.literal("not-authorized"),
});

const storedSignalReasonSchema = z.enum([
  "needs-consent",
  "started-before-30-november",
  "unknown-notice",
  "host-not-supported",
  "no-records",
]);
const storedPromptCountsSchema = z.discriminatedUnion("state", [
  z.strictObject({
    state: z.literal("measured"),
    typedPrompts: count,
    goAheadPrompts: count,
    corrections: count,
  }),
  z.strictObject({
    state: z.literal("not-measured"),
    reason: storedSignalReasonSchema,
    typedPrompts: z.null(),
    goAheadPrompts: z.null(),
    corrections: z.null(),
  }),
]);
const storedFinishChecksSchema = z.discriminatedUnion("state", [
  z.strictObject({
    state: z.literal("measured"),
    passed: count,
    reminded: count,
    notVerified: count,
    last: z.enum(["passed", "reminded", "not_verified"]),
  }),
  z.strictObject({
    state: z.literal("not-measured"),
    reason: storedSignalReasonSchema,
    passed: z.null(),
    reminded: z.null(),
    notVerified: z.null(),
    last: z.null(),
  }),
]);
const storedSignalsSchema = z
  .strictObject({
    prompts: storedPromptCountsSchema,
    finishChecks: storedFinishChecksSchema,
  })
  .optional();

const storedCandidatesSchema = z
  .array(storedCandidateSchema)
  .max(32)
  .optional();

const storedFormQuestionSchema = z.strictObject({
  key: z.string().max(40),
  question: z.string().max(2_001),
  options: z
    .array(
      z.strictObject({
        label: z.string().max(301),
        preselected: z.boolean().nullable(),
        recommended: z.boolean(),
        chosen: z.boolean(),
      }),
    )
    .max(12),
  typed: z.string().max(2_001).nullable(),
  shortened: z.boolean(),
});

const storedQuestionFormItemSchema = z
  .strictObject({
    at: timestampSchema.nullable(),
    node: count,
    status: z.enum(["answered", "cancelled", "unreadable"]),
    openSeconds: count.nullable(),
    // The host's timer state is stored only on a form that was answered.
    sentByTimer: z.boolean().optional(),
    text: z.enum(FORM_TEXTS).optional(),
    questions: z.array(storedFormQuestionSchema).max(20).optional(),
  })
  .superRefine((item, context) => {
    if (item.sentByTimer !== undefined && item.status !== "answered") {
      context.addIssue({
        code: "custom",
        message: "sentByTimer is stored only on an answered form",
        path: ["sentByTimer"],
      });
    }
    if ((item.text === "included") !== (item.questions !== undefined)) {
      context.addIssue({
        code: "custom",
        message: "Questions are present exactly when text is included",
        path: ["questions"],
      });
    }
  });

/** The stored part that holds question forms; readers check it on its own. */
export const storedQuestionFormsSchema = z
  .strictObject({
    state: z.enum(["measured", "not-measured"]),
    sessionsNotMeasured: count,
    counts: z.strictObject({
      total: count,
      answered: count,
      cancelled: count,
      unreadable: count,
    }),
    items: z.array(storedQuestionFormItemSchema).max(MAX_LISTED_QUESTION_FORMS),
    itemsOmitted: count,
    // Only the consent gap is stored: any other reason was never written.
    reason: z.literal("needs-consent").optional(),
    project: z
      .strictObject({
        id: z.string().regex(/^[0-9a-f]{64}$/),
        name: z.string().max(200),
      })
      .nullable()
      .optional(),
    // `prepare --finished` asks nobody; the mark stays when the list is dropped.
    nobodyAsked: z.literal(true).optional(),
  })
  .optional();

const storedProviderFailuresSchema = z
  .array(
    z.strictObject({
      provider: z.string().min(1),
      turns: count,
      errorStops: count,
      abortedStops: count,
    }),
  )
  .max(20)
  .optional();

/** Strict version-2 fields shared by every stored-ledger reader. */
const storedOutcomeStoreHealthSchema = z.strictObject({
  corruptLines: z.number().int().nonnegative(),
});
export const storedLedgerV2FieldsSchema = z.strictObject({
  treeCoverage: storedTreeCoverageSchema,
  activity: storedActivitySchema,
  failureRuns: storedFailureRunsSchema,
  time: storedTimeSchema,
  decisions: storedDecisionsSchema,
  // Additive and optional: version-2 ledgers written before these fields stay readable.
  evidenceCoverage: storedEvidenceCoverageSchema,
  // Additive and optional: older version-2 ledgers stored no form counts.
  questionForms: storedQuestionFormsSchema,
  versions: storedVersionsSchema,
  outcomeEvidence: storedOutcomeEvidenceSchema,
  signals: storedSignalsSchema,
  outcomeStoreHealth: storedOutcomeStoreHealthSchema.nullable().optional(),
  candidates: storedCandidatesSchema,
  providerFailures: storedProviderFailuresSchema,
  providerFailuresTruncated: z.boolean().optional(),
  providerFailuresUnattributedTurns: count.optional(),
});
