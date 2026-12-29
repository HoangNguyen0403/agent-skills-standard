import { constants } from "node:fs";
import fsp from "node:fs/promises";
import crypto from "node:crypto";
import path from "node:path";
import { z } from "zod";
import pkg from "../../package.json";
import {
  aggregateSession,
  captureSnapshot,
  rollUp,
  type AggregateLimits,
  type AggregatedSession,
  type SourceLocation,
  type SourceSnapshot,
} from "./aggregate";
import {
  consentCovers,
  isSameGrant,
  readConsent,
  withConsentLock,
  type ConsentRecord,
} from "./consent";
import { notMeasuredPromptSignals } from "./prompt-signals";
import type { AgentRecordAccess } from "./agent-records";
import type {
  ActorState,
  ArtifactReceipt,
  CoverageActor,
  CoverageInventory,
  NodeKey,
} from "./contracts";
import { EVIDENCE_SEMANTICS_REVISION } from "./contracts";
import {
  discoverSession,
  hostSessionSelection,
  type DiscoveryLimits,
  type SessionSelection,
} from "./discovery";
import {
  openValidatedManifestSource,
  readManifestFile,
  resolveManifestNodes,
  type ResolvedManifestNode,
} from "./manifest-ingress";
import {
  buildLedger,
  sanitizeLabel,
  verifyLedger,
  type Ledger,
  type LedgerCounts,
  type LedgerInput,
} from "./ledger";
import { readGitOutcome } from "./outcome";
import { loadOutcomeEvidence, outcomeTreeRef } from "./outcome-store";
import { loadPreviousReports, type SessionRates } from "./trend";
import { prepareV2 } from "./prepare";
import { RetrospectiveError } from "./errors";
import {
  decideQuestionText,
  rulesForChosenSessions,
  type ConfirmedSessions,
  type SessionTextRule,
} from "./question-text-rule";
import type { RawQuestionForm } from "./question-text";
import {
  addQuestionText,
  emptyQuestionForms,
  uncountedQuestionForms,
} from "./question-forms";
import type { SessionOrigin } from "./session-origin";
import type { ReadSource } from "./read-source";
import { findPublishedPreparation, resolveArtifact, StoreError } from "./store";
import { renderSummary } from "./views/summary";
import { renderReportHtml } from "./views/report-html";
import type { SessionTracker } from "../services/SessionTracker";
import type { FolderIdentity } from "./project-identity";
import type { TextChoice } from "./consent";
import { storedLedgerV2FieldsSchema, type TreeCoverage } from "./ledger-v2";

export type RunDeps = {
  tracker: SessionTracker;
  workspace: string;
  consentPath?: string;
  /**
   * Explicit local preparation ingress. When set, the run reads exactly the
   * declared manifest nodes (bounded by consent) instead of discovering a
   * session from the tracker's observations.
   */
  manifestPath?: string;
  clock?: () => Date;
  limits?: Partial<AggregateLimits>;
  discoveryLimits?: Partial<DiscoveryLimits>;
  afterSnapshot?: () => Promise<void>;
  /**
   * TEST SEAM ONLY: awaited immediately before the final consent re-check and
   * publication, on both the native and the tracker-only paths.
   */
  beforePublish?: () => Promise<void>;
  platform?: NodeJS.Platform;
  /** TEST SEAM ONLY: applied immediately after buildLedger and before verifyLedger */
  tamperLedger?: (ledger: Ledger) => Ledger;
  /** TEST SEAM ONLY: lowers the stored-ledger byte limit. */
  maxLedgerBytes?: number;
  /** Optional title from tool / agent */
  title?: string;
  /** When true (e.g. automatic trigger), require positively bound native main; refuse tracker-only */
  requireNativeMain?: boolean;
  /** Explicit human selection from the local CLI; never supplied by a model. */
  sessionPath?: string;
  /** What a person confirmed at a terminal. Only the local command sets it; no tool passes it on. */
  confirmed?: ConfirmedSessions;
  /** Host environment used only to select a root; reads stay consent-bound. */
  hostEnv?: NodeJS.ProcessEnv;
  /** Identity of the process working folder captured at stdio startup; absent means no session text is allowed. */
  startFolder?: FolderIdentity | null;
  /** TEST SEAM ONLY: awaited inside the consent-locked publication section. */
  insideSection?: () => Promise<void>;
  /**
   * A run nobody asked for: when a current record of this session already has
   * the same evidence, it stays as it is, whatever its text rule.
   */
  onlyNewEvidence?: boolean;
};

export type RunResult =
  | {
      resultVersion: 1;
      state: "prepared" | "already-prepared";
      evidenceMode: "native-files" | "tracker-only";
      artifactId: string;
      coverage: "complete" | "partial";
      fullyRead: number;
      sessions: number;
      /** Known roster size including gaps; null when not measured/re-read. */
      knownSessions: number | null;
      /** Known but not fully read members; null when unknown. */
      gappedSessions: number | null;
      missingSources: number | null;
      inaccessibleSources: number | null;
      incompleteReads: number | null;
      unresolvedLaunches: number | null;
      counts: {
        agentsCreated: number;
        sessionsLinked: number;
        failedToolCalls: number;
        errorStops: number;
        claims: number;
        hypotheses: number;
      };
      viewPaths: { summary: string; ledger: string; reportHtml: string };
    }
  | {
      resultVersion: 1;
      state:
        | "disabled"
        | "not-substantive"
        | "ambiguous-session"
        | "child-session"
        | "unavailable-session"
        | "no-native-evidence"
        | "failed";
      code?: string;
      agentRecords?: Exclude<AgentRecordAccess, "read">;
    };

type PublishedRunResult = Extract<
  RunResult,
  { state: "prepared" | "already-prepared" }
>;

/**
 * Build, tamper-check, verify and serialize one ledger for storage.
 *
 * A ledger over the stored-size limit is rebuilt without question text, then
 * without listed forms. Counts and the project identity stay true. If neither
 * fits, nothing is stored.
 */
export function buildStorableLedger(
  input: LedgerInput,
  options: {
    tamperLedger?: (ledger: Ledger) => Ledger;
    maxBytes?: number;
  } = {},
): { ledger: Ledger; text: string } {
  const maxBytes = options.maxBytes ?? MAX_STORED_LEDGER_BYTES;
  const full = buildVerifiedLedger(input, options, maxBytes);
  if (full !== null) return full;

  const hasText =
    input.tree?.questionForms?.items.some((item) => item.text === "included") ??
    false;
  if (hasText) {
    const withoutText = buildVerifiedLedger(
      { ...input, questionFormDetail: "without-text" },
      options,
      maxBytes,
    );
    if (withoutText !== null) return withoutText;
  }

  const countsOnly = buildVerifiedLedger(
    { ...input, questionFormDetail: "counts" },
    options,
    maxBytes,
  );
  if (countsOnly !== null) return countsOnly;

  throw new RetrospectiveError(
    "LEDGER_TOO_LARGE",
    "The record would be larger than AGS can read back",
  );
}

/** The ledger and its stored text, or null when it exceeds `maxBytes`. */
function buildVerifiedLedger(
  input: LedgerInput,
  options: { tamperLedger?: (ledger: Ledger) => Ledger },
  maxBytes: number,
): { ledger: Ledger; text: string } | null {
  let ledger = buildLedger(input);
  if (options.tamperLedger) ledger = options.tamperLedger(ledger);
  const verifyResult = verifyLedger(ledger, input);
  if (!verifyResult.ok) {
    throw new RetrospectiveError(
      "LEDGER_INVALID",
      "Ledger verification failed",
    );
  }
  const text = `${JSON.stringify(ledger)}\n`;
  if (Buffer.byteLength(text, "utf8") > maxBytes) return null;
  try {
    summarizeLedgerText(text);
  } catch {
    throw new RetrospectiveError(
      "LEDGER_INVALID",
      "Ledger verification failed",
    );
  }
  return { ledger, text };
}

const DEFAULT_AGGREGATE_LIMITS: Readonly<AggregateLimits> = Object.freeze({
  maxBytes: 512 * 1024 * 1024,
  maxMillis: 60_000,
});

/** Never aggregate more than this many child session files; the rest stay unlinked. */
const MAX_AGGREGATED_CHILD_FILES = 256;
/** Snapshot captures in flight at once. */
const SNAPSHOT_CONCURRENCY = 4;
/** Upper bound for a stored ledger we are willing to parse back. */
const MAX_STORED_LEDGER_BYTES = 1024 * 1024;
const MAX_QUESTION_ROW_BYTES = 4 * 1024 * 1024;

const STORED_LEDGER_READ_FLAGS =
  constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

/** Upper-case snake case codes that are safe to surface as a failure reason. */
const SAFE_ERROR_CODE_REGEX = /^[A-Z][A-Z0-9_]{2,63}$/;

