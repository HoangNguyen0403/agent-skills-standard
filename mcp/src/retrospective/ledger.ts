import { createHash } from "node:crypto";
import type { SkillUsageSnapshot } from "../services/SessionTracker";
import {
  LOOKUP_TOOLS,
  type LookupToolName,
  type NodeSkillLoad,
  type NodeUsage,
  type PermissionRequestStats,
  type TreeAggregate,
} from "./aggregate";
import { MAX_COMMAND_CHARS } from "./permission-requests";
import {
  dropListedQuestionForms,
  dropQuestionFormText,
  emptyQuestionForms,
  type QuestionForms,
} from "./question-forms";
import type { PromptSignals } from "./prompt-signals";
import type { AgentRecordAccess } from "./agent-records";

export { LOOKUP_TOOLS, type LookupToolName };
import type { NodeKey } from "./contracts";
import type { CollectionCoverage } from "./discovery";
import type { CoverageInventory } from "./contracts";
import {
  linkRetries,
  linkVerifications,
  type OutcomeCapture,
  type OutcomeEvidence,
} from "./outcome-evidence";
import {
  buildPermissionFriction,
  deduplicatePermissionEvents,
  type PermissionFriction,
} from "./permission-friction";
import {
  buildImprovementCandidates,
  deriveImprovements,
  type ImprovementCandidate,
  type ImprovementInput,
  type LedgerImprovement,
  IMPROVEMENT_THRESHOLDS,
} from "./improvements";
import type {
  LedgerActivity,
  LedgerDecisions,
  LedgerFailureRuns,
  LedgerTime,
  TreeCoverage,
} from "./ledger-v2";

export type EvidenceId = string;
export type ClaimTemplateId =
  | "correction-concentration"
  | "approval-friction"
  | "error-stop-exposure"
  | "delegation-accounting"
  | "coordination-wait"
  | "skill-usage"
  | "skill-trigger-timing"
  | "host-skill-reads"
  | "tool-errors"
  | "coverage"
  | "permission-answers"
  | "cost-drivers"
  | "routing-order"
  | "ags-lookups"
  | "permission-requests"
  | "turn-activity"
  | "decisions"
  | "failure-runs"
  | "session-outcome";
export type LedgerFolder = { name: string; parent: string | null };
export type LedgerLookupTool = {
  tool: LookupToolName;
  calls: number;
  noMatchCalls: number;
  errorCalls: number;
  bodiesReturned: number;
  reusedBodies: number;
  mainCalls: number;
  workerCalls: number;
  /** Calls whose result was not recorded; optional so older ledgers still load. */
  unrecordedCalls?: number;
};
export type LedgerLookupSkill = {
  id: string;
  returns: number;
  mainReturns: number;
  workerReturns: number;
};
export type LedgerLookups = {
  tools: LedgerLookupTool[]; // exactly 5, in LOOKUP_TOOLS order
  skills: LedgerLookupSkill[]; // top 30 by returns desc, then id asc
  distinctSkills: number; // distinct validated ids across all nodes (before the top-30 cut)
  otherSkillReturns: number; // delivered bodies of skills outside the top 30 + sum of node otherReturns
  unvalidatedReturns: number; // sum over nodes
  capped: boolean; // any node skillsCapped
};
export type Claim = {
  id: string;
  type: "observation" | "hypothesis" | "recommendation";
  template: ClaimTemplateId;
  values: Record<string, number | string>;
  scope: { nodes: NodeKey[]; from: string; to: string };
  denominator?: { count: number; unit: string };
  coverage: "complete" | "partial";
  supporting: EvidenceId[];
  contradicting: EvidenceId[];
  basedOn: string[];
};

export type LedgerModel = {
  model: string;
  turns: number;
  costCents: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  errorStops: number;
};
export type LedgerDay = {
  day: string;
  turns: number;
  costCents: number;
  errorStops: number;
};
export type LedgerToolRow = {
  tool: string;
  calls: number;
  errors: number;
};
export type LedgerOutcome =
  | {
      source: "git";
      branch: string | null;
      commits: number;
      revertCommits: number;
      mergeCommits: number;
      filesChanged: number;
      insertions: number;
      deletions: number;
      windowFrom: string;
      windowTo: string;
    }
  | {
      source: "unavailable";
      reason: "folder-missing" | "not-a-repo" | "git-error" | "not-measured";
    };

export type LedgerPermissionRow = {
  name: string;
  asked: number;
  allow: number;
  deny: number;
  other: number;
  unanswered: number;
};

export type LedgerPermissionCommand = {
  text: string;
  tool: string;
  kind: string;
  asked: number;
  allow: number;
  deny: number;
  other: number;
  unmatchedObservations: number;
};

export type LedgerPermissionRequests = {
  asked: number;
  answered: number;
  unanswered: number;
  answeredWithoutRequest: number;
  agentsAsked: number;
  tools: LedgerPermissionRow[];
  programs: LedgerPermissionRow[];
  distinctPrograms: number;
  commands: LedgerPermissionCommand[];
  distinctCommands: number;
  commandsOmitted: number;
  /** Whether request, tool, and program tallies use shared event identities. */
  requestCountsBasis: "deduplicated-events" | "raw-observations-may-duplicate";
  /** Raw per-node command observations; the same request may appear more than once. */
  commandCountsBasis: "raw-observations-may-duplicate";
  /** Distinct request identities by ingest source, when the aggregates carry it. */
  sources?: {
    notifications: number;
    toolApprovals: number;
    joined: number;
  };
  approvers?: {
    local: number;
    extension: number;
    unknown: number;
  };
  /**
   * True when notification-only and tool-approval-only rows remain without a
   * shared id, so the request and breakdown totals may count one request twice.
   */
  overlapUnresolved?: boolean;
};

/** One workflow, skill or tool whose version metadata may be reported. */
export type VersionedMetadataInput = {
  id: string;
  /** `null`/absent means unknown, never a measured zero. */
  version?: string | null;
};

/**
 * Version metadata supplied by a real host/registry projection. Only these
 * allowlisted fields are accepted; ids and versions outside their shapes are
 * dropped or reported as unknown.
 */
export type VersionMetadataInput = {
  server?: string | null;
  workflows?: readonly VersionedMetadataInput[];
  skills?: readonly VersionedMetadataInput[];
  tools?: readonly VersionedMetadataInput[];
};

export type VersionedMetadata = {
  id: string;
  version: string | null;
};

export type LedgerVersions = {
  /** `not-measured` means no projection was supplied, not empty version data. */
  state: "measured" | "not-measured";
  collectionMode: "native-files" | "tracker-only";
  server: string | null;
  workflows: VersionedMetadata[];
  skills: VersionedMetadata[];
  tools: VersionedMetadata[];
  /** Entries rejected for their id/version shape or beyond the cap. */
  omitted: number;
};

/**
 * Counts-only projection of the frozen tree-scoped outcome evidence. It never
 * carries attempt/check refs, raw ids or text. `measured-empty` means the
 * store was readable with no matching declaration, not zero failures.
 */
export type LedgerOutcomeEvidence = {
  state: "not-measured" | "measured-empty" | "invocation-only" | "declared";
  capture: OutcomeCapture | null;
  attempts: number;
  omitted: number;
  /** True only for a fully readable projection with no omitted records. */
  complete: boolean;
  declared: { passed: number; failed: number; unknown: number };
  sources: {
    observed: number;
    agentDeclaration: number;
    attributedCorrection: number;
    unknown: number;
  };
  invocations: { ok: number; error: number; missing: number };
  retries: {
    total: number;
    sameCheck: number;
    differentCheck: number;
    unresolvedCheck: number;
  };
  verifications: {
    total: number;
    /**
     * Distinct trusted actor refs with the same non-null checkRef. This is a
     * declared structural relationship, not proof of independent verification.
     */
    separateActor: number;
    sameActor: number;
    /** Legacy bucket: the current link rule refuses mismatched checks. */
    checkMismatch: number;
    /** Legacy bucket: the current link rule refuses absent/ambiguous targets. */
    unresolved: number;
    declaredPassed: number;
    declaredFailed: number;
  };
};

/** Frozen Task 1 collection coverage, copied verbatim into the ledger. */
export type LedgerCollectionCoverage = {
  enumeration: "complete" | "partial" | "not-measured";
  selection: "host-provided" | "explicit-local";
  source: "agent-records" | "header-links" | "call-count" | "none";
  expected: number;
  readable: number;
  missing: number;
  restricted: number;
  unavailable: number;
  ambiguous: number;
  truncatedBranches: number;
};

export type EvidenceEnumerationConfidence =
  "complete" | "partial" | "not-measured";

/** How the roster was obtained, separate from enumeration confidence. */
export type EvidenceProvenance =
  "observed-native" | "declared" | "inferred" | "not-measured";

export type EvidencePartialReason =
  | "size-ceiling"
  | "time-ceiling"
  | "unreadable-lines"
  | "unknown-time-exclusions"
  | "inventory-gap"
  | "host-inventory-truncated"
  | "coverage-partial"
  | "agent-records-not-read";

/**
 * Truthful root/descendant coverage and capture gaps. Counts are zero only
 * when `state` is `complete` or `partial`; `not-measured` means unknown.
 * Capture failures stay separate from agent-performance findings.
 */
export type LedgerEvidenceCoverage = {
  root: "unverified-root" | "not-applicable";
  confidence: EvidenceEnumerationConfidence;
  provenance: EvidenceProvenance;
  known: boolean;
  state: "complete" | "partial" | "not-measured";
  descendants: {
    created: number;
    read: number;
    gapped: number;
    unlinked: number;
    restricted: number;
    unavailable: number;
    missing: number;
    remote: number;
  };
  hostAgents: {
    created: number;
    read: number;
    gapped: number;
    source: "agent-records" | "call-count";
    truncated: boolean;
  };
  partialReasons: EvidencePartialReason[];
  /** Present when a frozen `CollectionCoverage` projection was supplied. */
  collection?: LedgerCollectionCoverage;
  captureFailures: {
    restrictedActors: number;
    unavailableActors: number;
    missingActors: number;
    remoteActors: number;
    unlinkedActors: number;
    truncatedHostInventory: boolean;
    skippedLines: number;
  };
};

export type LedgerInput = {
  tree: TreeAggregate | null;
  /** Bound main session id, or null for a tracker-only run. */
  mainSessionId: string | null;
  cutoff: string;
  evidenceMode: "native-files" | "tracker-only";
  rootVerification: "unverified-root" | "not-applicable";
  unlinkedAgents: number;
  agentsCreated: number;
  sessionsLinked: number;
  /** Source-linked task/host counts when discovery can separate them. */
  treeCoverage?: Pick<TreeCoverage, "task" | "hostAgents">;
  /** Counts-only skill lookup snapshot from this server process. */
  skillUsage: SkillUsageSnapshot | null;
  /** Server tracker start timestamp (`skillUsageSnapshot.since`), null when no skill usage. */
  trackerSince: string | null;
  label: string | null;
  outcome: LedgerOutcome;
  /**
   * Declared or observed actor inventory. Omitted or `null` for a run with no
   * declared roster (tracker-only, and older direct fixtures).
   */
  inventory?: CoverageInventory | null;
  /**
   * Allowlisted version metadata from a real projection. Omitted or `null`
   * means versions were not measured, never that they are zero/absent.
   */
  versions?: VersionMetadataInput | null;
  /**
   * Tree-scoped outcome projection. Omitted/`null` means not measured;
   * `capture:"empty"` means measured with no matching records. Never
   * synthesize this from transcripts.
   */
  outcomeEvidence?: OutcomeEvidence | null;
  /** Local store corruption count; separate from tree-scoped evidence. */
  outcomeStoreHealth?: { corruptLines: number } | null;
  /** Frozen Task 1 collection coverage for native discovery. */
  collectionCoverage?: CollectionCoverage | null;
  /** Whether AGS could read Paseo's agent records. */
  agentRecordAccess?: AgentRecordAccess;
  /** Storage fallback level for question-form details; omitted means full. */
  questionFormDetail?: "full" | "without-text" | "counts";
  /** Local prompt/finish counts; never contains transcript-derived text. */
  promptSignals?: PromptSignals;
};

export type LedgerCounts = {
  agentsCreated: number;
  sessionsLinked: number;
  failedToolCalls: number;
  errorStops: number;
  claims: number;
  hypotheses: number;
};

/**
 * Host-mechanism skill reads (`read skill://<name>`) summed over the tree.
 * Ids are derived from the read path and are NOT checked against the registry.
 */
export type HostSkillSummary = {
  total: number;
  unique: number;
  top: Array<{ id: string; reads: number }>;
};

/** One listed day-model cell: a sanitized key plus its turn and error-stop counts. */
export type LedgerCell = {
  key: string;
  turns: number;
  errorStops: number;
  costCents: number;
};
export type LedgerAgent = {
  label: string;
  kind: "read-only" | "commands-only" | "editing";
  /** False when the format has no edit counter (Codex); absent means measured. */
  editsMeasured?: boolean;
  turns: number;
  costCents: number;
  compactions: number;
  /** Context-reducing records that were not full compactions; absent means none. */
  contextReductions?: number;
  cacheReadPerTurn: number;
  errorStops: number;
  toolCalls: number;
  toolErrors: number;
  editCalls: number;
  bashCalls: number;
  readCalls: number;
  agsLookups: number;
  permissionAnswers: number;
  model: string;
  activeSeconds: number | null;
};

export type LedgerProviderFailure = {
  provider: string;
  turns: number;
  errorStops: number;
  abortedStops: number;
};

export type Ledger = {
  schemaVersion: 2;
  /**
   * First eight characters of the bound main session id, a stable hashed label
   * when it is not a safe identifier, or null for a tracker-only run.
   */
  session: string | null;
  cutoff: string;
  evidenceMode: LedgerInput["evidenceMode"];
  rootVerification: LedgerInput["rootVerification"];
  coverage: "complete" | "partial";
  counts: LedgerCounts;
  label: string | null;
  folder: LedgerFolder | null;
  lookups: LedgerLookups | null;
  /** Copy of the tracker snapshot the skill claims were built from. */
  skillUsage: SkillUsageSnapshot | null;
  /** Copy of the host-mechanism skill reads the host claim was built from. */
  hostSkills: HostSkillSummary | null;
  /**
   * At most 50 day-model cells by turns desc then key asc, plus any cell a claim
   * value names (appended past the cap so the evidence keeps resolving).
   */
  cells: LedgerCell[];
  models: LedgerModel[];
  days: LedgerDay[];
  toolRows: LedgerToolRow[];
  outcome: LedgerOutcome;
  permissionRequests: LedgerPermissionRequests | null;
  /** Deduplicated permission friction; null when no permission evidence exists. */
  permissionFriction: PermissionFriction | null;
  /** Actor roster and read coverage; null only for tracker-only runs. */
  inventory: CoverageInventory | null;
  agents: LedgerAgent[];
  treeCoverage: TreeCoverage;
  activity: LedgerActivity | null;
  failureRuns: LedgerFailureRuns | null;
  time: LedgerTime | null;
  decisions: LedgerDecisions | null;
  /** Optional for legacy/older in-memory ledgers; new ledgers always emit it. */
  evidenceCoverage?: LedgerEvidenceCoverage;
  /** Optional: absent means version metadata was not measured. */
  versions?: LedgerVersions;
  /** Optional: absent means typed outcome evidence was not measured. */
  outcomeEvidence?: LedgerOutcomeEvidence;
  /** Optional observed error/aborted stops grouped by provider, separate from agents. */
  providerFailures?: LedgerProviderFailure[];
  /** True when the provider list or aggregate provider map omitted entries. */
  providerFailuresTruncated?: boolean;
  /** Assistant turns with no recorded provider field. */
  providerFailuresUnattributedTurns?: number;
  signals?: PromptSignals;
  /** Optional local store health, not part of tree-scoped outcome evidence. */
  outcomeStoreHealth?: { corruptLines: number } | null;
  /** Optional: redacted learning candidates, never adopted by preparation. */
  candidates?: ImprovementCandidate[];
  /** Optional: absent means the record was stored before forms were counted. */
  questionForms?: QuestionForms;
  otherAgents: { count: number; turns: number; costCents: number } | null;
  improvements: LedgerImprovement[];
  claims: Claim[];
  evidence: Record<EvidenceId, { kind: "aggregate"; value: number | string }>;
};

export type LedgerProblemCode =
  | "DANGLING_EVIDENCE"
  | "NUMBER_MISMATCH"
  | "MISSING_SCOPE"
  | "MIXED_CUTOFF"
  | "PARTIAL_RECOMMENDATION"
  | "RECOMMENDATION_WITHOUT_BASIS"
  | "BAD_COVERAGE"
  | "UNSAFE_VALUE";

const SAFE_MODEL_REGEX = /^[A-Za-z0-9._:/@+-]{1,64}$/;
const SAFE_DAY_REGEX = /^(\d{4}-\d{2}-\d{2}|unknown-day)$/;
/** Registry skill ids are `category/skill`; the tracker emits the same shape. */
const SAFE_SKILL_ID_REGEX = /^[A-Za-z0-9._:/@+-]{1,96}$/;
/** Declared report aliases and hashed identity tokens in the actor roster. */
const SAFE_ACTOR_LABEL_REGEX = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,23}$/;
const SAFE_ACTOR_TOKEN_REGEX = /^(?:[0-9a-f]{8}|unknown)$/;
/** Host skill ids are path-derived; anything outside this shape is hashed. */
const SAFE_HOST_SKILL_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,95}$/;
/** Host skill ids carried in `hostSkills.top`. */
const MAX_TOP_HOST_SKILLS = 20;
/** Day-model cells listed in `Ledger.cells` before claim-referenced extras. */
const MAX_CELLS = 50;
/** A bound session id this shape is printed as its first eight characters. */
const SAFE_SESSION_ID_REGEX = /^[A-Za-z0-9-]{8,128}$/;
/** Tool names are file-derived; anything outside this shape is hashed. */
const SAFE_TOOL_NAME_REGEX = /^[A-Za-z0-9._:-]{1,48}$/;
/** `topErrorTools` is `tool:count` pairs joined by commas. */
const SAFE_TOP_ERROR_TOOLS_REGEX =
  /^[A-Za-z0-9._:-]{1,48}:[0-9]+(?:,[A-Za-z0-9._:-]{1,48}:[0-9]+){0,2}$/;
const MAX_TOP_ERROR_TOOLS = 3;
const VALID_UNAVAILABLE_REASONS: Record<string, true> = {
  "folder-missing": true,
  "not-a-repo": true,
  "git-error": true,
  "not-measured": true,
};

