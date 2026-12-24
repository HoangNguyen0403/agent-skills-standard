import type { ImprovementCandidate, LedgerImprovement } from "../improvements";
import type {
  Claim,
  Ledger,
  LedgerEvidenceCoverage,
  LedgerOutcomeEvidence,
  LedgerVersions,
} from "../ledger";
import type { CoverageInventory } from "../contracts";
import type { PermissionFriction } from "../permission-friction";
import {
  actionEvidenceSection,
  errorStopExposureCount,
  formatAgentKind,
  formatEvidenceCoverageSummary,
  formatMoney,
  formatQuestionFormsLine,
  formatRate,
  formatSessionReadCoverage,
  formatSessionSignals,
  formatTokensK,
  NEEDS_CONSENT_TEXT,
  plural,
  QUESTION_FORMS_LIMITS,
  QUESTION_FORMS_MAY_BE_INCOMPLETE,
  questionFormsMayBeIncomplete,
  rosterGapDetails,
} from "./format";
const MAX_SUMMARY_LINES = 80;
const MAX_SUMMARY_BYTES = 8192;

export type LedgerAgent = {
  label: string;
  kind: "read-only" | "commands-only" | "editing";
  editsMeasured?: boolean;
  turns: number;
  costCents: number;
  compactions: number;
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

export type OtherAgentsSummary = {
  count: number;
  turns: number;
  costCents: number;
};

export type LedgerFolder = { name: string; parent: string | null };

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

export type LedgerToolRow = { tool: string; calls: number; errors: number };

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

export type LedgerPermissionRequests = {
  asked: number;
  answered: number;
  unanswered: number;
  answeredWithoutRequest: number;
  agentsAsked: number;
  tools: LedgerPermissionRow[];
  programs: LedgerPermissionRow[];
  distinctPrograms: number;
  requestCountsBasis?: "deduplicated-events" | "raw-observations-may-duplicate";
  /** Request totals may count one request twice; no combined total is shown. */
  overlapUnresolved?: boolean;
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
};

type ViewLedger = Ledger & {
  folder?: LedgerFolder | null;
  lookups?: unknown;
  agents?: LedgerAgent[];
  otherAgents?: OtherAgentsSummary | null;
  improvements?: LedgerImprovement[];
  label?: string | null;
  models?: LedgerModel[];
  days?: LedgerDay[];
  toolRows?: LedgerToolRow[];
  outcome?: LedgerOutcome;
  permissionRequests?: LedgerPermissionRequests | null;
};

type RenderOptions = {
  maxManagerImprovements: number;
  maxMaintainerImprovements: number;
};

const DESTINATION_LABELS: Record<string, string> = {
  "permission-setup": "permission setup",
  "orchestration-config": "orchestration config",
  "agent-routing": "AGS routing",
  "provider-route-monitoring": "provider route monitoring",
  "session-linkage": "session linkage",
  "tracker-binding": "tracker binding",
  "tool-setup": "tool setup",
  "decision-review": "decision review",
};
const OUTCOME_UNAVAILABLE_REASONS: Record<
  "folder-missing" | "not-a-repo" | "git-error" | "not-measured",
  string
> = {
  "folder-missing": "session folder missing",
  "not-a-repo": "not a git repository",
  "git-error": "git could not be read safely",
  "not-measured": "not measured for this run",
};

function countOf(values: Claim["values"] | undefined, key: string): number {
  if (!values) return 0;
  const value = values[key];
  return typeof value === "number" ? value : 0;
}

function stringOf(
  values: Claim["values"] | undefined,
  key: string,
): string | null {
  if (!values) return null;
  const value = values[key];
  return typeof value === "string" ? value : null;
}

/**
 * Tracker-only runs read no session files, so the absence of a claim is not a
 * measured zero. Ledger-v2 records this as a not-measured tree.
 */
function treeIsUnmeasured(ledger: Ledger): boolean {
  return (
    ledger.evidenceMode === "tracker-only" ||
    ledger.treeCoverage?.state === "not-measured"
  );
}

function renderDelegationSegment(
  ledger: Ledger,
  coverageClaim: Claim | undefined,
): string {
  if (ledger.evidenceMode === "tracker-only") return "n/a";
  const agentsCreated = coverageClaim
    ? countOf(coverageClaim.values, "agentsCreated")
    : ledger.counts.agentsCreated;
  const agentsRead = coverageClaim
    ? countOf(coverageClaim.values, "agentsRead")
    : 0;
  const workerLabel =
    ledger.inventory?.known === true ? "declared worker" : "estimated worker";
  return `${plural(agentsRead, "worker file")} read of ${plural(
    agentsCreated,
    workerLabel,
  )}`;
}

function renderEvidenceCoverageLines(ledger: Ledger): string[] {
  const coverage: LedgerEvidenceCoverage | undefined = ledger.evidenceCoverage;
  if (coverage === undefined) {
    return [
      "Evidence coverage: not measured (legacy ledger has no coverage record; counts are unknown, not zero).",
    ];
  }
  const root =
    coverage.root === "unverified-root" ? "unverified" : "not applicable";
  // Older in-memory coverage records may predate these fields; never print an
  // absent value as if it were measured.
  const record = coverage as {
    confidence?: string;
    provenance?: string;
  };
  const confidence = record.confidence ?? "not-measured";
  const provenance = record.provenance ?? "not-measured";
  if (coverage.state === "not-measured") {
    return [
      `Evidence coverage: not measured (enumeration confidence ${confidence}; provenance ${provenance}; root ${root}). Counts are unknown, not zero.`,
    ];
  }
  const known = coverage.known ? "inventory known" : "inventory unverified";
  const reasons =
    coverage.partialReasons.length > 0
      ? `; partial reasons: ${coverage.partialReasons.join(", ")}`
      : "";
  const lines = [
    `Evidence coverage: ${coverage.state} (enumeration confidence ${confidence}; provenance ${provenance}; ${known}; root ${root}); descendants ${coverage.descendants.read} of ${plural(
      coverage.descendants.created,
      "descendant",
    )} read, ${coverage.descendants.gapped} gapped; host agents ${coverage.hostAgents.read} of ${plural(
      coverage.hostAgents.created,
      "host agent",
    )} read${coverage.hostAgents.truncated ? ", inventory truncated" : ""}${reasons}.`,
  ];
  const collection = coverage.collection;
  if (collection !== undefined) {
    lines.push(
      `Collection: enumeration ${collection.enumeration} (${collection.selection}; source ${collection.source}); expected ${collection.expected}, readable ${collection.readable}, missing ${collection.missing}, restricted ${collection.restricted}, unavailable ${collection.unavailable}, ambiguous ${collection.ambiguous}, truncated branches ${collection.truncatedBranches}.`,
    );
  }
  return lines;
}

function renderCaptureGapLine(ledger: Ledger): string {
  const coverage = ledger.evidenceCoverage;
  if (coverage === undefined || coverage.state === "not-measured") {
    return "Capture gaps (not agent-performance findings): not measured.";
  }
  const gaps = coverage.captureFailures;
  const unlinkedActors = Math.max(
    0,
    gaps.unlinkedActors -
      gaps.restrictedActors -
      gaps.unavailableActors -
      gaps.missingActors -
      gaps.remoteActors,
  );
  const total =
    gaps.restrictedActors +
    gaps.unavailableActors +
    gaps.missingActors +
    gaps.remoteActors +
    unlinkedActors;
  const parts: string[] = [];
  if (gaps.restrictedActors > 0)
    parts.push(`${gaps.restrictedActors} restricted`);
  if (gaps.unavailableActors > 0)
    parts.push(`${gaps.unavailableActors} unavailable`);
  if (gaps.missingActors > 0) parts.push(`${gaps.missingActors} missing`);
  if (gaps.remoteActors > 0) parts.push(`${gaps.remoteActors} remote`);
  if (unlinkedActors > 0) parts.push(`${unlinkedActors} unlinked`);
  if (gaps.truncatedHostInventory) parts.push("host inventory truncated");
  if (gaps.skippedLines > 0)
    parts.push(`${plural(gaps.skippedLines, "line")} skipped`);
  return `Capture gaps (not agent-performance findings): ${plural(
    total,
    "unread or unlinked actor",
  )}${parts.length > 0 ? ` (${parts.join(", ")})` : ""}.`;
}

function renderVersionsLine(versions: LedgerVersions | undefined): string {
  if (versions === undefined || versions.state === "not-measured") {
    return "Versions: not measured (unknown, not zero or absent).";
  }
  const omitted =
    versions.omitted > 0
      ? `; ${plural(versions.omitted, "entry", "entries")} omitted`
      : "";
  return `Versions (${versions.collectionMode}): server ${versions.server ?? "unknown"}; workflows ${versions.workflows.length}, skills ${versions.skills.length}, tools ${versions.tools.length}${omitted}. Null versions are unknown.`;
}

function renderCandidatesLine(
  candidates: ImprovementCandidate[] | undefined,
  evidenceState: string | undefined,
): string {
  if (candidates === undefined) {
    return "Candidates: not measured (legacy ledger has no candidate record).";
  }
  if (candidates.length === 0) {
    return evidenceState === "not-measured"
      ? "Candidates: not measured."
      : "Candidates: none measured.";
  }
  const measured = candidates.filter((c) => c.provenance === "measured").length;
  const partial = candidates.filter((c) => c.provenance === "partial").length;
  const notMeasured = candidates.length - measured - partial;
  const comparable = candidates.filter((c) => c.scope.comparable).length;
  const measuredAct = candidates.filter(
    (c) => c.provenance === "measured" && c.level === "act",
  ).length;
  return `Candidates: ${plural(
    candidates.length,
    "proposed candidate",
  )} (${measured} measured, ${partial} partial, ${notMeasured} not measured; ${comparable} comparable-scope; ${measuredAct} measured ACT); none adopted.`;
}

function renderOutcomeEvidenceLine(
  evidence: LedgerOutcomeEvidence | undefined,
): string {
  if (evidence === undefined) {
    return "Outcome evidence: not measured (no structured outcome record); declared outcomes and verifications are unknown, not zero.";
  }
  if (evidence.state === "not-measured") {
    return `Outcome evidence: not measured (capture ${evidence.capture ?? "unknown"}); declared outcomes and verifications are unknown, not zero.`;
  }
  const completeness = evidence.complete
    ? "complete"
    : `partial; ${plural(evidence.omitted, "record")} omitted`;
  if (evidence.state === "measured-empty") {
    return `Outcome evidence: measured empty (${completeness}); no structured outcome records were captured. This is not evidence of zero failures.`;
  }
  const declared = evidence.declared;
  const sources = evidence.sources;
  const invocations = evidence.invocations;
  const retries = evidence.retries;
  const verifications = evidence.verifications;
  return `Outcome evidence: ${evidence.state} (${completeness}; ${plural(
    evidence.attempts,
    "attempt",
  )}); declared passed ${declared.passed}, failed ${declared.failed} (agent declaration, not a verified failure), unknown ${declared.unknown}; sources observed ${sources.observed}, agent declaration ${sources.agentDeclaration}, attributed correction ${sources.attributedCorrection}, unknown ${sources.unknown}; invocations ok ${invocations.ok}, error ${invocations.error}, missing ${invocations.missing}; retries ${retries.total} (same check ${retries.sameCheck}, different check ${retries.differentCheck}, unresolved ${retries.unresolvedCheck}); verifications ${verifications.total} (separate declared actor ${verifications.separateActor} — not proof of independent verification, same actor ${verifications.sameActor}, check mismatch ${verifications.checkMismatch}, unresolved ${verifications.unresolved}, declared passed ${verifications.declaredPassed}, declared failed ${verifications.declaredFailed}).`;
}

interface ManagerImprovementDetails {
  title: string;
  saw: string;
  change: string;
  metric: string;
  value: string;
  level: string;
  destination: string;
}

function getManagerImprovementDetails(
  imp: LedgerImprovement,
  failureTool?: string | null,
): ManagerImprovementDetails | null {
  const level = imp.level.toUpperCase();
  const destination = DESTINATION_LABELS[imp.destination] ?? imp.destination;
  const val = imp.values;

  let title: string;
  let saw: string;
  let change: string;
  let metric: string;
  let valueStr: string;

  switch (imp.rule) {
    case "guardrail-answers": {
      const per100 = formatRate(val.per100Tenths ?? 0);
      // Older ledgers carry no `other` value on this improvement; derive it from
      // the recorded partition so the category is not silently reported as zero.
      const other =
        typeof val.other === "number"
          ? val.other
          : Math.max(
              0,
              (val.answers ?? 0) - (val.allow ?? 0) - (val.deny ?? 0),
            );
      title = `Recorded permission responses: ${val.answers ?? 0} (${val.allow ?? 0} requested allow, ${val.deny ?? 0} requested deny, ${other} other)`;
      saw = `the report recorded ${val.answers ?? 0} successful respond_to_permission results; answering actor and human provenance are not measured, and host application is not recorded; ${val.targetsAtLeast3 ?? 0} agents were the target of 3 or more successful recorded responses; ${val.deny ?? 0} were requested denials.`;
      change = `review repeated requested-allow entries and inspect each requested-deny entry under the existing approval policy; counts alone do not establish safety or justify allowlisting`;
      metric = "successful permission responses per 100 turns";
      valueStr = per100;
      break;
    }
    case "cost-concentration": {
      const ctxMain = formatTokensK(val.cacheReadPerTurnMain ?? 0);
      const ctxOthers = formatTokensK(val.cacheReadPerTurnOthers ?? 0);
      const sideCalls = val.sideCalls ?? 0;
      const sideCost = val.sideCallCostCents ?? 0;
      const sideNote =
        sideCalls > 0
          ? ` ${plural(sideCalls, "side/helper call")}${sideCost > 0 ? ` (${formatMoney(sideCost)})` : ""} are excluded from that share.`
          : "";
      title = `Main agent carries ${val.sharePercent ?? 0}% of measured turn cost`;
      saw = `main runs at ${ctxMain} cached tokens per turn (workers ${ctxOthers}) with ${val.compactionsMain ?? 0} compactions; it made ${val.mainReadCalls ?? 0} reads, ${val.mainEditCalls ?? 0} edit-tool calls and ${val.mainCoordinationCalls ?? 0} coordination calls itself.${sideNote}`;
      change = `check whether those reads and edits could be delegated; consider a turn limit per session and a cost alert`;
      metric = "cached tokens per main turn";
      valueStr = ctxMain;
      break;
    }
    case "unguarded-edits": {
      title = `${val.unguardedEdits ?? 0} of ${val.editEpisodes ?? 0} edits ran without a file-routed lookup`;
      saw = `edit and file-write calls with no load_skills_for_files by the same agent since its last full compaction or context reduction; ${val.byFilesTotal ?? 0} file lookups vs ${val.getSkillTotal ?? 0} lookups by name.`;
      change = `check the router trigger and the brief given to agents that edit files`;
      metric = "unguarded edit share";
      valueStr = `${val.unguardedPercent ?? 0}%`;
      break;
    }
    case "human-intervention": {
      const per100 = formatRate(val.per100Tenths ?? 0);
      title = `Ask-tool calls: ${val.askCalls ?? 0} recorded calls, ${plural(val.abortedStops ?? 0, "aborted stop")}`;
      saw = `combined ask-tool and aborted-stop observations were ${per100} per 100 turns.`;
      change = `review ask-tool call and aborted-stop observations before changing setup`;
      metric = "combined ask-tool and aborted-stop observations per 100 turns";
      valueStr = per100;
      break;
    }
    case "repeated-permission-requests": {
      title = `${val.repeatedRequests ?? 0} of ${val.requests ?? 0} permission requests repeated a tool category`;
      saw = `${val.answered ?? 0} were answered and ${val.unanswered ?? 0} unanswered; repeated requests share a tool category, not proven-identical commands; safety and avoidability are unknown.`;
      change = `review repeated requests against the existing approval policy; counts alone do not establish safety or justify allowlisting`;
      metric = "repeated tool-category request share";
      valueStr = `${val.repeatedPercent ?? 0}%`;
      break;
    }
    case "agent-error-concentration": {
      const agentsCount = val.agents ?? 0;
      title = `${plural(agentsCount, "agent")} ended at least half their turns in an error`;
      saw = `the worst: ${val.worstErrorStops ?? 0} of ${val.worstTurns ?? 0} turns.`;
      change = `read the error category of those records before changing any routing`;
      metric = "agents above half error turns";
      valueStr = `${agentsCount}`;
      break;
    }
    case "lookup-misses": {
      const unrecorded = val.unrecordedCalls ?? 0;
      const recorded = Math.max(0, (val.calls ?? 0) - unrecorded);
      title =
        unrecorded === 0
          ? `${val.noMatchCalls ?? 0} of ${val.calls ?? 0} lookups matched nothing`
          : recorded === 0
            ? `${val.calls ?? 0} lookups made; matches not measured`
            : `${val.noMatchCalls ?? 0} of ${recorded} recorded lookups matched nothing (${unrecorded} unrecorded)`;
      saw =
        unrecorded === 0
          ? `AGS returned no skill for ${val.percent ?? 0}% of lookups (${val.filesNoMatch ?? 0} by file, ${val.keywordsNoMatch ?? 0} by keyword).`
          : `AGS returned no skill for ${val.percent ?? 0}% of ${recorded} recorded lookups (${val.filesNoMatch ?? 0} by file, ${val.keywordsNoMatch ?? 0} by keyword); ${unrecorded} lookups had no recorded result.`;
      change = `check the trigger words and file patterns of the skills these lookups should have found, and the file types the lookups were for`;
      metric = "lookups that matched nothing";
      valueStr = `${val.percent ?? 0}%`;
      break;
    }
    case "failure-run": {
      title = `${val.runs ?? 0} same-tool failure runs; longest ${val.longest ?? 0}`;
      saw = `the longest consecutive error-result streak was ${val.longest ?? 0} for ${val.tool ?? failureTool ?? "an unknown tool"}.`;
      change = `inspect the tool setup and error category before changing routing`;
      metric = "longest same-tool error run";
      valueStr = `${val.longest ?? 0}`;
      break;
    }
    case "decision-review-backlog": {
      title = `${val.defaultPendingReview ?? 0} agent-declared decisions pending review`;
      saw = `${val.highImpactDefaultPendingReview ?? 0} pending decisions were marked high impact.`;
      change = `review the declared defaults; these records do not establish authorization`;
      metric = "high-impact pending decisions";
      valueStr = `${val.highImpactDefaultPendingReview ?? 0}`;
      break;
    }
    default: {
      return null;
    }
  }

  return { title, saw, change, metric, value: valueStr, level, destination };
}

function renderMaintainerImprovement(
  imp: LedgerImprovement,
  inventoryKnown: boolean,
): string | null {
  switch (imp.rule) {
    case "coverage-gap": {
      const inventoryGaps = imp.values.inventoryGaps ?? 0;
      if (inventoryGaps > 0) {
        return `- Declared inventory gap: ${inventoryGaps} ${inventoryGaps === 1 ? "entry" : "entries"} unread or unlinked; created-agent linkage lower bound: ${imp.values.unlinkedAgents ?? 0} of ${imp.values.agentsCreated ?? 0} (session-linkage).`;
      }
      const workerLabel = inventoryKnown
        ? "declared worker"
        : "estimated worker";
      return `- ${imp.values.unlinkedAgents ?? 0} of ${plural(imp.values.agentsCreated ?? 0, workerLabel)} have no session file read; Paseo agent sessions cannot be linked from the session file alone (session-linkage).`;
    }
    case "tracker-not-measured":
      return `- Server tracker numbers cover this process only, so lookups that matched nothing and bodies returned are not measured for this session (tracker-binding).`;
    case "permission-timing-unmeasured":
      return `- ${imp.values.answered ?? 0} permission requests were answered but no structured request/answer timestamp pair supports a wait measurement; wait time remains unknown, not zero (tracker-binding).`;
    default:
      return null;
  }
}
function renderLookupKind(
  label: string,
  calls: number,
  noMatch: number,
  unrecorded: number,
  verbose: boolean,
): string {
  if (calls > 0 && unrecorded >= calls) {
    return `${label} ${calls} (results not recorded)`;
  }
  if (unrecorded > 0) {
    return `${label} ${calls} (${noMatch} of ${calls - unrecorded} recorded matched nothing; ${unrecorded} unrecorded)`;
  }
  return verbose
    ? `${label} ${calls} (${noMatch} matched nothing)`
    : `${label} ${calls} (${noMatch})`;
}

function renderAgsLookupsLine(lookupsClaim: Claim): string {
  const v = lookupsClaim.values;
  const bodiesReturned = countOf(v, "bodiesReturned");
  const distinctSkills = countOf(v, "distinctSkills");
  const calls = countOf(v, "calls");
  const noMatchCalls = countOf(v, "noMatchCalls");
  const reusedBodies = countOf(v, "reusedBodies");
  const errorCalls = countOf(v, "errorCalls");
  const unrecordedCalls = countOf(v, "unrecordedCalls");
  const filesCalls = countOf(v, "filesCalls");
  const filesNoMatch = countOf(v, "filesNoMatch");
  const keywordsCalls = countOf(v, "keywordsCalls");
  const keywordsNoMatch = countOf(v, "keywordsNoMatch");
  const nameCalls = countOf(v, "nameCalls");
  const nameNoMatch = countOf(v, "nameNoMatch");
  const recordedCalls = Math.max(0, calls - unrecordedCalls);
  const kinds = `Calls ${renderLookupKind(
    "by file",
    filesCalls,
    filesNoMatch,
    countOf(v, "filesUnrecorded"),
    true,
  )}, ${renderLookupKind(
    "by keyword",
    keywordsCalls,
    keywordsNoMatch,
    countOf(v, "keywordsUnrecorded"),
    false,
  )}, ${renderLookupKind(
    "by name",
    nameCalls,
    nameNoMatch,
    countOf(v, "nameUnrecorded"),
    false,
  )}`;

  if (unrecordedCalls > 0) {
    if (recordedCalls === 0) {
      const errorsOnly =
        errorCalls > 0 ? `; ${plural(errorCalls, "error")}` : "";
      return `AGS lookups: matches and returned skills are not measured${errorsOnly}. ${kinds}.`;
    }
    const measured = `${
      distinctSkills > 0
        ? `${plural(bodiesReturned, "skill body", "skill bodies")} returned from ${plural(distinctSkills, "distinct skill")}`
        : "no skill bodies returned"
    } across ${plural(recordedCalls, "recorded lookup")}; ${noMatchCalls} matched nothing; ${reusedBodies} already loaded; ${plural(
      errorCalls,
      "error",
    )}; ${plural(unrecordedCalls, "lookup")} unrecorded`;
    return `AGS lookups: ${measured}. ${kinds}. Skill-level detail is in report.html.`;
  }

  return `AGS lookups: ${plural(
    bodiesReturned,
    "skill body",
    "skill bodies",
  )} returned from ${plural(
    distinctSkills,
    "distinct skill",
  )}; ${noMatchCalls} of ${plural(
    calls,
    "lookup",
  )} matched nothing; ${reusedBodies} already loaded; ${plural(
    errorCalls,
    "error",
  )}. ${kinds}. Skill-level detail is in report.html.`;
}

function renderPermissionRequestsLine(
  ledger: ViewLedger,
  pr: LedgerPermissionRequests,
): string {
  const permReqClaim = ledger.claims.find(
    (c) => (c.template as string) === "permission-requests",
  );
  const asked = permReqClaim ? countOf(permReqClaim.values, "asked") : pr.asked;
  const agentsAsked = permReqClaim
    ? countOf(permReqClaim.values, "agentsAsked")
    : pr.agentsAsked;
  const answered = permReqClaim
    ? countOf(permReqClaim.values, "answered")
    : pr.answered;
  const unanswered = permReqClaim
    ? countOf(permReqClaim.values, "unanswered")
    : pr.unanswered;
  const allowed = permReqClaim
    ? countOf(permReqClaim.values, "allowed")
    : pr.tools.reduce((sum, t) => sum + t.allow, 0);
  const denied = permReqClaim
    ? countOf(permReqClaim.values, "denied")
    : pr.tools.reduce((sum, t) => sum + t.deny, 0);
  const other = permReqClaim
    ? countOf(permReqClaim.values, "otherVerdict")
    : pr.tools.reduce((sum, t) => sum + t.other, 0);
  const unmatchedAnswers = permReqClaim
    ? countOf(permReqClaim.values, "answeredWithoutRequest")
    : pr.answeredWithoutRequest;
  const basis =
    pr.requestCountsBasis === "deduplicated-events"
      ? "request totals and tool/program breakdowns deduplicate actor+request identities across nodes; the earliest valid timestamped response supplies the category (ties keep the first observed)"
      : pr.requestCountsBasis === "raw-observations-may-duplicate"
        ? "event capture is incomplete, so request totals and tool/program breakdowns use raw observations and may duplicate"
        : "request-count basis not recorded";
  const rawBasis = pr.requestCountsBasis !== "deduplicated-events";
  const sourceLabel = rawBasis
    ? "Raw-observation request sources"
    : "Request sources";
  const approverLabel = rawBasis ? "Raw-observation approvers" : "Approvers";
  const sourceCounts =
    pr.sources === undefined
      ? null
      : `${plural(pr.sources.notifications, "notification row")}, ${plural(
          pr.sources.toolApprovals,
          "tool-approval row",
        )}, ${pr.sources.joined} joined by shared id`;
  const breakdownLine = `Identity rows (not distinct requests): ${plural(
    asked,
    "row",
  )} from ${plural(
    agentsAsked,
    "agent",
  )}; ${answered} answered (${allowed} requested allow, ${denied} requested deny, ${other} other), ${unanswered} unanswered.`;
  // Without a shared id, notification-only and tool-approval-only rows may be
  // the same request, so a combined total would overstate it.
  let line =
    sourceCounts !== null && pr.overlapUnresolved === true
      ? `Permission requests: no combined request total (${sourceCounts}); notification-only and tool-approval-only rows share no id, so they may describe the same request and the tool and program breakdowns may count one request twice. ${breakdownLine}`
      : `Permission requests: ${plural(asked, "request")} from ${plural(
          agentsAsked,
          "agent",
        )}; ${answered} answered (${allowed} requested allow, ${denied} requested deny, ${other} other), ${unanswered} unanswered; ${basis}. Request totals combine tool_approval_requested/resolved custom rows and permission-required notifications, joined by actor+requestId when requestId is present (approval-only rows without requestId are keyed by toolCallId). Permission-response totals separately count successful tool-call results; failed and result-missing calls are reported separately.`;
  if (pr.sources && pr.overlapUnresolved !== true) {
    line += ` ${sourceLabel}: ${sourceCounts}.`;
  }
  if (pr.approvers) {
    line += ` ${approverLabel}: ${pr.approvers.local} local, ${pr.approvers.extension} extension, ${pr.approvers.unknown} unknown.`;
  }

  if (unmatchedAnswers > 0) {
    line += ` ${plural(
      unmatchedAnswers,
      "unmatched response request-ID entry",
      "unmatched response request-ID entries",
    )} use the same request-count basis; they do not represent unique unanswered requests.`;
  }

  if (pr.tools && pr.tools.length > 0) {
    const topTools = pr.tools.slice(0, 3);
    const toolParts = topTools.map((t) => `${t.name} ${t.asked}`);
    line += ` By tool: ${toolParts.join(", ")}.`;
  }

  if (pr.programs && pr.programs.length > 0) {
    const topPrograms = pr.programs.slice(0, 5);
    const progParts = topPrograms.map(
      (p) =>
        `${p.name} ${p.asked} (${p.allow} requested allow, ${p.deny} requested deny)`,
    );
    line += ` Top programs: ${progParts.join(", ")}.`;
  }

  return line;
}

function renderCoverageWarning(
  coverage: "complete" | "partial",
  inventory: CoverageInventory | null,
  coverageClaim: Claim | undefined,
  trackerOnly: boolean,
): string | null {
  const sessions = formatSessionReadCoverage(
    coverageClaim?.values,
    trackerOnly,
  );
  if (inventory === null) {
    return coverage === "partial"
      ? `Warning: evidence coverage is partial; no session-file delegation completeness is claimed. ${sessions}`
      : null;
  }
  const gaps =
    inventory.missing +
    inventory.restricted +
    inventory.unavailable +
    inventory.remote +
    inventory.unlinked;
  if (
    coverage === "complete" &&
    gaps === 0 &&
    inventory.read >= inventory.expected
  ) {
    return null;
  }
  const details = rosterGapDetails(inventory);
  const detailText = details.length > 0 ? ` (${details.join(", ")})` : "";
  return `Warning: evidence coverage is partial — ${sessions} ${inventory.read} of ${plural(
    inventory.expected,
    "declared actor",
  )} opened${detailText}. Delegation completeness is not claimed.`;
}

const ACTOR_STATE_LABELS: Record<string, string> = {
  read: "read",
  missing: "missing source",
  restricted: "restricted",
  unavailable: "unavailable",
  "remote-not-authorized": "remote (not authorized)",
  unlinked: "unlinked",
};

function renderRosterLines(inventory: CoverageInventory): string[] {
  const lines: string[] = ["## Delegation"];
  const provenance = inventory.provenance.replace(/-/g, " ");
  lines.push(
    `Roster (${provenance} declaration, unverified host lineage): ${inventory.linked} linked, ${inventory.read} read, ${inventory.missing} missing, ${inventory.restricted} restricted, ${inventory.unavailable} unavailable, ${inventory.remote} remote, ${inventory.unlinked} unlinked.`,
  );
  const shown = inventory.actors.slice(0, 12);
  for (const actor of shown) {
    const state = ACTOR_STATE_LABELS[actor.state] ?? actor.state;
    const parent = actor.parentLabel === null ? "root" : actor.parentLabel;
    const turns =
      actor.turns === null ? "turns unknown" : plural(actor.turns, "turn");
    lines.push(`- ${actor.label} (parent ${parent}): ${state}; ${turns}.`);
  }
  const omitted = inventory.actors.length - shown.length;
  if (omitted > 0) {
    lines.push(
      `- ${omitted} more declared actors are not shown; the full roster is in report.html.`,
    );
  }
  return lines;
}

function renderFrictionLine(friction: PermissionFriction): string {
  const parts = [
    friction.overlapUnresolved === true
      ? `Permission friction: no combined request total; notification-only and tool-approval-only rows may describe the same request, so the ${plural(friction.requests, "counted identity row")} may include a repeat. ${friction.answered} answered, ${friction.unanswered} unanswered; repeats and wait time are not assessed; safety and avoidability are unknown.`
      : `Permission friction: ${plural(friction.requests, "request")} observed; ${friction.answered} answered, ${friction.unanswered} unanswered, ${plural(friction.repeatedRequests, "repeat request")} in the same tool category; safety and avoidability are unknown.`,
  ];
  if (friction.humanAnswers !== null) {
    parts.push(`Human answers: ${friction.humanAnswers}.`);
  }
  if (friction.orchestratorAnswers !== null) {
    parts.push(`Orchestrator answers: ${friction.orchestratorAnswers}.`);
  }
  if (friction.waitMs !== null && friction.overlapUnresolved !== true) {
    parts.push(
      `Waited ${friction.waitMs} ms across ${plural(friction.waitMeasuredRequests, "measured request")}.`,
    );
  }
  parts.push(`Coverage: ${friction.coverage}.`);
  return parts.join(" ");
}

function escapeMarkdownLinkText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\\/g, "\\\\")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]");
}