const storedClaimSchema = z.strictObject({
  id: z.string().min(1),
  type: z.enum(["observation", "hypothesis", "recommendation"]),
  template: z.enum([
    "correction-concentration",
    "approval-friction",
    "error-stop-exposure",
    "delegation-accounting",
    "coordination-wait",
    "skill-usage",
    "skill-trigger-timing",
    "host-skill-reads",
    "tool-errors",
    "coverage",
    "permission-answers",
    "cost-drivers",
    "routing-order",
    "ags-lookups",
    "session-outcome",
    "permission-requests",
  ]),
  values: z.record(z.string(), z.union([z.number(), z.string()])),
  scope: z.strictObject({
    nodes: z.array(
      z.strictObject({
        hostId: z.string().min(1),
        sessionId: z.string().min(1),
      }),
    ),
    from: z.string().min(1),
    to: z.string().min(1),
  }),
  denominator: z
    .strictObject({ count: z.number(), unit: z.string().min(1) })
    .optional(),
  coverage: z.enum(["complete", "partial"]),
  supporting: z.array(z.string()),
  contradicting: z.array(z.string()),
  basedOn: z.array(z.string()),
});

const storedSkillUsageSchema = z.strictObject({
  since: z.string().min(1),
  events: z.number().int().nonnegative(),
  loadCalls: z.number().int().nonnegative(),
  noMatchCalls: z.number().int().nonnegative(),
  bodyReturns: z.number().int().nonnegative(),
  dedupedReturns: z.number().int().nonnegative(),
  estimatedTokens: z.number().int().nonnegative(),
  selectedNotLoaded: z.number().int().nonnegative(),
  workflows: z.number().int().nonnegative(),
  guides: z.number().int().nonnegative(),
  skillsTotal: z.number().int().nonnegative(),
  skills: z.array(
    z.strictObject({
      id: z.string().min(1),
      returns: z.number().int().nonnegative(),
      firstAt: z.string().min(1),
      via: z.array(z.string().min(1)),
    }),
  ),
});

const storedHostSkillsSchema = z.strictObject({
  total: z.number().int().nonnegative(),
  unique: z.number().int().nonnegative(),
  top: z.array(
    z.strictObject({
      id: z.string().min(1),
      reads: z.number().int().nonnegative(),
    }),
  ),
});

const storedCellSchema = z.strictObject({
  key: z.string().min(1),
  turns: z.number().int().nonnegative(),
  errorStops: z.number().int().nonnegative(),
  costCents: z.number().int().nonnegative(),
});

const storedModelSchema = z.strictObject({
  model: z.string().min(1),
  turns: z.number().int().nonnegative(),
  costCents: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  cacheReadTokens: z.number().int().nonnegative(),
  errorStops: z.number().int().nonnegative(),
});

const storedDaySchema = z.strictObject({
  day: z.string().min(1),
  turns: z.number().int().nonnegative(),
  costCents: z.number().int().nonnegative(),
  errorStops: z.number().int().nonnegative(),
});

const storedToolRowSchema = z.strictObject({
  tool: z.string().min(1),
  calls: z.number().int().nonnegative(),
  errors: z.number().int().nonnegative(),
});

const storedOutcomeSchema = z.discriminatedUnion("source", [
  z.strictObject({
    source: z.literal("git"),
    branch: z.string().min(1).nullable(),
    commits: z.number().int().nonnegative(),
    revertCommits: z.number().int().nonnegative(),
    mergeCommits: z.number().int().nonnegative(),
    filesChanged: z.number().int().nonnegative(),
    insertions: z.number().int().nonnegative(),
    deletions: z.number().int().nonnegative(),
    windowFrom: z.string().min(1),
    windowTo: z.string().min(1),
  }),
  z.strictObject({
    source: z.literal("unavailable"),
    reason: z.enum([
      "folder-missing",
      "not-a-repo",
      "git-error",
      "not-measured",
    ]),
  }),
]);

const storedPermissionRowSchema = z.strictObject({
  name: z.string().min(1),
  asked: z.number().int().nonnegative(),
  allow: z.number().int().nonnegative(),
  deny: z.number().int().nonnegative(),
  other: z.number().int().nonnegative(),
  unanswered: z.number().int().nonnegative(),
});

const storedPermissionCommandSchema = z.union([
  z.strictObject({
    text: z.string(),
    tool: z.string().min(1),
    kind: z.string().min(1),
    asked: z.number().int().nonnegative(),
    allow: z.number().int().nonnegative(),
    deny: z.number().int().nonnegative(),
    other: z.number().int().nonnegative(),
    unmatchedObservations: z.number().int().nonnegative(),
  }),
  z.strictObject({
    text: z.string(),
    tool: z.string().min(1),
    kind: z.string().min(1),
    asked: z.number().int().nonnegative(),
    allow: z.number().int().nonnegative(),
    deny: z.number().int().nonnegative(),
    other: z.number().int().nonnegative(),
    unanswered: z.number().int().nonnegative(),
  }),
]);

const storedPermissionRequestsSchema = z
  .strictObject({
    asked: z.number().int().nonnegative(),
    answered: z.number().int().nonnegative(),
    unanswered: z.number().int().nonnegative(),
    answeredWithoutRequest: z.number().int().nonnegative(),
    agentsAsked: z.number().int().nonnegative(),
    tools: z.array(storedPermissionRowSchema).max(10),
    programs: z.array(storedPermissionRowSchema).max(15),
    distinctPrograms: z.number().int().nonnegative(),
    commands: z.array(storedPermissionCommandSchema).max(50),
    distinctCommands: z.number().int().nonnegative(),
    commandsOmitted: z.number().int().nonnegative(),
    commandCountsBasis: z.literal("raw-observations-may-duplicate").optional(),
    requestCountsBasis: z
      .enum(["deduplicated-events", "raw-observations-may-duplicate"])
      .optional(),
    overlapUnresolved: z.boolean().optional(),
    sources: z
      .strictObject({
        notifications: z.number().int().nonnegative(),
        toolApprovals: z.number().int().nonnegative(),
        joined: z.number().int().nonnegative(),
      })
      .optional(),
    approvers: z
      .strictObject({
        local: z.number().int().nonnegative(),
        extension: z.number().int().nonnegative(),
        unknown: z.number().int().nonnegative(),
      })
      .optional(),
  })
  .nullable();
const storedPermissionFrictionSchema = z
  .strictObject({
    requests: z.number().int().nonnegative(),
    answered: z.number().int().nonnegative(),
    unanswered: z.number().int().nonnegative(),
    repeatedRequests: z.number().int().nonnegative(),
    humanAnswers: z.number().int().nonnegative().nullable(),
    orchestratorAnswers: z.number().int().nonnegative().nullable(),
    waitMs: z.number().int().nonnegative().nullable(),
    waitMeasuredRequests: z.number().int().nonnegative(),
    coverage: z.enum(["complete", "partial"]),
    overlapUnresolved: z.boolean().optional(),
    limitations: z.array(z.string().min(1)),
    byAgent: z.array(
      z.strictObject({
        label: z.string().min(1),
        requests: z.number().int().nonnegative(),
        answered: z.number().int().nonnegative(),
        unanswered: z.number().int().nonnegative(),
        repeatedRequests: z.number().int().nonnegative(),
      }),
    ),
    byTool: z.array(
      z.strictObject({
        tool: z.string().min(1),
        requests: z.number().int().nonnegative(),
        repeatedRequests: z.number().int().nonnegative(),
      }),
    ),
  })
  .nullable();

const storedActorSchema = z.strictObject({
  label: z.string().min(1).max(24),
  parentLabel: z.string().min(1).max(24).nullable(),
  disposition: z.enum([
    "local-allowed",
    "restricted",
    "unavailable",
    "remote-not-authorized",
  ]),
  state: z.enum([
    "read",
    "missing",
    "restricted",
    "unavailable",
    "remote-not-authorized",
    "unlinked",
  ]),
  token: z.string().regex(/^(?:[0-9a-f]{8}|unknown)$/),
  turns: z.number().int().nonnegative().nullable(),
});

const storedInventorySchema = z
  .strictObject({
    provenance: z.enum([
      "declared-user",
      "declared-host",
      "observed-native",
      "none",
    ]),
    known: z.boolean(),
    expected: z.number().int().nonnegative(),
    linked: z.number().int().nonnegative(),
    read: z.number().int().nonnegative(),
    missing: z.number().int().nonnegative(),
    restricted: z.number().int().nonnegative(),
    unavailable: z.number().int().nonnegative(),
    remote: z.number().int().nonnegative(),
    unlinked: z.number().int().nonnegative(),
    actors: z.array(storedActorSchema).max(128),
  })
  .nullable();

