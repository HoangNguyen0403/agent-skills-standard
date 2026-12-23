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

export function formatMoney(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export function formatTokensK(tokens: number): string {
  return `${Math.round(tokens / 1000)}k`;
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
    "unguarded-edits": "Edits without a file lookup",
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
