import type { CoverageInventory } from "../contracts";
import type { Claim, Ledger } from "../ledger";

/** `1 session` / `2 sessions`; pass a plural form for nouns that do not take `s`. */
export function plural(
  n: number,
  singular: string,
  pluralForm?: string,
): string {
  if (n === 1) return `1 ${singular}`;
  return `${n} ${pluralForm ?? `${singular}s`}`;
}

function numericClaimValue(
  values: Claim["values"] | undefined,
  key: string,
): number | null {
  const value = values?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function errorStopExposureCount(
  claims: Claim[] | undefined,
): number | null {
  const claim = claims?.find((item) => item.template === "error-stop-exposure");
  return numericClaimValue(claim?.values, "errorStops");
}

/** Non-zero roster gap counts, worded identically in the warning and the summary. */
export function rosterGapDetails(inventory: CoverageInventory): string[] {
  const details: string[] = [];
  if (inventory.missing > 0) details.push(`${inventory.missing} missing`);
  if (inventory.restricted > 0)
    details.push(`${inventory.restricted} restricted`);
  if (inventory.unavailable > 0)
    details.push(`${inventory.unavailable} unavailable`);
  if (inventory.remote > 0) details.push(`${inventory.remote} remote`);
  if (inventory.unlinked > 0)
    details.push(`${inventory.unlinked} unlinked or unproven`);
  return details;
}

function treeCoverageFact(ledger: Ledger): string | null {
  const tree = ledger.treeCoverage;
  const hasCountGap =
    tree.agentsRead < tree.agentsCreated ||
    tree.unlinked > 0 ||
    tree.task.read < tree.task.created ||
    tree.hostAgents.read < tree.hostAgents.created ||
    tree.hostAgents.truncated;
  if (tree.state === "complete" && !hasCountGap) return null;
  if (tree.state === "not-measured") return "some evidence could not be read";
  const parts = [`${tree.agentsRead} of ${tree.agentsCreated} agents read`];
  if (tree.unlinked > 0) parts.push(`${tree.unlinked} not linked`);
  return parts.join(", ");
}

function rosterFact(ledger: Ledger): string | null {
  const inventory = ledger.inventory;
  if (inventory == null) return "worker list not measured";
  if (!inventory.known) return "worker list not verified";
  const details = rosterGapDetails(inventory);
  const hasLinkedGap = inventory.linked < inventory.expected;
  if (
    inventory.read >= inventory.expected &&
    details.length === 0 &&
    !hasLinkedGap
  )
    return null;
  const parts = [
    `${inventory.read} of ${plural(inventory.expected, "worker")} read`,
  ];
  if (hasLinkedGap) {
    parts.push(
      `${inventory.linked} of ${plural(inventory.expected, "worker")} linked`,
    );
  }
  if (inventory.missing > 0) parts.push(`${inventory.missing} missing`);
  if (inventory.restricted > 0)
    parts.push(`${inventory.restricted} restricted`);
  if (inventory.unavailable > 0)
    parts.push(`${inventory.unavailable} unavailable`);
  if (inventory.remote > 0) parts.push(`${inventory.remote} remote`);
  if (inventory.unlinked > 0) parts.push(`${inventory.unlinked} not linked`);
  return parts.join(", ");
}

function nativeEvidenceHasGap(
  coverage: NonNullable<Ledger["evidenceCoverage"]>,
): boolean {
  const collection = coverage.collection;
  const captureFailures = coverage.captureFailures;
  const hasCaptureGap =
    captureFailures.restrictedActors > 0 ||
    captureFailures.unavailableActors > 0 ||
    captureFailures.missingActors > 0 ||
    captureFailures.remoteActors > 0 ||
    captureFailures.unlinkedActors > 0 ||
    captureFailures.truncatedHostInventory ||
    captureFailures.skippedLines > 0;
  const hasCollectionGap =
    collection !== undefined &&
    (collection.enumeration !== "complete" ||
      collection.readable < collection.expected ||
      collection.missing > 0 ||
      collection.restricted > 0 ||
      collection.unavailable > 0 ||
      collection.ambiguous > 0 ||
      collection.truncatedBranches > 0);
  const descendants = coverage.descendants;
  const hostAgents = coverage.hostAgents;
  const hasCountGap =
    descendants.read < descendants.created ||
    descendants.gapped > 0 ||
    descendants.unlinked > 0 ||
    descendants.restricted > 0 ||
    descendants.unavailable > 0 ||
    descendants.missing > 0 ||
    descendants.remote > 0 ||
    hostAgents.read < hostAgents.created ||
    hostAgents.gapped > 0 ||
    hostAgents.truncated;
  return (
    coverage.state !== "complete" ||
    coverage.confidence !== "complete" ||
    !coverage.known ||
    coverage.partialReasons.length > 0 ||
    hasCaptureGap ||
    hasCollectionGap ||
    hasCountGap
  );
}

function nativeEvidenceFact(ledger: Ledger, facts: string[]): string | null {
  const coverage = ledger.evidenceCoverage;
  if (coverage === undefined || coverage.state === "not-measured") {
    return "some evidence could not be read";
  }
  if (!nativeEvidenceHasGap(coverage)) return null;
  const descendants = coverage.descendants;
  if (descendants.created > 0) {
    const prefix = `${descendants.read} of ${descendants.created} `;
    return facts.some((fact) => fact.startsWith(prefix))
      ? null
      : `${descendants.read} of ${descendants.created} agent records read`;
  }
  return "some evidence could not be read";
}

export function formatEvidenceCoverageSummary(
  ledger: Ledger,
  sessionValues: Claim["values"] | undefined,
): string {
  if (ledger.evidenceMode === "tracker-only") return "not measured";
  const sessions = numericClaimValue(sessionValues, "sessions");
  const fullyRead = numericClaimValue(sessionValues, "fullyRead");
  const skippedLines = numericClaimValue(sessionValues, "skippedLines");
  const sessionComplete =
    sessions !== null &&
    fullyRead !== null &&
    skippedLines !== null &&
    fullyRead === sessions &&
    skippedLines === 0;
  const facts: string[] = [];
  const tree = treeCoverageFact(ledger);
  if (tree !== null) facts.push(tree);
  const roster = rosterFact(ledger);
  if (roster !== null) facts.push(roster);
  const native = nativeEvidenceFact(ledger, facts);
  if (native !== null && !facts.includes(native)) facts.push(native);
  if (facts.length === 0 && ledger.coverage === "partial") {
    facts.push("some evidence could not be read");
  }
  const state = facts.length === 0 && sessionComplete ? "complete" : "partial";
  const sessionDetail = formatSessionReadCoverage(sessionValues);
  return `${state} — ${sessionDetail}${facts.length > 0 ? ` Also: ${facts.join("; ")}.` : ""}`;
}

const STATIC_ACTION_EVIDENCE: Readonly<Record<string, string>> = {
  "cost-concentration": "sec-cost",
  "lookup-misses": "sec-lookups",
  "failure-run": "sec-signals",
  "decision-review-backlog": "sec-decisions",
};

function permissionSectionAnsweredCount(ledger: Ledger): number | null {
  const claim = ledger.claims.find(
    (item) => item.template === ("permission-requests" as Claim["template"]),
  );
  return (
    numericClaimValue(claim?.values, "answered") ??
    (ledger.permissionRequests == null
      ? null
      : ledger.permissionRequests.answered)
  );
}

/**
 * Section that actually displays an action's number. Repeated permission
 * requests are counted in the friction section; the permission and error-stop
 * sections support their actions only when they show the same number.
 */
export function actionEvidenceSection(
  rule: string,
  values: Claim["values"] | undefined,
  ledger: Ledger,
  renderedSections: ReadonlySet<string>,
): string | null {
  switch (rule) {
    case "repeated-permission-requests":
      return renderedSections.has("sec-friction") ? "sec-friction" : null;
    case "guardrail-answers": {
      if (
        !renderedSections.has("sec-permissions") ||
        ledger.permissionRequests == null
      ) {
        return null;
      }
      const shown = permissionSectionAnsweredCount(ledger);
      return shown !== null && shown === numericClaimValue(values, "answers")
        ? "sec-permissions"
        : null;
    }
    case "agent-error-concentration": {
      if (!renderedSections.has("sec-errors")) return null;
      const shown = errorStopExposureCount(ledger.claims);
      return shown !== null &&
        shown > 0 &&
        shown === numericClaimValue(values, "worstErrorStops")
        ? "sec-errors"
        : null;
    }
    default: {
      const id = STATIC_ACTION_EVIDENCE[rule];
      return id !== undefined && renderedSections.has(id) ? id : null;
    }
  }
}

export function formatMoney(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export function formatTokensK(tokens: number): string {
  return `${Math.round(tokens / 1000)}k`;
}

/** Evidence labels shared by the summary and HTML agent tables. */
export function formatAgentKind(agent: {
  kind: "read-only" | "commands-only" | "editing";
  editsMeasured?: boolean;
}): string {
  if (agent.kind === "editing") return "edit or write calls observed";
  if (agent.kind === "commands-only") {
    return agent.editsMeasured === false
      ? "shell calls; edits unknown"
      : "shell calls; no edit calls observed";
  }
  return agent.editsMeasured === false
    ? "no edit counter; no shell calls"
    : "no edit or shell calls observed";
}

export function formatRate(tenths: number): string {
  return (tenths / 10).toFixed(1);
}

export function formatSessionReadCoverage(
  values: Claim["values"] | undefined,
  trackerOnly = false,
): string {
  if (trackerOnly) {
    return "Session files were not read; read counts are not measured.";
  }
  if (values === undefined) return "Session read counts are not recorded.";

  const count = (key: string): number | null => {
    const value = values[key];
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  };
  const fullyRead = count("fullyRead");
  const sessions = count("sessions");
  const skippedLines = count("skippedLines");
  const skipped =
    skippedLines === null
      ? "skipped lines not recorded"
      : `${plural(skippedLines, "line")} skipped`;

  if (fullyRead === null) {
    const found =
      sessions === null
        ? "session count not recorded"
        : `${plural(sessions, "session")} found`;
    return `Sessions fully read: not recorded (${found}); ${skipped}.`;
  }
  if (sessions === null) {
    return `Sessions fully read: ${fullyRead} (session count not recorded); ${skipped}.`;
  }

  const reason =
    fullyRead < sessions && skippedLines === 0
      ? " Why the rest were not fully read is not recorded."
      : "";
  return `${fullyRead} of ${plural(sessions, "session")} fully read; ${skipped}.${reason}`;
}

export function formatSessionSignals(signals: Ledger["signals"]): string {
  if (signals === undefined) {
    return "Prompt and finish signals: not measured (legacy ledger).";
  }
  const prompts = signals.prompts;
  const finish = signals.finishChecks;
  const promptText =
    prompts.state === "measured"
      ? `${prompts.typedPrompts} typed, ${prompts.goAheadPrompts} go-ahead, ${prompts.corrections} corrections`
      : `not measured (${prompts.reason === "needs-consent" ? "needs the new consent text; run ags retrospective enable" : prompts.reason.replaceAll("-", " ")})`;
  const finishText =
    finish.state === "measured"
      ? `${finish.passed} passed, ${finish.reminded} reminded, ${finish.notVerified} not verified; last ${finish.last}`
      : `not measured (${finish.reason.replaceAll("-", " ")})`;
  return `Prompt estimates: ${promptText}. Finish checks: ${finishText}.`;
}

/** Fixed labels for the bounded candidate rule enum; never raw source text. */
export const CANDIDATE_RULE_LABELS: Readonly<Record<string, string>> =
  Object.freeze({
    "guardrail-answers": "Permission answers",
    "cost-concentration": "Main agent carries most of the cost",
    "unguarded-edits": "Edits without a file-routed lookup",
    "lookup-misses": "Lookups that matched nothing",
    "human-intervention": "Human interventions",
    "repeated-permission-requests": "Repeated permission requests",
    "agent-error-concentration": "Agents ending in errors",
    "coverage-gap": "Delegation not observable",
    "permission-timing-unmeasured": "Permission wait time not measured",
    "tracker-not-measured": "Tracker numbers not measured",
    "failure-run": "Repeated tool failures",
    "decision-review-backlog": "High-impact decisions pending review",
  });

export const CANDIDATE_PREVENTION_LABELS: Readonly<Record<string, string>> =
  Object.freeze({
    "permission-policy-review": "Permission policy review",
    "orchestration-routing-review": "Orchestration routing review",
    "guard-required-before-edit": "Guard required before edit",
    "skill-trigger-review": "Skill trigger review",
    "clarification-contract-review": "Clarification contract review",
    "permission-allowlist-review": "Permission allowlist review",
    "agent-route-isolation": "Agent route isolation",
    "session-linkage-repair": "Session linkage repair",
    "permission-timestamp-capture": "Permission timestamp capture",
    "tracker-session-binding": "Tracker session binding",
    "tool-setup-review": "Tool setup review",
    "decision-review-queue": "Decision review queue",
  });

export const CANDIDATE_HELD_OUT_LABELS: Readonly<Record<string, string>> =
  Object.freeze({
    "repeated-permission-request": "Repeated permission request",
    "delegated-cost-share": "Delegated cost share",
    "unguarded-edit-reproduction": "Unguarded edit reproduction",
    "lookup-keyword-miss": "Lookup keyword miss",
    "human-intervention-reduction": "Human intervention reduction",
    "repeated-request-prevention": "Repeated request prevention",
    "agent-error-reproduction": "Agent error reproduction",
    "unread-child-coverage": "Unread child coverage",
    "permission-latency-measured": "Permission latency measured",
    "tracker-window-match": "Tracker window match",
    "failure-run-recovery": "Failure run recovery",
    "pending-decision-resolution": "Pending decision resolution",
  });

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return char;
    }
  });
}