const storedAgentSchema = z.strictObject({
  label: z.string().min(1),
  kind: z.enum(["read-only", "commands-only", "editing"]),
  editsMeasured: z.boolean().optional(),
  turns: z.number().int().nonnegative(),
  costCents: z.number().int().nonnegative(),
  compactions: z.number().int().nonnegative(),
  contextReductions: z.number().int().nonnegative().optional(),
  cacheReadPerTurn: z.number().int().nonnegative(),
  errorStops: z.number().int().nonnegative(),
  toolCalls: z.number().int().nonnegative(),
  toolErrors: z.number().int().nonnegative(),
  editCalls: z.number().int().nonnegative(),
  bashCalls: z.number().int().nonnegative(),
  readCalls: z.number().int().nonnegative(),
  agsLookups: z.number().int().nonnegative(),
  permissionAnswers: z.number().int().nonnegative(),
  model: z.string().min(1),
});

const storedOtherAgentsSchema = z
  .strictObject({
    count: z.number().int().nonnegative(),
    turns: z.number().int().nonnegative(),
    costCents: z.number().int().nonnegative(),
  })
  .nullable();

const storedImprovementSchema = z.strictObject({
  rule: z.enum([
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
  ]),
  level: z.enum(["act", "watch"]),
  destination: z.enum([
    "permission-setup",
    "orchestration-config",
    "agent-routing",
    "provider-route-monitoring",
    "session-linkage",
    "tracker-binding",
  ]),
  audience: z.enum(["manager", "maintainer"]),
  claimIds: z.array(z.string()),
  evidence: z.array(z.string()),
  values: z.record(z.string(), z.number().int()),
});

const storedFolderSchema = z
  .strictObject({
    name: z.string().min(1),
    parent: z.string().min(1).nullable(),
  })
  .nullable();

const storedLookupToolSchema = z.strictObject({
  tool: z.enum([
    "load_skills_for_files",
    "load_skills_for_keywords",
    "get_skill",
    "get_workflow",
    "get_category_guide",
  ]),
  calls: z.number().int().nonnegative(),
  noMatchCalls: z.number().int().nonnegative(),
  errorCalls: z.number().int().nonnegative(),
  bodiesReturned: z.number().int().nonnegative(),
  reusedBodies: z.number().int().nonnegative(),
  mainCalls: z.number().int().nonnegative(),
  workerCalls: z.number().int().nonnegative(),
  /** Added after earlier generations; older ledgers omit it. */
  unrecordedCalls: z.number().int().nonnegative().optional(),
});

const storedLookupSkillSchema = z.strictObject({
  id: z.string().min(1),
  returns: z.number().int().nonnegative(),
  mainReturns: z.number().int().nonnegative(),
  workerReturns: z.number().int().nonnegative(),
});

const storedLookupsSchema = z
  .strictObject({
    tools: z.array(storedLookupToolSchema).length(5),
    skills: z.array(storedLookupSkillSchema).max(30),
    distinctSkills: z.number().int().nonnegative(),
    otherSkillReturns: z.number().int().nonnegative(),
    unvalidatedReturns: z.number().int().nonnegative(),
    capped: z.boolean(),
  })
  .nullable();

const storedLedgerV1Schema = z.strictObject({
  schemaVersion: z.literal(1),
  cutoff: z.string().min(1),
  session: z.string().min(1).nullable(),
  evidenceMode: z.enum(["native-files", "tracker-only"]),
  rootVerification: z.enum(["unverified-root", "not-applicable"]),
  coverage: z.enum(["complete", "partial"]),
  counts: z.strictObject({
    agentsCreated: z.number().int().nonnegative(),
    sessionsLinked: z.number().int().nonnegative(),
    failedToolCalls: z.number().int().nonnegative(),
    errorStops: z.number().int().nonnegative(),
    claims: z.number().int().nonnegative(),
    hypotheses: z.number().int().nonnegative(),
  }),
  label: z.string().min(1).max(120).nullable(),
  folder: storedFolderSchema,
  lookups: storedLookupsSchema,
  skillUsage: storedSkillUsageSchema.nullable(),
  hostSkills: storedHostSkillsSchema.nullable(),
  cells: z.array(storedCellSchema),
  models: z.array(storedModelSchema),
  days: z.array(storedDaySchema),
  toolRows: z.array(storedToolRowSchema),
  outcome: storedOutcomeSchema,
  permissionRequests: storedPermissionRequestsSchema,
  /** Added after schemaVersion 1 shipped; absent in historical generations. */
  permissionFriction: storedPermissionFrictionSchema.optional(),
  inventory: storedInventorySchema.optional(),
  agents: z.array(storedAgentSchema),
  otherAgents: storedOtherAgentsSchema,
  improvements: z.array(storedImprovementSchema),
  claims: z.array(storedClaimSchema).min(1),
  evidence: z.record(
    z.string(),
    z.strictObject({
      kind: z.literal("aggregate"),
      value: z.union([z.number(), z.string()]),
    }),
  ),
});

const storedLedgerV2Schema = storedLedgerV1Schema
  .omit({
    schemaVersion: true,
    agents: true,
    claims: true,
    improvements: true,
  })
  .extend({
    schemaVersion: z.literal(2),
    agents: z.array(
      storedAgentSchema.extend({
        activeSeconds: z.number().nonnegative().nullable(),
      }),
    ),
    claims: z
      .array(
        storedClaimSchema.extend({
          template: z.enum([
            ...storedClaimSchema.shape.template.options,
            "turn-activity",
            "failure-runs",
            "decisions",
          ]),
        }),
      )
      .min(1),
    improvements: z.array(
      storedImprovementSchema.extend({
        rule: z.enum([
          ...storedImprovementSchema.shape.rule.options,
          "failure-run",
          "decision-review-backlog",
        ]),
        destination: z.enum([
          "permission-setup",
          "orchestration-config",
          "agent-routing",
          "provider-route-monitoring",
          "session-linkage",
          "tracker-binding",
          "tool-setup",
          "decision-review",
        ]),
      }),
    ),
    ...storedLedgerV2FieldsSchema.shape,
  });

const storedLedgerSchema = z.union([
  storedLedgerV1Schema,
  storedLedgerV2Schema,
]);

type CommittedLedgerSummary = {
  coverage: "complete" | "partial";
  fullyRead: number;
  sessions: number;
  knownSessions: number | null;
  gappedSessions: number | null;
  missingSources: number | null;
  inaccessibleSources: number | null;
  incompleteReads: number | null;
  unresolvedLaunches: number | null;
  counts: LedgerCounts;
};

function runIdFromArtifact(artifactId: string, kind: string): string {
  const suffix = `.${kind}`;
  if (!artifactId.endsWith(suffix)) {
    throw new RetrospectiveError(
      "INVALID_ARTIFACT_ID",
      "Artifact ID has invalid suffix",
    );
  }
  const runId = artifactId.slice(0, -suffix.length);
  if (runId.length === 0) {
    throw new RetrospectiveError(
      "INVALID_ARTIFACT_ID",
      "Artifact ID has empty runId",
    );
  }
  return runId;
}

async function resolveSiblingPath(
  root: string,
  baseArtifactId: string,
  baseSessionToken: string,
  baseGenerationId: string,
  targetKind: "summary" | "ledger" | "html",
): Promise<string> {
  const runId = runIdFromArtifact(baseArtifactId, "summary");
  const siblingId = `${runId}.${targetKind}`;
  const resolved = await resolveArtifact(root, siblingId);
  if (
    resolved.sessionToken !== baseSessionToken ||
    resolved.generationId !== baseGenerationId
  ) {
    throw new RetrospectiveError(
      "ARTIFACT_NOT_FOUND",
      "Artifact generation mismatch",
    );
  }
  if (!path.isAbsolute(resolved.absolutePath)) {
    throw new RetrospectiveError(
      "UNSAFE_PATH",
      "Artifact path is not absolute",
    );
  }
  return resolved.absolutePath;
}

/** Reads a stored ledger with an O_NOFOLLOW handle and a hard byte ceiling. */
async function readStoredLedgerText(ledgerPath: string): Promise<string> {
  const handle = await fsp.open(ledgerPath, STORED_LEDGER_READ_FLAGS);
  try {
    const stats = await handle.stat();
    if (stats.size > MAX_STORED_LEDGER_BYTES) {
      throw new RetrospectiveError(
        "STORED_LEDGER_INVALID",
        "Stored ledger exceeds the size limit",
      );
    }
    return await handle.readFile("utf8");
  } finally {
    await handle.close().catch(() => undefined);
  }
}

/**
 * Reads the committed ledger of an already-published generation and returns the
 * numbers that generation published. Any read, parse or shape problem fails
 * closed: never fall back to freshly recomputed numbers.
 */