export const COORDINATION_TOOLS = new Set<string>([
  "respond_to_permission",
  "wait",
  "send_agent_prompt",
  "create_agent",
  "get_agent_activity",
  "get_agent_status",
  "list_profiles",
  "update_agent",
  "list_agents",
  "cancel_agent",
  "archive_agent",
  "set_agent_mode",
  "list_pending_permissions",
  "kill_agent",
  "list_workspaces",
  "list_providers",
  "inspect_provider",
  "task",
]);

function deriveTopModel(models: Record<string, number> | undefined): string {
  if (!models) return "unknown";
  const entries = Object.entries(models).filter(([, count]) => count > 0);
  if (entries.length === 0) return "unknown";
  entries.sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
  });
  const top = sanitizeModel(entries[0][0]);
  const others = entries.length - 1;
  if (others <= 0) return top;
  return `${top} (+${others} other${others === 1 ? "" : "s"})`;
}
const COUNT_KEYS: ReadonlyArray<keyof LedgerCounts> = [
  "agentsCreated",
  "sessionsLinked",
  "failedToolCalls",
  "errorStops",
  "claims",
  "hypotheses",
];

const DEFAULT_MAIN_NODE: NodeKey = {
  hostId: "local",
  sessionId: "main",
};

export function sanitizeModel(model: string): string {
  if (SAFE_MODEL_REGEX.test(model)) {
    return model;
  }
  const hash = createHash("sha256")
    .update(model, "utf8")
    .digest("hex")
    .slice(0, 8);
  return `model-${hash}`;
}

/**
 * Public model-provider names safe to print. Any other recorded provider value
 * (private gateway URLs, account paths, tenant ids) becomes an opaque label.
 */
const PUBLIC_PROVIDER_NAMES: Record<string, true> = {
  ai21: true,
  alibaba: true,
  "amazon-bedrock": true,
  amp: true,
  anthropic: true,
  antigravity: true,
  azure: true,
  baichuan: true,
  baseten: true,
  bedrock: true,
  cerebras: true,
  claude: true,
  cloudflare: true,
  codex: true,
  cohere: true,
  continue: true,
  copilot: true,
  cursor: true,
  deepinfra: true,
  deepseek: true,
  doubao: true,
  ernie: true,
  featherless: true,
  fireworks: true,
  gemini: true,
  github: true,
  "github-copilot": true,
  google: true,
  "google-antigravity": true,
  groq: true,
  hyperbolic: true,
  jina: true,
  kilo: true,
  lambda: true,
  lepton: true,
  litellm: true,
  llama: true,
  llamacpp: true,
  lmstudio: true,
  meta: true,
  minimax: true,
  mistral: true,
  mistralai: true,
  moonshot: true,
  nvidia: true,
  novita: true,
  octoai: true,
  ollama: true,
  openai: true,
  "openai-codex": true,
  opencode: true,
  openrouter: true,
  perplexity: true,
  pi: true,
  portkey: true,
  qwen: true,
  replicate: true,
  requesty: true,
  sambanova: true,
  siliconflow: true,
  stepfun: true,
  tgi: true,
  together: true,
  unify: true,
  vertex: true,
  vertexai: true,
  vllm: true,
  volcengine: true,
  voyage: true,
  windsurf: true,
  xai: true,
  yi: true,
  zhipu: true,
};

/** Known public provider name, or a stable opaque label for anything else. */
export function publicProviderLabel(provider: string): string {
  const normalized = provider.trim().toLowerCase();
  if (PUBLIC_PROVIDER_NAMES[normalized] === true) {
    return normalized;
  }
  const hash = createHash("sha256")
    .update(provider, "utf8")
    .digest("hex")
    .slice(0, 8);
  return `provider-${hash}`;
}

export function sanitizeDay(day: string): string {
  if (SAFE_DAY_REGEX.test(day)) {
    return day;
  }
  return "unknown-day";
}

export function sanitizeCellKey(rawKey: string): string {
  const pipeIdx = rawKey.indexOf("|");
  if (pipeIdx === -1) {
    return `unknown-day|${sanitizeModel(rawKey)}`;
  }
  const rawDay = rawKey.slice(0, pipeIdx);
  const rawModel = rawKey.slice(pipeIdx + 1);
  return `${sanitizeDay(rawDay)}|${sanitizeModel(rawModel)}`;
}

/** C0 and C1 control characters, built from code points so the source has no raw control escapes. */
const LABEL_CONTROL_CHARACTERS = new RegExp(
  `[${String.fromCharCode(0x00)}-${String.fromCharCode(0x1f)}${String.fromCharCode(0x7f)}-${String.fromCharCode(0x9f)}]`,
  "g",
);