const ACTION_DECISIONS: Readonly<Record<string, string>> = {
  "guardrail-answers":
    "review repeated requested-allow entries and inspect each requested-deny entry under the existing approval policy?",
  "repeated-permission-requests":
    "review repeated requests against the existing approval policy?",
  "cost-concentration":
    "split the orchestrator session and hand reads and edits to workers, or accept the cost?",
  "unguarded-edits": "require a file lookup before edits in the worker brief?",
  "lookup-misses":
    "fix the trigger words and file patterns of the skills these lookups missed?",
  "human-intervention":
    "review ask-tool calls and aborted-stop observations before changing setup?",
  "agent-error-concentration": "check the provider route before the next run?",
  "failure-run": "inspect and fix the repeated tool failure source?",
  "decision-review-backlog":
    "who reviews the agent-declared pending decisions before action?",
};

function renderLines(ledger: ViewLedger, options: RenderOptions): string[] {
  const lines: string[] = [];
  const inventory = ledger.inventory ?? null;
  const friction = ledger.permissionFriction ?? null;

  const evidenceStr =
    ledger.evidenceMode === "tracker-only"
      ? "tracker only (no session files read)"
      : "native session files";
  const rootStr =
    ledger.rootVerification === "unverified-root" ? "unverified root" : "n/a";

  const coverageClaim = ledger.claims.find((c) => c.template === "coverage");
  const costDriversClaim = ledger.claims.find(
    (c) => c.template === "cost-drivers",
  );
  const permClaim = ledger.claims.find(
    (c) => c.template === "permission-answers",
  );
  const routingClaim = ledger.claims.find(
    (c) => c.template === "routing-order",
  );
  const skillUsageClaim = ledger.claims.find(
    (c) => c.template === "skill-usage",
  );
  const lookupsClaim = ledger.claims.find(
    (c) => (c.template as string) === "ags-lookups",
  );

  const renderedEvidenceIds = new Set([
    "sec-signals",
    "sec-decisions",
    "sec-lookups",
  ]);
  if (ledger.permissionRequests != null)
    renderedEvidenceIds.add("sec-permissions");
  if (
    ledger.claims.some((claim) => claim.template === "cost-drivers") ||
    (ledger.models?.length ?? 0) > 0
  ) {
    renderedEvidenceIds.add("sec-cost");
  }
  if (
    (ledger.cells ?? []).some((cell) => cell.errorStops > 0) ||
    (errorStopExposureCount(ledger.claims) ?? 0) > 0
  ) {
    renderedEvidenceIds.add("sec-errors");
  }
  if (ledger.permissionFriction != null)
    renderedEvidenceIds.add("sec-friction");
  if ((ledger.agents?.length ?? 0) > 0) renderedEvidenceIds.add("sec-agents");

  const treeCoverage = ledger.treeCoverage;
  const treeHeader =
    treeCoverage.state === "not-measured"
      ? "Tree: not measured"
      : `Tree: ${treeCoverage.state} (${treeCoverage.agentsRead} of ${treeCoverage.agentsCreated} observed agents read; created counts use observed task/create_agent calls and may include failures)`;

  // Line 1: Header. `Session files` describes session files only; the worker
  // roster is reported separately as `Delegation`.
  lines.push(
    `Session files: ${ledger.evidenceMode === "tracker-only" ? "not read" : ledger.coverage} | ${treeHeader} | Evidence: ${evidenceStr} | Root: ${rootStr} | Delegation: ${renderDelegationSegment(
      ledger,
      coverageClaim,
    )} | Cutoff: ${ledger.cutoff}`,
  );

  // Line 2: Scope
  if (coverageClaim) {
    const sessionPart =
      ledger.session === null ? "" : `session ${ledger.session} | `;
    let folderPart = "";
    if (ledger.folder) {
      const folderStr = ledger.folder.parent
        ? `${ledger.folder.parent}/${ledger.folder.name}`
        : ledger.folder.name;
      folderPart = `folder ${folderStr} | `;
    }
    lines.push(
      `Scope: ${sessionPart}${folderPart}${coverageClaim.scope.from} to ${coverageClaim.scope.to}`,
    );
  }
  if (ledger.label != null) {
    lines.push(`Title: ${ledger.label} (agent-supplied, unverified)`);
  }

  // Coverage warning first: it qualifies every number that follows.
  const warning = renderCoverageWarning(
    ledger.coverage,
    inventory,
    coverageClaim,
    ledger.evidenceMode === "tracker-only",
  );
  if (warning !== null) {
    lines.push("");
    lines.push(warning);
  }

  const managerImps = (ledger.improvements ?? []).filter(
    (imp) => imp.audience === "manager",
  );
  const selectedManager = managerImps.slice(0, options.maxManagerImprovements);
  const coverageSummary = formatEvidenceCoverageSummary(
    ledger,
    coverageClaim?.values,
  );
  const summaryToolErrorsClaim = ledger.claims.find(
    (claim) => claim.template === "tool-errors",
  );
  const failedToolCalls =
    ledger.evidenceMode === "tracker-only"
      ? null
      : typeof summaryToolErrorsClaim?.values.failedToolCalls === "number"
        ? summaryToolErrorsClaim.values.failedToolCalls
        : null;
  const errorStops =
    ledger.evidenceMode === "tracker-only"
      ? null
      : errorStopExposureCount(ledger.claims);
  lines.push("");
  lines.push("## Summary");
  lines.push(`Evidence coverage: ${coverageSummary}`);
  lines.push(
    `Signals: ${failedToolCalls ?? "not measured"} failed tool calls and ${errorStops ?? "not measured"} error stops. These are session signals, not product or test failures.`,
  );
  lines.push("Impact: not assessed.");
  lines.push("Next:");
  if (selectedManager.length === 0 && managerImps.length === 0) {
    lines.push(
      "No actions suggested from the measured signals. This is not a judgment of session quality.",
    );
  } else if (selectedManager.length === 0) {
    lines.push(
      `${managerImps.length} actions omitted for length; see report.html.`,
    );
  } else {
    selectedManager.forEach((imp) => {
      const details = getManagerImprovementDetails(
        imp,
        ledger.failureRuns?.longest?.tool ?? null,
      );
      if (details === null) return;
      const title = details.title;
      const decision = ACTION_DECISIONS[imp.rule] ?? details.change;
      const evidenceId = actionEvidenceSection(
        imp.rule,
        imp.values,
        ledger,
        renderedEvidenceIds,
      );
      const safeTitle = escapeMarkdownLinkText(title);
      const evidenceLink =
        evidenceId !== null
          ? `[${safeTitle}](report.html#${evidenceId})`
          : safeTitle;
      lines.push(`- ${evidenceLink} — Decide: ${decision}`);
      lines.push("  Owner: unassigned");
    });
    const omitted = managerImps.length - selectedManager.length;
    if (omitted > 0) {
      lines.push(
        selectedManager.length < Math.min(3, managerImps.length)
          ? `${omitted} actions omitted for length; see report.html.`
          : `${omitted} additional actions; see report.html.`,
      );
    }
  }

  lines.push("");
  lines.push("## Do next");
  if (selectedManager.length === 0) {
    if (managerImps.length > 0) {
      lines.push(
        `${managerImps.length} actions omitted for length; see report.html.`,
      );
    } else {
      lines.push(
        "No actions suggested from the measured signals. This is not a judgment of session quality.",
      );
    }
  } else {
    selectedManager.forEach((imp) => {
      const details = getManagerImprovementDetails(
        imp,
        ledger.failureRuns?.longest?.tool ?? null,
      );
      if (details === null) return;
      const evidenceId = actionEvidenceSection(
        imp.rule,
        imp.values,
        ledger,
        renderedEvidenceIds,
      );
      const safeTitle = escapeMarkdownLinkText(details.title);
      const linkedTitle =
        evidenceId !== null
          ? `[${safeTitle}](report.html#${evidenceId})`
          : safeTitle;
      lines.push(`- ${linkedTitle}`);
      lines.push(`   Saw: ${details.saw}`);
      lines.push(
        `   Change (${details.destination}): ${details.change}. Next time: ${details.metric} (now ${details.value}).`,
      );
    });
    const omitted = managerImps.length - selectedManager.length;
    if (omitted > 0) {
      lines.push(
        selectedManager.length < Math.min(3, managerImps.length)
          ? `${omitted} actions omitted for length; see report.html.`
          : `${omitted} additional actions; see report.html.`,
      );
    }
  }

  if (inventory !== null) {
    lines.push("");
    lines.push(...renderRosterLines(inventory));
  }

  lines.push("");
  lines.push(...renderEvidenceCoverageLines(ledger));
  lines.push(renderCaptureGapLine(ledger));
  lines.push(renderVersionsLine(ledger.versions));
  lines.push(
    renderCandidatesLine(ledger.candidates, ledger.evidenceCoverage?.state),
  );
  lines.push(renderOutcomeEvidenceLine(ledger.outcomeEvidence));
  lines.push(formatSessionSignals(ledger.signals));
  if (ledger.outcomeStoreHealth != null) {
    lines.push(
      `Local store health at preparation time: ${ledger.outcomeStoreHealth.corruptLines} corrupt lines.`,
    );
  }

  // ## Bottom line
  lines.push("");
  lines.push("## Bottom line");

  const bottomLineParts: string[] = [];

  // Clause 1: Agent observation (coverage)
  if (coverageClaim && treeIsUnmeasured(ledger)) {
    bottomLineParts.push(
      "Observed: delegation not measured (tracker only; no session files read).",
    );
  } else if (coverageClaim) {
    const created = countOf(coverageClaim.values, "agentsCreated");
    const observed = countOf(coverageClaim.values, "agentsRead");
    const agentsList = ledger.agents ?? [];
    const workersCount =
      (agentsList.length > 0 ? agentsList.length - 1 : 0) +
      (ledger.otherAgents?.count ?? 0);
    const workerLabel =
      ledger.inventory?.known === true ? "declared worker" : "estimated worker";
    const agentDetail = `${observed} worker files read of ${plural(
      created,
      workerLabel,
    )}`;
    bottomLineParts.push(
      `Observed: main + ${plural(workersCount, "worker")} (${agentDetail}).`,
    );
  }

  // Clause 2: Main cost & turns (cost-drivers)
  if (costDriversClaim) {
    const turnsMain = countOf(costDriversClaim.values, "turnsMain");
    const costCentsMain = countOf(costDriversClaim.values, "costCentsMain");
    const costCentsOthers = countOf(costDriversClaim.values, "costCentsOthers");
    const totalCost = costCentsMain + costCentsOthers;
    const share =
      totalCost > 0 ? Math.round((costCentsMain * 100) / totalCost) : 0;
    const ctxMain = formatTokensK(
      countOf(costDriversClaim.values, "cacheReadPerTurnMain"),
    );
    const turnsOthersBL = countOf(costDriversClaim.values, "turnsOthers");
    const ctxOthers =
      turnsOthersBL > 0
        ? formatTokensK(
            countOf(costDriversClaim.values, "cacheReadPerTurnOthers"),
          )
        : "none";
    const sideCalls = countOf(costDriversClaim.values, "sideCalls");
    const sideCost = countOf(costDriversClaim.values, "sideCallCostCents");
    const sideText =
      sideCalls > 0
        ? `; ${plural(sideCalls, "side/helper call")}${sideCost > 0 ? ` (${formatMoney(sideCost)})` : ""} excluded`
        : "";
    bottomLineParts.push(
      `Main: ${plural(turnsMain, "turn")}, ${formatMoney(costCentsMain)} est. (${share}% of measured turn cost${sideText}) at ${ctxMain} cached tokens per turn (workers: ${ctxOthers}).`,
    );
  }

  // Clause 3: Recorded permission responses (permission-answers)
  if (permClaim) {
    const answers = countOf(permClaim.values, "answers");
    const deny = countOf(permClaim.values, "deny");
    bottomLineParts.push(
      `${plural(answers, "successful permission response")} (${deny} requested deny).`,
    );
  }

  // Clause 4: AGS lookups (routing-order)
  if (routingClaim) {
    const lookupsMain = countOf(routingClaim.values, "lookupsMain");
    const lookupsOthers = countOf(routingClaim.values, "lookupsOthers");
    bottomLineParts.push(
      `AGS lookups: ${lookupsMain} by main, ${lookupsOthers} by workers.`,
    );
  }

  if (bottomLineParts.length > 0) {
    lines.push(bottomLineParts.join(" "));
  }

  // ## Scorecards
  lines.push("");
  lines.push("## Scorecards");

  if (permClaim) {
    const answers = countOf(permClaim.values, "answers");
    const allow = countOf(permClaim.values, "allow");
    const deny = countOf(permClaim.values, "deny");
    const other =
      typeof permClaim.values.other === "number"
        ? permClaim.values.other
        : Math.max(0, answers - allow - deny);
    const askCalls = countOf(permClaim.values, "askCalls");
    const abortedStops = countOf(permClaim.values, "abortedStops");
    const targetsAtLeast3 = countOf(permClaim.values, "targetsAtLeast3");
    const turns = countOf(permClaim.values, "turns");
    const failed =
      typeof permClaim.values.failed === "number" ? permClaim.values.failed : 0;
    const resultMissing =
      typeof permClaim.values.resultMissing === "number"
        ? permClaim.values.resultMissing
        : 0;
    const attempts = answers + failed + resultMissing;
    const per100Tenths = turns > 0 ? Math.round((attempts * 1000) / turns) : 0;
    const per100 = formatRate(per100Tenths);
    const failedSuffix = failed > 0 ? `; ${failed} failed` : "";
    const missingSuffix =
      resultMissing > 0 ? `; ${resultMissing} result missing` : "";
    lines.push(
      `Guardrails: ${plural(
        attempts,
        "recorded permission response attempt",
      )} (${per100} per 100 turns; ${allow} requested allow, ${deny} requested deny, ${other} other${failedSuffix}${missingSuffix}; host application is not recorded); ${plural(askCalls, "ask-tool call")}; ${plural(abortedStops, "aborted stop")}; ${targetsAtLeast3} agents were the target of 3 or more successful recorded responses.`,
    );
  } else if (treeIsUnmeasured(ledger)) {
    lines.push(
      "Guardrails: not measured (tracker only; no session files read). Absence of a claim here is not zero attempts.",
    );
  } else {
    lines.push(
      "Guardrails: no permission-response attempts, ask-tool calls or aborted stops observed.",
    );
  }

  // Permission requests scorecard line
  if (ledger.permissionRequests != null) {
    lines.push(renderPermissionRequestsLine(ledger, ledger.permissionRequests));
  }
  if (friction != null) {
    lines.push(renderFrictionLine(friction));
  }

  // Cost scorecard line
  if (costDriversClaim) {
    const turnsMain = countOf(costDriversClaim.values, "turnsMain");
    const costMain = formatMoney(
      countOf(costDriversClaim.values, "costCentsMain"),
    );
    const compactionsMain = countOf(costDriversClaim.values, "compactionsMain");
    const contextReductionsMain = countOf(
      costDriversClaim.values,
      "contextReductionsMain",
    );
    const reductionNote =
      contextReductionsMain > 0
        ? `, ${plural(contextReductionsMain, "context reduction")} without a full compaction`
        : "";
    const floor = formatTokensK(
      countOf(costDriversClaim.values, "postCompactionCacheReadPerTurnMain"),
    );
    const max = formatTokensK(
      countOf(costDriversClaim.values, "maxCacheReadMain"),
    );
    const turnsOthers = countOf(costDriversClaim.values, "turnsOthers");
    const costOthers = formatMoney(
      countOf(costDriversClaim.values, "costCentsOthers"),
    );
    const reads = countOf(costDriversClaim.values, "mainReadCalls");
    const edits = countOf(costDriversClaim.values, "mainEditCalls");
    const bash = countOf(costDriversClaim.values, "mainBashCalls");
    const coord = countOf(costDriversClaim.values, "mainCoordinationCalls");
    const costReads = formatMoney(
      countOf(costDriversClaim.values, "costCentsMainReads"),
    );
    const costCoord = formatMoney(
      countOf(costDriversClaim.values, "costCentsMainCoordination"),
    );
    lines.push(
      `Cost: main ${plural(turnsMain, "turn")}, ${costMain} est., ${plural(compactionsMain, "compaction")}${reductionNote} (post-compaction floor ${floor}, peak ${max} cached tokens per turn); workers ${plural(turnsOthers, "turn")}, ${costOthers} est. Main made ${plural(reads, "read")}, ${plural(edits, "edit-tool call")}, ${bash} bash and ${plural(coord, "coordination call")} itself; call-share estimate: reads ${costReads}, coordination ${costCoord}.`,
    );
  }
  // Tool failures scorecard line
  const toolErrorsClaim = ledger.claims.find(
    (c) => c.template === "tool-errors",
  );
  if (toolErrorsClaim) {
    const calls = countOf(toolErrorsClaim.values, "toolCalls");
    if (calls > 0) {
      const failed = countOf(toolErrorsClaim.values, "failedToolCalls");
      const toolRows = (ledger.toolRows ?? []).slice(0, 3);
      const detail =
        toolRows.length > 0
          ? ` (${toolRows.map((r) => `${r.tool} x${r.errors}`).join(", ")})`
          : "";
      lines.push(
        `Tool failures: ${failed} of ${plural(
          calls,
          "tool call",
        )} returned an error${detail}.`,
      );
    }
  } else if (treeIsUnmeasured(ledger)) {
    lines.push(
      "Tool failures: not measured (tracker only; no session files read).",
    );
  }

  // Error stops scorecard line
  const errorStopClaim = ledger.claims.find(
    (c) => c.template === "error-stop-exposure",
  );
  if (errorStopClaim) {
    const errorStops = countOf(errorStopClaim.values, "errorStops");
    if (errorStops > 0) {
      const turns = countOf(errorStopClaim.values, "turns");
      let line = `Error stops: ${errorStops} across ${plural(
        turns,
        "assistant turn",
      )}.`;
      const topCell = stringOf(errorStopClaim.values, "topCell");
      if (topCell) {
        const e = countOf(errorStopClaim.values, "topCellErrorStops");
        const t = countOf(errorStopClaim.values, "topCellTurns");
        line += ` Highest rate: ${topCell} (${e} of ${plural(t, "turn")}).`;
      }
      const busiestCell = stringOf(errorStopClaim.values, "busiestCell");
      if (busiestCell) {
        const e = countOf(errorStopClaim.values, "busiestCellErrorStops");
        const t = countOf(errorStopClaim.values, "busiestCellTurns");
        line += ` Most stops: ${busiestCell} (${e} of ${plural(t, "turn")}).`;
      }
      lines.push(line);
    }
  } else if (treeIsUnmeasured(ledger)) {
    lines.push(
      "Error stops: not measured (tracker only; no session files read).",
    );
  }

  const providerFailures = ledger.providerFailures ?? [];
  const providerTruncated = ledger.providerFailuresTruncated === true;
  if (providerFailures.length > 0 || providerTruncated) {
    const parts = providerFailures.map(
      (p) =>
        `${p.provider} ${p.errorStops} error/${p.abortedStops} aborted in ${plural(p.turns, "turn")}`,
    );
    const notes: string[] = [];
    if ((ledger.providerFailuresUnattributedTurns ?? 0) > 0) {
      notes.push(
        `${plural(
          ledger.providerFailuresUnattributedTurns ?? 0,
          "assistant turn",
        )} had no provider attribution`,
      );
    }
    if (providerTruncated) {
      notes.push("provider list capped at 20; later providers omitted");
    }
    lines.push(
      `Provider stops (observed; not agent performance): ${parts.join(", ") || "no retained provider rows"}.${
        notes.length > 0 ? ` ${notes.join("; ")}.` : ""
      }`,
    );
  }

  if (ledger.activity !== null) {
    const rows = ledger.activity.userRows;
    const attribution = rows.byAttribution
      .slice(0, 8)
      .map((entry) => `${entry.key} ${entry.count}`)
      .join(", ");
    const activityRate =
      ledger.activity.userRowsPer100TurnsTenths === null
        ? "not measured"
        : `${(ledger.activity.userRowsPer100TurnsTenths / 10).toFixed(1)} per 100 main turns`;
    if (typeof rows.human === "number" && typeof rows.automatic === "number") {
      const humanSteering =
        typeof rows.humanSteering === "number"
          ? ` (${rows.humanSteering} human-typed)`
          : "";
      lines.push(
        `User rows: ${rows.total} total (${rows.human} human-typed, ${rows.automatic} automatic); ${rows.steering} steering${humanSteering}; ${rows.permissionNotifications} permission notifications${attribution ? `; attribution ${attribution}` : ""}; ${activityRate}.`,
      );
    } else {
      lines.push(
        `User rows: ${rows.total}; ${rows.steering} steering; ${rows.permissionNotifications} permission notifications${attribution ? `; attribution ${attribution}` : ""}; ${activityRate}.`,
      );
    }
  } else {
    lines.push("User activity: not measured.");
  }
  if (ledger.failureRuns !== null) {
    const topRuns = ledger.failureRuns.tools
      .slice(0, 3)
      .map(
        (entry) =>
          `${entry.tool} ${entry.runs} run(s), longest ${entry.longest}`,
      )
      .join("; ");
    const truncationNote = ledger.failureRuns.truncated
      ? " Partial measurement: counts are observed lower bounds."
      : "";
    lines.push(
      `Same-tool failure runs (minimum ${ledger.failureRuns.minLength}): ${ledger.failureRuns.runs}${topRuns ? `; ${topRuns}` : ""}.${truncationNote}`,
    );
  } else if (treeIsUnmeasured(ledger)) {
    lines.push(
      "Same-tool failure runs: not measured (tracker only; no session files read).",
    );
  }
  if (ledger.time !== null) {
    const timed = ledger.time.permissionLatency;
    const mainTime =
      ledger.time.main === null
        ? "main idle timing: not measured"
        : `main idle gaps >=${ledger.time.main.idleGapMinSeconds}s: ${ledger.time.main.idleGaps} (${ledger.time.main.idleSeconds}s total)`;
    // Overlapping request rows may count one request twice, so matched pairs
    // and their timing are not assessed rather than summed.
    const permissionTiming =
      ledger.permissionFriction?.overlapUnresolved === true
        ? "not assessed (permission rows may be the same request)"
        : timed === null
          ? "not measured"
          : `${timed.timed} matched, median ${timed.medianSeconds}s, max ${timed.maxSeconds}s`;
    lines.push(
      `Time: ${ledger.time.wallSeconds === null ? "not measured" : `${ledger.time.wallSeconds}s`} wall; ${mainTime}; permission response timing: ${permissionTiming}.`,
    );
  } else {
    lines.push("Time: not measured.");
  }
  if (ledger.decisions !== null) {
    const d = ledger.decisions;
    const unmeasuredEval = d.unmeasuredEvalDecisions ?? 0;
    const evalNote =
      unmeasuredEval > 0
        ? ` ${plural(unmeasuredEval, "eval-embedded record_decision call")} exposed only an operation name; ${unmeasuredEval === 1 ? "its" : "their"} decision details are unmeasured.`
        : "";
    lines.push(
      `Decisions (agent-declared and unverified): ${d.total}; rule ${d.byBasis.rule}, pending-review default ${d.byBasis.defaultPendingReview}; high-impact defaults pending ${d.byImpact.high.defaultPendingReview}; ${d.rejected} rejected, ${d.unconfirmed} unconfirmed. Labels are in the detailed report only.${evalNote}`,
    );
  } else {
    lines.push("Decisions: not measured.");
  }

  if (ledger.questionForms === undefined) {
    lines.push("Question forms: not recorded.");
  } else if (ledger.questionForms.state === "measured") {
    lines.push(
      `${formatQuestionFormsLine(ledger.questionForms.counts)}.${
        questionFormsMayBeIncomplete(
          ledger.questionForms,
          ledger.evidenceCoverage,
        )
          ? ` ${QUESTION_FORMS_MAY_BE_INCOMPLETE}`
          : ""
      }`,
    );
  } else {
    lines.push(
      ledger.questionForms.reason === "needs-consent"
        ? `Question forms: not measured (${NEEDS_CONSENT_TEXT}).`
        : "Question forms: not measured.",
    );
  }

  // AGS routing scorecard lines
  if (routingClaim) {
    const lookupsMain = countOf(routingClaim.values, "lookupsMain");
    const lookupsOthers = countOf(routingClaim.values, "lookupsOthers");
    const agentsWithLookup = countOf(routingClaim.values, "agentsWithLookup");
    const agentsTotal = countOf(routingClaim.values, "agentsTotal");
    const byFilesTotal = countOf(routingClaim.values, "byFilesTotal");
    const byKeywordsTotal = countOf(routingClaim.values, "byKeywordsTotal");
    const getSkillTotal = countOf(routingClaim.values, "getSkillTotal");
    const overheadCalls = countOf(routingClaim.values, "overheadCalls");
    const hostReads = countOf(routingClaim.values, "hostSkillReadCalls");

    // Turns for main and workers
    let turnsMain = 0;
    let turnsOthers = 0;
    if (costDriversClaim) {
      turnsMain = countOf(costDriversClaim.values, "turnsMain");
      turnsOthers = countOf(costDriversClaim.values, "turnsOthers");
    } else if (ledger.agents && ledger.agents.length > 0) {
      turnsMain = ledger.agents.find((a) => a.label === "main")?.turns ?? 0;
      turnsOthers =
        ledger.agents
          .filter((a) => a.label !== "main")
          .reduce((sum, a) => sum + a.turns, 0) +
        (ledger.otherAgents?.turns ?? 0);
    }

    const mainRateTenths =
      turnsMain > 0 ? Math.round((lookupsMain * 1000) / turnsMain) : 0;
    const othersRateTenths =
      turnsOthers > 0 ? Math.round((lookupsOthers * 1000) / turnsOthers) : 0;

    lines.push(
      `AGS routing: main ${plural(lookupsMain, "lookup")} (${formatRate(
        mainRateTenths,
      )} per 100 turns), workers ${lookupsOthers} (${formatRate(
        othersRateTenths,
      )} per 100 turns); ${agentsWithLookup} of ${plural(agentsTotal, "agent")} looked something up; ${byFilesTotal} by file, ${byKeywordsTotal} by keyword, ${getSkillTotal} by name; ${plural(overheadCalls, "ceremony call")}; ${plural(hostReads, "host skill read")} (counted, not named).`,
    );

    if (lookupsClaim && countOf(lookupsClaim.values, "calls") > 0) {
      lines.push(renderAgsLookupsLine(lookupsClaim));
    }

    const editEpisodes =
      countOf(routingClaim.values, "editEpisodesMain") +
      countOf(routingClaim.values, "editEpisodesOthers");
    const unguarded =
      countOf(routingClaim.values, "unguardedEditsMain") +
      countOf(routingClaim.values, "unguardedEditsOthers");
    lines.push(
      `Edits: ${plural(editEpisodes, "edit or file-write call")}, ${unguarded} with no file-routed lookup since the agent's last full compaction or context reduction.`,
    );
  } else if (lookupsClaim && countOf(lookupsClaim.values, "calls") > 0) {
    lines.push(renderAgsLookupsLine(lookupsClaim));
  }

  // Tracker line (from skill-usage claim)
  if (skillUsageClaim) {
    const trackerWindow = stringOf(skillUsageClaim.values, "trackerWindow");
    if (trackerWindow === "matches-session") {
      const noMatchCalls = countOf(skillUsageClaim.values, "noMatchCalls");
      const loadCalls = countOf(skillUsageClaim.values, "loadCalls");
      const bodyReturns = countOf(skillUsageClaim.values, "bodyReturns");
      lines.push(
        `Tracker (this session): ${noMatchCalls} of ${plural(loadCalls, "lookup")} matched nothing; ${plural(bodyReturns, "skill body", "skill bodies")} returned.`,
      );
    } else if (trackerWindow === "process-only") {
      const since =
        stringOf(skillUsageClaim.values, "since") ??
        ledger.skillUsage?.since ??
        null;
      const scopeStr = since
        ? `this process since ${since} only`
        : `this server process only`;
      lines.push(
        `Tracker: not measured for this session (the server tracker covers ${scopeStr}).`,
      );
    }
  }

  // Coverage scorecard line
  if (ledger.evidenceMode === "tracker-only") {
    lines.push(
      `Coverage: ${formatSessionReadCoverage(coverageClaim?.values, true)}`,
    );
  } else if (coverageClaim && treeIsUnmeasured(ledger)) {
    lines.push("Coverage: not measured (tracker only; no session files read).");
  } else if (coverageClaim) {
    const observed = countOf(coverageClaim.values, "agentsRead");
    const created = countOf(coverageClaim.values, "agentsCreated");
    const workers = (ledger.agents ?? []).filter((a) => a.label !== "main");
    const sessionCoverage = formatSessionReadCoverage(coverageClaim.values);
    const kinds = new Map<string, number>();
    for (const worker of workers) {
      const label = formatAgentKind(worker);
      kinds.set(label, (kinds.get(label) ?? 0) + 1);
    }
    const kindParts = [...kinds].map(([label, count]) => `${count} ${label}`);
    lines.push(
      `Coverage: ${observed} worker files read of ${plural(
        created,
        ledger.inventory?.known === true
          ? "declared worker"
          : "estimated worker",
      )}; observed workers: ${kindParts.join(", ")}; ${sessionCoverage}`,
    );
  }
  // Outcome scorecard line
  const outcome = ledger.outcome ?? {
    source: "unavailable",
    reason: "not-measured",
  };
  if (outcome.source === "git") {
    const branchText = outcome.branch ?? "detached HEAD";
    lines.push(
      `Outcome: ${plural(outcome.commits, "commit")} in the session window from the session folder's repository, all branches, other repositories excluded (${plural(
        outcome.filesChanged,
        "file",
      )} changed, +${outcome.insertions} -${outcome.deletions}), ${plural(
        outcome.revertCommits,
        "revert",
      )}, ${plural(outcome.mergeCommits, "merge commit")}; branch now ${branchText}.`,
    );
  } else {
    const reasonText =
      OUTCOME_UNAVAILABLE_REASONS[
        outcome.reason as keyof typeof OUTCOME_UNAVAILABLE_REASONS
      ] ?? "not measured for this run";
    lines.push(`Outcome: not measured (${reasonText}).`);
  }

  // ## For the maintainer
  const maintainerImps = (ledger.improvements ?? []).filter(
    (imp) => imp.audience === "maintainer",
  );
  const selectedMaintainer = maintainerImps.slice(
    0,
    options.maxMaintainerImprovements,
  );

  if (selectedMaintainer.length > 0) {
    lines.push("");
    lines.push("## For the maintainer");
    for (const imp of selectedMaintainer) {
      const bullet = renderMaintainerImprovement(
        imp,
        ledger.inventory?.known === true,
      );
      if (bullet) lines.push(bullet);
    }
  }

  // ## Limits
  lines.push("");
  lines.push("## Limits");
  lines.push("- Counts show where to look, not why.");
  // Near the top of this section: the 80-line limit cuts lines from the end.
  lines.push(`- ${QUESTION_FORMS_LIMITS}`);
  lines.push("- This summary shows no question or answer text.");
  lines.push(
    "- Cost is a price-table estimate; call-share attribution is an estimate.",
  );
  lines.push("- Agents without a read session file are not covered.");
  if (inventory !== null) {
    lines.push(
      "- Unread declared actors are gaps: their turns, usage and timing are unknown, not zero.",
    );
  }
  if (friction !== null) {
    if (friction.humanAnswers === null || friction.waitMs === null) {
      lines.push(
        "- Answerer provenance and wait time are shown only where structured evidence supports them; null means unknown.",
      );
    }
    lines.push(
      "- Repeated requests share a tool category, not proven-identical commands; safety and avoidability are unknown.",
    );
  }
  lines.push("- The root session is not verified against the host.");
  lines.push("- AGS lookups are counted, not whether the rules were followed.");

  return lines;
}