export async function loadCommittedLedger(
  ledgerPath: string,
): Promise<CommittedLedgerSummary> {
  let raw: string;
  try {
    raw = await readStoredLedgerText(ledgerPath);
  } catch (error) {
    if (error instanceof RetrospectiveError) throw error;
    throw new RetrospectiveError(
      "STORED_LEDGER_INVALID",
      "Stored ledger is unreadable",
    );
  }

  return summarizeLedgerText(raw);
}

function summarizeLedgerText(raw: string): CommittedLedgerSummary {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new RetrospectiveError(
      "STORED_LEDGER_INVALID",
      "Stored ledger is not valid JSON",
    );
  }

  const result = storedLedgerSchema.safeParse(parsed);
  if (!result.success) {
    throw new RetrospectiveError(
      "STORED_LEDGER_INVALID",
      "Stored ledger does not match the ledger shape",
    );
  }
  const stored = result.data;

  const coverageClaim = stored.claims.find(
    (claim) => claim.template === "coverage",
  );
  const sessions = coverageClaim?.values.sessions;
  const fullyRead = coverageClaim?.values.fullyRead;
  if (typeof sessions !== "number" || typeof fullyRead !== "number") {
    throw new RetrospectiveError(
      "STORED_LEDGER_INVALID",
      "Stored ledger coverage claim is invalid",
    );
  }

  const inventory = stored.inventory;
  const knownSessions =
    inventory !== undefined &&
    inventory !== null &&
    (inventory.known || inventory.expected > 0)
      ? inventory.expected
      : null;
  const gappedSessions =
    knownSessions === null ? null : Math.max(0, knownSessions - fullyRead);
  const missingSources =
    knownSessions === null || inventory == null ? null : inventory.missing;
  const inaccessibleSources =
    knownSessions === null || inventory == null
      ? null
      : inventory.restricted + inventory.unavailable + inventory.remote;
  const incompleteReads =
    knownSessions === null || inventory == null
      ? null
      : Math.max(0, inventory.read - fullyRead);
  const unresolvedLaunches =
    knownSessions === null || !("treeCoverage" in stored)
      ? null
      : stored.treeCoverage.unlinked;
  return {
    coverage: stored.coverage,
    fullyRead,
    sessions,
    knownSessions,
    gappedSessions,
    missingSources,
    inaccessibleSources,
    incompleteReads,
    unresolvedLaunches,
    counts: stored.counts,
  };
}

/**
 * The only place where question text is taken out of a session, and where a record is saved.
 * `text-off` and `disable` take the same lock: once they report success, no run can still do
 * either under the earlier choice.
 */
async function publishInConsentSection(args: {
  deps: RunDeps;
  consent: ConsentRecord;
  signal: AbortSignal;
  main: NodeKey;
  checkpointId: string;
  ledgerInput: LedgerInput;
  /** One entry per session, in the order of the roll-up. Absent when no session was read. */
  text?: {
    sessions: ReadonlyArray<{
      text: SessionTextRule["text"];
      rows: ReadonlyArray<RawQuestionForm | "limit" | null>;
    }>;
    project: { id: string; name: string } | null;
  };
  previous: SessionRates[];
  evidenceMode: "native-files" | "tracker-only";
}): Promise<RunResult> {
  return await withConsentLock(async () => {
    await assertSameGrant(args.deps.consentPath, args.consent);
    if (args.deps.onlyNewEvidence) {
      // A run nobody asked for leaves an existing record alone, also when it
      // was made under another text rule: nothing new was read.
      const existing = await findPublishedPreparation(
        args.consent.storeRoot,
        args.main,
        evidencePartOf(args.checkpointId),
        { layout: "v2" },
      );
      if (existing) {
        return await publishResult({
          storeRoot: args.consent.storeRoot,
          prep: { receipt: existing, joined: true },
          evidenceMode: args.evidenceMode,
        });
      }
    }
    const { tree } = args.ledgerInput;
    const { ledger, text } = buildStorableLedger(
      tree === null || args.text === undefined
        ? args.ledgerInput
        : {
            ...args.ledgerInput,
            tree: {
              ...tree,
              questionForms: addQuestionText(
                tree.questionForms ?? emptyQuestionForms(),
                args.text.sessions,
                args.text.project,
              ),
            },
          },
      {
        tamperLedger: args.deps.tamperLedger,
        maxBytes: args.deps.maxLedgerBytes,
      },
    );
    const content = {
      summary: renderSummary(ledger),
      ledger: text,
      reportHtml: renderReportHtml(ledger, {
        previous: args.previous,
        indexHref: "../../../../index.html",
      }),
      status: ledger.coverage,
    };
    if (args.deps.insideSection) {
      await args.deps.insideSection();
    }
    await assertSameGrant(args.deps.consentPath, args.consent);
    const prep = await prepareV2(
      {
        root: args.consent.storeRoot,
        main: args.main,
        checkpointId: args.checkpointId,
      },
      content,
      args.signal,
      {
        guard: () => assertSameGrant(args.deps.consentPath, args.consent),
      },
    );
    return await publishResult({
      storeRoot: args.consent.storeRoot,
      prep,
      evidenceMode: args.evidenceMode,
    });
  }, args.deps.consentPath);
}

/** Stops a run when reports were turned off, or when any setting is not the one it started with. */
async function assertSameGrant(
  consentPath: string | undefined,
  original: ConsentRecord,
): Promise<void> {
  const current = await readConsent(consentPath);
  if (current.state !== "enabled") {
    throw new RetrospectiveError(
      "CONSENT_REVOKED",
      "Retrospective reports were turned off",
    );
  }
  if (!isSameGrant(original, current.record)) {
    throw new RetrospectiveError(
      "CONSENT_CHANGED",
      "Retrospective settings changed during preparation",
    );
  }
}

/** The project of a record built from confirmed files; their folder may be gone, so the choice decides. */
function chosenProjectOf(
  rules: ReadonlyArray<SessionTextRule>,
): { id: string; name: string } | null {
  const choice =
    rules.find((rule) => rule.text === "allowed" && rule.choice !== null)
      ?.choice ?? null;
  return choice === null ? null : { id: choice.projectId, name: choice.name };
}

function textRulesForEvidence(rules: ReadonlyArray<SessionTextRule>): Array<{
  text: SessionTextRule["text"];
  projectId: string | null;
  choiceId: string | null;
}> {
  return rules.map((rule) => ({
    text: rule.text,
    projectId: rule.choice?.projectId ?? null,
    choiceId: rule.choice?.choiceId ?? null,
  }));
}

async function captureSnapshots(
  nodeFiles: Array<{ node: NodeKey } & SourceLocation>,
  maxBytes: number,
  signal: AbortSignal,
  guard: () => Promise<void>,
): Promise<SourceSnapshot[]> {
  const snapshots: SourceSnapshot[] = [];
  for (let index = 0; index < nodeFiles.length; index += SNAPSHOT_CONCURRENCY) {
    signal.throwIfAborted();
    const batch = nodeFiles.slice(index, index + SNAPSHOT_CONCURRENCY);
    const captured = await Promise.all(
      batch.map((nodeFile) => captureSnapshot(nodeFile, maxBytes, guard)),
    );
    snapshots.push(...captured);
  }
  return snapshots;
}

async function publishResult(args: {
  storeRoot: string;
  prep: { receipt: ArtifactReceipt; joined: boolean };
  evidenceMode: "native-files" | "tracker-only";
}): Promise<PublishedRunResult> {
  const resolvedSummary = await resolveArtifact(
    args.storeRoot,
    args.prep.receipt.artifactId,
  );
  const ledgerPath = await resolveSiblingPath(
    args.storeRoot,
    args.prep.receipt.artifactId,
    resolvedSummary.sessionToken,
    resolvedSummary.generationId,
    "ledger",
  );
  const htmlPath = await resolveSiblingPath(
    args.storeRoot,
    args.prep.receipt.artifactId,
    resolvedSummary.sessionToken,
    resolvedSummary.generationId,
    "html",
  );

  // Receipts always describe the generation that was actually committed.
  const reported = await loadCommittedLedger(ledgerPath);

  return {
    resultVersion: 1,
    state: args.prep.joined ? "already-prepared" : "prepared",
    evidenceMode: args.evidenceMode,
    artifactId: args.prep.receipt.artifactId,
    coverage: reported.coverage,
    fullyRead: reported.fullyRead,
    sessions: reported.sessions,
    knownSessions: reported.knownSessions ?? null,
    gappedSessions: reported.gappedSessions ?? null,
    missingSources: reported.missingSources,
    inaccessibleSources: reported.inaccessibleSources,
    incompleteReads: reported.incompleteReads,
    unresolvedLaunches: reported.unresolvedLaunches,
    counts: reported.counts,
    viewPaths: {
      summary: resolvedSummary.absolutePath,
      ledger: ledgerPath,
      reportHtml: htmlPath,
    },
  };
}

function nodeId(key: NodeKey): string {
  return `${key.hostId}\u0000${key.sessionId}`;
}