export function sanitizeLabel(raw: string | undefined): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const replaced = raw
    .replace(LABEL_CONTROL_CHARACTERS, " ")
    .replace(/[`<>]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120)
    .trim();
  return replaced.length > 0 ? replaced : null;
}

function resolveNodes(input: LedgerInput): NodeKey[] {
  const anyTree = input.tree as unknown as {
    nodes?: unknown[];
    node?: NodeKey;
  } | null;
  if (anyTree && Array.isArray(anyTree.nodes)) {
    const keys = anyTree.nodes.filter(
      (entry): entry is NodeKey =>
        typeof entry === "object" &&
        entry !== null &&
        "hostId" in entry &&
        typeof entry.hostId === "string" &&
        "sessionId" in entry &&
        typeof entry.sessionId === "string",
    );
    if (keys.length > 0) return keys;
  }
  if (anyTree && anyTree.node) {
    return [anyTree.node];
  }
  const anyInput = input as unknown as {
    mainNode?: NodeKey;
    main?: NodeKey;
    node?: NodeKey;
  };
  if (anyInput.mainNode) {
    return [anyInput.mainNode];
  }
  if (anyInput.main) {
    return [anyInput.main];
  }
  if (anyInput.node) {
    return [anyInput.node];
  }
  return [DEFAULT_MAIN_NODE];
}

function computeClaimId(
  template: ClaimTemplateId,
  scope: { nodes: NodeKey[]; from: string; to: string },
  evidenceIds: string[],
): string {
  const sortedEvidence = [...evidenceIds].sort();
  const sortedNodes = [...scope.nodes].sort((a, b) => {
    if (a.hostId !== b.hostId) {
      return a.hostId < b.hostId ? -1 : 1;
    }
    return a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0;
  });
  const payload = JSON.stringify({
    template,
    scope: {
      from: scope.from,
      nodes: sortedNodes,
      to: scope.to,
    },
    evidence: sortedEvidence,
  });
  return createHash("sha256")
    .update(payload, "utf8")
    .digest("hex")
    .slice(0, 16);
}

/** Deterministic copy: fixed key order, no shared references with the tracker. */
function copySkillUsage(
  snapshot: SkillUsageSnapshot | null,
): SkillUsageSnapshot | null {
  if (snapshot === null) return null;
  return {
    since: snapshot.since,
    events: snapshot.events,
    loadCalls: snapshot.loadCalls,
    noMatchCalls: snapshot.noMatchCalls,
    bodyReturns: snapshot.bodyReturns,
    dedupedReturns: snapshot.dedupedReturns,
    estimatedTokens: snapshot.estimatedTokens,
    selectedNotLoaded: snapshot.selectedNotLoaded,
    workflows: snapshot.workflows,
    guides: snapshot.guides,
    skillsTotal: snapshot.skillsTotal,
    skills: snapshot.skills.map((skill) => ({
      id: skill.id,
      returns: skill.returns,
      firstAt: skill.firstAt,
      via: [...skill.via],
    })),
  };
}

/** The stored form of a direct-file skill read: `skill-` plus 8 hex digits. */
const HASHED_HOST_SKILL_ID = /^skill-[0-9a-f]{8}$/;

/**
 * Host ids are path-derived and never checked against the registry, so an id
 * that is not plainly safe is replaced by a stable hash of itself.
 */
function sanitizeHostSkillId(rawId: string): string {
  if (SAFE_HOST_SKILL_ID_REGEX.test(rawId)) {
    return rawId;
  }
  const hash = createHash("sha256")
    .update(rawId, "utf8")
    .digest("hex")
    .slice(0, 8);
  return `skill-${hash}`;
}

function compareHostSkillEntries(
  a: { id: string; reads: number },
  b: { id: string; reads: number },
): number {
  if (a.reads !== b.reads) {
    return b.reads - a.reads;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Deterministic copy of the tree's host-mechanism skill reads. Null only when
 * the tree is null or no node was measured: a measured tree with zero reads is
 * a real zero, so it yields a zero summary and a `host-skill-reads` claim.
 */
function buildHostSkills(tree: TreeAggregate | null): HostSkillSummary | null {
  if (tree === null) return null;
  const measuredNodes = tree.skillLoad.nodes.filter((node) => node.measured);
  if (measuredNodes.length === 0) return null;

  const perSkill = new Map<string, number>();
  let total = 0;
  // A direct-file read stores only `skill-<hash of its id>`, so the same skill
  // also read as `skill://<id>` appears under a second key. Fold the hashed reads
  // into the named entry that produces the same hash instead of counting the
  // skill twice.
  const namedByHashedId = new Map<string, string>();
  for (const [rawId, count] of Object.entries(tree.hostSkillReads)) {
    if (!Number.isFinite(count) || count <= 0) continue;
    if (HASHED_HOST_SKILL_ID.test(rawId)) continue;
    namedByHashedId.set(
      `skill-${createHash("sha256").update(rawId, "utf8").digest("hex").slice(0, 8)}`,
      sanitizeHostSkillId(rawId),
    );
  }
  for (const [rawId, count] of Object.entries(tree.hostSkillReads)) {
    if (!Number.isFinite(count) || count <= 0) continue;
    const id = sanitizeHostSkillId(rawId);
    const named = HASHED_HOST_SKILL_ID.test(id)
      ? namedByHashedId.get(id)
      : undefined;
    const target = named ?? id;
    perSkill.set(target, (perSkill.get(target) ?? 0) + count);
    total += count;
  }

  const top = Array.from(perSkill.entries())
    .map(([id, reads]) => ({ id, reads }))
    .sort(compareHostSkillEntries)
    .slice(0, MAX_TOP_HOST_SKILLS);

  return { total, unique: perSkill.size, top };
}

/** First eight characters of a safe session id, else a stable hashed label. */
export function deriveSessionLabel(
  mainSessionId: string | null,
): string | null {
  if (mainSessionId === null) return null;
  if (SAFE_SESSION_ID_REGEX.test(mainSessionId)) {
    return mainSessionId.slice(0, 8);
  }
  const hash = createHash("sha256")
    .update(mainSessionId, "utf8")
    .digest("hex")
    .slice(0, 8);
  return `session-${hash}`;
}

/** Every sanitized day-model cell, unsorted. */
function collectCells(tree: TreeAggregate | null): LedgerCell[] {
  if (tree === null) return [];
  return Object.entries(tree.series.byDayModel).map(([rawKey, cell]) => ({
    key: sanitizeCellKey(rawKey),
    turns: cell.turns,
    errorStops: cell.errorStops,
    costCents: Math.round(cell.costUnits * 100),
  }));
}

function compareCellTurns(a: LedgerCell, b: LedgerCell): number {
  if (b.turns !== a.turns) return b.turns - a.turns;
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

/** A cell named by a claim value stays in the ledger even outside the top 50. */
function ensureCellListed(
  cells: LedgerCell[],
  allCells: LedgerCell[],
  key: string,
): void {
  if (cells.some((cell) => cell.key === key)) return;
  const source = allCells.find((cell) => cell.key === key);
  if (source !== undefined) cells.push({ ...source });
}

function addCellEvidence(
  cells: LedgerCell[],
  evidence: Record<EvidenceId, { kind: "aggregate"; value: number | string }>,
): void {
  for (const cell of cells) {
    evidence[`agg:cell:${cell.key}:turns`] = {
      kind: "aggregate",
      value: cell.turns,
    };
    evidence[`agg:cell:${cell.key}:errorStops`] = {
      kind: "aggregate",
      value: cell.errorStops,
    };
    evidence[`agg:cell:${cell.key}:costCents`] = {
      kind: "aggregate",
      value: cell.costCents,
    };
  }
}

/** Tool names are file-derived; anything outside the safe shape is hashed. */
function sanitizeToolName(tool: string): string {
  if (SAFE_TOOL_NAME_REGEX.test(tool)) return tool;
  const hash = createHash("sha256")
    .update(tool, "utf8")
    .digest("hex")
    .slice(0, 8);
  return `tool-${hash}`;
}

function buildLedgerModels(tree: TreeAggregate | null): LedgerModel[] {
  if (tree === null) return [];
  const modelMap = new Map<
    string,
    {
      model: string;
      turns: number;
      errorStops: number;
      costRaw: number;
      inputTokens: number;
      outputTokens: number;
      cacheReadTokens: number;
    }
  >();

  for (const [rawKey, cell] of Object.entries(tree.series.byDayModel)) {
    const pipeIdx = rawKey.indexOf("|");
    const rawModel = pipeIdx === -1 ? rawKey : rawKey.slice(pipeIdx + 1);
    const model = sanitizeModel(rawModel);
    const existing = modelMap.get(model);
    const inputTokens =
      "inputTokens" in cell && typeof cell.inputTokens === "number"
        ? cell.inputTokens
        : 0;
    const outputTokens =
      "outputTokens" in cell && typeof cell.outputTokens === "number"
        ? cell.outputTokens
        : 0;
    const cacheReadTokens =
      "cacheReadTokens" in cell && typeof cell.cacheReadTokens === "number"
        ? cell.cacheReadTokens
        : 0;

    if (existing) {
      existing.turns += cell.turns;
      existing.errorStops += cell.errorStops;
      existing.costRaw += cell.costUnits ?? 0;
      existing.inputTokens += inputTokens;
      existing.outputTokens += outputTokens;
      existing.cacheReadTokens += cacheReadTokens;
    } else {
      modelMap.set(model, {
        model,
        turns: cell.turns,
        errorStops: cell.errorStops,
        costRaw: cell.costUnits ?? 0,
        inputTokens,
        outputTokens,
        cacheReadTokens,
      });
    }
  }

  return Array.from(modelMap.values())
    .map((entry) => ({
      model: entry.model,
      turns: entry.turns,
      costCents: Math.round(entry.costRaw * 100),
      inputTokens: entry.inputTokens,
      outputTokens: entry.outputTokens,
      cacheReadTokens: entry.cacheReadTokens,
      errorStops: entry.errorStops,
    }))
    .sort((a, b) => {
      if (b.costCents !== a.costCents) return b.costCents - a.costCents;
      return a.model < b.model ? -1 : a.model > b.model ? 1 : 0;
    })
    .slice(0, 20);
}

function compareDayStrings(a: string, b: string): number {
  if (a === b) return 0;
  if (a === "unknown-day") return 1;
  if (b === "unknown-day") return -1;
  return a < b ? -1 : 1;
}

function buildLedgerDays(tree: TreeAggregate | null): LedgerDay[] {
  if (tree === null) return [];
  const dayMap = new Map<
    string,
    {
      day: string;
      turns: number;
      errorStops: number;
      costRaw: number;
    }
  >();

  for (const [rawKey, cell] of Object.entries(tree.series.byDayModel)) {
    const pipeIdx = rawKey.indexOf("|");
    const rawDay = pipeIdx === -1 ? "unknown-day" : rawKey.slice(0, pipeIdx);
    const day = sanitizeDay(rawDay);
    const existing = dayMap.get(day);
    if (existing) {
      existing.turns += cell.turns;
      existing.errorStops += cell.errorStops;
      existing.costRaw += cell.costUnits ?? 0;
    } else {
      dayMap.set(day, {
        day,
        turns: cell.turns,
        errorStops: cell.errorStops,
        costRaw: cell.costUnits ?? 0,
      });
    }
  }

  let dayEntries: LedgerDay[] = Array.from(dayMap.values()).map((entry) => ({
    day: entry.day,
    turns: entry.turns,
    costCents: Math.round(entry.costRaw * 100),
    errorStops: entry.errorStops,
  }));

  if (dayEntries.length > 62) {
    dayEntries.sort((a, b) => {
      if (b.turns !== a.turns) return b.turns - a.turns;
      return compareDayStrings(a.day, b.day);
    });
    dayEntries = dayEntries.slice(0, 62);
  }

  return dayEntries.sort((a, b) => compareDayStrings(a.day, b.day));
}

function buildToolRows(tree: TreeAggregate | null): LedgerToolRow[] {
  if (tree === null) return [];
  const toolMap = new Map<
    string,
    { tool: string; calls: number; errors: number }
  >();

  for (const [rawTool, errors] of Object.entries(tree.toolErrors)) {
    if (!Number.isFinite(errors) || errors <= 0) continue;
    const tool = sanitizeToolName(rawTool);
    const calls = tree.toolCalls[rawTool] ?? 0;
    const existing = toolMap.get(tool);
    if (existing) {
      existing.errors += errors;
      existing.calls += calls;
    } else {
      toolMap.set(tool, { tool, calls, errors });
    }
  }

  return Array.from(toolMap.values())
    .sort((a, b) => {
      if (b.errors !== a.errors) return b.errors - a.errors;
      if (b.calls !== a.calls) return b.calls - a.calls;
      return a.tool < b.tool ? -1 : a.tool > b.tool ? 1 : 0;
    })
    .slice(0, 10);
}

export const SAFE_PERMISSION_NAME_REGEX = /^[A-Za-z0-9._ -]{1,32}$/;

function hasPermissionRequests(
  node: NodeUsage,
): node is NodeUsage & { permissionRequests: PermissionRequestStats } {
  return (
    "permissionRequests" in node &&
    node.permissionRequests !== null &&
    typeof node.permissionRequests === "object"
  );
}

function comparePermissionRows(
  a: LedgerPermissionRow,
  b: LedgerPermissionRow,
): number {
  if (b.asked !== a.asked) {
    return b.asked - a.asked;
  }
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}
function comparePermissionCommands(
  a: LedgerPermissionCommand,
  b: LedgerPermissionCommand,
): number {
  const aDenied = a.deny > 0;
  const bDenied = b.deny > 0;
  if (aDenied !== bDenied) {
    return aDenied ? -1 : 1;
  }
  if (b.asked !== a.asked) {
    return b.asked - a.asked;
  }
  if (a.text !== b.text) {
    return a.text < b.text ? -1 : 1;
  }
  if (a.tool !== b.tool) {
    return a.tool < b.tool ? -1 : 1;
  }
  return a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0;
}

/**
 * Matches C0/C1 control characters other than \t (0x09) and \n (0x0a).
 * Built from code points so the source has no raw control escapes.
 */
const COMMAND_CONTROL_CHARACTERS = new RegExp(
  `[${String.fromCharCode(0x00)}-${String.fromCharCode(0x08)}${String.fromCharCode(0x0b)}-${String.fromCharCode(0x1f)}${String.fromCharCode(0x7f)}-${String.fromCharCode(0x9f)}]`,
);

type PermissionRequestsBuildResult = {
  permissionRequests: LedgerPermissionRequests;
  claimValues: {
    bashAsked: number;
    allowed: number;
    denied: number;
    otherVerdict: number;
  };
};

function buildLedgerPermissionRequests(
  tree: TreeAggregate | null,
): PermissionRequestsBuildResult | null {
  if (tree === null || !Array.isArray(tree.nodes) || tree.nodes.length === 0) {
    return null;
  }

  let totalAsked = 0;
  let totalAnswered = 0;
  let totalAnsweredWithoutRequest = 0;
  let totalAgentsAsked = 0;
  let sourceNotifications = 0;
  let sourceToolApprovals = 0;
  let sourceJoined = 0;
  let hasSources = false;
  let approverLocal = 0;
  let approverExtension = 0;
  let approverUnknown = 0;
  let hasApprovers = false;
  let overlapUnresolved: boolean;
  // Tree-wide residual identity rows per ingest channel, before any event-level
  // deduplication replaces the raw node totals.
  let rawNotificationOnly = 0;
  let rawApprovalOnly = 0;

  let totalCommandsOmitted = 0;
  const mergedTools = new Map<
    string,
    {
      asked: number;
      allow: number;
      deny: number;
      other: number;
      unanswered: number;
    }
  >();
  const mergedPrograms = new Map<
    string,
    {
      asked: number;
      allow: number;
      deny: number;
      other: number;
      unanswered: number;
    }
  >();
  const mergedCommands = new Map<string, LedgerPermissionCommand>();

  for (const node of tree.nodes) {
    if (!hasPermissionRequests(node)) continue;
    const stats = node.permissionRequests;
    totalAsked += stats.asked ?? 0;
    totalAnswered += stats.answered ?? 0;
    totalAnsweredWithoutRequest += stats.answeredWithoutRequest ?? 0;
    totalAgentsAsked += stats.agentsAsked ?? 0;
    totalCommandsOmitted += stats.commandsOmitted ?? 0;
    if (stats.sources) {
      hasSources = true;
      const notifications = stats.sources.notifications ?? 0;
      const toolApprovals = stats.sources.toolApprovals ?? 0;
      const joined = stats.sources.joined ?? 0;
      sourceNotifications += notifications;
      sourceToolApprovals += toolApprovals;
      sourceJoined += joined;
      // A node may hold only one source for a request whose other source lives
      // in another node, so the residual per channel is the tree-wide evidence.
      rawNotificationOnly += Math.max(0, notifications - joined);
      rawApprovalOnly += Math.max(0, toolApprovals - joined);
    }
    if (stats.approvers) {
      hasApprovers = true;
      approverLocal += stats.approvers.local ?? 0;
      approverExtension += stats.approvers.extension ?? 0;
      approverUnknown += stats.approvers.unknown ?? 0;
    }

    if (stats.tools && typeof stats.tools === "object") {
      for (const [rawName, tally] of Object.entries(stats.tools)) {
        if (!tally || typeof tally !== "object") continue;
        const name = SAFE_PERMISSION_NAME_REGEX.test(rawName)
          ? rawName
          : "other";
        const existing = mergedTools.get(name) ?? {
          asked: 0,
          allow: 0,
          deny: 0,
          other: 0,
          unanswered: 0,
        };
        existing.asked += tally.asked ?? 0;
        existing.allow += tally.allow ?? 0;
        existing.deny += tally.deny ?? 0;
        existing.other += tally.other ?? 0;
        existing.unanswered += tally.unanswered ?? 0;
        mergedTools.set(name, existing);
      }
    }

    if (stats.programs && typeof stats.programs === "object") {
      for (const [rawName, tally] of Object.entries(stats.programs)) {
        if (!tally || typeof tally !== "object") continue;
        const name = SAFE_PERMISSION_NAME_REGEX.test(rawName)
          ? rawName
          : "other";
        const existing = mergedPrograms.get(name) ?? {
          asked: 0,
          allow: 0,
          deny: 0,
          other: 0,
          unanswered: 0,
        };
        existing.asked += tally.asked ?? 0;
        existing.allow += tally.allow ?? 0;
        existing.deny += tally.deny ?? 0;
        existing.other += tally.other ?? 0;
        existing.unanswered += tally.unanswered ?? 0;
        mergedPrograms.set(name, existing);
      }
    }

    if (stats.commands && typeof stats.commands === "object") {
      for (const entry of Object.values(stats.commands)) {
        if (!entry || typeof entry !== "object") continue;
        if (
          typeof entry.text !== "string" ||
          typeof entry.tool !== "string" ||
          typeof entry.kind !== "string"
        ) {
          continue;
        }
        const tally = entry.tally;
        if (!tally || typeof tally !== "object") continue;
        const tool = SAFE_PERMISSION_NAME_REGEX.test(entry.tool)
          ? entry.tool
          : "other";
        const kind = SAFE_PERMISSION_NAME_REGEX.test(entry.kind)
          ? entry.kind
          : "other";
        const key = `${tool}\0${kind}\0${entry.text}`;
        const existing = mergedCommands.get(key) ?? {
          text: entry.text,
          tool,
          kind,
          asked: 0,
          allow: 0,
          deny: 0,
          other: 0,
          unmatchedObservations: 0,
        };
        existing.asked += tally.asked ?? 0;
        existing.allow += tally.allow ?? 0;
        existing.deny += tally.deny ?? 0;
        existing.other += tally.other ?? 0;
        existing.unmatchedObservations += tally.unanswered ?? 0;
        mergedCommands.set(key, existing);
      }
    }
  }
  const permissionEvents = deduplicatePermissionEvents(tree);
  const eventEvidenceComplete = tree.nodes.every(
    (node) =>
      node.permissionCapture === "captured" &&
      node.permissionRequestEvents !== undefined &&
      node.permissionRequestEvents.length >=
        node.permissionRequests.asked +
          node.permissionRequests.answeredWithoutRequest,
  );
  if (eventEvidenceComplete) {
    totalAsked = 0;
    totalAnswered = 0;
    totalAnsweredWithoutRequest = 0;
    mergedTools.clear();
    mergedPrograms.clear();
    const actors = new Set<string>();
    let dedupNotifications = 0;
    let dedupToolApprovals = 0;
    let dedupJoined = 0;
    let dedupNotificationOnly = 0;
    let dedupApprovalOnly = 0;
    let sourcesClassified = true;
    let dedupApproverLocal = 0;
    let dedupApproverExtension = 0;
    let dedupApproverUnknown = 0;
    let dedupHasApprovers = false;
    for (const event of permissionEvents) {
      if (!event.observedRequest) {
        if (event.verdict !== null) totalAnsweredWithoutRequest += 1;
        continue;
      }
      totalAsked += 1;
      actors.add(event.actorKey);
      if (event.source === "both") {
        dedupNotifications += 1;
        dedupToolApprovals += 1;
        dedupJoined += 1;
      } else if (event.source === "notification") {
        dedupNotifications += 1;
        dedupNotificationOnly += 1;
      } else if (event.source === "approval") {
        dedupToolApprovals += 1;
        dedupApprovalOnly += 1;
      } else {
        sourcesClassified = false;
      }
      if (event.verdict !== null && event.hostBy !== undefined) {
        dedupHasApprovers = true;
        if (event.hostBy === "local") dedupApproverLocal += 1;
        else if (event.hostBy === "extension") dedupApproverExtension += 1;
        else dedupApproverUnknown += 1;
      }
      const tool = SAFE_PERMISSION_NAME_REGEX.test(event.tool)
        ? event.tool
        : "other";
      const program =
        event.program !== null && SAFE_PERMISSION_NAME_REGEX.test(event.program)
          ? event.program
          : null;
      const toolTally = mergedTools.get(tool) ?? {
        asked: 0,
        allow: 0,
        deny: 0,
        other: 0,
        unanswered: 0,
      };
      const programTally =
        program === null
          ? null
          : (mergedPrograms.get(program) ?? {
              asked: 0,
              allow: 0,
              deny: 0,
              other: 0,
              unanswered: 0,
            });
      toolTally.asked += 1;
      if (programTally !== null) programTally.asked += 1;
      if (event.verdict === "allow") {
        toolTally.allow += 1;
        if (programTally !== null) programTally.allow += 1;
        totalAnswered += 1;
      } else if (event.verdict === "deny") {
        toolTally.deny += 1;
        if (programTally !== null) programTally.deny += 1;
        totalAnswered += 1;
      } else if (event.verdict === "other") {
        toolTally.other += 1;
        if (programTally !== null) programTally.other += 1;
        totalAnswered += 1;
      }
      mergedTools.set(tool, toolTally);
      if (program !== null && programTally !== null) {
        mergedPrograms.set(program, programTally);
      }
    }
    // Source and approver channels describe observation channels. Rebuild them
    // from the same deduplicated identities so a shared request is not counted
    // once per node; if a legacy event has no channel, keep the raw node sums.
    if (sourcesClassified) {
      sourceNotifications = dedupNotifications;
      sourceToolApprovals = dedupToolApprovals;
      sourceJoined = dedupJoined;
      hasSources = dedupNotifications > 0 || dedupToolApprovals > 0;
      // Unshared notification-only and tool-approval-only requests may be the
      // same request, so no combined total may be presented for them.
      overlapUnresolved = dedupNotificationOnly > 0 && dedupApprovalOnly > 0;
    } else {
      // Legacy events carry no channel: fall back to the raw node residuals.
      overlapUnresolved = rawNotificationOnly > 0 && rawApprovalOnly > 0;
    }
    if (dedupHasApprovers) {
      approverLocal = dedupApproverLocal;
      approverExtension = dedupApproverExtension;
      approverUnknown = dedupApproverUnknown;
      hasApprovers = true;
    }
    totalAgentsAsked = actors.size;
    for (const tally of [...mergedTools.values(), ...mergedPrograms.values()]) {
      tally.unanswered = Math.max(
        0,
        tally.asked - tally.allow - tally.deny - tally.other,
      );
    }
  } else {
    // Incomplete event capture keeps raw node totals, where one node may hold
    // only the notification and another only the approval of one request.
    overlapUnresolved = rawNotificationOnly > 0 && rawApprovalOnly > 0;
  }

  if (totalAsked === 0 && totalAnsweredWithoutRequest === 0) {
    return null;
  }

  const distinctPrograms = mergedPrograms.size;
  const distinctCommands = mergedCommands.size;
  const unanswered = Math.max(0, totalAsked - totalAnswered);

  let allowed = 0;
  let denied = 0;
  let otherVerdict = 0;
  for (const tally of mergedTools.values()) {
    allowed += tally.allow;
    denied += tally.deny;
    otherVerdict += tally.other;
  }

  let bashAsked = 0;
  for (const tally of mergedPrograms.values()) {
    bashAsked += tally.asked;
  }

  const tools: LedgerPermissionRow[] = Array.from(mergedTools.entries())
    .map(([name, tally]) => ({
      name,
      asked: tally.asked,
      allow: tally.allow,
      deny: tally.deny,
      other: tally.other,
      unanswered: tally.unanswered,
    }))
    .sort(comparePermissionRows)
    .slice(0, 10);

  const programs: LedgerPermissionRow[] = Array.from(mergedPrograms.entries())
    .map(([name, tally]) => ({
      name,
      asked: tally.asked,
      allow: tally.allow,
      deny: tally.deny,
      other: tally.other,
      unanswered: tally.unanswered,
    }))
    .sort(comparePermissionRows)
    .slice(0, 15);

  const commands: LedgerPermissionCommand[] = Array.from(
    mergedCommands.values(),
  )
    .sort(comparePermissionCommands)
    .slice(0, 50);

  return {
    permissionRequests: {
      asked: totalAsked,
      answered: totalAnswered,
      unanswered,
      answeredWithoutRequest: totalAnsweredWithoutRequest,
      agentsAsked: totalAgentsAsked,
      tools,
      programs,
      distinctPrograms,
      requestCountsBasis: eventEvidenceComplete
        ? "deduplicated-events"
        : "raw-observations-may-duplicate",
      commandCountsBasis: "raw-observations-may-duplicate",
      commands,
      distinctCommands,
      commandsOmitted: totalCommandsOmitted,
      ...(hasSources
        ? {
            sources: {
              notifications: sourceNotifications,
              toolApprovals: sourceToolApprovals,
              joined: sourceJoined,
            },
          }
        : {}),
      ...(hasApprovers
        ? {
            approvers: {
              local: approverLocal,
              extension: approverExtension,
              unknown: approverUnknown,
            },
          }
        : {}),
      ...(overlapUnresolved ? { overlapUnresolved: true } : {}),
    },
    claimValues: {
      bashAsked,
      allowed,
      denied,
      otherVerdict,
    },
  };
}

/**
 * Every numeric claim value carries its own aggregate evidence entry, and the
 * claim's supporting list names it, so a reader can resolve the number.
 */
function addClaimValueEvidence(
  template: ClaimTemplateId,
  values: Record<string, number | string>,
  supporting: EvidenceId[],
  evidence: Record<EvidenceId, { kind: "aggregate"; value: number | string }>,
): void {
  for (const [key, value] of Object.entries(values)) {
    if (typeof value !== "number") continue;
    const id = `agg:claim:${template}:${key}`;
    evidence[id] = { kind: "aggregate", value };
    supporting.push(id);
  }
}

function sameHostSkills(
  a: HostSkillSummary | null,
  b: HostSkillSummary | null,
): boolean {
  if (a === null || b === null) return a === b;
  if (!Array.isArray(a.top) || !Array.isArray(b.top)) return false;
  if (a.total !== b.total || a.unique !== b.unique) return false;
  if (a.top.length !== b.top.length) return false;
  for (let index = 0; index < a.top.length; index += 1) {
    const left = a.top[index];
    const right = b.top[index];
    if (!left || !right) return false;
    if (left.id !== right.id || left.reads !== right.reads) return false;
  }
  return true;
}

function buildLedgerLookups(nodes: NodeUsage[]): LedgerLookups {
  const mainNode = nodes.find((n) => n.ordinal === 0) ?? nodes[0];

  const tools: LedgerLookupTool[] = [];
  for (const toolName of LOOKUP_TOOLS) {
    let calls = 0;
    let noMatchCalls = 0;
    let errorCalls = 0;
    let bodiesReturned = 0;
    let reusedBodies = 0;
    let mainCalls = 0;
    let workerCalls = 0;
    let unrecordedCalls = 0;

    for (const node of nodes) {
      const stats = node.lookups?.tools?.[toolName];
      if (!stats) continue;
      calls += stats.calls;
      noMatchCalls += stats.noMatchCalls;
      errorCalls += stats.errorCalls;
      bodiesReturned += stats.bodiesReturned;
      reusedBodies += stats.reusedBodies;
      unrecordedCalls += stats.unrecordedCalls ?? 0;

      const isMain = node.ordinal === 0 || node === mainNode;
      if (isMain) {
        mainCalls += stats.calls;
      } else {
        workerCalls += stats.calls;
      }
    }

    tools.push({
      tool: toolName,
      calls,
      noMatchCalls,
      errorCalls,
      bodiesReturned,
      reusedBodies,
      mainCalls,
      workerCalls,
      unrecordedCalls,
    });
  }

  const skillMap = new Map<
    string,
    { id: string; returns: number; mainReturns: number; workerReturns: number }
  >();

  for (const node of nodes) {
    const isMain = node.ordinal === 0 || node === mainNode;
    if (!node.lookups?.skills) continue;
    for (const [id, count] of Object.entries(node.lookups.skills)) {
      if (typeof count !== "number" || count <= 0) continue;
      let entry = skillMap.get(id);
      if (!entry) {
        entry = { id, returns: 0, mainReturns: 0, workerReturns: 0 };
        skillMap.set(id, entry);
      }
      entry.returns += count;
      if (isMain) {
        entry.mainReturns += count;
      } else {
        entry.workerReturns += count;
      }
    }
  }

  const distinctSkills = skillMap.size;

  const sortedSkills = Array.from(skillMap.values()).sort((a, b) => {
    if (b.returns !== a.returns) return b.returns - a.returns;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const skills = sortedSkills.slice(0, 30);
  const overflowSkills = sortedSkills.slice(30);

  let otherSkillReturns = overflowSkills.reduce((sum, s) => sum + s.returns, 0);
  for (const node of nodes) {
    otherSkillReturns += node.lookups?.otherReturns ?? 0;
  }

  let unvalidatedReturns = 0;
  for (const node of nodes) {
    unvalidatedReturns += node.lookups?.unvalidatedReturns ?? 0;
  }

  const capped = nodes.some((node) => node.lookups?.skillsCapped === true);

  return {
    tools,
    skills,
    distinctSkills,
    otherSkillReturns,
    unvalidatedReturns,
    capped,
  };
}

const VERSION_VALUE_REGEX = /^[vV]?[0-9][0-9A-Za-z.+_-]{0,63}$/;
/** Registry skill ids are exactly `category/skill`. */
const VERSIONED_SKILL_ID_REGEX =
  /^[A-Za-z0-9][A-Za-z0-9._-]{0,47}\/[A-Za-z0-9][A-Za-z0-9._-]{0,47}$/;
/** Workflow names are a single safe segment. */
const VERSIONED_WORKFLOW_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const MAX_VERSIONED_COMPONENTS = 64;

function sanitizeVersion(value: unknown): string | null {
  return typeof value === "string" && VERSION_VALUE_REGEX.test(value)
    ? value
    : null;
}

function collectVersioned(
  entries: readonly VersionedMetadataInput[] | undefined,
  idRegex: RegExp,
): { entries: VersionedMetadata[]; omitted: number } {
  const byId = new Map<string, VersionedMetadata>();
  let omitted = 0;
  for (const entry of entries ?? []) {
    if (
      entry === null ||
      typeof entry !== "object" ||
      typeof entry.id !== "string" ||
      !idRegex.test(entry.id)
    ) {
      omitted += 1;
      continue;
    }
    if (byId.size >= MAX_VERSIONED_COMPONENTS && !byId.has(entry.id)) {
      omitted += 1;
      continue;
    }
    const version = sanitizeVersion(entry.version);
    if (
      entry.version !== undefined &&
      entry.version !== null &&
      version === null
    ) {
      omitted += 1;
    }
    byId.set(entry.id, { id: entry.id, version });
  }
  return {
    entries: [...byId.values()].sort((left, right) =>
      left.id.localeCompare(right.id),
    ),
    omitted,
  };
}

function buildLedgerVersions(
  input: VersionMetadataInput | null | undefined,
  collectionMode: "native-files" | "tracker-only",
): LedgerVersions {
  if (input === null || input === undefined) {
    return {
      state: "not-measured",
      collectionMode,
      server: null,
      workflows: [],
      skills: [],
      tools: [],
      omitted: 0,
    };
  }
  const workflows = collectVersioned(
    input.workflows,
    VERSIONED_WORKFLOW_ID_REGEX,
  );
  const skills = collectVersioned(input.skills, VERSIONED_SKILL_ID_REGEX);
  const tools = collectVersioned(input.tools, SAFE_TOOL_NAME_REGEX);
  const server = sanitizeVersion(input.server);
  const serverOmitted =
    input.server !== undefined && input.server !== null && server === null
      ? 1
      : 0;
  return {
    state: "measured",
    collectionMode,
    server,
    workflows: workflows.entries,
    skills: skills.entries,
    tools: tools.entries,
    omitted: workflows.omitted + skills.omitted + tools.omitted + serverOmitted,
  };
}

function emptyLedgerOutcomeEvidence(): LedgerOutcomeEvidence {
  return {
    state: "not-measured",
    capture: null,
    attempts: 0,
    omitted: 0,
    complete: false,
    declared: { passed: 0, failed: 0, unknown: 0 },
    sources: {
      observed: 0,
      agentDeclaration: 0,
      attributedCorrection: 0,
      unknown: 0,
    },
    invocations: { ok: 0, error: 0, missing: 0 },
    retries: { total: 0, sameCheck: 0, differentCheck: 0, unresolvedCheck: 0 },
    verifications: {
      total: 0,
      separateActor: 0,
      sameActor: 0,
      checkMismatch: 0,
      unresolved: 0,
      declaredPassed: 0,
      declaredFailed: 0,
    },
  };
}

function buildLedgerOutcomeEvidence(
  evidence: OutcomeEvidence | null | undefined,
): LedgerOutcomeEvidence {
  const empty = emptyLedgerOutcomeEvidence();
  if (evidence === null || evidence === undefined) return empty;
  if (evidence.capture === "unavailable") {
    return {
      ...empty,
      capture: "unavailable",
      omitted: evidence.omitted,
    };
  }
  if (evidence.capture === "empty") {
    return {
      ...empty,
      state: "measured-empty",
      capture: "empty",
      omitted: evidence.omitted,
      complete: evidence.omitted === 0,
    };
  }

  const result = emptyLedgerOutcomeEvidence();
  result.state =
    evidence.capture === "invocation-only" ? "invocation-only" : "declared";
  result.capture = evidence.capture;
  result.attempts = evidence.attempts.length;
  result.omitted = evidence.omitted;
  result.invocations = { ...evidence.invocationCounts };
  result.complete = evidence.omitted === 0;
  for (const attempt of evidence.attempts) {
    switch (attempt.source) {
      case "observed-tool-result":
        result.sources.observed += 1;
        break;
      case "agent-declaration":
        result.sources.agentDeclaration += 1;
        break;
      case "attributed-correction":
        result.sources.attributedCorrection += 1;
        break;
      default:
        result.sources.unknown += 1;
        break;
    }
    result.declared[attempt.outcome] += 1;
  }

  for (const retry of linkRetries([evidence])) {
    result.retries.total += 1;
    if (retry.sameCheck === true) result.retries.sameCheck += 1;
    else if (retry.sameCheck === false) result.retries.differentCheck += 1;
    else result.retries.unresolvedCheck += 1;
  }
  for (const verification of linkVerifications([evidence])) {
    result.verifications.total += 1;
    switch (verification.independence) {
      case "independent":
        // Distinct declared actor refs only; this is not proof that the
        // verification was actually independent or trustworthy.
        result.verifications.separateActor += 1;
        break;
      case "same-actor":
        result.verifications.sameActor += 1;
        break;
      case "check-mismatch":
        result.verifications.checkMismatch += 1;
        break;
      default:
        result.verifications.unresolved += 1;
        break;
    }
    if (verification.outcome === "passed") {
      result.verifications.declaredPassed += 1;
    } else {
      result.verifications.declaredFailed += 1;
    }
  }
  return result;
}

function buildEvidenceCoverage(
  input: LedgerInput,
  treeCoverage: TreeCoverage,
  overallCoverage: "complete" | "partial",
  inventory: CoverageInventory | null,
): LedgerEvidenceCoverage {
  const tree = input.tree;
  const collection = input.collectionCoverage ?? null;
  const notMeasured =
    input.evidenceMode === "tracker-only" ||
    tree === null ||
    (inventory !== null && inventory.provenance === "none") ||
    collection?.enumeration === "not-measured";
  const provenance: EvidenceProvenance = notMeasured
    ? "not-measured"
    : inventory === null
      ? "inferred"
      : inventory.provenance === "observed-native"
        ? "observed-native"
        : "declared";
  const confidence: EvidenceEnumerationConfidence = notMeasured
    ? "not-measured"
    : collection !== null
      ? collection.enumeration
      : inventory?.known === true
        ? "complete"
        : "partial";
  const restricted = collection?.restricted ?? inventory?.restricted ?? 0;
  const unavailable = collection?.unavailable ?? inventory?.unavailable ?? 0;
  const missing = collection?.missing ?? inventory?.missing ?? 0;
  const remote = inventory?.remote ?? 0;
  const created = treeCoverage.agentsCreated;
  const read = treeCoverage.agentsRead;
  const detailedGaps = restricted + unavailable + missing + remote;
  const gapped = collection
    ? Math.max(0, collection.expected - collection.readable)
    : Math.max(0, created - read);
  // With a frozen collection projection, unlinked is the collector's own count.
  // Without one, keep the categories disjoint by treating unlinked as residual.
  const unlinked = collection
    ? input.unlinkedAgents
    : Math.max(0, gapped - Math.min(detailedGaps, gapped));
  const hostGapped = Math.max(
    0,
    treeCoverage.hostAgents.created - treeCoverage.hostAgents.read,
  );
  const skippedLines = tree?.skippedLines ?? 0;
  const known =
    collection !== null
      ? collection.enumeration === "complete"
      : inventory?.known === true;
  const partialReasons = new Set<EvidencePartialReason>();
  if (!notMeasured) {
    if (tree?.partialReason !== undefined) {
      partialReasons.add(tree.partialReason);
    }
    if (skippedLines > 0) {
      partialReasons.add("unreadable-lines");
    }
    if (
      gapped > 0 ||
      hostGapped > 0 ||
      detailedGaps > 0 ||
      unlinked > 0 ||
      input.unlinkedAgents > 0
    ) {
      partialReasons.add("inventory-gap");
    }
    if (inventory === null && collection === null) {
      // An inferred roster cannot certify complete spawn enumeration.
      partialReasons.add("inventory-gap");
    } else if (
      inventory !== null &&
      (!inventory.known ||
        inventory.read < inventory.expected ||
        detailedGaps > 0 ||
        inventory.unlinked > 0)
    ) {
      partialReasons.add("inventory-gap");
    }
    if (
      treeCoverage.hostAgents.truncated ||
      (collection?.truncatedBranches ?? 0) > 0
    ) {
      partialReasons.add("host-inventory-truncated");
    }
    const access = input.agentRecordAccess;
    if (
      access === "not-readable" ||
      ((access === "not-allowed" || access === "not-found") &&
        treeCoverage.hostAgents.read < treeCoverage.hostAgents.created)
    ) {
      partialReasons.add("agent-records-not-read");
    }
    if (confidence !== "complete" && partialReasons.size === 0) {
      partialReasons.add("coverage-partial");
    }
    if (overallCoverage === "partial" && partialReasons.size === 0) {
      partialReasons.add("coverage-partial");
    }
  }
  const collectionProjection: LedgerCollectionCoverage | null =
    collection === null
      ? null
      : {
          enumeration: collection.enumeration,
          selection: collection.selection,
          source: collection.source,
          expected: collection.expected,
          readable: collection.readable,
          missing: collection.missing,
          restricted: collection.restricted,
          unavailable: collection.unavailable,
          ambiguous: collection.ambiguous,
          truncatedBranches: collection.truncatedBranches,
        };
  return {
    root: input.rootVerification,
    confidence,
    provenance,
    known,
    state: notMeasured
      ? "not-measured"
      : confidence === "complete" && partialReasons.size === 0
        ? "complete"
        : "partial",
    descendants: {
      created,
      read,
      gapped,
      unlinked,
      restricted,
      unavailable,
      missing,
      remote,
    },
    hostAgents: {
      created: treeCoverage.hostAgents.created,
      read: treeCoverage.hostAgents.read,
      gapped: hostGapped,
      source: treeCoverage.hostAgents.source,
      truncated: treeCoverage.hostAgents.truncated,
    },
    partialReasons: [...partialReasons].sort(),
    ...(collectionProjection === null
      ? {}
      : { collection: collectionProjection }),
    captureFailures: {
      restrictedActors: restricted,
      unavailableActors: unavailable,
      missingActors: missing,
      remoteActors: remote,
      unlinkedActors: unlinked,
      truncatedHostInventory:
        treeCoverage.hostAgents.truncated ||
        (collection?.truncatedBranches ?? 0) > 0,
      skippedLines,
    },
  };
}

export function buildLedger(input: LedgerInput): Ledger {
  const tree = input.tree;
  const inventory = input.inventory ?? null;
  // Declared but unread or unlinked actors are an evidence gap, not a complete
  // delegation. Unknown inventory never certifies completeness either.
  const inventoryIncomplete =
    inventory !== null &&
    (!inventory.known ||
      inventory.read < inventory.expected ||
      inventory.missing > 0 ||
      inventory.restricted > 0 ||
      inventory.unavailable > 0 ||
      inventory.remote > 0 ||
      inventory.unlinked > 0);
  const isPartial =
    tree === null ||
    tree.coverage === "partial" ||
    input.evidenceMode === "tracker-only" ||
    inventoryIncomplete;
  const overallCoverage: "complete" | "partial" = isPartial
    ? "partial"
    : "complete";

  const folder: LedgerFolder | null =
    tree?.folder != null
      ? { name: tree.folder.name, parent: tree.folder.parent }
      : null;
  const lookups =
    tree !== null && Array.isArray(tree.nodes) && tree.nodes.length > 0
      ? buildLedgerLookups(tree.nodes)
      : null;

  const from = tree?.first ?? input.cutoff;
  const to = tree?.last ?? input.cutoff;
  const nodes = resolveNodes(input);
  const scope = { nodes, from, to };

  const claims: Claim[] = [];
  const evidence: Record<
    EvidenceId,
    { kind: "aggregate"; value: number | string }
  > = {};

  const session = deriveSessionLabel(input.mainSessionId);
  const label = input.label;
  const outcome = input.outcome;
  const models = buildLedgerModels(tree);
  const days = buildLedgerDays(tree);
  const toolRows = buildToolRows(tree);
  const permBuildResult = buildLedgerPermissionRequests(tree);
  const permissionRequests =
    permBuildResult !== null ? permBuildResult.permissionRequests : null;
  const permissionFriction = buildPermissionFriction(tree, {
    scopeIncomplete: inventoryIncomplete,
  });
  // One decision for the whole ledger. The uncapped per-node source sums and the
  // capped event stream can disagree, so either flag makes permission rows
  // possibly the same request everywhere: both stored flags agree, and combined
  // wait evidence is withheld rather than summed.
  const permissionOverlapUnresolved =
    permissionRequests?.overlapUnresolved === true ||
    permissionFriction?.overlapUnresolved === true;
  if (permissionOverlapUnresolved) {
    if (permissionRequests !== null) {
      permissionRequests.overlapUnresolved = true;
    }
    if (permissionFriction !== null) {
      permissionFriction.overlapUnresolved = true;
      // Withheld, not measured: one request seen on both channels is timed twice.
      permissionFriction.waitMs = null;
      permissionFriction.waitMeasuredRequests = 0;
    }
  }
  const allCells = collectCells(tree);
  // Claim-referenced cells may be appended past the cap before evidence is added.
  const cells = [...allCells].sort(compareCellTurns).slice(0, MAX_CELLS);
  const sessions = tree ? tree.sessions : 0;
  const fullyRead = tree ? tree.fullyRead : 0;
  const skippedLines = tree ? tree.skippedLines : 0;
  // Coverage claim counts created workers, excluding main; the roster includes it.
  const agentsCreated = inventory
    ? inventory.known
      ? Math.max(0, inventory.expected - 1)
      : Math.max(input.agentsCreated, inventory.unlinked)
    : input.agentsCreated;
  const sessionsLinked = inventory
    ? Math.max(0, inventory.linked - 1)
    : input.sessionsLinked;
  const unlinkedAgents = inventory ? inventory.unlinked : input.unlinkedAgents;
  const agentsRead = inventory
    ? Math.max(0, inventory.read - 1)
    : Math.max(0, agentsCreated - unlinkedAgents);
  const skillUsage = copySkillUsage(input.skillUsage);
  const sourceTreeCoverage = input.treeCoverage ?? {
    task: {
      created: agentsCreated,
      read: Math.max(0, agentsCreated - unlinkedAgents),
    },
    hostAgents: {
      created: 0,
      read: 0,
      source: "call-count" as const,
      truncated: false,
    },
  };
  const taskGapped = Math.max(
    0,
    sourceTreeCoverage.task.created - sourceTreeCoverage.task.read,
  );
  const hostAgentsGapped = Math.max(
    0,
    sourceTreeCoverage.hostAgents.created - sourceTreeCoverage.hostAgents.read,
  );
  const treeUnlinked = unlinkedAgents;
  const treeCoverage: TreeCoverage = {
    state:
      input.evidenceMode === "tracker-only"
        ? "not-measured"
        : tree === null ||
            taskGapped > 0 ||
            hostAgentsGapped > 0 ||
            treeUnlinked > 0 ||
            sourceTreeCoverage.hostAgents.truncated
          ? "partial"
          : "complete",
    agentsCreated:
      sourceTreeCoverage.task.created + sourceTreeCoverage.hostAgents.created,
    agentsRead:
      sourceTreeCoverage.task.read + sourceTreeCoverage.hostAgents.read,
    unlinked: treeUnlinked,
    task: { ...sourceTreeCoverage.task },
    hostAgents: { ...sourceTreeCoverage.hostAgents },
  };
  const hostSkills = buildHostSkills(tree);
  const mainSkillNode: NodeSkillLoad | null =
    tree === null || tree.skillLoad.nodes.length === 0
      ? null
      : tree.skillLoad.nodes[0];

  const coverageValues: Record<string, number | string> = {
    sessions,
    fullyRead,
    skippedLines,
    agentsCreated,
    sessionsLinked,
    unlinkedAgents,
    agentsRead,
  };
  if (inventory !== null) {
    coverageValues.inventoryKnown = inventory.known ? 1 : 0;
    coverageValues.inventoryProvenance = inventory.provenance;
    coverageValues.restrictedActors = inventory.restricted;
    coverageValues.unavailableActors = inventory.unavailable;
    coverageValues.remoteActors = inventory.remote;
    coverageValues.missingActors = inventory.missing;
  }

  const treeErrorStops =
    tree === null
      ? 0
      : (tree.stopReasons["error"] ??
        Object.values(tree.series.byDayModel).reduce(
          (sum, cell) => sum + cell.errorStops,
          0,
        ));

  let failedToolCalls = 0;
  if (tree !== null) {
    for (const count of Object.values(tree.toolErrors)) {
      failedToolCalls += count;
    }
  }

  // Metrics the error-stop claim is projected from; any undercounting one flags the claim.
  const errorStopCompleteness =
    tree !== null &&
    (["assistantTurns", "byDayModel", "toolErrors"] as const).some(
      (key) =>
        tree.metricCompleteness[key] === "may-undercount-by-skipped-lines",
    )
      ? "may-undercount-by-skipped-lines"
      : "complete";

  const coverageSupporting: EvidenceId[] = [];
  addClaimValueEvidence(
    "coverage",
    coverageValues,
    coverageSupporting,
    evidence,
  );

  claims.push({
    id: computeClaimId("coverage", scope, coverageSupporting),
    type: "observation",
    template: "coverage",
    values: coverageValues,
    scope,
    coverage: overallCoverage,
    supporting: coverageSupporting,
    contradicting: [],
    basedOn: [],
  });

  const delegationValues: Record<string, number | string> = {
    agentsCreated: treeCoverage.agentsCreated,
    agentsRead: treeCoverage.agentsRead,
    unlinkedAgents: treeCoverage.unlinked,
    taskCreated: treeCoverage.task.created,
    taskRead: treeCoverage.task.read,
    hostAgentsCreated: treeCoverage.hostAgents.created,
    hostAgentsRead: treeCoverage.hostAgents.read,
  };
  const delegationSupporting: EvidenceId[] = [];
  addClaimValueEvidence(
    "delegation-accounting",
    delegationValues,
    delegationSupporting,
    evidence,
  );
  claims.push({
    id: computeClaimId("delegation-accounting", scope, delegationSupporting),
    type: "observation",
    template: "delegation-accounting",
    values: delegationValues,
    scope,
    denominator: {
      count: treeCoverage.agentsCreated,
      unit: "observed creation calls; unsuccessful calls may be included",
    },
    coverage: overallCoverage,
    supporting: delegationSupporting,
    contradicting: [],
    basedOn: [],
  });

  if (tree !== null && tree.assistantTurns > 0) {
    const turns = tree.assistantTurns;
    const cellCount = Object.keys(tree.series.byDayModel).length;

    const supporting: EvidenceId[] = [
      "agg:tree:errorStops",
      "agg:tree:assistantTurns",
    ];

    evidence["agg:tree:errorStops"] = {
      kind: "aggregate",
      value: treeErrorStops,
    };
    evidence["agg:tree:assistantTurns"] = {
      kind: "aggregate",
      value: turns,
    };

    const errorStopValues: Record<string, number | string> = {
      errorStops: treeErrorStops,
      turns,
      cellCount,
      completeness: errorStopCompleteness,
    };

    const eligibleCells: Array<{
      rawKey: string;
      turns: number;
      errorStops: number;
      rate: number;
    }> = [];

    for (const [rawKey, cell] of Object.entries(tree.series.byDayModel)) {
      if (cell.turns >= 5) {
        eligibleCells.push({
          rawKey,
          turns: cell.turns,
          errorStops: cell.errorStops,
          rate: cell.errorStops / cell.turns,
        });
      }
    }

    if (eligibleCells.length > 0) {
      eligibleCells.sort((a, b) => {
        if (b.rate !== a.rate) {
          return b.rate - a.rate;
        }
        if (b.turns !== a.turns) {
          return b.turns - a.turns;
        }
        return a.rawKey < b.rawKey ? -1 : a.rawKey > b.rawKey ? 1 : 0;
      });
    }

    // The busiest cell carries the most error stops (ties: more turns, then key
    // asc). Zero stops is a real zero, so it names no cell at all.
    let busiest: LedgerCell | null = null;
    for (const cell of allCells) {
      if (cell.errorStops <= 0) continue;
      const better =
        busiest === null ||
        cell.errorStops > busiest.errorStops ||
        (cell.errorStops === busiest.errorStops &&
          (cell.turns > busiest.turns ||
            (cell.turns === busiest.turns && cell.key < busiest.key)));
      if (better) busiest = cell;
    }

    if (treeErrorStops > 0) {
      const top = eligibleCells.length > 0 ? eligibleCells[0] : null;
      // A top-rate cell with zero stops would read as a finding it is not.
      if (top !== null && top.errorStops > 0) {
        const sanitizedKey = sanitizeCellKey(top.rawKey);
        errorStopValues.topCell = sanitizedKey;
        errorStopValues.topCellErrorStops = top.errorStops;
        errorStopValues.topCellTurns = top.turns;
        ensureCellListed(cells, allCells, sanitizedKey);
        supporting.push(
          `agg:cell:${sanitizedKey}:errorStops`,
          `agg:cell:${sanitizedKey}:turns`,
        );
      }
      if (busiest !== null) {
        errorStopValues.busiestCell = busiest.key;
        errorStopValues.busiestCellErrorStops = busiest.errorStops;
        errorStopValues.busiestCellTurns = busiest.turns;
        ensureCellListed(cells, allCells, busiest.key);
        const busiestErrorEvId = `agg:cell:${busiest.key}:errorStops`;
        const busiestTurnsEvId = `agg:cell:${busiest.key}:turns`;
        if (!supporting.includes(busiestErrorEvId)) {
          supporting.push(busiestErrorEvId);
        }
        if (!supporting.includes(busiestTurnsEvId)) {
          supporting.push(busiestTurnsEvId);
        }
      }
    }

    addClaimValueEvidence(
      "error-stop-exposure",
      errorStopValues,
      supporting,
      evidence,
    );

    claims.push({
      id: computeClaimId("error-stop-exposure", scope, supporting),
      type: "observation",
      template: "error-stop-exposure",
      values: errorStopValues,
      scope,
      denominator: { count: turns, unit: "assistant turns" },
      coverage: overallCoverage,
      supporting,
      contradicting: [],
      basedOn: [],
    });
  }

  if (skillUsage !== null && skillUsage.loadCalls > 0) {
    const skillScope = {
      nodes,
      from: skillUsage.since,
      to: input.cutoff,
    };
    const skillSupporting: EvidenceId[] = [
      "agg:skills:loadCalls",
      "agg:skills:bodyReturns",
    ];
    evidence["agg:skills:loadCalls"] = {
      kind: "aggregate",
      value: skillUsage.loadCalls,
    };
    evidence["agg:skills:bodyReturns"] = {
      kind: "aggregate",
      value: skillUsage.bodyReturns,
    };

    const mainNodeFirst = tree?.nodes?.[0]?.first ?? null;
    const parsedSince =
      input.trackerSince !== null ? Date.parse(input.trackerSince) : NaN;
    const parsedFirst =
      mainNodeFirst !== null ? Date.parse(mainNodeFirst) : NaN;
    const isEarlyEnough =
      Number.isFinite(parsedSince) &&
      Number.isFinite(parsedFirst) &&
      parsedSince <= parsedFirst;

    // The tracker only sees this process, so its count equals the session total
    // only when the main session's bound calls match it exactly AND trackerSince
    // is not null and is earlier than or equal to the main session's first row timestamp.
    const trackerWindow =
      mainSkillNode !== null &&
      mainSkillNode.skillLoadCalls === skillUsage.loadCalls &&
      input.trackerSince !== null &&
      isEarlyEnough
        ? "matches-session"
        : "process-only";
    const skillValues: Record<string, number | string> = {
      loadCalls: skillUsage.loadCalls,
      skillsTotal: skillUsage.skillsTotal,
      bodyReturns: skillUsage.bodyReturns,
      dedupedReturns: skillUsage.dedupedReturns,
      estimatedTokens: skillUsage.estimatedTokens,
      noMatchCalls: skillUsage.noMatchCalls,
      selectedNotLoaded: skillUsage.selectedNotLoaded,
      workflows: skillUsage.workflows,
      guides: skillUsage.guides,
      trackerWindow,
    };
    addClaimValueEvidence(
      "skill-usage",
      skillValues,
      skillSupporting,
      evidence,
    );

    claims.push({
      id: computeClaimId("skill-usage", skillScope, skillSupporting),
      type: "observation",
      template: "skill-usage",
      values: skillValues,
      scope: skillScope,
      denominator: { count: skillUsage.loadCalls, unit: "skill lookup calls" },
      coverage: overallCoverage,
      supporting: skillSupporting,
      contradicting: [],
      basedOn: [],
    });
  }

  if (tree !== null) {
    const measuredNodes = tree.skillLoad.nodes.filter((node) => node.measured);
    if (measuredNodes.length > 0) {
      const sessionsWithSkillLoad = measuredNodes.filter(
        (node) => node.skillLoadCalls > 0,
      ).length;
      const timingSupporting: EvidenceId[] = [
        "agg:skills:measuredSessions",
        "agg:skills:sessionsWithSkillLoad",
      ];
      evidence["agg:skills:measuredSessions"] = {
        kind: "aggregate",
        value: measuredNodes.length,
      };
      evidence["agg:skills:sessionsWithSkillLoad"] = {
        kind: "aggregate",
        value: sessionsWithSkillLoad,
      };

      const timingValues: Record<string, number | string> = {
        sessions: tree.skillLoad.nodes.length + tree.skillLoad.omittedNodes,
        measuredSessions: measuredNodes.length,
        sessionsWithSkillLoad,
        sessionsWithoutSkillLoad: measuredNodes.length - sessionsWithSkillLoad,
        mainSkillLoadCalls:
          mainSkillNode === null ? 0 : mainSkillNode.skillLoadCalls,
        completeness:
          tree.metricCompleteness.skillLoad ===
          "may-undercount-by-skipped-lines"
            ? "may-undercount-by-skipped-lines"
            : "complete",
      };
      if (
        mainSkillNode !== null &&
        mainSkillNode.measured &&
        mainSkillNode.callsBeforeFirstSkillLoad !== null
      ) {
        timingValues.mainCallsBeforeFirstSkillLoad =
          mainSkillNode.callsBeforeFirstSkillLoad;
      }

      addClaimValueEvidence(
        "skill-trigger-timing",
        timingValues,
        timingSupporting,
        evidence,
      );

      claims.push({
        id: computeClaimId("skill-trigger-timing", scope, timingSupporting),
        type: "observation",
        template: "skill-trigger-timing",
        values: timingValues,
        scope,
        denominator: {
          count: measuredNodes.length,
          unit: "measured sessions",
        },
        coverage: overallCoverage,
        supporting: timingSupporting,
        contradicting: [],
        basedOn: [],
      });
    }
  }

  if (tree !== null && hostSkills !== null) {
    const measuredNodes = tree.skillLoad.nodes.filter((node) => node.measured);
    const sessionsWithHostRead = measuredNodes.filter(
      (node) => node.hostSkillReadCalls > 0,
    ).length;
    const sessionsWithAnySkillAccess = measuredNodes.filter(
      (node) => node.callsBeforeFirstSkillAccess !== null,
    ).length;

    const hostSupporting: EvidenceId[] = [
      "agg:hostSkills:readCalls",
      "agg:hostSkills:sessionsWithAnySkillAccess",
    ];
    evidence["agg:hostSkills:readCalls"] = {
      kind: "aggregate",
      value: hostSkills.total,
    };
    evidence["agg:hostSkills:sessionsWithAnySkillAccess"] = {
      kind: "aggregate",
      value: sessionsWithAnySkillAccess,
    };

    const hostValues: Record<string, number | string> = {
      readCalls: hostSkills.total,
      uniqueSkills: hostSkills.unique,
      sessionsWithHostRead,
      sessionsWithAnySkillAccess,
      measuredSessions: measuredNodes.length,
      completeness:
        tree.metricCompleteness.skillLoad === "may-undercount-by-skipped-lines"
          ? "may-undercount-by-skipped-lines"
          : "complete",
    };
    if (
      mainSkillNode !== null &&
      mainSkillNode.measured &&
      mainSkillNode.callsBeforeFirstSkillAccess !== null
    ) {
      hostValues.mainCallsBeforeFirstSkillAccess =
        mainSkillNode.callsBeforeFirstSkillAccess;
    }

    addClaimValueEvidence(
      "host-skill-reads",
      hostValues,
      hostSupporting,
      evidence,
    );

    claims.push({
      id: computeClaimId("host-skill-reads", scope, hostSupporting),
      type: "observation",
      template: "host-skill-reads",
      values: hostValues,
      scope,
      denominator: {
        count: measuredNodes.length,
        unit: "measured sessions",
      },
      coverage: overallCoverage,
      supporting: hostSupporting,
      contradicting: [],
      basedOn: [],
    });
  }

  if (tree !== null) {
    let toolCallCount = 0;
    for (const count of Object.values(tree.toolCalls)) {
      toolCallCount += count;
    }
    if (toolCallCount > 0) {
      const toolSupporting: EvidenceId[] = [
        "agg:tree:toolCalls",
        "agg:tree:toolErrors",
      ];
      evidence["agg:tree:toolCalls"] = {
        kind: "aggregate",
        value: toolCallCount,
      };
      evidence["agg:tree:toolErrors"] = {
        kind: "aggregate",
        value: failedToolCalls,
      };

      const toolValues: Record<string, number | string> = {
        toolCalls: toolCallCount,
        failedToolCalls,
        completeness: (["toolCalls", "toolErrors"] as const).some(
          (key) =>
            tree.metricCompleteness[key] === "may-undercount-by-skipped-lines",
        )
          ? "may-undercount-by-skipped-lines"
          : "complete",
      };

      if (failedToolCalls > 0) {
        toolValues.topErrorTools = Object.entries(tree.toolErrors)
          .filter(([, count]) => Number.isFinite(count) && count > 0)
          .map(([tool, count]) => ({ name: sanitizeToolName(tool), count }))
          .sort((a, b) => {
            if (b.count !== a.count) return b.count - a.count;
            return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
          })
          .slice(0, MAX_TOP_ERROR_TOOLS)
          .map((entry) => `${entry.name}:${entry.count}`)
          .join(",");
      }

      addClaimValueEvidence(
        "tool-errors",
        toolValues,
        toolSupporting,
        evidence,
      );

      claims.push({
        id: computeClaimId("tool-errors", scope, toolSupporting),
        type: "observation",
        template: "tool-errors",
        values: toolValues,
        scope,
        denominator: { count: toolCallCount, unit: "tool calls" },
        coverage: overallCoverage,
        supporting: toolSupporting,
        contradicting: [],
        basedOn: [],
      });
    }
  }
  const rawNodes = tree?.nodes ?? [];
  const agentLabelsByOrdinal = new Map<number, string>(
    rawNodes.map((node) => [
      node.ordinal,
      node.ordinal === 0 ? "main" : `worker-${node.ordinal}`,
    ]),
  );
  const mainNode = rawNodes.find((node) => node.ordinal === 0);
  const activity: LedgerActivity | null =
    tree?.activity === undefined || mainNode === undefined
      ? null
      : (() => {
          const attributionCounts = new Map<string, number>();
          for (const [rawKey, count] of Object.entries(
            tree.activity.userRows.byAttribution,
          )) {
            if (!Number.isSafeInteger(count) || count < 0) continue;
            const key = /^[a-z][a-z0-9_-]{0,31}$/.test(rawKey)
              ? rawKey
              : "other";
            attributionCounts.set(
              key,
              (attributionCounts.get(key) ?? 0) + count,
            );
          }
          const byAttribution = [...attributionCounts]
            .map(([key, count]) => ({ key, count }))
            .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
            .slice(0, 256);
          const stopCounts = new Map<string, number>();
          for (const [rawReason, count] of Object.entries(
            tree.activity.stopReasons,
          )) {
            if (!Number.isSafeInteger(count) || count <= 0) continue;
            const reason = /^[A-Za-z0-9._:-]{1,48}$/.test(rawReason)
              ? rawReason
              : "other";
            stopCounts.set(reason, (stopCounts.get(reason) ?? 0) + count);
          }
          const stopRows = [...stopCounts]
            .filter(([reason]) => reason !== "other")
            .map(([reason, count]) => ({ reason, count }))
            .sort(
              (a, b) => b.count - a.count || a.reason.localeCompare(b.reason),
            );
          const top = stopRows.slice(0, 8);
          const other =
            (stopCounts.get("other") ?? 0) +
            stopRows.slice(8).reduce((sum, entry) => sum + entry.count, 0);
          if (other > 0) top.push({ reason: "other", count: other });
          return {
            userRows: {
              total: tree.activity.userRows.total,
              steering: tree.activity.userRows.steering,
              permissionNotifications:
                tree.activity.userRows.permissionNotifications,
              byAttribution,
              ...(tree.activity.userRows.human !== undefined
                ? { human: tree.activity.userRows.human }
                : {}),
              ...(tree.activity.userRows.automatic !== undefined
                ? { automatic: tree.activity.userRows.automatic }
                : {}),
              ...(tree.activity.userRows.humanSteering !== undefined
                ? { humanSteering: tree.activity.userRows.humanSteering }
                : {}),
              ...(tree.activity.userRows.automaticSteering !== undefined
                ? {
                    automaticSteering: tree.activity.userRows.automaticSteering,
                  }
                : {}),
            },
            userRowsPer100TurnsTenths:
              mainNode.turns > 0
                ? Math.round(
                    (tree.activity.userRows.total * 1000) / mainNode.turns,
                  )
                : null,
            stopReasons: top,
          };
        })();
  const failureEntries = Object.entries(tree?.failureRuns ?? {})
    .map(([tool, value]) => ({
      tool: sanitizeToolName(tool),
      runs: value.runs,
      longest: value.longest,
      agent:
        value.agentOrdinal === undefined
          ? (value.agent ?? "other")
          : (agentLabelsByOrdinal.get(value.agentOrdinal) ?? "other"),
    }))
    .filter((entry) => entry.runs > 0 && entry.longest > 0)
    .sort(
      (a, b) =>
        b.runs - a.runs ||
        b.longest - a.longest ||
        a.tool.localeCompare(b.tool),
    );
  const totalFailureRuns = failureEntries.reduce(
    (sum, entry) => sum + entry.runs,
    0,
  );
  const longestFailure = [...failureEntries].sort(
    (a, b) => b.longest - a.longest || a.tool.localeCompare(b.tool),
  )[0];
  const failureRuns: LedgerFailureRuns | null =
    tree === null || tree.failureRuns === undefined
      ? null
      : {
          minLength: IMPROVEMENT_THRESHOLDS.FAILURE_RUN_MIN_LENGTH,
          runs: totalFailureRuns,
          longest:
            longestFailure === undefined
              ? null
              : {
                  length: longestFailure.longest,
                  tool: longestFailure.tool,
                  agent: longestFailure.agent,
                },
          tools: failureEntries.slice(0, 5).map(({ tool, runs, longest }) => ({
            tool,
            runs,
            longest,
          })),
          truncated: tree.failureRunsTruncated === true,
        };
  const idleGapMinSeconds = IMPROVEMENT_THRESHOLDS.IDLE_GAP_MIN_SECONDS;
  const mainGaps = (tree?.idleGaps ?? []).filter(
    (seconds) => Number.isSafeInteger(seconds) && seconds >= idleGapMinSeconds,
  );
  const latencies = [...(tree?.permissionLatencySeconds ?? [])]
    .filter((seconds) => Number.isSafeInteger(seconds) && seconds >= 0)
    .sort((a, b) => a - b);
  const permissionLatency =
    permissionOverlapUnresolved || latencies.length === 0
      ? null
      : {
          timed: latencies.length,
          medianSeconds:
            latencies.length % 2 === 1
              ? latencies[(latencies.length - 1) / 2]
              : Math.floor(
                  (latencies[latencies.length / 2 - 1] +
                    latencies[latencies.length / 2]) /
                    2,
                ),
          maxSeconds: latencies[latencies.length - 1],
        };
  const hasTimeEvidence =
    tree !== null &&
    (tree.first !== null ||
      tree.last !== null ||
      mainGaps.length > 0 ||
      latencies.length > 0);
  const time: LedgerTime | null = !hasTimeEvidence
    ? null
    : {
        wallSeconds:
          tree !== null && tree.first !== null && tree.last !== null
            ? Math.max(
                0,
                Math.floor(
                  (Date.parse(tree.last) - Date.parse(tree.first)) / 1000,
                ),
              )
            : null,
        main:
          mainNode !== undefined &&
          (mainNode.first !== null || mainNode.last !== null)
            ? {
                idleGapMinSeconds,
                idleGaps: mainGaps.length,
                longestGapSeconds:
                  mainGaps.length > 0 ? Math.max(...mainGaps) : 0,
                idleSeconds: mainGaps.reduce(
                  (sum, seconds) => sum + seconds,
                  0,
                ),
              }
            : null,
        permissionLatency,
      };
  const decisionCounts = tree?.decisions;
  const decisionItems = (decisionCounts?.accepted ?? []).map((item) => {
    const { nodeOrdinal, agent, ...storedItem } = item;
    return {
      ...storedItem,
      agent:
        nodeOrdinal === undefined
          ? (agent ?? "main")
          : (agentLabelsByOrdinal.get(nodeOrdinal) ?? "other"),
    };
  });
  const decisionRefs = Object.entries(decisionCounts?.ruleRefs ?? {})
    .map(([ref, count]) => ({ ref, count }))
    .sort((a, b) => b.count - a.count || a.ref.localeCompare(b.ref));
  const topDecisionRefs = decisionRefs.slice(0, 20);
  const decisions: LedgerDecisions | null =
    decisionCounts == null
      ? null
      : {
          total: decisionCounts.total,
          byBasis: { ...decisionCounts.byBasis },
          byImpact: {
            high: { ...decisionCounts.byImpact.high },
            medium: { ...decisionCounts.byImpact.medium },
            low: { ...decisionCounts.byImpact.low },
          },
          irreversible: decisionCounts.irreversible,
          rejected: decisionCounts.rejected,
          unconfirmed: decisionCounts.unconfirmed,
          ...(decisionCounts.unmeasuredEvalDecisions > 0
            ? {
                unmeasuredEvalDecisions: decisionCounts.unmeasuredEvalDecisions,
              }
            : {}),
          ruleRefs: topDecisionRefs,
          otherRuleRefs:
            (decisionCounts.otherRuleRefs ?? 0) +
            decisionRefs.slice(20).reduce((sum, entry) => sum + entry.count, 0),
          items: decisionItems,
          itemsOmitted: Math.max(
            0,
            decisionCounts.total - decisionItems.length,
          ),
        };
  if (activity !== null) {
    const values: Record<string, number | string> = {
      userRows: activity.userRows.total,
      steering: activity.userRows.steering,
      permissionNotifications: activity.userRows.permissionNotifications,
      stopReasonKinds: activity.stopReasons.length,
    };
    if (activity.userRowsPer100TurnsTenths !== null) {
      values.userRowsPer100TurnsTenths = activity.userRowsPer100TurnsTenths;
    }
    const supporting = ["agg:tree:userRows", "agg:tree:stopReasons"];
    evidence["agg:tree:userRows"] = {
      kind: "aggregate",
      value: activity.userRows.total,
    };
    evidence["agg:tree:stopReasons"] = {
      kind: "aggregate",
      value: values.stopReasonKinds,
    };
    addClaimValueEvidence("turn-activity", values, supporting, evidence);
    claims.push({
      id: computeClaimId("turn-activity", scope, supporting),
      type: "observation",
      template: "turn-activity",
      values,
      scope,
      coverage: overallCoverage,
      supporting,
      contradicting: [],
      basedOn: [],
    });
  }
  if (failureRuns !== null) {
    const values: Record<string, number | string> = {
      runs: failureRuns.runs,
      minLength: failureRuns.minLength,
      longest: failureRuns.longest?.length ?? 0,
      distinctTools: failureRuns.tools.length,
    };
    // Name the longest run's tool so views do not render "an unknown tool".
    if (failureRuns.longest !== null) {
      values.tool = failureRuns.longest.tool;
    }
    const supporting = ["agg:tree:failureRuns"];
    evidence["agg:tree:failureRuns"] = {
      kind: "aggregate",
      value: failureRuns.runs,
    };
    addClaimValueEvidence("failure-runs", values, supporting, evidence);
    claims.push({
      id: computeClaimId("failure-runs", scope, supporting),
      type: "observation",
      template: "failure-runs",
      values,
      scope,
      coverage: overallCoverage,
      supporting,
      contradicting: [],
      basedOn: [],
    });
  }
  if (decisions !== null) {
    const values = {
      total: decisions.total,
      defaultPendingReview: decisions.byBasis.defaultPendingReview,
      highImpactDefaultPendingReview:
        decisions.byImpact.high.defaultPendingReview,
      irreversible: decisions.irreversible,
      rejected: decisions.rejected,
      unconfirmed: decisions.unconfirmed,
    };
    const supporting = ["agg:tree:decisions"];
    evidence["agg:tree:decisions"] = {
      kind: "aggregate",
      value: decisions.total,
    };
    addClaimValueEvidence("decisions", values, supporting, evidence);
    claims.push({
      id: computeClaimId("decisions", scope, supporting),
      type: "observation",
      template: "decisions",
      values,
      scope,
      coverage: overallCoverage,
      supporting,
      contradicting: [],
      basedOn: [],
    });
  }

  const agents: LedgerAgent[] = [];
  let otherAgents: { count: number; turns: number; costCents: number } | null =
    null;

  if (rawNodes.length > 0) {
    const mainNode = rawNodes.find((n) => n.ordinal === 0) ?? rawNodes[0];
    const workerNodes = rawNodes.filter((n) => n !== mainNode);

    const sortedWorkers = [...workerNodes].sort((a, b) => {
      const aCostCents = Math.round(a.cost * 100);
      const bCostCents = Math.round(b.cost * 100);
      if (bCostCents !== aCostCents) {
        return bCostCents - aCostCents;
      }
      return a.ordinal - b.ordinal;
    });

    const createAgent = (node: NodeUsage, label: string): LedgerAgent => {
      const firstMillis = node.first === null ? null : Date.parse(node.first);
      const lastMillis = node.last === null ? null : Date.parse(node.last);
      const activeSeconds =
        firstMillis !== null &&
        lastMillis !== null &&
        Number.isFinite(firstMillis) &&
        Number.isFinite(lastMillis)
          ? Math.max(0, Math.floor((lastMillis - firstMillis) / 1000))
          : null;
      const editEpisodes = node.routing?.editEpisodes ?? 0;
      const bashCalls = node.toolCallsByName?.bash ?? 0;
      const kind: LedgerAgent["kind"] =
        editEpisodes > 0
          ? "editing"
          : bashCalls > 0
            ? "commands-only"
            : "read-only";
      const turns = node.turns;
      const costCents = Math.round(node.cost * 100);
      const compactions = node.compactions;
      const contextReductions = node.contextReductions ?? 0;
      const cacheReadPerTurn =
        turns > 0 ? Math.round(node.tokens.cacheRead / turns) : 0;
      const errorStops = node.errorStops;
      const toolCalls = node.toolCalls;
      const toolErrors = node.toolErrors;
      const editCalls = node.toolCallsByName?.edit ?? 0;
      const readCalls = node.toolCallsByName?.read ?? 0;
      const agsLookups = node.skillLoadCalls;
      const permissionAnswers = node.permissionAnswers
        ? node.permissionAnswers.allow +
          node.permissionAnswers.deny +
          node.permissionAnswers.other
        : 0;
      const model = deriveTopModel(node.models);

      return {
        label,
        kind,
        ...(node.format === "codex" ? { editsMeasured: false } : {}),
        turns,
        costCents,
        compactions,
        ...(contextReductions > 0 ? { contextReductions } : {}),
        cacheReadPerTurn,
        errorStops,
        toolCalls,
        toolErrors,
        editCalls,
        bashCalls,
        readCalls,
        agsLookups,
        permissionAnswers,
        activeSeconds,
        model,
      };
    };

    const mainAgent = createAgent(
      mainNode,
      agentLabelsByOrdinal.get(mainNode.ordinal) ?? "other",
    );
    const listedWorkers: LedgerAgent[] = [];
    const cappedWorkers = sortedWorkers.slice(0, 50);
    for (const worker of cappedWorkers) {
      listedWorkers.push(
        createAgent(
          worker,
          agentLabelsByOrdinal.get(worker.ordinal) ?? "other",
        ),
      );
    }

    agents.push(mainAgent, ...listedWorkers);

    const remainingWorkers = sortedWorkers.slice(50);
    if (remainingWorkers.length > 0) {
      let otherTurns = 0;
      let otherCostCents = 0;
      for (const w of remainingWorkers) {
        otherTurns += w.turns;
        otherCostCents += Math.round(w.cost * 100);
      }
      otherAgents = {
        count: remainingWorkers.length,
        turns: otherTurns,
        costCents: otherCostCents,
      };
    }
  }

  for (const agent of agents) {
    evidence[`agg:agent:${agent.label}:turns`] = {
      kind: "aggregate",
      value: agent.turns,
    };
    evidence[`agg:agent:${agent.label}:costCents`] = {
      kind: "aggregate",
      value: agent.costCents,
    };
    evidence[`agg:agent:${agent.label}:errorStops`] = {
      kind: "aggregate",
      value: agent.errorStops,
    };
    evidence[`agg:agent:${agent.label}:permissionAnswers`] = {
      kind: "aggregate",
      value: agent.permissionAnswers,
    };
  }

  if (tree !== null && Array.isArray(tree.nodes) && tree.nodes.length > 0) {
    let permAllow = 0;
    let permDeny = 0;
    let permOther = 0;
    let permFailed = 0;
    let permResultMissing = 0;
    let askCalls = 0;
    let abortedStops = 0;
    const targetMap = new Map<string, number>();

    for (const node of tree.nodes) {
      if (node.permissionAnswers) {
        permAllow += node.permissionAnswers.allow;
        permDeny += node.permissionAnswers.deny;
        permOther += node.permissionAnswers.other;
        permFailed += node.permissionAnswers.failed ?? 0;
        permResultMissing += node.permissionAnswers.resultMissing ?? 0;
        for (const [target, count] of Object.entries(
          node.permissionAnswers.byTarget,
        )) {
          targetMap.set(target, (targetMap.get(target) ?? 0) + count);
        }
      }
      askCalls += node.toolCallsByName?.ask ?? 0;
      abortedStops += node.abortedStops ?? 0;
    }

    const answers = permAllow + permDeny + permOther;
    if (
      answers > 0 ||
      askCalls > 0 ||
      abortedStops > 0 ||
      permFailed > 0 ||
      permResultMissing > 0
    ) {
      const targets = targetMap.size;
      const targetCounts = Array.from(targetMap.values());
      const maxPerTarget =
        targetCounts.length > 0 ? Math.max(...targetCounts) : 0;
      const targetsAtLeast3 = targetCounts.filter((c) => c >= 3).length;
      const turns = tree.assistantTurns;

      const permValues: Record<string, number | string> = {
        // Basis marker: these answers are successful responses, not attempts.
        // A claim without it is legacy and is not compared by trend.
        answersBasis: "successful-responses",
        answers,
        allow: permAllow,
        deny: permDeny,
        other: permOther,
        ...(permFailed > 0 ? { failed: permFailed } : {}),
        ...(permResultMissing > 0 ? { resultMissing: permResultMissing } : {}),
        targets,
        maxPerTarget,
        targetsAtLeast3,
        askCalls,
        abortedStops,
        turns,
        completeness: (["toolCalls", "toolErrors"] as const).some(
          (key) =>
            tree.metricCompleteness[key] === "may-undercount-by-skipped-lines",
        )
          ? "may-undercount-by-skipped-lines"
          : "complete",
      };

      const permSupporting: EvidenceId[] = [];
      addClaimValueEvidence(
        "permission-answers",
        permValues,
        permSupporting,
        evidence,
      );

      claims.push({
        id: computeClaimId("permission-answers", scope, permSupporting),
        type: "observation",
        template: "permission-answers",
        values: permValues,
        scope,
        denominator: { count: turns, unit: "assistant turns" },
        coverage: overallCoverage,
        supporting: permSupporting,
        contradicting: [],
        basedOn: [],
      });
    }
  }

  if (
    tree !== null &&
    Array.isArray(tree.nodes) &&
    tree.nodes.length > 0 &&
    tree.assistantTurns > 0
  ) {
    const mainNode = tree.nodes.find((n) => n.ordinal === 0) ?? tree.nodes[0];
    const otherNodes = tree.nodes.filter((n) => n !== mainNode);

    const costCentsMain = Math.round(mainNode.cost * 100);
    const costCentsOthers = otherNodes.reduce(
      (sum, n) => sum + Math.round(n.cost * 100),
      0,
    );
    const turnsMain = mainNode.turns;
    const turnsOthers = otherNodes.reduce((sum, n) => sum + n.turns, 0);

    const cacheReadPerTurnMain =
      turnsMain > 0 ? Math.round(mainNode.tokens.cacheRead / turnsMain) : 0;
    const cacheReadOthers = otherNodes.reduce(
      (sum, n) => sum + n.tokens.cacheRead,
      0,
    );
    const cacheReadPerTurnOthers =
      turnsOthers > 0 ? Math.round(cacheReadOthers / turnsOthers) : 0;

    const compactionsMain = mainNode.compactions;
    const contextReductionsMain = mainNode.contextReductions ?? 0;
    const contextReductionsOthers = otherNodes.reduce(
      (sum, node) => sum + (node.contextReductions ?? 0),
      0,
    );
    const postCompactionTurnsMain = mainNode.context?.postCompactionTurns ?? 0;
    const postCompactionCacheReadSumMain =
      mainNode.context?.postCompactionCacheReadSum ?? 0;
    const postCompactionCacheReadPerTurnMain =
      postCompactionTurnsMain > 0
        ? Math.round(postCompactionCacheReadSumMain / postCompactionTurnsMain)
        : 0;

    const maxCacheReadMain = mainNode.context?.maxCacheRead ?? 0;
    const mainToolCalls = mainNode.toolCalls;
    const mainReadCalls = mainNode.toolCallsByName?.read ?? 0;
    const mainEditCalls = mainNode.toolCallsByName?.edit ?? 0;
    const mainBashCalls = mainNode.toolCallsByName?.bash ?? 0;

    let mainCoordinationCalls = 0;
    if (mainNode.toolCallsByName) {
      for (const [tool, count] of Object.entries(mainNode.toolCallsByName)) {
        if (COORDINATION_TOOLS.has(tool)) {
          mainCoordinationCalls += count;
        }
      }
    }

    const mainPermissionCalls =
      mainNode.toolCallsByName?.respond_to_permission ??
      (mainNode.permissionAnswers
        ? mainNode.permissionAnswers.allow +
          mainNode.permissionAnswers.deny +
          mainNode.permissionAnswers.other
        : 0);

    const costCentsMainReads =
      mainToolCalls > 0
        ? Math.round((costCentsMain * mainReadCalls) / mainToolCalls)
        : 0;
    const costCentsMainCoordination =
      mainToolCalls > 0
        ? Math.round((costCentsMain * mainCoordinationCalls) / mainToolCalls)
        : 0;

    const costDriverValues: Record<string, number | string> = {
      costCentsMain,
      costCentsOthers,
      turnsMain,
      turnsOthers,
      cacheReadPerTurnMain,
      cacheReadPerTurnOthers,
      compactionsMain,
      contextReductionsMain,
      contextReductionsOthers,
      postCompactionCacheReadPerTurnMain,
      maxCacheReadMain,
      mainToolCalls,
      mainReadCalls,
      mainEditCalls,
      mainBashCalls,
      mainCoordinationCalls,
      mainPermissionCalls,
      costCentsMainReads,
      costCentsMainCoordination,
      sideCalls: tree.sideCalls?.calls ?? 0,
      sideCallCostCents: Math.round((tree.sideCalls?.cost ?? 0) * 100),
      completeness: (["toolCalls", "toolErrors"] as const).some(
        (key) =>
          tree.metricCompleteness[key] === "may-undercount-by-skipped-lines",
      )
        ? "may-undercount-by-skipped-lines"
        : "complete",
    };

    const costDriverSupporting: EvidenceId[] = [];
    addClaimValueEvidence(
      "cost-drivers",
      costDriverValues,
      costDriverSupporting,
      evidence,
    );

    claims.push({
      id: computeClaimId("cost-drivers", scope, costDriverSupporting),
      type: "observation",
      template: "cost-drivers",
      values: costDriverValues,
      scope,
      denominator: {
        count: tree.assistantTurns,
        unit: "assistant turns",
      },
      coverage: overallCoverage,
      supporting: costDriverSupporting,
      contradicting: [],
      basedOn: [],
    });
  }

  if (tree !== null && Array.isArray(tree.nodes) && tree.nodes.length > 0) {
    const mainNode = tree.nodes.find((n) => n.ordinal === 0) ?? tree.nodes[0];
    const otherNodes = tree.nodes.filter((n) => n !== mainNode);

    const lookupsMain = mainNode.skillLoadCalls;
    const lookupsOthers = otherNodes.reduce(
      (sum, n) => sum + n.skillLoadCalls,
      0,
    );

    let byFilesTotal = 0;
    let byKeywordsTotal = 0;
    let getSkillTotal = 0;
    let overheadCalls = 0;

    for (const node of tree.nodes) {
      if (node.serverToolCalls) {
        byFilesTotal += node.serverToolCalls["load_skills_for_files"] ?? 0;
        byKeywordsTotal +=
          node.serverToolCalls["load_skills_for_keywords"] ?? 0;
        getSkillTotal += node.serverToolCalls["get_skill"] ?? 0;
        overheadCalls +=
          (node.serverToolCalls["audit_session_compliance"] ?? 0) +
          (node.serverToolCalls["get_session_cost"] ?? 0) +
          (node.serverToolCalls["list_workflows"] ?? 0);
      }
    }

    const agentsWithLookup = tree.nodes.filter(
      (n) => n.skillLoadCalls > 0,
    ).length;
    const agentsTotal = tree.nodes.length;

    const editEpisodesMain = mainNode.routing?.editEpisodes ?? 0;
    const unguardedEditsMain = mainNode.routing?.unguardedEditEpisodes ?? 0;

    const editEpisodesOthers = otherNodes.reduce(
      (sum, n) => sum + (n.routing?.editEpisodes ?? 0),
      0,
    );
    const unguardedEditsOthers = otherNodes.reduce(
      (sum, n) => sum + (n.routing?.unguardedEditEpisodes ?? 0),
      0,
    );

    const hostSkillReadCalls = hostSkills?.total ?? 0;

    const routingValues: Record<string, number | string> = {
      lookupsMain,
      lookupsOthers,
      byFilesTotal,
      byKeywordsTotal,
      getSkillTotal,
      agentsWithLookup,
      agentsTotal,
      editEpisodesMain,
      unguardedEditsMain,
      editEpisodesOthers,
      unguardedEditsOthers,
      overheadCalls,
      hostSkillReadCalls,
      completeness: (["toolCalls", "toolErrors"] as const).some(
        (key) =>
          tree.metricCompleteness[key] === "may-undercount-by-skipped-lines",
      )
        ? "may-undercount-by-skipped-lines"
        : "complete",
    };

    const routingSupporting: EvidenceId[] = [];
    addClaimValueEvidence(
      "routing-order",
      routingValues,
      routingSupporting,
      evidence,
    );

    claims.push({
      id: computeClaimId("routing-order", scope, routingSupporting),
      type: "observation",
      template: "routing-order",
      values: routingValues,
      scope,
      denominator: {
        count: tree.assistantTurns,
        unit: "assistant turns",
      },
      coverage: overallCoverage,
      supporting: routingSupporting,
      contradicting: [],
      basedOn: [],
    });
  }

  if (lookups !== null) {
    for (const tool of lookups.tools) {
      evidence[`agg:lookups:${tool.tool}:calls`] = {
        kind: "aggregate",
        value: tool.calls,
      };
      evidence[`agg:lookups:${tool.tool}:noMatchCalls`] = {
        kind: "aggregate",
        value: tool.noMatchCalls,
      };
      evidence[`agg:lookups:${tool.tool}:errorCalls`] = {
        kind: "aggregate",
        value: tool.errorCalls,
      };
      evidence[`agg:lookups:${tool.tool}:bodiesReturned`] = {
        kind: "aggregate",
        value: tool.bodiesReturned,
      };
      evidence[`agg:lookups:${tool.tool}:reusedBodies`] = {
        kind: "aggregate",
        value: tool.reusedBodies,
      };
    }
    for (const skill of lookups.skills) {
      evidence[`agg:lookups:skill:${skill.id}:returns`] = {
        kind: "aggregate",
        value: skill.returns,
      };
    }

    const totalCalls = lookups.tools.reduce((sum, t) => sum + t.calls, 0);
    if (totalCalls > 0) {
      const filesTool = lookups.tools.find(
        (t) => t.tool === "load_skills_for_files",
      );
      const keywordsTool = lookups.tools.find(
        (t) => t.tool === "load_skills_for_keywords",
      );
      const getSkillTool = lookups.tools.find((t) => t.tool === "get_skill");
      const workflowTool = lookups.tools.find((t) => t.tool === "get_workflow");
      const guideTool = lookups.tools.find(
        (t) => t.tool === "get_category_guide",
      );

      const lookupsValues: Record<string, number | string> = {
        calls: totalCalls,
        noMatchCalls: lookups.tools.reduce((sum, t) => sum + t.noMatchCalls, 0),
        errorCalls: lookups.tools.reduce((sum, t) => sum + t.errorCalls, 0),
        bodiesReturned: lookups.tools.reduce(
          (sum, t) => sum + t.bodiesReturned,
          0,
        ),
        reusedBodies: lookups.tools.reduce((sum, t) => sum + t.reusedBodies, 0),
        distinctSkills: lookups.distinctSkills,
        unrecordedCalls: lookups.tools.reduce(
          (sum, t) => sum + (t.unrecordedCalls ?? 0),
          0,
        ),
        mainCalls: lookups.tools.reduce((sum, t) => sum + t.mainCalls, 0),
        workerCalls: lookups.tools.reduce((sum, t) => sum + t.workerCalls, 0),
        filesCalls: filesTool?.calls ?? 0,
        filesNoMatch: filesTool?.noMatchCalls ?? 0,
        filesUnrecorded: filesTool?.unrecordedCalls ?? 0,
        keywordsCalls: keywordsTool?.calls ?? 0,
        keywordsNoMatch: keywordsTool?.noMatchCalls ?? 0,
        keywordsUnrecorded: keywordsTool?.unrecordedCalls ?? 0,
        nameCalls: getSkillTool?.calls ?? 0,
        nameNoMatch: getSkillTool?.noMatchCalls ?? 0,
        nameUnrecorded: getSkillTool?.unrecordedCalls ?? 0,
        workflowCalls: workflowTool?.calls ?? 0,
        guideCalls: guideTool?.calls ?? 0,
        completeness:
          tree &&
          (["toolCalls", "toolErrors"] as const).some(
            (key) =>
              tree.metricCompleteness[key] ===
              "may-undercount-by-skipped-lines",
          )
            ? "may-undercount-by-skipped-lines"
            : "complete",
      };

      const lookupsSupporting: EvidenceId[] = [];
      addClaimValueEvidence(
        "ags-lookups",
        lookupsValues,
        lookupsSupporting,
        evidence,
      );

      claims.push({
        id: computeClaimId("ags-lookups", scope, lookupsSupporting),
        type: "observation",
        template: "ags-lookups",
        values: lookupsValues,
        scope,
        denominator: { count: totalCalls, unit: "lookups" },
        coverage: overallCoverage,
        supporting: lookupsSupporting,
        contradicting: [],
        basedOn: [],
      });
    }
  }

  const skillUsageClaim = claims.find((c) => c.template === "skill-usage");
  const trackerWindow =
    skillUsageClaim !== undefined &&
    (skillUsageClaim.values.trackerWindow === "matches-session" ||
      skillUsageClaim.values.trackerWindow === "process-only")
      ? skillUsageClaim.values.trackerWindow
      : null;

  const improvementInput: ImprovementInput = {
    claims: claims.map((c) => ({
      id: c.id,
      template: c.template,
      values: c.values,
    })),
    agents: agents.map((a) => ({
      label: a.label,
      turns: a.turns,
      errorStops: a.errorStops,
    })),
    agentsCreated,
    unlinkedAgents,
    inventoryGaps:
      inventory === null
        ? 0
        : Math.max(0, inventory.expected - inventory.read, inventory.unlinked),
    trackerWindow,
    permissionFriction,
  };

  const improvements = deriveImprovements(improvementInput);
  const versions = buildLedgerVersions(input.versions, input.evidenceMode);
  const ledgerOutcomeEvidence = buildLedgerOutcomeEvidence(
    input.outcomeEvidence,
  );
  // A measured candidate (and any cross-session comparison) additionally needs
  // a complete file read with no skipped-line undercounting in any claim.
  const candidatesMeasured =
    input.evidenceMode === "native-files" &&
    overallCoverage === "complete" &&
    treeCoverage.state === "complete" &&
    inventory !== null &&
    inventory.known &&
    tree !== null &&
    tree.coverage === "complete" &&
    tree.skippedLines === 0 &&
    tree.partialReason === undefined &&
    claims.every(
      (claim) =>
        claim.values.completeness !== "may-undercount-by-skipped-lines",
    );
  const candidates = buildImprovementCandidates(
    improvements,
    {
      evidenceMode: input.evidenceMode,
      coverage: overallCoverage,
      treeState: treeCoverage.state,
      // Only a known, fully read enumeration with complete session coverage and
      // complete file reads is a comparable population.
      comparable: candidatesMeasured,
    },
    { measured: candidatesMeasured },
  );
  const evidenceCoverage = buildEvidenceCoverage(
    input,
    treeCoverage,
    overallCoverage,
    inventory,
  );
  // Counts are always stored; text and then listed forms can be dropped for size.
  // The record gets its own copy so a later in-place change to either side is
  // caught by verification instead of moving both sides together.
  const collectedQuestionForms = tree?.questionForms ?? emptyQuestionForms();
  const copiedQuestionForms: typeof collectedQuestionForms = {
    state: collectedQuestionForms.state,
    ...(collectedQuestionForms.reason === undefined
      ? {}
      : { reason: collectedQuestionForms.reason }),
    sessionsNotMeasured: collectedQuestionForms.sessionsNotMeasured,
    counts: { ...collectedQuestionForms.counts },
    items: collectedQuestionForms.items.map((item) => ({
      at: item.at,
      node: item.node,
      status: item.status,
      openSeconds: item.openSeconds,
      ...(item.sentByTimer === undefined
        ? {}
        : { sentByTimer: item.sentByTimer }),
      ...(item.text === undefined ? {} : { text: item.text }),
      ...(item.questions === undefined
        ? {}
        : {
            questions: item.questions.map((question) => ({
              key: question.key,
              question: question.question,
              options: question.options.map((option) => ({
                label: option.label,
                preselected: option.preselected,
                recommended: option.recommended,
                chosen: option.chosen,
              })),
              typed: question.typed,
              shortened: question.shortened,
            })),
          }),
    })),
    itemsOmitted: collectedQuestionForms.itemsOmitted,
    ...(collectedQuestionForms.project === undefined
      ? {}
      : {
          project:
            collectedQuestionForms.project === null
              ? null
              : {
                  id: collectedQuestionForms.project.id,
                  name: collectedQuestionForms.project.name,
                },
        }),
    ...(collectedQuestionForms.nobodyAsked === true
      ? { nobodyAsked: true as const }
      : {}),
  };
  const detail = input.questionFormDetail ?? "full";
  const questionForms =
    detail === "counts"
      ? dropListedQuestionForms(copiedQuestionForms)
      : detail === "without-text"
        ? dropQuestionFormText(copiedQuestionForms)
        : copiedQuestionForms;

  addCellEvidence(cells, evidence);

  for (const m of models) {
    evidence[`agg:model:${m.model}:turns`] = {
      kind: "aggregate",
      value: m.turns,
    };
    evidence[`agg:model:${m.model}:costCents`] = {
      kind: "aggregate",
      value: m.costCents,
    };
    evidence[`agg:model:${m.model}:inputTokens`] = {
      kind: "aggregate",
      value: m.inputTokens,
    };
    evidence[`agg:model:${m.model}:outputTokens`] = {
      kind: "aggregate",
      value: m.outputTokens,
    };
    evidence[`agg:model:${m.model}:cacheReadTokens`] = {
      kind: "aggregate",
      value: m.cacheReadTokens,
    };
    evidence[`agg:model:${m.model}:errorStops`] = {
      kind: "aggregate",
      value: m.errorStops,
    };
  }

  for (const d of days) {
    evidence[`agg:day:${d.day}:turns`] = {
      kind: "aggregate",
      value: d.turns,
    };
    evidence[`agg:day:${d.day}:costCents`] = {
      kind: "aggregate",
      value: d.costCents,
    };
    evidence[`agg:day:${d.day}:errorStops`] = {
      kind: "aggregate",
      value: d.errorStops,
    };
  }

  for (const t of toolRows) {
    evidence[`agg:tool:${t.tool}:calls`] = {
      kind: "aggregate",
      value: t.calls,
    };
    evidence[`agg:tool:${t.tool}:errors`] = {
      kind: "aggregate",
      value: t.errors,
    };
  }

  if (outcome.source === "git") {
    evidence["agg:outcome:commits"] = {
      kind: "aggregate",
      value: outcome.commits,
    };
    evidence["agg:outcome:revertCommits"] = {
      kind: "aggregate",
      value: outcome.revertCommits,
    };
    evidence["agg:outcome:mergeCommits"] = {
      kind: "aggregate",
      value: outcome.mergeCommits,
    };
    evidence["agg:outcome:filesChanged"] = {
      kind: "aggregate",
      value: outcome.filesChanged,
    };
    evidence["agg:outcome:insertions"] = {
      kind: "aggregate",
      value: outcome.insertions,
    };
    evidence["agg:outcome:deletions"] = {
      kind: "aggregate",
      value: outcome.deletions,
    };

    const outcomeValues: Record<string, number | string> = {
      commits: outcome.commits,
      revertCommits: outcome.revertCommits,
      mergeCommits: outcome.mergeCommits,
      filesChanged: outcome.filesChanged,
      insertions: outcome.insertions,
      deletions: outcome.deletions,
      completeness:
        overallCoverage === "partial"
          ? "may-undercount-by-skipped-lines"
          : "complete",
    };

    const outcomeSupporting: EvidenceId[] = [];
    addClaimValueEvidence(
      "session-outcome",
      outcomeValues,
      outcomeSupporting,
      evidence,
    );

    claims.push({
      id: computeClaimId("session-outcome", scope, outcomeSupporting),
      type: "observation",
      template: "session-outcome",
      values: outcomeValues,
      scope,
      denominator: { count: outcome.commits, unit: "commits" },
      coverage: overallCoverage,
      supporting: outcomeSupporting,
      contradicting: [],
      basedOn: [],
    });
  }

  if (permBuildResult !== null) {
    const pr = permBuildResult.permissionRequests;
    const permValues: Record<string, number | string> = {
      asked: pr.asked,
      answered: pr.answered,
      unanswered: pr.unanswered,
      answeredWithoutRequest: pr.answeredWithoutRequest,
      agentsAsked: pr.agentsAsked,
      bashAsked: permBuildResult.claimValues.bashAsked,
      distinctPrograms: pr.distinctPrograms,
      allowed: permBuildResult.claimValues.allowed,
      denied: permBuildResult.claimValues.denied,
      otherVerdict: permBuildResult.claimValues.otherVerdict,
      distinctCommands: pr.distinctCommands,
      commandsShown: pr.commands.length,
      // Marks that source rows overlap without a shared id, so no combined
      // request total may be read from `asked`.
      ...(pr.overlapUnresolved === true
        ? { requestTotalBasis: "unresolved-overlap" }
        : {}),
    };

    const permSupporting: EvidenceId[] = [];
    addClaimValueEvidence(
      "permission-requests",
      permValues,
      permSupporting,
      evidence,
    );

    claims.push({
      id: computeClaimId("permission-requests", scope, permSupporting),
      type: "observation",
      template: "permission-requests",
      values: permValues,
      scope,
      denominator: {
        count: pr.asked,
        unit: "permission requests",
      },
      coverage: overallCoverage,
      supporting: permSupporting,
      contradicting: [],
      basedOn: [],
    });

    for (const row of pr.tools) {
      evidence[`agg:permreq:tool:${row.name}:asked`] = {
        kind: "aggregate",
        value: row.asked,
      };
      evidence[`agg:permreq:tool:${row.name}:allow`] = {
        kind: "aggregate",
        value: row.allow,
      };
      evidence[`agg:permreq:tool:${row.name}:deny`] = {
        kind: "aggregate",
        value: row.deny,
      };
      evidence[`agg:permreq:tool:${row.name}:other`] = {
        kind: "aggregate",
        value: row.other,
      };
      evidence[`agg:permreq:tool:${row.name}:unanswered`] = {
        kind: "aggregate",
        value: row.unanswered,
      };
    }

    for (const row of pr.programs) {
      evidence[`agg:permreq:program:${row.name}:asked`] = {
        kind: "aggregate",
        value: row.asked,
      };
      evidence[`agg:permreq:program:${row.name}:allow`] = {
        kind: "aggregate",
        value: row.allow,
      };
      evidence[`agg:permreq:program:${row.name}:deny`] = {
        kind: "aggregate",
        value: row.deny,
      };
      evidence[`agg:permreq:program:${row.name}:other`] = {
        kind: "aggregate",
        value: row.other,
      };
      evidence[`agg:permreq:program:${row.name}:unanswered`] = {
        kind: "aggregate",
        value: row.unanswered,
      };
    }

    for (let index = 0; index < pr.commands.length; index++) {
      const row = pr.commands[index];
      evidence[`agg:permreq:command:${index}:asked`] = {
        kind: "aggregate",
        value: row.asked,
      };
      evidence[`agg:permreq:command:${index}:allow`] = {
        kind: "aggregate",
        value: row.allow,
      };
      evidence[`agg:permreq:command:${index}:deny`] = {
        kind: "aggregate",
        value: row.deny,
      };
      evidence[`agg:permreq:command:${index}:other`] = {
        kind: "aggregate",
        value: row.other,
      };
      evidence[`agg:permreq:command:${index}:unmatchedObservations`] = {
        kind: "aggregate",
        value: row.unmatchedObservations,
      };
    }
  }

  const sortedEvidence: Record<
    EvidenceId,
    { kind: "aggregate"; value: number | string }
  > = {};
  for (const k of Object.keys(evidence).sort()) {
    sortedEvidence[k] = evidence[k];
  }

  const counts: LedgerCounts = {
    agentsCreated,
    sessionsLinked,
    failedToolCalls,
    errorStops: treeErrorStops,
    claims: claims.length,
    hypotheses: claims.filter((claim) => claim.type === "hypothesis").length,
  };

  const providerFailures: LedgerProviderFailure[] = [];
  let providerFailuresTruncated = tree?.providerErrorsTruncated === true;
  if (tree?.providerErrors) {
    for (const [rawProvider, countsEntry] of Object.entries(
      tree.providerErrors,
    )) {
      if (countsEntry.errorStops > 0 || countsEntry.abortedStops > 0) {
        providerFailures.push({
          // `other` is the aggregate's closed-list bucket, not a recorded value.
          provider:
            rawProvider === "other"
              ? "other"
              : publicProviderLabel(rawProvider),
          turns: countsEntry.turns,
          errorStops: countsEntry.errorStops,
          abortedStops: countsEntry.abortedStops,
        });
      }
    }
    providerFailures.sort((a, b) => {
      if (b.errorStops !== a.errorStops) return b.errorStops - a.errorStops;
      if (b.abortedStops !== a.abortedStops) {
        return b.abortedStops - a.abortedStops;
      }
      if (b.turns !== a.turns) return b.turns - a.turns;
      return a.provider < b.provider ? -1 : a.provider > b.provider ? 1 : 0;
    });
    if (providerFailures.length > 20) {
      providerFailuresTruncated = true;
      providerFailures.length = 20;
    }
  }
  const providerFailuresUnattributedTurns =
    tree?.providerUnattributedTurns ?? 0;

  return {
    ...(providerFailures.length > 0 ? { providerFailures } : {}),
    ...(providerFailuresTruncated ? { providerFailuresTruncated: true } : {}),
    ...(providerFailuresUnattributedTurns > 0
      ? { providerFailuresUnattributedTurns }
      : {}),
    schemaVersion: 2,
    cutoff: input.cutoff,
    session,
    evidenceMode: input.evidenceMode,
    rootVerification: input.rootVerification,
    coverage: overallCoverage,
    counts,
    label,
    folder,
    lookups,
    skillUsage,
    hostSkills,
    cells,
    models,
    days,
    toolRows,
    outcome,
    permissionRequests,
    permissionFriction,
    inventory,
    agents,
    treeCoverage,
    activity,
    failureRuns,
    time,
    decisions,
    evidenceCoverage,
    questionForms,
    versions,
    outcomeEvidence: ledgerOutcomeEvidence,
    ...(input.promptSignals === undefined
      ? {}
      : { signals: input.promptSignals }),
    ...(input.outcomeStoreHealth === undefined
      ? {}
      : { outcomeStoreHealth: input.outcomeStoreHealth }),
    candidates,
    otherAgents,
    improvements,
    claims,
    evidence: sortedEvidence,
  };
}

export function checkClaimRules(ledger: Ledger): LedgerProblemCode[] {
  const problems = new Set<LedgerProblemCode>();

  for (const claim of ledger.claims) {
    for (const evId of [...claim.supporting, ...claim.contradicting]) {
      if (ledger.evidence[evId] === undefined) {
        problems.add("DANGLING_EVIDENCE");
      }
    }
  }

  if (Array.isArray(ledger.improvements)) {
    for (const imp of ledger.improvements) {
      for (const evId of imp.evidence) {
        if (ledger.evidence[evId] === undefined) {
          problems.add("DANGLING_EVIDENCE");
        }
      }
    }
  }

  for (const claim of ledger.claims) {
    if (
      !claim.scope ||
      typeof claim.scope.from !== "string" ||
      claim.scope.from.trim() === "" ||
      typeof claim.scope.to !== "string" ||
      claim.scope.to.trim() === ""
    ) {
      problems.add("MISSING_SCOPE");
    }

    if (
      claim.template === "error-stop-exposure" ||
      claim.template === "skill-usage" ||
      claim.template === "skill-trigger-timing" ||
      claim.template === "host-skill-reads" ||
      claim.template === "tool-errors" ||
      claim.template === "permission-answers" ||
      claim.template === "cost-drivers" ||
      claim.template === "routing-order" ||
      claim.template === "ags-lookups" ||
      claim.template === "session-outcome" ||
      claim.template === "permission-requests"
    ) {
      if (
        !claim.denominator ||
        typeof claim.denominator.count !== "number" ||
        typeof claim.denominator.unit !== "string" ||
        claim.denominator.unit.trim() === ""
      ) {
        problems.add("MISSING_SCOPE");
      }
    }
  }

  const hypothesisIds = new Set(
    ledger.claims.filter((c) => c.type === "hypothesis").map((c) => c.id),
  );

  for (const claim of ledger.claims) {
    if (claim.coverage !== ledger.coverage) {
      problems.add("BAD_COVERAGE");
    }
    if (claim.type === "recommendation") {
      if (claim.coverage === "partial" || ledger.coverage === "partial") {
        problems.add("PARTIAL_RECOMMENDATION");
      }
      if (
        !Array.isArray(claim.basedOn) ||
        claim.basedOn.length === 0 ||
        !claim.basedOn.every((id) => hypothesisIds.has(id))
      ) {
        problems.add("RECOMMENDATION_WITHOUT_BASIS");
      }
    }
  }

  for (const claim of ledger.claims) {
    for (const [key, val] of Object.entries(claim.values)) {
      if (typeof val === "string") {
        if (key === "completeness") {
          if (val !== "complete" && val !== "may-undercount-by-skipped-lines") {
            problems.add("UNSAFE_VALUE");
          }
        } else if (key === "topCell" || key === "busiestCell") {
          const pipeIdx = val.indexOf("|");
          if (pipeIdx === -1) {
            problems.add("UNSAFE_VALUE");
          } else {
            const day = val.slice(0, pipeIdx);
            const model = val.slice(pipeIdx + 1);
            if (!SAFE_DAY_REGEX.test(day) || !SAFE_MODEL_REGEX.test(model)) {
              problems.add("UNSAFE_VALUE");
            }
          }
        } else if (key === "topErrorTools") {
          if (!SAFE_TOP_ERROR_TOOLS_REGEX.test(val)) {
            problems.add("UNSAFE_VALUE");
          }
        } else {
          if (!SAFE_MODEL_REGEX.test(val)) {
            problems.add("UNSAFE_VALUE");
          }
        }
      }
    }
  }

  // Every numeric claim value must resolve to its own aggregate evidence entry
  // with the same number, and the claim's supporting list must name it.
  for (const claim of ledger.claims) {
    for (const [key, val] of Object.entries(claim.values)) {
      if (typeof val !== "number") continue;
      const evId = `agg:claim:${claim.template}:${key}`;
      const entry = ledger.evidence[evId];
      if (entry === undefined || !claim.supporting.includes(evId)) {
        problems.add("DANGLING_EVIDENCE");
        continue;
      }
      if (entry.value !== val) {
        problems.add("NUMBER_MISMATCH");
      }
    }
  }

  if (ledger.label !== null) {
    if (
      typeof ledger.label !== "string" ||
      sanitizeLabel(ledger.label) !== ledger.label
    ) {
      problems.add("UNSAFE_VALUE");
    }
  }

  if (Array.isArray(ledger.models)) {
    for (const m of ledger.models) {
      if (typeof m?.model !== "string" || sanitizeModel(m.model) !== m.model) {
        problems.add("UNSAFE_VALUE");
      }
      if (
        typeof m?.turns !== "number" ||
        !Number.isFinite(m.turns) ||
        m.turns < 0 ||
        typeof m?.costCents !== "number" ||
        !Number.isFinite(m.costCents) ||
        m.costCents < 0 ||
        typeof m?.errorStops !== "number" ||
        !Number.isFinite(m.errorStops) ||
        m.errorStops < 0 ||
        typeof m?.inputTokens !== "number" ||
        !Number.isFinite(m.inputTokens) ||
        m.inputTokens < 0 ||
        typeof m?.outputTokens !== "number" ||
        !Number.isFinite(m.outputTokens) ||
        m.outputTokens < 0 ||
        typeof m?.cacheReadTokens !== "number" ||
        !Number.isFinite(m.cacheReadTokens) ||
        m.cacheReadTokens < 0
      ) {
        problems.add("UNSAFE_VALUE");
      }
    }
  }

  if (Array.isArray(ledger.days)) {
    for (const d of ledger.days) {
      if (typeof d?.day !== "string" || sanitizeDay(d.day) !== d.day) {
        problems.add("UNSAFE_VALUE");
      }
      if (
        typeof d?.turns !== "number" ||
        !Number.isFinite(d.turns) ||
        d.turns < 0 ||
        typeof d?.costCents !== "number" ||
        !Number.isFinite(d.costCents) ||
        d.costCents < 0 ||
        typeof d?.errorStops !== "number" ||
        !Number.isFinite(d.errorStops) ||
        d.errorStops < 0
      ) {
        problems.add("UNSAFE_VALUE");
      }
    }
  }

  if (Array.isArray(ledger.toolRows)) {
    for (const t of ledger.toolRows) {
      if (typeof t?.tool !== "string" || sanitizeToolName(t.tool) !== t.tool) {
        problems.add("UNSAFE_VALUE");
      }
      if (
        typeof t?.calls !== "number" ||
        !Number.isFinite(t.calls) ||
        t.calls < 0 ||
        typeof t?.errors !== "number" ||
        !Number.isFinite(t.errors) ||
        t.errors <= 0
      ) {
        problems.add("UNSAFE_VALUE");
      }
    }
  }

  if (Array.isArray(ledger.cells)) {
    for (const c of ledger.cells) {
      if (
        typeof c?.costCents !== "number" ||
        !Number.isFinite(c.costCents) ||
        c.costCents < 0
      ) {
        problems.add("UNSAFE_VALUE");
      }
    }
  }

  if (ledger.outcome && typeof ledger.outcome === "object") {
    if (ledger.outcome.source === "git") {
      if (
        ledger.outcome.branch !== null &&
        (typeof ledger.outcome.branch !== "string" ||
          !/^[A-Za-z0-9._/-]{1,100}$/.test(ledger.outcome.branch))
      ) {
        problems.add("UNSAFE_VALUE");
      }
      const gitCounts = [
        ledger.outcome.commits,
        ledger.outcome.revertCommits,
        ledger.outcome.mergeCommits,
        ledger.outcome.filesChanged,
        ledger.outcome.insertions,
        ledger.outcome.deletions,
      ];
      if (
        gitCounts.some(
          (val) => typeof val !== "number" || !Number.isFinite(val) || val < 0,
        )
      ) {
        problems.add("UNSAFE_VALUE");
      }
      if (
        typeof ledger.outcome.windowFrom !== "string" ||
        ledger.outcome.windowFrom.trim() === "" ||
        typeof ledger.outcome.windowTo !== "string" ||
        ledger.outcome.windowTo.trim() === ""
      ) {
        problems.add("UNSAFE_VALUE");
      }
    } else if (ledger.outcome.source === "unavailable") {
      if (!VALID_UNAVAILABLE_REASONS[ledger.outcome.reason]) {
        problems.add("UNSAFE_VALUE");
      }
    } else {
      problems.add("UNSAFE_VALUE");
    }
  }

  if (ledger.permissionRequests !== null) {
    if (typeof ledger.permissionRequests !== "object") {
      problems.add("UNSAFE_VALUE");
    } else {
      const pr = ledger.permissionRequests;
      const numericHeaderFields = [
        pr.asked,
        pr.answered,
        pr.unanswered,
        pr.answeredWithoutRequest,
        pr.agentsAsked,
        pr.distinctPrograms,
        pr.distinctCommands,
        pr.commandsOmitted,
      ];
      if (
        numericHeaderFields.some(
          (val) => typeof val !== "number" || !Number.isFinite(val) || val < 0,
        )
      ) {
        problems.add("UNSAFE_VALUE");
      }
      if (Array.isArray(pr.tools)) {
        for (const t of pr.tools) {
          if (
            typeof t?.name !== "string" ||
            !SAFE_PERMISSION_NAME_REGEX.test(t.name)
          ) {
            problems.add("UNSAFE_VALUE");
          }
          if (
            [t?.asked, t?.allow, t?.deny, t?.other, t?.unanswered].some(
              (val) =>
                typeof val !== "number" || !Number.isFinite(val) || val < 0,
            )
          ) {
            problems.add("UNSAFE_VALUE");
          }
        }
      } else {
        problems.add("UNSAFE_VALUE");
      }
      if (Array.isArray(pr.programs)) {
        for (const p of pr.programs) {
          if (
            typeof p?.name !== "string" ||
            !SAFE_PERMISSION_NAME_REGEX.test(p.name)
          ) {
            problems.add("UNSAFE_VALUE");
          }
          if (
            [p?.asked, p?.allow, p?.deny, p?.other, p?.unanswered].some(
              (val) =>
                typeof val !== "number" || !Number.isFinite(val) || val < 0,
            )
          ) {
            problems.add("UNSAFE_VALUE");
          }
        }
      } else {
        problems.add("UNSAFE_VALUE");
      }
      if (Array.isArray(pr.commands)) {
        if (pr.commands.length > 50) {
          problems.add("UNSAFE_VALUE");
        }
        for (const cmd of pr.commands) {
          if (
            typeof cmd?.text !== "string" ||
            cmd.text.length > MAX_COMMAND_CHARS + 20 ||
            COMMAND_CONTROL_CHARACTERS.test(cmd.text)
          ) {
            problems.add("UNSAFE_VALUE");
          }
          if (
            typeof cmd?.tool !== "string" ||
            !SAFE_PERMISSION_NAME_REGEX.test(cmd.tool) ||
            typeof cmd?.kind !== "string" ||
            !SAFE_PERMISSION_NAME_REGEX.test(cmd.kind)
          ) {
            problems.add("UNSAFE_VALUE");
          }
          if (
            [
              cmd?.asked,
              cmd?.allow,
              cmd?.deny,
              cmd?.other,
              cmd?.unmatchedObservations,
            ].some(
              (val) =>
                typeof val !== "number" || !Number.isFinite(val) || val < 0,
            )
          ) {
            problems.add("UNSAFE_VALUE");
          }
        }
      } else {
        problems.add("UNSAFE_VALUE");
      }
    }
  }

  return Array.from(problems).sort() as LedgerProblemCode[];
}

export function verifyLedger(
  ledger: Ledger,
  input: LedgerInput,
): { ok: true } | { ok: false; problems: LedgerProblemCode[] } {
  const problems = new Set<LedgerProblemCode>(checkClaimRules(ledger));

  if (ledger.cutoff !== input.cutoff) {
    problems.add("MIXED_CUTOFF");
  }

  if (ledger.session !== deriveSessionLabel(input.mainSessionId)) {
    problems.add("NUMBER_MISMATCH");
  }

  const expected = buildLedger(input);

  if (ledger.coverage !== expected.coverage) {
    problems.add("BAD_COVERAGE");
  }

  if (
    JSON.stringify(ledger.treeCoverage) !==
    JSON.stringify(expected.treeCoverage)
  ) {
    problems.add("NUMBER_MISMATCH");
  }
  if (
    JSON.stringify(ledger.activity) !== JSON.stringify(expected.activity) ||
    JSON.stringify(ledger.failureRuns) !==
      JSON.stringify(expected.failureRuns) ||
    JSON.stringify(ledger.time) !== JSON.stringify(expected.time) ||
    JSON.stringify(ledger.decisions) !== JSON.stringify(expected.decisions) ||
    JSON.stringify(ledger.evidenceCoverage) !==
      JSON.stringify(expected.evidenceCoverage) ||
    JSON.stringify(ledger.versions) !== JSON.stringify(expected.versions) ||
    JSON.stringify(ledger.outcomeEvidence) !==
      JSON.stringify(expected.outcomeEvidence) ||
    JSON.stringify(ledger.questionForms) !==
      JSON.stringify(expected.questionForms) ||
    JSON.stringify(ledger.signals) !== JSON.stringify(expected.signals) ||
    JSON.stringify(ledger.candidates) !== JSON.stringify(expected.candidates)
  ) {
    problems.add("NUMBER_MISMATCH");
  }

  for (const claim of ledger.claims) {
    const expClaim = expected.claims.find((c) => c.template === claim.template);
    if (!expClaim) {
      for (const val of Object.values(claim.values)) {
        if (typeof val === "number") {
          problems.add("NUMBER_MISMATCH");
          break;
        }
      }
    } else {
      for (const [k, v] of Object.entries(claim.values)) {
        if (typeof v === "number" && expClaim.values[k] !== v) {
          problems.add("NUMBER_MISMATCH");
        }
      }
      for (const [k, v] of Object.entries(expClaim.values)) {
        if (typeof v === "number" && claim.values[k] !== v) {
          problems.add("NUMBER_MISMATCH");
        }
      }
      if (expClaim.values.completeness !== claim.values.completeness) {
        problems.add("NUMBER_MISMATCH");
      }
      if (
        claim.template === "skill-usage" &&
        expClaim.values.trackerWindow !== claim.values.trackerWindow
      ) {
        problems.add("NUMBER_MISMATCH");
      }
    }
  }

  const actualCounts: Partial<LedgerCounts> | undefined =
    typeof ledger.counts === "object" && ledger.counts !== null
      ? ledger.counts
      : undefined;
  for (const key of COUNT_KEYS) {
    if (actualCounts?.[key] !== expected.counts[key]) {
      problems.add("NUMBER_MISMATCH");
    }
  }

  for (const [k, ev] of Object.entries(ledger.evidence)) {
    const expEv = expected.evidence[k];
    if (expEv !== undefined && expEv.value !== ev.value) {
      problems.add("NUMBER_MISMATCH");
    }
  }
  for (const [k, expEv] of Object.entries(expected.evidence)) {
    const actEv = ledger.evidence[k];
    if (actEv !== undefined && actEv.value !== expEv.value) {
      problems.add("NUMBER_MISMATCH");
    }
  }

  if (
    JSON.stringify(ledger.skillUsage) !== JSON.stringify(expected.skillUsage)
  ) {
    problems.add("NUMBER_MISMATCH");
  }

  const rawCells: unknown = ledger.cells;
  if (!Array.isArray(rawCells)) {
    problems.add("NUMBER_MISMATCH");
  } else {
    const storedCells = rawCells as LedgerCell[];
    for (const cell of storedCells) {
      if (typeof cell?.key !== "string") {
        problems.add("UNSAFE_VALUE");
        continue;
      }
      if (sanitizeCellKey(cell.key) !== cell.key) {
        problems.add("UNSAFE_VALUE");
      }
    }
    if (JSON.stringify(storedCells) !== JSON.stringify(expected.cells)) {
      problems.add("NUMBER_MISMATCH");
    }
  }

  const storedHostSkills: HostSkillSummary | null = ledger.hostSkills ?? null;
  if (storedHostSkills !== null) {
    if (!Array.isArray(storedHostSkills.top)) {
      problems.add("NUMBER_MISMATCH");
    } else {
      for (const entry of storedHostSkills.top) {
        if (
          typeof entry?.id !== "string" ||
          !SAFE_HOST_SKILL_ID_REGEX.test(entry.id)
        ) {
          problems.add("UNSAFE_VALUE");
        }
      }
    }
  }
  if (!sameHostSkills(storedHostSkills, expected.hostSkills)) {
    problems.add("NUMBER_MISMATCH");
  }

  if (ledger.skillUsage !== null && Array.isArray(ledger.skillUsage.skills)) {
    for (const skill of ledger.skillUsage.skills) {
      if (
        typeof skill?.id !== "string" ||
        !SAFE_SKILL_ID_REGEX.test(skill.id)
      ) {
        problems.add("UNSAFE_VALUE");
      }
    }
  }

  for (const claim of ledger.claims) {
    if (expected.coverage === "partial" && claim.coverage !== "partial") {
      problems.add("BAD_COVERAGE");
    }
  }
  if (JSON.stringify(ledger.agents) !== JSON.stringify(expected.agents)) {
    problems.add("NUMBER_MISMATCH");
  }

  if (
    JSON.stringify(ledger.otherAgents) !== JSON.stringify(expected.otherAgents)
  ) {
    problems.add("NUMBER_MISMATCH");
  }

  if (
    JSON.stringify(ledger.improvements) !==
    JSON.stringify(expected.improvements)
  ) {
    problems.add("NUMBER_MISMATCH");
  }

  const SAFE_FOLDER_LABEL_REGEX = /^[A-Za-z0-9._ -]{1,64}$/;

  if (ledger.folder !== null && typeof ledger.folder === "object") {
    if (
      typeof ledger.folder.name !== "string" ||
      !SAFE_FOLDER_LABEL_REGEX.test(ledger.folder.name) ||
      (ledger.folder.parent !== null &&
        (typeof ledger.folder.parent !== "string" ||
          !SAFE_FOLDER_LABEL_REGEX.test(ledger.folder.parent)))
    ) {
      problems.add("UNSAFE_VALUE");
    }
  }

  if (JSON.stringify(ledger.folder) !== JSON.stringify(expected.folder)) {
    problems.add("NUMBER_MISMATCH");
  }

  if (ledger.lookups !== null && typeof ledger.lookups === "object") {
    if (Array.isArray(ledger.lookups.skills)) {
      for (const skill of ledger.lookups.skills) {
        if (
          typeof skill?.id !== "string" ||
          !SAFE_SKILL_ID_REGEX.test(skill.id)
        ) {
          problems.add("UNSAFE_VALUE");
        }
      }
    }
  }

  if (JSON.stringify(ledger.lookups) !== JSON.stringify(expected.lookups)) {
    problems.add("NUMBER_MISMATCH");
  }

  if (JSON.stringify(ledger.models) !== JSON.stringify(expected.models)) {
    problems.add("NUMBER_MISMATCH");
  }

  if (JSON.stringify(ledger.days) !== JSON.stringify(expected.days)) {
    problems.add("NUMBER_MISMATCH");
  }

  if (JSON.stringify(ledger.toolRows) !== JSON.stringify(expected.toolRows)) {
    problems.add("NUMBER_MISMATCH");
  }

  if (JSON.stringify(ledger.outcome) !== JSON.stringify(expected.outcome)) {
    problems.add("NUMBER_MISMATCH");
  }

  if (
    JSON.stringify(ledger.permissionRequests) !==
    JSON.stringify(expected.permissionRequests)
  ) {
    problems.add("NUMBER_MISMATCH");
  }

  if (
    JSON.stringify(ledger.permissionFriction) !==
    JSON.stringify(expected.permissionFriction)
  ) {
    problems.add("NUMBER_MISMATCH");
  }

  if (JSON.stringify(ledger.inventory) !== JSON.stringify(expected.inventory)) {
    problems.add("NUMBER_MISMATCH");
  }
  if (ledger.inventory !== null && Array.isArray(ledger.inventory.actors)) {
    for (const actor of ledger.inventory.actors) {
      if (
        typeof actor?.label !== "string" ||
        !SAFE_ACTOR_LABEL_REGEX.test(actor.label) ||
        typeof actor.token !== "string" ||
        !SAFE_ACTOR_TOKEN_REGEX.test(actor.token)
      ) {
        problems.add("UNSAFE_VALUE");
      }
    }
  }

  if (ledger.label !== expected.label) {
    problems.add("NUMBER_MISMATCH");
  }

  if (problems.size === 0) {
    return { ok: true };
  }
  return {
    ok: false,
    problems: Array.from(problems).sort() as LedgerProblemCode[],
  };
}
