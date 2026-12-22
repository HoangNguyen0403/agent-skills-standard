import type { QuestionFormCounts } from "../question-forms";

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

/** One sentence on every page: what the form counts do and do not cover. */
export const QUESTION_FORMS_LIMITS =
  "Question forms leave out sessions nobody prepared, approvals typed in chat, hosts other than OMP, older records, and forms that could not be read. No question or answer text is kept.";

/** Shown only when a measured count may be too low. */
export const QUESTION_FORMS_MAY_BE_INCOMPLETE =
  "This count may be incomplete, because not everything was read.";

/** `39 question forms` / `1 question form` / `No question forms`. */
export function formatQuestionFormsTotal(counts: QuestionFormCounts): string {
  if (counts.total === 0) return "No question forms";
  return plural(counts.total, "question form");
}

/** `23 answered, 16 cancelled`, plus `, 2 not readable` when above zero. */
export function formatQuestionFormsBreakdown(
  counts: Pick<QuestionFormCounts, "answered" | "cancelled" | "unreadable">,
  mayBeIncomplete = false,
): string {
  const base = `${counts.answered} answered, ${counts.cancelled} cancelled${
    counts.unreadable > 0 ? `, ${counts.unreadable} not readable` : ""
  }`;
  return mayBeIncomplete ? `${base} (may be incomplete)` : base;
}

/** `39 question forms: 23 answered, 16 cancelled` / `No question forms`. */
export function formatQuestionFormsLine(counts: QuestionFormCounts): string {
  if (counts.total === 0) return "No question forms";
  return `${formatQuestionFormsTotal(counts)}: ${formatQuestionFormsBreakdown(counts)}`;
}

/**
 * True when a measured count can be too low: reading stopped early or skipped
 * lines, helpers were not read, some sessions of the run cannot be counted, or
 * the stored evidence record is missing. An unmeasured part is never called
 * incomplete.
 */
export function questionFormsMayBeIncomplete(
  part:
    | { state: "measured" | "not-measured"; sessionsNotMeasured: number }
    | undefined,
  evidenceCoverage: { partialReasons: readonly string[] } | null | undefined,
): boolean {
  if (part === undefined || part.state !== "measured") return false;
  return (
    part.sessionsNotMeasured > 0 ||
    evidenceCoverage == null ||
    evidenceCoverage.partialReasons.length > 0
  );
}

/**
 * Time a form stayed open. Rounds down: 3,590 s reads `59 min`, 7,199 s reads
 * `1 h 59 min`, 7,200 s reads `2 h 0 min`; under a minute it shows whole
 * seconds. `null` means the time was not measured.
 */
export function formatOpenSeconds(seconds: number | null): string {
  if (seconds === null) return "not measured";
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3_600) return `${Math.floor(seconds / 60)} min`;
  const hours = Math.floor(seconds / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  return `${hours} h ${minutes} min`;
}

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