function reachableNodeIds(
  nodes: ReadonlyArray<{ key: NodeKey; parent: NodeKey | null }>,
  root: NodeKey,
): Set<string> {
  const reachable = new Set([nodeId(root)]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of nodes) {
      if (
        node.parent !== null &&
        reachable.has(nodeId(node.parent)) &&
        !reachable.has(nodeId(node.key))
      ) {
        reachable.add(nodeId(node.key));
        changed = true;
      }
    }
  }
  return reachable;
}

function actorToken(sessionId: string): string {
  return crypto
    .createHash("sha256")
    .update(sessionId, "utf8")
    .digest("hex")
    .slice(0, 8);
}

function actorStateOf(
  disposition: ResolvedManifestNode["disposition"],
  read: boolean,
): ActorState {
  if (read) return "read";
  if (disposition === "local-allowed") return "unavailable";
  return disposition;
}

/**
 * Builds the roster from declared nodes plus what was actually read. Unread
 * actors keep `turns: null`; a missing file is never reported as a zero-turn
 * worker, and an unlinked count is never folded into a named actor.
 */
function buildCoverageInventory(args: {
  nodes: Array<{
    key: NodeKey;
    parent: NodeKey | null;
    disposition: ResolvedManifestNode["disposition"];
    label?: string | null;
    /** Resolved read state; omitted for native discovery nodes. */
    state?: ActorState;
  }>;
  readIds: Set<string>;
  turnsById: Map<string, number>;
  expected: number;
  linked: number;
  unlinked: number;
  provenance: CoverageInventory["provenance"];
  known: boolean;
}): CoverageInventory {
  const usedLabels = new Set<string>();
  const actorLabels = new Map<string, string>();

  const uniqueLabel = (desired: string, token: string): string => {
    const base = desired.slice(0, 24);
    if (!usedLabels.has(base)) {
      usedLabels.add(base);
      return base;
    }
    for (let index = 2; index < 1_000; index += 1) {
      const suffix = `-${index}`;
      const candidate = `${base.slice(0, 24 - suffix.length)}${suffix}`;
      if (!usedLabels.has(candidate)) {
        usedLabels.add(candidate);
        return candidate;
      }
    }
    const fallbackBase = `actor-${token}`.slice(0, 24);
    let fallback = fallbackBase;
    let attempt = 2;
    while (usedLabels.has(fallback)) {
      const suffix = `-${attempt}`;
      fallback = `${fallbackBase.slice(0, 24 - suffix.length)}${suffix}`;
      attempt += 1;
    }
    usedLabels.add(fallback);
    return fallback;
  };

  for (const node of args.nodes) {
    const token = actorToken(node.key.sessionId);
    actorLabels.set(
      nodeId(node.key),
      uniqueLabel(
        node.parent === null ? "main" : (node.label ?? `actor-${token}`),
        token,
      ),
    );
  }

  const actors: CoverageActor[] = args.nodes.map((node) => {
    const id = nodeId(node.key);
    const read = args.readIds.has(id);
    const token = actorToken(node.key.sessionId);
    return {
      label: actorLabels.get(id) ?? `actor-${token}`,
      parentLabel:
        node.parent === null
          ? null
          : (actorLabels.get(nodeId(node.parent)) ?? null),
      disposition: node.disposition,
      state: node.state ?? actorStateOf(node.disposition, read),
      token,
      turns: read ? (args.turnsById.get(id) ?? 0) : null,
    };
  });

  const countState = (state: ActorState): number =>
    actors.filter((actor) => actor.state === state).length;
  return {
    provenance: args.provenance,
    known: args.known,
    expected: args.expected,
    linked: args.linked,
    read: countState("read"),
    missing: countState("missing"),
    restricted: countState("restricted"),
    unavailable: countState("unavailable"),
    remote: countState("remote-not-authorized"),
    unlinked: args.unlinked,
    actors,
  };
}

/**
 * Checkpoint identity has two parts: what was read, and how it was read.
 *
 * The first part binds the declared inventory to the collected evidence.
 * Manifest runs include each captured prefix identity so a historical baseline
 * is immutable. Native runs keep the established substantive-event checkpoint
 * for main (appended housekeeping rows do not republish) and add each linked
 * child's file identity, so adding, removing or changing a child publishes new
 * evidence. It says nothing about how the run was asked for, so the same file
 * prepared by its own session and by `--session` shares it.
 *
 * The second part says how: which selection reached the file, the accepted
 * grant, and what each session file was allowed to keep. The nightly command
 * looks at the first part alone.
 */
export function evidenceCheckpointId(args: {
  mode: "manifest" | "native";
  nodes: Array<{
    key: NodeKey;
    parent: NodeKey | null;
    disposition: string;
    label?: string | null;
    format: string | null;
    state: ActorState;
  }>;
  evidence: unknown;
  unlinked: number;
  declaredCheckpoint?: string;
  effectiveCutoffMs?: number;
  /** True when the accepted text lets this run count question forms. */
  questionForms?: boolean;
  /** How a native run reached its files. */
  selection?: string | null;
  grantId?: string;
  textRules?: Array<{
    text: string;
    projectId: string | null;
    choiceId: string | null;
  }> | null;
}): string {
  const evidence = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        semantics: EVIDENCE_SEMANTICS_REVISION,
        mode: args.mode,
        declaredCheckpoint: args.declaredCheckpoint ?? null,
        effectiveCutoffMs: args.effectiveCutoffMs ?? null,
        nodes: args.nodes,
        evidence: args.evidence,
        unlinked: args.unlinked,
        ...(args.questionForms === true ? { questionForms: true } : {}),
      }),
    )
    .digest("hex")
    .slice(0, 32);
  const rules = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        selection: args.selection ?? null,
        grantId: args.grantId ?? null,
        textRules: args.textRules ?? null,
      }),
    )
    .digest("hex")
    .slice(0, 16);
  return `${evidence}-${rules}`;
}

/**
 * The part of a checkpoint ID that stands for what was read, with the hyphen
 * that follows it: a stored ID matches only when its whole first part is this
 * one.
 */
export function evidencePartOf(checkpointId: string): string {
  const cut = checkpointId.lastIndexOf("-");
  return cut <= 0 ? checkpointId : checkpointId.slice(0, cut + 1);
}

/**
 * The text rule of every file in this run, in one flat decision: nothing when
 * the accepted text covers no question forms, the rules of the sessions chosen
 * at a terminal, or the live rules that ask Git about the start folder.
 */
async function questionTextRulesForPreparation(
  args: {
    coversQuestionForms: boolean;
    selectionKind: string | null;
    files: ReadonlyArray<{
      file: string;
      sessionId: string;
      origin: SessionOrigin;
    }>;
    confirmed: ConfirmedSessions | undefined;
    choices: readonly TextChoice[];
    startFolder: FolderIdentity | null;
    /** True only for the nightly command: nobody is there to confirm anything. */
    onlyNewEvidence: boolean;
  },
  signal: AbortSignal,
): Promise<SessionTextRule[]> {
  if (!args.coversQuestionForms) return [];
  // The nightly command asks nobody, so its report keeps no text; not even Git
  // is asked, and no choice is looked up.
  if (args.onlyNewEvidence)
    return args.files.map(() => ({ text: "nobody-asked", choice: null }));
  if (args.selectionKind === "host") {
    return await decideQuestionText(
      {
        sessions: args.files.map((file) => file.origin),
        choices: args.choices,
        startFolder: args.startFolder,
      },
      signal,
    );
  }
  const chosen = rulesForChosenSessions(
    args.files,
    args.confirmed,
    args.choices,
  );
  return [
    chosen[0] ?? { text: "project-unknown", choice: null },
    // Only the main session can be confirmed here; a helper always needs its
    // own place in a manifest.
    ...args.files.slice(1).map(() => ({
      text: "project-unknown" as const,
      choice: null,
    })),
  ];
}