function fitsBudget(text: string): boolean {
  return (
    text.split("\n").length <= MAX_SUMMARY_LINES &&
    Buffer.byteLength(text, "utf8") <= MAX_SUMMARY_BYTES
  );
}

export function renderSummary(rawLedger: Ledger): string {
  const ledger = rawLedger as ViewLedger;

  const candidates: RenderOptions[] = [
    { maxManagerImprovements: 3, maxMaintainerImprovements: 2 },
    { maxManagerImprovements: 3, maxMaintainerImprovements: 1 },
    { maxManagerImprovements: 3, maxMaintainerImprovements: 0 },
    { maxManagerImprovements: 2, maxMaintainerImprovements: 0 },
    { maxManagerImprovements: 1, maxMaintainerImprovements: 0 },
    { maxManagerImprovements: 0, maxMaintainerImprovements: 0 },
  ];

  let last = "";
  for (const candidate of candidates) {
    const text = renderLines(ledger, candidate).join("\n");
    last = text;
    if (fitsBudget(text)) return text;
  }

  if (fitsBudget(last)) return last;
  const lines = last.split("\n");
  // Advice was dropped by the candidates above; if still over 80 lines, cut
  // only at the end.
  if (lines.length > MAX_SUMMARY_LINES) {
    return lines.slice(0, MAX_SUMMARY_LINES).join("\n");
  }
  return last;
}