async function runManifestPreparation(
  deps: RunDeps,
  consent: ConsentRecord,
  signal: AbortSignal,
  guard: () => Promise<void>,
  sourceHandleRegistry: Set<ReadSource>,
): Promise<RunResult> {
  if (deps.manifestPath === undefined) {
    return { resultVersion: 1, state: "failed", code: "INVALID_MANIFEST" };
  }
  const manifest = await readManifestFile(
    deps.manifestPath,
    consent,
    deps.platform ?? process.platform,
    signal,
    guard,
  );
  const preparation = await resolveManifestNodes(
    manifest,
    consent,
    deps.platform ?? process.platform,
    signal,
    guard,
  );
  if (preparation.mainFile === null) {
    return {
      resultVersion: 1,
      state: "failed",
      code: "MAIN_SOURCE_UNAVAILABLE",
    };
  }
  await assertSameGrant(deps.consentPath, consent);

  const mainNode = preparation.nodes.find(
    (node) =>
      node.key.hostId === manifest.main.hostId &&
      node.key.sessionId === manifest.main.sessionId,
  );
  if (!mainNode || mainNode.state !== "readable") {
    return {
      resultVersion: 1,
      state: "failed",
      code: "MAIN_SOURCE_UNAVAILABLE",
    };
  }

  const readable = preparation.nodes.filter(
    (node): node is ResolvedManifestNode & { absolutePath: string } =>
      node.state === "readable" && node.absolutePath !== null,
  );
  const ordered = [
    mainNode as ResolvedManifestNode & { absolutePath: string },
    ...readable.filter((node) => node !== mainNode),
  ];
  const covers = consentCovers(consent);
  const questionTextRules = covers.questionForms
    ? rulesForChosenSessions(
        ordered.map((node) => ({
          file: node.absolutePath,
          sessionId: node.key.sessionId,
          origin: node.origin,
        })),
        deps.confirmed,
        consent.textChoices ?? [],
      )
    : [];
  const rowBudget = { remainingBytes: MAX_QUESTION_ROW_BYTES };

  const effectiveLimits: AggregateLimits = {
    maxBytes: deps.limits?.maxBytes ?? DEFAULT_AGGREGATE_LIMITS.maxBytes,
    maxMillis: deps.limits?.maxMillis ?? DEFAULT_AGGREGATE_LIMITS.maxMillis,
  };
  const cutoffMs = Date.parse(manifest.cutoff);
  if (Number.isFinite(cutoffMs)) effectiveLimits.cutoffMs = cutoffMs;
  const deadline = Date.now() + effectiveLimits.maxMillis;
  const verifiedSources = new Map<string, ReadSource>();
  for (const node of ordered) {
    await guard();
    const source = await openValidatedManifestSource(
      node,
      consent,
      deps.platform ?? process.platform,
      guard,
    );
    sourceHandleRegistry.add(source);
    verifiedSources.set(nodeId(node.key), source);
  }
  const snapshots = await captureSnapshots(
    ordered.map((node) => {
      const handle = verifiedSources.get(nodeId(node.key));
      if (!handle) {
        throw new RetrospectiveError(
          "SOURCE_UNAVAILABLE",
          "Validated manifest source handle is missing",
        );
      }
      return { node: node.key, handle };
    }),
    effectiveLimits.maxBytes,
    signal,
    guard,
  );
  if (deps.afterSnapshot) await deps.afterSnapshot();
  signal.throwIfAborted();

  const aggregates: AggregatedSession[] = [];
  const readIds = new Set<string>();
  const turnsById = new Map<string, number>();
  for (let index = 0; index < ordered.length; index += 1) {
    signal.throwIfAborted();
    const node = ordered[index];
    const snapshot = snapshots[index];
    const remainingMillis = Math.max(0, deadline - Date.now());
    const sourceHandle = verifiedSources.get(nodeId(node.key));
    if (!sourceHandle) {
      throw new RetrospectiveError(
        "SOURCE_UNAVAILABLE",
        "Validated manifest source handle is missing",
      );
    }
    const rule = questionTextRules[index];
    const aggregate = await aggregateSession(
      {
        node: node.key,
        format: node.sourceFormat,
        promptSignalsEnabled: covers.promptSignals && index === 0,
        questionFormsEnabled: covers.questionForms,
        handle: sourceHandle,
        ...(covers.questionForms &&
        rule?.text === "allowed" &&
        node.sourceFormat === "omp" &&
        node.origin !== null
          ? {
              expectedSessionId: node.key.sessionId,
              expectedOrigin: node.origin,
              questionRows: rowBudget,
            }
          : {}),
      },
      snapshot,
      {
        maxBytes: effectiveLimits.maxBytes,
        maxMillis: Math.min(remainingMillis, effectiveLimits.maxMillis),
        ...(effectiveLimits.cutoffMs === undefined
          ? {}
          : { cutoffMs: effectiveLimits.cutoffMs }),
      },
      signal,
      guard,
    );
    aggregates.push(aggregate);
    readIds.add(nodeId(node.key));
    turnsById.set(nodeId(node.key), aggregate.assistantTurns);
  }

  const tree = aggregates.length > 0 ? rollUp(aggregates) : null;
  if (tree !== null && !covers.questionForms)
    tree.questionForms = uncountedQuestionForms(aggregates.length);
  await assertSameGrant(deps.consentPath, consent);
  const reachable = reachableNodeIds(preparation.nodes, manifest.main);
  const { evidence: outcomeEvidence, storeHealth: outcomeStoreHealth } =
    await loadOutcomeEvidence({
      storeRoot: consent.storeRoot,
      treeRef: outcomeTreeRef(manifest.main.sessionId),
      boundSessions: preparation.nodes
        .filter(
          (node) =>
            node.disposition === "local-allowed" &&
            node.state === "readable" &&
            reachable.has(nodeId(node.key)) &&
            readIds.has(nodeId(node.key)),
        )
        .map((node) => node.key),
      cutoff: manifest.cutoff,
    });
  const outcomeDigest = crypto
    .createHash("sha256")
    .update(JSON.stringify(outcomeEvidence))
    .digest("hex")
    .slice(0, 32);
  const signals = covers.promptSignals
    ? (aggregates[0]?.promptSignals ?? notMeasuredPromptSignals("no-records"))
    : undefined;
  const checkpointId = evidenceCheckpointId({
    mode: "manifest",
    nodes: preparation.nodes.map((node) => ({
      key: node.key,
      parent: node.parent,
      disposition: node.disposition,
      label: node.label,
      format: node.sourceFormat,
      state:
        node.state === "readable"
          ? readIds.has(nodeId(node.key))
            ? ("read" as const)
            : ("unavailable" as const)
          : node.state,
    })),
    evidence: {
      snapshots: snapshots.map((snapshot) => ({
        hostId: snapshot.node.hostId,
        sessionId: snapshot.node.sessionId,
        bytes: snapshot.bytesCaptured,
        digest: snapshot.prefixDigest,
        parser: snapshot.parserVersion,
      })),
      outcomeDigest,
      ...(signals === undefined ? {} : { signals }),
    },
    unlinked: 0,
    questionForms: covers.questionForms,
    grantId: consent.grantId,
    textRules: covers.questionForms
      ? textRulesForEvidence(questionTextRules)
      : null,
    declaredCheckpoint: manifest.checkpointId,
    effectiveCutoffMs: effectiveLimits.cutoffMs,
  });
  const cwdRaw =
    aggregates[0] !== undefined &&
    "cwdRaw" in aggregates[0] &&
    typeof aggregates[0].cwdRaw === "string"
      ? aggregates[0].cwdRaw
      : null;
  const outcome = await readGitOutcome(
    {
      cwd: cwdRaw,
      from: tree?.first ?? manifest.cutoff,
      to: tree?.last ?? manifest.cutoff,
    },
    signal,
  );

  const inventory = buildCoverageInventory({
    nodes: preparation.nodes.map((node) => ({
      key: node.key,
      parent: node.parent,
      disposition: node.disposition,
      label: node.label,
      state:
        node.state === "readable"
          ? readIds.has(nodeId(node.key))
            ? ("read" as const)
            : ("unavailable" as const)
          : node.state,
    })),
    readIds,
    turnsById,
    expected: preparation.nodes.length,
    linked: preparation.nodes.length,
    unlinked: 0,
    provenance: "declared-user",
    known: true,
  });

  const ledgerInput: LedgerInput = {
    tree,
    mainSessionId: manifest.main.sessionId,
    cutoff: manifest.cutoff,
    evidenceMode: "native-files",
    rootVerification: "unverified-root",
    unlinkedAgents: 0,
    agentsCreated: preparation.nodes.length,
    sessionsLinked: preparation.nodes.length,
    skillUsage: null,
    trackerSince: null,
    label: sanitizeLabel(deps.title),
    outcome,
    inventory,
    outcomeEvidence,
    outcomeStoreHealth,
    promptSignals: signals ?? notMeasuredPromptSignals("needs-consent"),
    versions: { server: pkg.version },
  };
  if (deps.beforePublish) await deps.beforePublish();
  signal.throwIfAborted();
  return await publishInConsentSection({
    deps,
    consent,
    signal,
    main: manifest.main,
    checkpointId,
    ledgerInput,
    ...(covers.questionForms
      ? {
          text: {
            sessions: questionTextRules.map(({ text }, index) => ({
              text,
              rows: aggregates[index]?.questionRows ?? [],
            })),
            project: chosenProjectOf(questionTextRules),
          },
        }
      : {}),
    previous: [],
    evidenceMode: "native-files",
  });
}

export async function runRetrospective(
  deps: RunDeps,
  signal: AbortSignal,
): Promise<RunResult> {
  const sourceHandles = new Set<ReadSource>();
  try {
    // 1. Consent
    signal.throwIfAborted();
    const consent = await readConsent(deps.consentPath);
    if (consent.state !== "enabled") {
      return { resultVersion: 1, state: "disabled" };
    }
    const originalConsent = consent.record;
    const covers = consentCovers(originalConsent);

    const checkConsent = (): Promise<void> =>
      assertSameGrant(deps.consentPath, originalConsent);

    if (deps.manifestPath !== undefined) {
      return await runManifestPreparation(
        deps,
        originalConsent,
        signal,
        checkConsent,
        sourceHandles,
      );
    }

    const summary = deps.tracker.summary();
    const skillUsageSnapshot = deps.tracker.skillUsage();
    const skillUsage =
      skillUsageSnapshot.events === 0 ? null : skillUsageSnapshot;

    const clockFn = deps.clock ?? (() => new Date());
    const effectivePlatform = deps.platform ?? process.platform;

    // 2. Resolve the requested root. A model-supplied title, a workspace
    // folder match or a timestamp is never identity; only host metadata or an
    // explicit human path can select the root.
    const selection: SessionSelection | undefined =
      deps.sessionPath !== undefined
        ? { kind: "explicit", absolutePath: deps.sessionPath }
        : (hostSessionSelection(deps.hostEnv ?? process.env) ?? undefined);

    // Consent can be revoked while the root selection is resolved; re-check
    // before discovery opens any session file.
    await assertSameGrant(deps.consentPath, originalConsent);
    signal.throwIfAborted();

    const discovery =
      selection === undefined
        ? { state: "no-evidence" as const }
        : await discoverSession(
            originalConsent,
            {
              workspace: deps.workspace,
              toolCalls: deps.tracker.observedToolCalls(),
              selection,
            },
            clockFn,
            effectivePlatform,
            deps.discoveryLimits,
            signal,
            sourceHandles,
            checkConsent,
          );

    signal.throwIfAborted();

    if (discovery.state === "ambiguous-session") {
      return { resultVersion: 1, state: "ambiguous-session" };
    }
    if (discovery.state === "child-session") {
      return { resultVersion: 1, state: "child-session" };
    }
    if (discovery.state === "unavailable-session") {
      return {
        resultVersion: 1,
        state: "unavailable-session",
        ...(discovery.agentRecords === undefined
          ? {}
          : { agentRecords: discovery.agentRecords }),
      };
    }
    if (discovery.state === "source-too-large") {
      return { resultVersion: 1, state: "failed", code: "SOURCE_TOO_LARGE" };
    }

    const effectiveLimits: AggregateLimits = {
      maxBytes: deps.limits?.maxBytes ?? DEFAULT_AGGREGATE_LIMITS.maxBytes,
      maxMillis: deps.limits?.maxMillis ?? DEFAULT_AGGREGATE_LIMITS.maxMillis,
    };
    // One run-wide deadline; every aggregate gets only what is left of it.
    const deadline = Date.now() + effectiveLimits.maxMillis;

    if (discovery.state === "no-evidence") {
      if (deps.requireNativeMain) {
        return { resultVersion: 1, state: "no-native-evidence" };
      }
      if (summary.toolCalls === 0) {
        return { resultVersion: 1, state: "unavailable-session" };
      }
      // Tracker-only path
      const startedAt = summary.startedAt;
      const eventCount = summary.toolCalls;
      const checkpointId = crypto
        .createHash("sha256")
        .update(
          `${EVIDENCE_SEMANTICS_REVISION}:${originalConsent.grantId ?? ""}:tracker-only:${deps.workspace}:${startedAt}:${eventCount}`,
        )
        .digest("hex")
        .slice(0, 32);

      const syntheticWorkspaceHash = crypto
        .createHash("sha256")
        .update(deps.workspace)
        .digest("hex")
        .slice(0, 16);
      const main: NodeKey = {
        hostId: "local",
        sessionId: `tracker-${syntheticWorkspaceHash}`,
      };

      const cutoff = clockFn().toISOString();
      const ledgerInput: LedgerInput = {
        tree: null,
        mainSessionId: null,
        cutoff,
        evidenceMode: "tracker-only",
        rootVerification: "not-applicable",
        unlinkedAgents: 0,
        agentsCreated: 0,
        sessionsLinked: 0,
        skillUsage,
        trackerSince: skillUsage !== null ? skillUsageSnapshot.since : null,
        label: sanitizeLabel(deps.title),
        outcome: { source: "unavailable", reason: "not-measured" },
        promptSignals: covers.promptSignals
          ? notMeasuredPromptSignals("no-records")
          : notMeasuredPromptSignals("needs-consent"),
        versions: { server: pkg.version },
      };

      if (deps.beforePublish) {
        await deps.beforePublish();
      }
      signal.throwIfAborted();
      await assertSameGrant(deps.consentPath, originalConsent);

      return await publishInConsentSection({
        deps,
        consent: originalConsent,
        signal,
        main,
        checkpointId,
        ledgerInput,
        previous: [],
        evidenceMode: "tracker-only",
      });
    }

    // Bound path
    const mainNode = discovery.manifest.nodes.find((n) => n.parent === null);
    if (!mainNode) {
      return { resultVersion: 1, state: "failed", code: "MAIN_NODE_MISSING" };
    }

    const childSessions = discovery.childSessions.slice(
      0,
      MAX_AGGREGATED_CHILD_FILES,
    );
    const omittedChildFiles =
      discovery.childSessions.length - childSessions.length;
    const unlinkedAgents = discovery.unlinkedAgents + omittedChildFiles;
    const taskAgentsRead = Math.min(
      discovery.taskAgentsReadCount,
      childSessions.length,
    );
    const hostAgentsRead = Math.min(
      discovery.hostAgentsReadCount,
      Math.max(0, childSessions.length - taskAgentsRead),
    );
    const treeCoverage: Pick<TreeCoverage, "task" | "hostAgents"> = {
      task: {
        created: discovery.taskAgentsCreatedCount,
        read: taskAgentsRead,
      },
      hostAgents: {
        created: discovery.hostAgentsCreatedCount,
        read: hostAgentsRead,
        source: discovery.hostAgentsSource,
        truncated:
          discovery.hostAgentsTruncated ||
          hostAgentsRead < discovery.hostAgentsReadCount,
      },
    };

    // Node identity comes from discovery's validated manifest, not the
    // filename: host agent session files may carry opaque worker labels.
    const mainPath = path.resolve(discovery.mainFile);
    const mainHandle = discovery.sourceHandles.get(mainPath);
    if (!mainHandle) {
      throw new RetrospectiveError(
        "NATIVE_SOURCE_UNAVAILABLE",
        "Discovered main source handle is missing",
      );
    }
    const nodeFiles: Array<{
      node: NodeKey;
      handle: ReadSource;
      file: string;
      expectedSessionId: string;
      origin: SessionOrigin;
    }> = [
      {
        node: mainNode.key,
        handle: mainHandle,
        file: mainPath,
        expectedSessionId: mainNode.key.sessionId,
        origin: discovery.mainOrigin,
      },
    ];
    for (const child of childSessions) {
      const resolvedPath = path.resolve(child.absolutePath);
      const childNode = discovery.manifest.nodes.find(
        (node) => node.source?.absolutePath === resolvedPath,
      );
      if (!childNode) {
        throw new RetrospectiveError(
          "NATIVE_SOURCE_UNAVAILABLE",
          "Discovered child manifest node is missing",
        );
      }
      const handle = discovery.sourceHandles.get(resolvedPath);
      if (!handle) {
        throw new RetrospectiveError(
          "NATIVE_SOURCE_UNAVAILABLE",
          "Discovered child source handle is missing",
        );
      }
      nodeFiles.push({
        node: childNode.key,
        handle,
        file: resolvedPath,
        expectedSessionId: childNode.key.sessionId,
        origin: child.origin,
      });
    }

    const questionTextRules = await questionTextRulesForPreparation(
      {
        coversQuestionForms: covers.questionForms,
        selectionKind: selection?.kind ?? null,
        files: nodeFiles.map((nodeFile) => ({
          file: nodeFile.file,
          sessionId: nodeFile.expectedSessionId,
          origin: nodeFile.origin,
        })),
        confirmed: deps.confirmed,
        choices: originalConsent.textChoices ?? [],
        startFolder: deps.startFolder ?? null,
        onlyNewEvidence: deps.onlyNewEvidence === true,
      },
      signal,
    );
    const rowBudget = { remainingBytes: MAX_QUESTION_ROW_BYTES };

    // Consent can be revoked or re-scoped while discovery runs: re-check before
    // the first byte of session content is read.
    await assertSameGrant(deps.consentPath, originalConsent);
    signal.throwIfAborted();

    const snapshots = await captureSnapshots(
      nodeFiles,
      effectiveLimits.maxBytes,
      signal,
      checkConsent,
    );

    // Test seam awaited once after all snapshots are captured
    if (deps.afterSnapshot) {
      await deps.afterSnapshot();
    }

    signal.throwIfAborted();

    // 2) Aggregate each node within the shared deadline
    const aggregates: AggregatedSession[] = [];
    for (let i = 0; i < nodeFiles.length; i += 1) {
      signal.throwIfAborted();
      const remainingMillis = Math.max(0, deadline - Date.now());
      const nf = nodeFiles[i];
      const snap = snapshots[i];
      const source = {
        node: nf.node,
        format: "omp" as const,
        promptSignalsEnabled:
          covers.promptSignals &&
          nf.node.sessionId === discovery.manifest.main.sessionId &&
          nf.node.hostId === discovery.manifest.main.hostId,
        questionFormsEnabled: covers.questionForms,
        handle: nf.handle,
        expectedSessionId: nf.expectedSessionId,
        expectedOrigin: nf.origin,
        ...(covers.questionForms && questionTextRules[i]?.text === "allowed"
          ? { questionRows: rowBudget }
          : {}),
      };
      const agg = await aggregateSession(
        source,
        snap,
        {
          maxBytes: effectiveLimits.maxBytes,
          maxMillis: Math.min(remainingMillis, effectiveLimits.maxMillis),
        },
        signal,
        checkConsent,
      );
      aggregates.push(agg);
    }

    const tree = rollUp(aggregates);
    if (!covers.questionForms)
      tree.questionForms = uncountedQuestionForms(aggregates.length);
    const mainKey = discovery.manifest.main;
    const projectRule = questionTextRules[0];
    const readIds = new Set<string>();
    const turnsById = new Map<string, number>();
    for (const aggregate of aggregates) {
      readIds.add(nodeId(aggregate.node));
      turnsById.set(nodeId(aggregate.node), aggregate.assistantTurns);
    }
    await assertSameGrant(deps.consentPath, originalConsent);
    const reachable = reachableNodeIds(discovery.nodes, mainKey);
    const { evidence: outcomeEvidence, storeHealth: outcomeStoreHealth } =
      await loadOutcomeEvidence({
        storeRoot: originalConsent.storeRoot,
        treeRef: outcomeTreeRef(mainKey.sessionId),
        boundSessions: discovery.nodes
          .filter(
            (node) =>
              node.disposition === "local-allowed" &&
              node.state === "readable" &&
              reachable.has(nodeId(node.key)) &&
              readIds.has(nodeId(node.key)),
          )
          .map((node) => node.key),
        cutoff: discovery.manifest.cutoff,
      });
    const outcomeDigest = crypto
      .createHash("sha256")
      .update(JSON.stringify(outcomeEvidence))
      .digest("hex")
      .slice(0, 32);
    // The way the file was reached goes to the second part of the ID; the rest
    // of the coverage is taken whole, so a field added later is included.
    const { selection: coverageSelection, ...readCoverage } =
      discovery.coverage;
    const signals = covers.promptSignals
      ? (aggregates.find(
          (item) =>
            item.node.sessionId === mainKey.sessionId &&
            item.node.hostId === mainKey.hostId,
        )?.promptSignals ?? notMeasuredPromptSignals("no-records"))
      : undefined;
    const checkpointId = evidenceCheckpointId({
      mode: "native",
      nodes: discovery.nodes.map((node) => ({
        key: node.key,
        parent: node.parent,
        disposition: node.disposition,
        label: node.label,
        format: node.absolutePath === null ? null : ("omp" as const),
        state: readIds.has(nodeId(node.key))
          ? ("read" as const)
          : node.state === "readable"
            ? ("unavailable" as const)
            : node.state,
      })),
      evidence: {
        mainCheckpoint: discovery.manifest.checkpointId,
        children: childSessions.map((child) => ({
          sessionId: child.sessionId,
          size: child.size,
          mtimeMs: child.mtimeMs,
        })),
        outcomeDigest,
        ...(signals === undefined ? {} : { signals }),
        enumeration: {
          // How the file was reached belongs to the second part: the same file
          // prepared by its own session and by `--session` reads the same here.
          // Every other field is taken whole, so one added later is included.
          coverage: readCoverage,
          taskAgentsCreated: discovery.taskAgentsCreatedCount,
          taskAgentsRead: discovery.taskAgentsReadCount,
          hostAgentsCreated: discovery.hostAgentsCreatedCount,
          hostAgentsRead: discovery.hostAgentsReadCount,
          skippedRows: discovery.skippedRows,
        },
      },
      unlinked: unlinkedAgents,
      questionForms: covers.questionForms,
      selection: coverageSelection,
      grantId: originalConsent.grantId,
      textRules: covers.questionForms
        ? textRulesForEvidence(questionTextRules)
        : null,
    });

    const firstAgg = aggregates[0];
    const cwdRaw =
      firstAgg !== undefined &&
      "cwdRaw" in firstAgg &&
      typeof firstAgg.cwdRaw === "string"
        ? firstAgg.cwdRaw
        : null;

    const cutoff = discovery.manifest.cutoff;
    const outcome = await readGitOutcome(
      { cwd: cwdRaw, from: tree.first ?? cutoff, to: tree.last ?? cutoff },
      signal,
    );

    const observedInventory = buildCoverageInventory({
      nodes: discovery.nodes.map((node) => {
        const state: ActorState = readIds.has(nodeId(node.key))
          ? "read"
          : node.state === "readable"
            ? "unavailable"
            : node.state;
        return {
          key: node.key,
          parent: node.parent,
          disposition: node.disposition,
          label: node.label,
          state,
        };
      }),
      readIds,
      turnsById,
      expected: discovery.nodes.length,
      linked: readIds.size,
      unlinked: unlinkedAgents,
      provenance:
        discovery.coverage.selection === "explicit-local"
          ? "declared-user"
          : "observed-native",
      known: discovery.coverage.enumeration === "complete",
    });

    const ledgerInput: LedgerInput = {
      tree,
      mainSessionId: mainKey.sessionId,
      cutoff: discovery.manifest.cutoff,
      evidenceMode: "native-files",
      unlinkedAgents,
      agentsCreated: discovery.createdAgentsCount,
      sessionsLinked: childSessions.length + 1,
      treeCoverage,
      skillUsage,
      rootVerification: "unverified-root",
      trackerSince: skillUsage !== null ? skillUsageSnapshot.since : null,
      label: sanitizeLabel(deps.title),
      outcome,
      inventory: observedInventory,
      collectionCoverage: discovery.coverage,
      agentRecordAccess: discovery.agentRecordAccess,
      outcomeEvidence,
      outcomeStoreHealth,
      promptSignals: signals ?? notMeasuredPromptSignals("needs-consent"),
      versions: { server: pkg.version },
    };
    let previous: SessionRates[] = [];
    try {
      previous = await loadPreviousReports(
        originalConsent.storeRoot,
        tree.folder ?? null,
        mainKey.sessionId,
        5,
      );
    } catch {
      previous = [];
    }
    if (deps.beforePublish) {
      await deps.beforePublish();
    }
    signal.throwIfAborted();
    await assertSameGrant(deps.consentPath, originalConsent);

    return await publishInConsentSection({
      deps,
      consent: originalConsent,
      signal,
      main: mainKey,
      checkpointId,
      ledgerInput,
      ...(covers.questionForms
        ? {
            text: {
              sessions: aggregates.map((aggregate, index) => ({
                text: questionTextRules[index]?.text ?? "project-unknown",
                rows: aggregate.questionRows ?? [],
              })),
              project: projectRule?.choice
                ? {
                    id: projectRule.choice.projectId,
                    name: projectRule.choice.name,
                  }
                : null,
            },
          }
        : {}),
      previous,
      evidenceMode: "native-files",
    });
  } catch (error) {
    if (
      signal.aborted ||
      (error instanceof Error && error.name === "AbortError")
    ) {
      return { resultVersion: 1, state: "failed", code: "ABORTED" };
    }
    if (error instanceof RetrospectiveError) {
      if (error.code === "CONSENT_REVOKED") {
        return { resultVersion: 1, state: "disabled" };
      }
      return { resultVersion: 1, state: "failed", code: error.code };
    }
    if (error instanceof StoreError) {
      // Surface the store's own integrity code when it is a safe identifier,
      // so a tampered or unreadable generation stays diagnosable.
      return {
        resultVersion: 1,
        state: "failed",
        code: SAFE_ERROR_CODE_REGEX.test(error.code)
          ? error.code
          : "INTERNAL_ERROR",
      };
    }
    return { resultVersion: 1, state: "failed", code: "INTERNAL_ERROR" };
  } finally {
    await Promise.all(
      [...sourceHandles].map((handle) => handle.close().catch(() => undefined)),
    );
    sourceHandles.clear();
  }
}
