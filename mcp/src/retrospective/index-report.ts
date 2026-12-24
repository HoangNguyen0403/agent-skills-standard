import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { z } from "zod";
import { verifyPrivateRoot, writePrivateFileAtomic } from "./platform-private";
import { readConsent, withConsentLock } from "./consent";
import { listPublishedLedgers } from "./store";
import {
  collectIndexQuestions,
  nobodyWasAsked,
  type IndexedRecord,
} from "./question-index";
import { renderIndexQuestions } from "./views/question-index-html";
import { computeRates } from "./trend";
import {
  CANDIDATE_RULE_LABELS,
  escapeHtml,
  formatMoney,
  formatQuestionFormsBreakdown,
  plural,
  questionFormsMayBeIncomplete,
  QUESTION_FORMS_LIMITS,
} from "./views/format";
import { REPORT_CSS } from "./views/report-html";

export const INDEX_DEFAULT_DAYS = 30; // default window length (days, inclusive)
export const INDEX_MAX_WINDOW_DAYS = 366; // longest allowed window
export const INDEX_MAX_ROWS = 200; // rows shown (newest first)

export type IndexQuery = {
  since: string;
  until: string;
  folder: string | null;
};

export type IndexQueryError =
  "INVALID_DATE" | "INVALID_RANGE" | "INVALID_FOLDER";

export type IndexRow = {
  session: string | null;
  sessionShort: string; // first 8 chars of the session id, or "unknown"
  day: string;
  from: string;
  to: string; // day = YYYY-MM-DD of the ledger `to`
  folderName: string | null;
  folderParent: string | null;
  branch: string | null;
  title: string | null; // agent-supplied, unverified; already sanitised by the ledger
  outcome: string; // short fixed text, e.g. "3 commits", "not a git repository", "folder missing", "not measured"
  treeCoverage?: {
    state: "complete" | "partial" | "not-measured";
    agentsRead: number;
    agentsCreated: number;
  } | null;
  /** Evidence provenance read from the ledger; absent in older stored shapes. */
  evidenceMode?: "native-files" | "tracker-only" | "unknown";
  turns: number | null;
  costCents: number | null;
  /** False when the transcript was not measured for this session. */
  costMeasured?: boolean;
  act: number;
  watch: number;
  denied: number | null;
  /** False when permission evidence was not measured for this session. */
  deniedMeasured?: boolean;
  /** Evidence-coverage state from the ledger's optional coverage record. */
  evidenceState?: "complete" | "partial" | "not-measured" | "unknown";
  /** Enumeration confidence: complete|partial|not-measured. */
  evidenceConfidence?: string;
  /** How the roster was obtained; separate from enumeration confidence. */
  evidenceProvenance?: string;
  evidenceKnown?: boolean;
  /** Frozen collection projection when the ledger supplied one. */
  evidenceCollection?: {
    enumeration: string;
    selection: string;
    source: string;
    expected: number;
    readable: number;
    missing: number;
    restricted: number;
    unavailable: number;
    ambiguous: number;
    truncatedBranches: number;
  } | null;
  /** Descendant plus host-agent totals; null when not recorded. */
  evidenceRead?: number | null;
  evidenceCreated?: number | null;
  evidenceGapped?: number | null;
  /** True only for complete, known, native populations; never for partial. */
  comparablePopulation?: boolean;
  versionsState?: "measured" | "not-measured" | "unknown";
  outcomeEvidenceState?:
    | "not-measured"
    | "measured-empty"
    | "invocation-only"
    | "declared"
    | "unknown";
  outcomeEvidenceComplete?: boolean;
  /** Agent-declared only; never a verified failure. Null when not declared. */
  declaredFailed?: number | null;
  /** Declared verification failures; not proof of independent verification. */
  verificationDeclaredFailed?: number | null;
  candidatesMeasured?: number | null;
  candidatesPartial?: number | null;
  candidatesNotMeasured?: number | null;
  decisions?: IndexDecisionCounts | null;
  decisionsHighPending?: number | null;
  /**
   * Form counts read from the stored record; null when the record has no such
   * part (stored before forms were counted), never a measured zero.
   */
  questionForms?: {
    state: "measured" | "not-measured";
    answered: number;
    cancelled: number;
    unreadable: number;
    mayBeIncomplete: boolean;
  } | null;
  generations: number; // how many reports exist for this session (latest is shown)
  reportHref: string | null; // relative URL from the index file to that generation's report.html, null when missing
};

export type IndexDecisionCounts = {
  byBasis: { rule: number; defaultPendingReview: number };
  byImpact: {
    high: { rule: number; defaultPendingReview: number };
    medium: { rule: number; defaultPendingReview: number };
    low: { rule: number; defaultPendingReview: number };
  };
};

export type IndexRecurring = {
  rule: string;
  destination: string;
  sessions: number;
  actSessions: number;
};

export type IndexResult = {
  query: IndexQuery;
  rows: IndexRow[]; // at most INDEX_MAX_ROWS, newest `to` first, then session asc
  matched: number; // sessions in the window (and folder) before the row cap
  omitted: number; // matched - rows.length
  storeSessions: number; // distinct sessions with a readable report in the whole store
  newestDay: string | null; // newest `to` day in the whole store
  unreadable: number; // stored ledgers that could not be read (older format, damaged, oversized)
  totals: {
    sessions: number;
    turns: number;
    costCents: number;
    act: number;
    denied: number;
    decisionsMeasuredSessions: number;
    decisionsNotMeasuredSessions: number;
    decisionsByBasis: { rule: number; defaultPendingReview: number };
    decisionsByImpact: {
      high: { rule: number; defaultPendingReview: number };
      medium: { rule: number; defaultPendingReview: number };
      low: { rule: number; defaultPendingReview: number };
    };
    /**
     * Sessions whose stored ledger records usage/permission evidence. Sessions
     * outside these counts are unknown, not measured zero, so their absent
     * values never enter a rate or total.
     */
    costMeasuredSessions?: number;
    costNotMeasuredSessions?: number;
    turnsMeasuredSessions?: number;
    turnsNotMeasuredSessions?: number;
    deniedMeasuredSessions?: number;
    deniedNotMeasuredSessions?: number;
  }; // over ALL matched sessions
  /** Matched sessions excluded from recurring counts as non-comparable. */
  recurringExcludedSessions?: number;
  recurring: IndexRecurring[]; // comparable sessions only, sorted sessions desc, actSessions desc, rule asc
};

const MAX_LEDGER_FILE_BYTES = 2 * 1024 * 1024; // 2 MiB

const DESTINATION_LABELS: Readonly<Record<string, string>> = Object.freeze({
  "permission-setup": "permission setup",
  "orchestration-config": "orchestration config",
  "agent-routing": "agent routing",
  "provider-route-monitoring": "provider route monitoring",
  "session-linkage": "session linkage",
  "tracker-binding": "tracker binding",
  "tool-setup": "tool setup",
  "decision-review": "decision review",
});

const RULE_DESTINATIONS: Readonly<Record<string, string>> = Object.freeze({
  "guardrail-answers": "permission-setup",
  "cost-concentration": "orchestration-config",
  "unguarded-edits": "agent-routing",
  "lookup-misses": "agent-routing",
  "human-intervention": "orchestration-config",
  "repeated-permission-requests": "permission-setup",
  "agent-error-concentration": "provider-route-monitoring",
  "coverage-gap": "session-linkage",
  "permission-timing-unmeasured": "tracker-binding",
  "tracker-not-measured": "tracker-binding",
  "failure-run": "tool-setup",
  "decision-review-backlog": "decision-review",
});

function formatUtcDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addUtcDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return formatUtcDate(date);
}

function isValidCalendarDate(str: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [year, month, day] = str.split("-").map(Number);
  if (
    year < 1000 ||
    year > 9999 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function hasControlCharacters(str: string): boolean {
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

export function parseIndexQuery(
  input: { since?: unknown; until?: unknown; folder?: unknown },
  now: Date,
): { ok: true; query: IndexQuery } | { ok: false; code: IndexQueryError } {
  const todayStr = formatUtcDate(now);

  let sinceStr: string | undefined;
  if (input.since !== undefined && input.since !== null && input.since !== "") {
    if (typeof input.since !== "string" || !isValidCalendarDate(input.since)) {
      return { ok: false, code: "INVALID_DATE" };
    }
    sinceStr = input.since;
  }

  let untilStr: string | undefined;
  if (input.until !== undefined && input.until !== null && input.until !== "") {
    if (typeof input.until !== "string" || !isValidCalendarDate(input.until)) {
      return { ok: false, code: "INVALID_DATE" };
    }
    untilStr = input.until;
  }

  const resolvedUntil = untilStr ?? todayStr;
  const resolvedSince =
    sinceStr ?? addUtcDays(resolvedUntil, -(INDEX_DEFAULT_DAYS - 1));

  if (resolvedSince > resolvedUntil) {
    return { ok: false, code: "INVALID_RANGE" };
  }

  const [yS, mS, dS] = resolvedSince.split("-").map(Number);
  const [yU, mU, dU] = resolvedUntil.split("-").map(Number);
  const utcS = Date.UTC(yS, mS - 1, dS);
  const utcU = Date.UTC(yU, mU - 1, dU);
  const windowDays = Math.round((utcU - utcS) / 86_400_000) + 1;

  if (windowDays > INDEX_MAX_WINDOW_DAYS) {
    return { ok: false, code: "INVALID_RANGE" };
  }

  let folder: string | null = null;
  if (
    input.folder !== undefined &&
    input.folder !== null &&
    input.folder !== ""
  ) {
    if (typeof input.folder !== "string") {
      return { ok: false, code: "INVALID_FOLDER" };
    }
    const trimmed = input.folder.trim();
    if (
      trimmed.length < 1 ||
      trimmed.length > 120 ||
      hasControlCharacters(trimmed)
    ) {
      return { ok: false, code: "INVALID_FOLDER" };
    }
    folder = trimmed;
  }

  return {
    ok: true,
    query: {
      since: resolvedSince,
      until: resolvedUntil,
      folder,
    },
  };
}

const looseClaimSchema = z
  .object({
    template: z.string(),
    values: z.record(z.string(), z.union([z.number(), z.string()])),
    scope: z
      .object({
        from: z.string().optional(),
        to: z.string().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const looseAgentSchema = z
  .object({
    turns: z.number().optional(),
    costCents: z.number().optional(),
  })
  .passthrough();

const looseImprovementSchema = z
  .object({
    rule: z.string(),
    level: z.string(),
    destination: z.string().optional(),
    audience: z.string().optional(),
  })
  .passthrough();

const looseOutcomeSchema = z
  .union([
    z
      .object({
        source: z.literal("git"),
        branch: z.string().nullable().optional(),
        commits: z.number(),
      })
      .passthrough(),
    z
      .object({
        source: z.literal("unavailable"),
        reason: z.string(),
      })
      .passthrough(),
  ])
  .optional();

const storedCount = z.number().int().nonnegative();

const looseEvidenceCoverageSchema = z
  .object({
    state: z.enum(["complete", "partial", "not-measured"]),
    // Tolerate older stored values; the row normalizes unknown shapes rather
    // than failing the whole ledger as unreadable.
    confidence: z.string().max(32).optional(),
    provenance: z
      .enum(["observed-native", "declared", "inferred", "not-measured"])
      .optional(),
    known: z.boolean(),
    descendants: z
      .object({
        created: storedCount,
        read: storedCount,
        gapped: storedCount,
      })
      .passthrough(),
    hostAgents: z
      .object({
        created: storedCount,
        read: storedCount,
        gapped: storedCount,
        truncated: z.boolean(),
      })
      .passthrough(),
    partialReasons: z.array(z.string().min(1).max(48)).max(16),
    collection: z
      .object({
        enumeration: z.enum(["complete", "partial", "not-measured"]),
        selection: z.enum(["host-provided", "explicit-local"]),
        source: z.enum(["agent-records", "header-links", "call-count", "none"]),
        expected: storedCount,
        readable: storedCount,
        missing: storedCount,
        restricted: storedCount,
        unavailable: storedCount,
        ambiguous: storedCount,
        truncatedBranches: storedCount,
      })
      .passthrough()
      .optional(),
    captureFailures: z
      .object({
        restrictedActors: storedCount,
        unavailableActors: storedCount,
        missingActors: storedCount,
        remoteActors: storedCount,
        unlinkedActors: storedCount,
        truncatedHostInventory: z.boolean(),
        skippedLines: storedCount,
      })
      .passthrough(),
  })
  .passthrough()
  .optional();

const looseOutcomeEvidenceSchema = z
  .object({
    state: z.enum([
      "not-measured",
      "measured-empty",
      "invocation-only",
      "declared",
    ]),
    capture: z
      .enum(["declared", "invocation-only", "empty", "unavailable"])
      .nullable(),
    attempts: storedCount,
    omitted: storedCount,
    complete: z.boolean(),
    declared: z
      .object({
        passed: storedCount,
        failed: storedCount,
        unknown: storedCount,
      })
      .passthrough(),
    verifications: z
      .object({
        total: storedCount,
        separateActor: storedCount,
        sameActor: storedCount,
        checkMismatch: storedCount,
        unresolved: storedCount,
        declaredPassed: storedCount,
        declaredFailed: storedCount,
      })
      .passthrough(),
  })
  .passthrough()
  .optional();

const looseCandidatesSchema = z
  .array(
    z
      .object({
        level: z.enum(["act", "watch"]),
        provenance: z.enum(["measured", "partial", "not-measured"]),
        scope: z.object({ comparable: z.boolean() }).passthrough().optional(),
      })
      .passthrough(),
  )
  .max(64)
  .optional();

const looseQuestionFormsSchema = z
  .object({
    state: z.enum(["measured", "not-measured"]),
    sessionsNotMeasured: storedCount,
    // A stored part always has its counts; a part without them is damaged, so
    // the whole record is counted as unreadable rather than shown as zero.
    counts: z
      .object({
        total: storedCount,
        answered: storedCount,
        cancelled: storedCount,
        unreadable: storedCount,
      })
      .passthrough(),
  })
  .passthrough()
  .optional();

const looseLedgerSchema = z
  .object({
    schemaVersion: z.number(),
    evidenceMode: z.enum(["native-files", "tracker-only"]).optional(),
    coverage: z.enum(["complete", "partial"]).optional(),
    session: z.string().nullable().optional(),
    label: z.string().nullable().optional(),
    cutoff: z.string().optional(),
    treeCoverage: z
      .object({
        state: z.enum(["complete", "partial", "not-measured"]),
        agentsRead: z.number().int().nonnegative(),
        agentsCreated: z.number().int().nonnegative(),
      })
      .passthrough()
      .optional(),
    evidenceCoverage: looseEvidenceCoverageSchema,
    questionForms: looseQuestionFormsSchema,
    outcomeEvidence: looseOutcomeEvidenceSchema,
    versions: z
      .object({ state: z.enum(["measured", "not-measured"]) })
      .passthrough()
      .optional(),
    candidates: looseCandidatesSchema,
    folder: z
      .object({
        name: z.string(),
        parent: z.string().nullable().optional(),
      })
      .nullable()
      .optional(),
    claims: z.array(looseClaimSchema).optional(),
    agents: z.array(looseAgentSchema).optional(),
    otherAgents: z
      .object({
        count: z.number().optional(),
        turns: z.number().optional(),
        costCents: z.number().optional(),
      })
      .nullable()
      .optional(),
    improvements: z.array(looseImprovementSchema).optional(),
    outcome: looseOutcomeSchema,
    decisions: z
      .object({
        byBasis: z
          .object({
            rule: z.number().int().nonnegative(),
            defaultPendingReview: z.number().int().nonnegative(),
          })
          .optional(),
        byImpact: z
          .object({
            high: z
              .object({
                rule: z.number().int().nonnegative(),
                defaultPendingReview: z.number().int().nonnegative(),
              })
              .optional(),
            medium: z
              .object({
                rule: z.number().int().nonnegative(),
                defaultPendingReview: z.number().int().nonnegative(),
              })
              .optional(),
            low: z
              .object({
                rule: z.number().int().nonnegative(),
                defaultPendingReview: z.number().int().nonnegative(),
              })
              .optional(),
          })
          .optional(),
      })
      .nullable()
      .optional(),
  })
  .passthrough();

type ParsedLedger = z.infer<typeof looseLedgerSchema>;

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string") {
    if (value.trim().length === 0) return null;
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return null;
}

function extractCostCents(ledger: ParsedLedger): number | null {
  const costDriversClaim = (ledger.claims ?? []).find(
    (claim) => claim.template === "cost-drivers",
  );
  if (costDriversClaim?.values) {
    const costMain = asNumber(costDriversClaim.values.costCentsMain);
    const costOthers = asNumber(costDriversClaim.values.costCentsOthers);
    return costMain !== null && costOthers !== null
      ? costMain + costOthers
      : null;
  }
  if (!Array.isArray(ledger.agents) || ledger.agents.length === 0) return null;
  if (ledger.otherAgents === undefined) return null;

  let sum = 0;
  for (const agent of ledger.agents) {
    const cost = asNumber(agent.costCents);
    if (cost === null) return null;
    sum += cost;
  }
  if (ledger.otherAgents !== null) {
    const otherCost = asNumber(ledger.otherAgents.costCents);
    if (otherCost === null) return null;
    sum += otherCost;
  }
  return sum;
}

function extractDenied(ledger: ParsedLedger): number | null {
  const permClaim = (ledger.claims ?? []).find(
    (claim) => claim.template === "permission-answers",
  );
  return asNumber(permClaim?.values.deny);
}

function formatOutcome(outcome: ParsedLedger["outcome"]): {
  outcome: string;
  branch: string | null;
} {
  if (!outcome) {
    return { outcome: "not measured", branch: null };
  }
  if (outcome.source === "git") {
    return {
      outcome: plural(outcome.commits, "commit"),
      branch: outcome.branch ?? null,
    };
  }
  if (outcome.source === "unavailable") {
    let text: string;
    switch (outcome.reason) {
      case "folder-missing":
        text = "folder missing";
        break;
      case "not-a-repo":
        text = "not a git repository";
        break;
      case "git-error":
        text = "git unreadable";
        break;
      case "not-measured":
      default:
        text = "not measured";
        break;
    }
    return { outcome: text, branch: null };
  }
  return { outcome: "not measured", branch: null };
}

function extractDay(toStr: string): string {
  const parsed = new Date(toStr);
  if (!Number.isNaN(parsed.getTime())) {
    return formatUtcDate(parsed);
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(toStr)) {
    return toStr.slice(0, 10);
  }
  return "";
}

function matchesFolder(
  folderFilter: string | null,
  folderName: string | null,
  folderParent: string | null,
): boolean {
  if (folderFilter === null) return true;
  if (folderName === null) return false;
  if (folderFilter === folderName) return true;
  if (
    folderParent !== null &&
    folderFilter === `${folderParent}/${folderName}`
  ) {
    return true;
  }
  return false;
}

type ScannedReport = {
  /** The first 8 characters of the session id: for display only. */
  sessionId: string | null;
  /**
   * One key per session, used for grouping and counting. Two OMP sessions
   * often show the same first eight characters of their id, so only the full
   * session ID tells them apart; a report without a session file is a session
   * of its own.
   */
  key: string;
  to: string;
  from: string;
  day: string;
  data: ParsedLedger;
  htmlPath: string;
};

/** The later report wins; an equal end time keeps the later one in the store's list. */
function isLaterOrEqual(report: ScannedReport, kept: ScannedReport): boolean {
  return report.to >= kept.to;
}

/** True when the agent of that report gave it a title. */
function hasTitle(report: ScannedReport): boolean {
  const label = report.data.label;
  return typeof label === "string" && label.length > 0;
}

/** True when that report holds questions somebody was asked for. */
function gaveQuestions(report: ScannedReport | null): boolean {
  return (
    report !== null &&
    report.data.questionForms?.state === "measured" &&
    report.data.questionForms.counts.total > 0
  );
}

/** The relative link to a report's page, or null when it is missing. */
async function reportHrefOf(
  root: string,
  report: ScannedReport,
): Promise<string | null> {
  try {
    const htmlStats = await fsp.stat(report.htmlPath);
    if (htmlStats.isFile()) {
      const rel = path.relative(root, report.htmlPath);
      const segments = rel.split(path.sep);
      if (!segments.includes("..") && !path.isAbsolute(rel)) {
        return segments.map(encodeURIComponent).join("/");
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Every session of the range, also those above the row cap: the result for the
 * page, and the stored parts that the question part needs. The text never reaches
 * the result.
 */
export async function scanIndex(
  root: string,
  query: IndexQuery,
  options: { maxRows?: number } = {},
): Promise<{ result: IndexResult; records: IndexedRecord[] }> {
  const emptyResult: IndexResult = {
    query,
    rows: [],
    matched: 0,
    omitted: 0,
    storeSessions: 0,
    newestDay: null,
    unreadable: 0,
    totals: {
      sessions: 0,
      turns: 0,
      costCents: 0,
      act: 0,
      denied: 0,
      decisionsByBasis: { rule: 0, defaultPendingReview: 0 },
      decisionsMeasuredSessions: 0,
      decisionsNotMeasuredSessions: 0,
      decisionsByImpact: {
        high: { rule: 0, defaultPendingReview: 0 },
        medium: { rule: 0, defaultPendingReview: 0 },
        low: { rule: 0, defaultPendingReview: 0 },
      },
      costMeasuredSessions: 0,
      costNotMeasuredSessions: 0,
      turnsMeasuredSessions: 0,
      turnsNotMeasuredSessions: 0,
      deniedMeasuredSessions: 0,
      deniedNotMeasuredSessions: 0,
    },
    recurringExcludedSessions: 0,
    recurring: [],
  };

  try {
    let unreadable = 0;
    const readableReports: ScannedReport[] = [];

    for (const ledger of await listPublishedLedgers(root)) {
      try {
        if (ledger.bytes > MAX_LEDGER_FILE_BYTES) {
          unreadable++;
          continue;
        }
        const resolved = await ledger.resolve();
        if (resolved.bytes > MAX_LEDGER_FILE_BYTES) {
          unreadable++;
          continue;
        }
        const stats = await fsp.stat(resolved.absolutePath);
        if (!stats.isFile() || Number(stats.size) > MAX_LEDGER_FILE_BYTES) {
          unreadable++;
          continue;
        }
        const text = await fsp.readFile(resolved.absolutePath, "utf8");
        const rawJson: unknown = JSON.parse(text);
        const parsed = looseLedgerSchema.safeParse(rawJson);
        if (!parsed.success) {
          unreadable++;
          continue;
        }
        const data = parsed.data;
        if (data.schemaVersion !== 1 && data.schemaVersion !== 2) {
          unreadable++;
          continue;
        }
        if (data.schemaVersion === 2 && !data.treeCoverage) {
          unreadable++;
          continue;
        }

        const coverageClaim = (data.claims ?? []).find(
          (c) => c.template === "coverage",
        );
        let to =
          typeof coverageClaim?.scope?.to === "string"
            ? coverageClaim.scope.to
            : "";
        let from =
          typeof coverageClaim?.scope?.from === "string"
            ? coverageClaim.scope.from
            : "";

        if (to.length === 0) {
          for (const c of data.claims ?? []) {
            if (typeof c.scope?.to === "string" && c.scope.to.length > 0) {
              to = c.scope.to;
              if (from.length === 0 && typeof c.scope?.from === "string") {
                from = c.scope.from;
              }
              break;
            }
          }
        }
        if (to.length === 0 && typeof data.cutoff === "string") {
          to = data.cutoff;
        }

        const day = extractDay(to);
        if (day.length === 0) {
          unreadable++;
          continue;
        }
        const sessionId = data.session ?? null;
        const htmlPath = path.join(
          path.dirname(resolved.absolutePath),
          "report.html",
        );

        readableReports.push({
          sessionId,
          key:
            sessionId === null
              ? `report:${resolved.artifactId}`
              : resolved.mainSession,
          to,
          from,
          day,
          data,
          htmlPath,
        });
      } catch {
        unreadable++;
      }
    }

    let newestDay: string | null = null;

    for (const report of readableReports) {
      if (report.day.length > 0) {
        if (newestDay === null || report.day > newestDay) {
          newestDay = report.day;
        }
      }
    }

    type SessionCandidate = {
      /** The newest report: every number on the page comes from it. */
      bestReport: ScannedReport;
      /** The newest report that somebody was asked for; null when there is none. */
      questionsReport: ScannedReport | null;
      /** The newest report whose agent gave a title; null when none did. */
      titleReport: ScannedReport | null;
      generations: number;
    };

    const sessionGroups = new Map<string, SessionCandidate>();

    for (const report of readableReports) {
      const existing = sessionGroups.get(report.key);
      if (!existing) {
        sessionGroups.set(report.key, {
          bestReport: report,
          questionsReport: nobodyWasAsked(report.data.questionForms)
            ? null
            : report,
          titleReport: hasTitle(report) ? report : null,
          generations: 1,
        });
        continue;
      }
      existing.generations++;
      if (isLaterOrEqual(report, existing.bestReport)) {
        existing.bestReport = report;
      }
      if (
        !nobodyWasAsked(report.data.questionForms) &&
        (existing.questionsReport === null ||
          isLaterOrEqual(report, existing.questionsReport))
      ) {
        existing.questionsReport = report;
      }
      // A report of the nightly command has no title; the newest one with a
      // title still names the session.
      if (
        hasTitle(report) &&
        (existing.titleReport === null ||
          isLaterOrEqual(report, existing.titleReport))
      ) {
        existing.titleReport = report;
      }
    }

    const allCandidates = [...sessionGroups.values()];
    const storeSessions = sessionGroups.size;

    const matchedRows: IndexRow[] = [];
    const records: IndexedRecord[] = [];
    const matchedLedgers: ParsedLedger[] = [];
    const matchedComparable: boolean[] = [];

    for (const candidate of allCandidates) {
      const report = candidate.bestReport;
      const data = report.data;

      if (report.day < query.since || report.day > query.until) {
        continue;
      }

      const folderName = data.folder?.name ?? null;
      const folderParent = data.folder?.parent ?? null;
      if (!matchesFolder(query.folder, folderName, folderParent)) {
        continue;
      }

      const reportHref = await reportHrefOf(root, report);

      const rates = computeRates({
        session: data.session ?? null,
        claims: data.claims ?? [],
        agents: data.agents ?? [],
      });
      const turns = rates.turns;
      const costCents = extractCostCents(data);
      const denied = extractDenied(data);

      let act = 0;
      let watch = 0;
      for (const imp of data.improvements ?? []) {
        if (imp.level === "act") act++;
        else if (imp.level === "watch") watch++;
      }

      const outcomeData = formatOutcome(data.outcome);

      const coverageClaim = (data.claims ?? []).find(
        (claim) => claim.template === "coverage",
      );
      const legacyRead = asNumber(coverageClaim?.values.agentsRead);
      const legacyCreated = asNumber(coverageClaim?.values.agentsCreated);
      const legacyUnlinked = asNumber(coverageClaim?.values.unlinkedAgents);
      const treeCoverage = data.treeCoverage
        ? {
            state: data.treeCoverage.state,
            agentsRead: data.treeCoverage.agentsRead,
            agentsCreated: data.treeCoverage.agentsCreated,
          }
        : legacyRead !== null &&
            legacyCreated !== null &&
            legacyUnlinked !== null &&
            Number.isInteger(legacyRead) &&
            legacyRead >= 0 &&
            Number.isInteger(legacyCreated) &&
            legacyCreated >= 0 &&
            Number.isInteger(legacyUnlinked) &&
            legacyUnlinked >= 0
          ? {
              state:
                legacyUnlinked === 0
                  ? ("complete" as const)
                  : ("partial" as const),
              agentsRead: legacyRead,
              agentsCreated: legacyCreated,
            }
          : null;

      const evidenceMode: "native-files" | "tracker-only" | "unknown" =
        data.evidenceMode === "native-files" ||
        data.evidenceMode === "tracker-only"
          ? data.evidenceMode
          : "unknown";
      const treeState = treeCoverage?.state ?? "unknown";
      const coverage = data.evidenceCoverage;
      const evidenceState = coverage?.state ?? "unknown";
      const recordedConfidence = coverage?.confidence;
      const evidenceConfidence =
        recordedConfidence === "complete" ||
        recordedConfidence === "partial" ||
        recordedConfidence === "not-measured"
          ? recordedConfidence
          : "unknown";
      const evidenceProvenance = coverage?.provenance ?? "unknown";
      const evidenceKnown = coverage?.known ?? false;
      const evidenceCollection = coverage?.collection ?? null;
      // Descendant counts already include host agents; hostAgents is a subset
      // breakdown and must not be added again.
      const evidenceRead = coverage ? coverage.descendants.read : null;
      const evidenceCreated = coverage ? coverage.descendants.created : null;
      const evidenceGapped = coverage ? coverage.descendants.gapped : null;
      // A complete, known, native population with no capture gaps is the only
      // population that certifies an absent claim as a measured zero and the
      // only one safe for cross-session grouping. Legacy ledgers without the
      // evidence record, partial runs, tracker-only runs, skipped lines and
      // truncated host inventories stay unknown.
      const comparablePopulation =
        coverage !== undefined &&
        coverage.state === "complete" &&
        coverage.provenance !== undefined &&
        coverage.provenance !== "not-measured" &&
        coverage.known &&
        evidenceMode === "native-files" &&
        data.coverage === "complete" &&
        treeState === "complete" &&
        coverage.partialReasons.length === 0 &&
        !coverage.captureFailures.truncatedHostInventory &&
        coverage.captureFailures.skippedLines === 0;
      const permClaimForRow = (data.claims ?? []).find(
        (claim) => claim.template === "permission-answers",
      );
      const deniedMeasured =
        denied !== null ||
        (permClaimForRow !== undefined &&
          asNumber(permClaimForRow.values.deny) !== null);

      const candidates = data.candidates;
      const candidatesMeasured =
        candidates?.filter((candidate) => candidate.provenance === "measured")
          .length ?? null;
      const candidatesPartial =
        candidates?.filter((candidate) => candidate.provenance === "partial")
          .length ?? null;
      const candidatesNotMeasured =
        candidates === undefined
          ? null
          : candidates.length -
            (candidatesMeasured ?? 0) -
            (candidatesPartial ?? 0);
      const decisionBasis = data.decisions?.byBasis;
      const decisionImpact = data.decisions?.byImpact;
      const decisions =
        decisionBasis === undefined ||
        decisionImpact?.high === undefined ||
        decisionImpact.medium === undefined ||
        decisionImpact.low === undefined
          ? null
          : {
              byBasis: { ...decisionBasis },
              byImpact: {
                high: { ...decisionImpact.high },
                medium: { ...decisionImpact.medium },
                low: { ...decisionImpact.low },
              },
            };

      const storedQuestionForms = data.questionForms;
      const questionForms =
        storedQuestionForms === undefined
          ? null
          : {
              state: storedQuestionForms.state,
              answered: storedQuestionForms.counts.answered,
              cancelled: storedQuestionForms.counts.cancelled,
              unreadable: storedQuestionForms.counts.unreadable,
              mayBeIncomplete: questionFormsMayBeIncomplete(
                storedQuestionForms,
                coverage,
              ),
            };

      const outcomeEvidence = data.outcomeEvidence;
      const outcomeEvidenceState = outcomeEvidence?.state ?? "unknown";
      // Declared failed is an agent declaration, never a verified failure. Only
      // a declared-capture record supports either count; empty/not-measured
      // records must not surface zeros as outcomes.
      const declaredFailed =
        outcomeEvidence !== undefined && outcomeEvidenceState === "declared"
          ? outcomeEvidence.declared.failed
          : null;
      const verificationDeclaredFailed =
        outcomeEvidence !== undefined && outcomeEvidenceState === "declared"
          ? outcomeEvidence.verifications.declaredFailed
          : null;

      const row: IndexRow = {
        session: report.sessionId,
        sessionShort:
          report.sessionId !== null && report.sessionId.length > 0
            ? report.sessionId.slice(0, 8)
            : "unknown",
        day: report.day,
        from: report.from,
        to: report.to,
        folderName,
        folderParent,
        branch: outcomeData.branch,
        title: candidate.titleReport?.data.label ?? null,
        outcome: outcomeData.outcome,
        treeCoverage,
        evidenceMode,
        evidenceState,
        evidenceConfidence,
        evidenceProvenance,
        evidenceKnown,
        evidenceCollection,
        evidenceRead,
        evidenceCreated,
        evidenceGapped,
        comparablePopulation,
        versionsState: data.versions?.state ?? "unknown",
        outcomeEvidenceState,
        outcomeEvidenceComplete: outcomeEvidence?.complete,
        declaredFailed,
        verificationDeclaredFailed,
        candidatesMeasured,
        candidatesPartial,
        candidatesNotMeasured,
        decisions,
        decisionsHighPending:
          data.decisions?.byImpact?.high?.defaultPendingReview ?? null,
        questionForms,
        turns,
        costCents,
        costMeasured: costCents !== null,
        act,
        watch,
        denied,
        deniedMeasured,
        generations: candidate.generations,
        reportHref,
      };

      matchedRows.push(row);
      // The numbers come from the newest report, the questions from the newest
      // report that somebody was asked for; nothing older than that is read, so
      // a record with text off or with a declined answer still hides older text.
      const asked = gaveQuestions(candidate.questionsReport)
        ? candidate.questionsReport
        : null;
      const askedForms = (asked ?? report).data.questionForms;
      records.push({
        session: row.sessionShort,
        to: asked?.to ?? row.to,
        href: asked === null ? row.reportHref : await reportHrefOf(root, asked),
        forms: askedForms,
        newerForms:
          (data.questionForms?.counts.total ?? 0) >
          (askedForms?.counts.total ?? 0),
      });
      matchedLedgers.push(data);
      matchedComparable.push(comparablePopulation);
    }

    let totalTurns = 0;
    let totalCostCents = 0;
    let totalAct = 0;
    let totalDenied = 0;

    let decisionsMeasuredSessions = 0;
    let decisionsNotMeasuredSessions = 0;
    let costMeasuredSessions = 0;
    let costNotMeasuredSessions = 0;
    let turnsMeasuredSessions = 0;
    let turnsNotMeasuredSessions = 0;
    let deniedMeasuredSessions = 0;
    let deniedNotMeasuredSessions = 0;
    const decisionsByBasis = { rule: 0, defaultPendingReview: 0 };
    const decisionsByImpact = {
      high: { rule: 0, defaultPendingReview: 0 },
      medium: { rule: 0, defaultPendingReview: 0 },
      low: { rule: 0, defaultPendingReview: 0 },
    };
    for (const row of matchedRows) {
      if (row.turns === null) {
        turnsNotMeasuredSessions += 1;
      } else {
        totalTurns += row.turns;
        turnsMeasuredSessions += 1;
      }
      if (row.costCents === null || row.costMeasured === false) {
        costNotMeasuredSessions += 1;
      } else {
        totalCostCents += row.costCents;
        costMeasuredSessions += 1;
      }
      totalAct += row.act;
      if (row.denied === null || row.deniedMeasured === false) {
        deniedNotMeasuredSessions += 1;
      } else {
        totalDenied += row.denied;
        deniedMeasuredSessions += 1;
      }
      if (row.decisions !== null && row.decisions !== undefined) {
        decisionsMeasuredSessions += 1;
        decisionsByBasis.rule += row.decisions.byBasis.rule;
        decisionsByBasis.defaultPendingReview +=
          row.decisions.byBasis.defaultPendingReview;
        for (const impact of ["high", "medium", "low"] as const) {
          decisionsByImpact[impact].rule += row.decisions.byImpact[impact].rule;
          decisionsByImpact[impact].defaultPendingReview +=
            row.decisions.byImpact[impact].defaultPendingReview;
        }
      } else {
        decisionsNotMeasuredSessions += 1;
      }
    }

    const totals = {
      sessions: matchedRows.length,
      turns: totalTurns,
      costCents: totalCostCents,
      act: totalAct,
      denied: totalDenied,
      decisionsMeasuredSessions,
      decisionsNotMeasuredSessions,
      decisionsByBasis,
      decisionsByImpact,
      costMeasuredSessions,
      costNotMeasuredSessions,
      turnsMeasuredSessions,
      turnsNotMeasuredSessions,
      deniedMeasuredSessions,
      deniedNotMeasuredSessions,
    };

    type RecurringStat = {
      rule: string;
      destination: string;
      sessions: number;
      actSessions: number;
    };
    const recurringMap = new Map<string, RecurringStat>();
    let recurringExcludedSessions = 0;

    for (const [index, data] of matchedLedgers.entries()) {
      if (matchedComparable[index] !== true) {
        // Partial and not-measured populations are not equivalent to complete
        // ones, so they never join a cross-session repetition count.
        recurringExcludedSessions += 1;
        continue;
      }
      const sessionRules = new Map<
        string,
        { destination: string; hasAct: boolean }
      >();
      for (const imp of data.improvements ?? []) {
        if (typeof imp.rule !== "string" || imp.rule.length === 0) continue;
        const prev = sessionRules.get(imp.rule);
        const hasAct = imp.level === "act" || (prev?.hasAct ?? false);
        const dest =
          imp.destination ??
          prev?.destination ??
          RULE_DESTINATIONS[imp.rule] ??
          "other";
        sessionRules.set(imp.rule, { destination: dest, hasAct });
      }

      for (const [rule, { destination, hasAct }] of sessionRules) {
        let stat = recurringMap.get(rule);
        if (!stat) {
          stat = { rule, destination, sessions: 0, actSessions: 0 };
          recurringMap.set(rule, stat);
        }
        stat.sessions++;
        if (hasAct) {
          stat.actSessions++;
        }
      }
    }

    const recurring = Array.from(recurringMap.values()).sort((a, b) => {
      if (b.sessions !== a.sessions) return b.sessions - a.sessions;
      if (b.actSessions !== a.actSessions) return b.actSessions - a.actSessions;
      return a.rule.localeCompare(b.rule);
    });

    matchedRows.sort((a, b) => {
      if (b.to < a.to) return -1;
      if (b.to > a.to) return 1;
      const sessA = a.session ?? "";
      const sessB = b.session ?? "";
      return sessA.localeCompare(sessB);
    });

    const matched = matchedRows.length;
    const rowCap = Math.min(
      INDEX_MAX_ROWS,
      Math.max(1, options.maxRows ?? INDEX_MAX_ROWS),
    );
    const rows = matchedRows.slice(0, rowCap);
    const omitted = matched - rows.length;

    return {
      result: {
        query,
        rows,
        matched,
        omitted,
        storeSessions,
        newestDay,
        unreadable,
        totals,
        recurringExcludedSessions,
        recurring,
      },
      records,
    };
  } catch {
    return { result: emptyResult, records: [] };
  }
}

/** The page's result alone; the stored parts stay inside the page. */
export async function collectIndex(
  root: string,
  query: IndexQuery,
  options: { maxRows?: number } = {},
): Promise<IndexResult> {
  return (await scanIndex(root, query, options)).result;
}

/** The part that questions get on the page: what the page's question view made of them. */
export type IndexQuestionsPart = { html: string; hasText: boolean };

export function renderIndexHtml(
  result: IndexResult,
  questions?: IndexQuestionsPart,
): string {
  const parts: string[] = [];

  const headerHtml = `<h1>Agent retrospectives</h1>
<p class="meta">${escapeHtml(result.query.since)} to ${escapeHtml(result.query.until)} &middot; Folder: ${escapeHtml(result.query.folder ?? "all")}</p>`;
  parts.push(headerHtml);

  const costNotMeasured = result.totals.costNotMeasuredSessions ?? 0;
  const costMeasured =
    result.totals.costMeasuredSessions ??
    Math.max(0, result.totals.sessions - costNotMeasured);
  const deniedNotMeasured = result.totals.deniedNotMeasuredSessions ?? 0;
  const deniedMeasured =
    result.totals.deniedMeasuredSessions ??
    Math.max(0, result.totals.sessions - deniedNotMeasured);

  const costValue =
    costMeasured === 0 && costNotMeasured > 0
      ? "not measured"
      : `${escapeHtml(formatMoney(result.totals.costCents))} est.`;
  const costNote =
    costNotMeasured === 0
      ? ""
      : costMeasured === 0
        ? `${plural(costNotMeasured, "session")} without usage evidence`
        : `across ${costMeasured} of ${plural(result.totals.sessions, "session")}; ${costNotMeasured} not measured`;
  const costSmall =
    costNote === "" ? "" : `<small>${escapeHtml(costNote)}</small>`;

  const deniedValue =
    deniedMeasured === 0 && deniedNotMeasured > 0
      ? "not measured"
      : String(result.totals.denied);
  const deniedNote =
    deniedNotMeasured === 0
      ? ""
      : deniedMeasured === 0
        ? `${plural(deniedNotMeasured, "session")} without permission evidence`
        : `across ${deniedMeasured} of ${plural(result.totals.sessions, "session")}; ${deniedNotMeasured} not measured`;
  const deniedSmall =
    deniedNote === "" ? "" : `<small>${escapeHtml(deniedNote)}</small>`;
  const actClass = result.totals.act > 0 ? " red" : "";
  const deniedClass =
    deniedMeasured > 0 && result.totals.denied > 0 ? " red" : "";
  const tilesHtml = `<div class="tiles">
<div class="tile"><span>Sessions</span><b>${result.totals.sessions}</b></div>
<div class="tile"><span>Estimated cost</span><b>${costValue}</b>${costSmall}</div>
<div class="tile${actClass}"><span>ACT items</span><b>${result.totals.act}</b></div>
<div class="tile${deniedClass}"><span>Permission denials</span><b>${escapeHtml(deniedValue)}</b>${deniedSmall}</div>
</div>`;
  parts.push(tilesHtml);
  if (costNotMeasured > 0 || deniedNotMeasured > 0) {
    parts.push(
      '<p class="hint">Sessions without native session-file coverage are excluded from measured totals; their absent counts are unknown, not zero.</p>',
    );
  }
  const measuredDecisionSessions = result.totals.decisionsMeasuredSessions;
  const decisionCoverage =
    measuredDecisionSessions === 0
      ? `Decision totals: not measured (${plural(result.totals.decisionsNotMeasuredSessions, "session")} unmeasured); unrecorded decisions are not counted.`
      : `Agent-declared and unverified decision counts (${measuredDecisionSessions} measured of ${result.totals.sessions} sessions; ${result.totals.decisionsNotMeasuredSessions} unmeasured, excluded): basis rule ${result.totals.decisionsByBasis.rule}, pending-review default ${result.totals.decisionsByBasis.defaultPendingReview}; impact high ${result.totals.decisionsByImpact.high.rule} rule / ${result.totals.decisionsByImpact.high.defaultPendingReview} default, medium ${result.totals.decisionsByImpact.medium.rule} / ${result.totals.decisionsByImpact.medium.defaultPendingReview}, low ${result.totals.decisionsByImpact.low.rule} / ${result.totals.decisionsByImpact.low.defaultPendingReview}.`;
  parts.push(`<p class="hint">${decisionCoverage}</p>`);

  const recurringExcluded = result.recurringExcludedSessions ?? 0;
  if (recurringExcluded > 0) {
    parts.push(
      `<p class="hint">Recurring rules count only comparable complete populations; ${plural(recurringExcluded, "matched session")} excluded as partial or not measured.</p>`,
    );
  }

  if (result.recurring.length > 0) {
    parts.push(renderRecurringTable(result.recurring, result.totals.sessions));
  }

  if (questions !== undefined) parts.push(questions.html);

  if (result.rows.length === 0) {
    const storeInfo =
      result.storeSessions > 0
        ? ` The store holds ${plural(result.storeSessions, "session")}; the newest ended on ${escapeHtml(result.newestDay ?? "")}.`
        : "";
    parts.push(`<p class="hint">No reports in this range.${storeInfo}</p>`);
  } else {
    parts.push(renderMonthlySections(result.rows));
  }

  let notesHtml = "";
  if (result.omitted > 0) {
    notesHtml += `<p class="hint">Showing ${result.rows.length} of ${result.matched} sessions in this range, newest first. Narrow the range to see the rest.</p>\n`;
  }
  if (result.unreadable > 0) {
    notesHtml += `<p class="hint">${plural(result.unreadable, "stored report")} could not be read (older format or damaged).</p>\n`;
  }
  notesHtml += `<p class="hint">${escapeHtml(QUESTION_FORMS_LIMITS)}</p>\n`;
  notesHtml +=
    questions?.hasText === true
      ? `<p class="hint">The questions and answers above are copied from stored records. Known secrets are removed on a best-effort basis; unusual secrets can remain. After text-off, or after you delete a record, they stay on this page until it is built again.</p>\n`
      : `<p class="hint">This page shows no question or answer text.</p>\n`;
  notesHtml += `<p class="hint">Narrow or widen with: ags retrospective index --since YYYY-MM-DD --until YYYY-MM-DD --folder NAME</p>`;
  parts.push(notesHtml);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Agent retrospectives</title>
<style>
${REPORT_CSS}
${INDEX_CSS}
</style>
</head>
<body>
<div class="wrap">
${parts.join("\n")}
</div>
</body>
</html>\n`;
}

const INDEX_CSS = `a{color:#0969da;text-decoration:none}
a:hover{text-decoration:underline}
.wrap{max-width:1280px}
.table-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch;margin:8px 0}
.table-wrap table{margin:0}
.table-wrap th,.table-wrap td{padding:6px 6px}
th,td{vertical-align:middle}
th.left,td.left{text-align:left}
th.status,td.status{text-align:left;white-space:nowrap}
th.date,td.date,th.money,td.money,th.num,td.num,th.outcome,td.outcome,th.action,td.action{white-space:nowrap}
th.col-session,td.col-session{text-align:left;min-width:150px;max-width:260px}
th.forms,td.forms{text-align:left;white-space:normal;overflow-wrap:normal;word-break:normal;min-width:120px;max-width:170px;width:150px}
th.col-folder,td.col-folder{text-align:left;min-width:100px;max-width:190px}
th.col-branch,td.col-branch{text-align:left;min-width:90px;max-width:170px}
table td.col-session,table td.col-folder,table td.col-branch{white-space:normal;text-align:left;overflow-wrap:anywhere;word-break:break-word}
.badge{display:inline-block;font-size:11px;font-weight:700;line-height:1.2;padding:2px 7px;border-radius:99px;white-space:nowrap}
.badge.act{background:#fdecea;color:var(--red);border:1px solid #f5c2c0}
.badge.watch{background:#fff8e1;color:var(--amber);border:1px solid #f0d78c}
.badge.mute{background:var(--bg);color:var(--mute);border:1px solid var(--line)}
tr.watch-only td{color:var(--mute)}
.open-btn{display:inline-block;padding:3px 10px;border-radius:6px;border:1px solid #b6d4fe;background:#f0f6ff;color:#0969da;font-size:12px;font-weight:600;white-space:nowrap;text-decoration:none}
.open-btn:hover{background:#dceaff;text-decoration:none}
.act-filter{position:absolute;opacity:0;width:1px;height:1px;pointer-events:none}
.act-filter-label{display:inline-flex;align-items:center;gap:6px;margin:10px 0 6px;padding:5px 12px;border:1px solid var(--line);border-radius:99px;background:var(--bg);color:var(--ink);font-size:13px;font-weight:600;cursor:pointer;user-select:none}
.act-filter-label::before{content:"\\2610";font-size:14px;line-height:1}
.act-filter:focus-visible + .act-filter-label{outline:2px solid #0969da;outline-offset:2px}
#act-only:checked + .act-filter-label{background:#fdecea;border-color:#f5c2c0;color:var(--red)}
#act-only:checked + .act-filter-label::before{content:"\\2611"}
#act-only:checked ~ details.sec tr.no-act{display:none}
@media(max-width:820px){.wrap{padding:12px}th,td{padding:5px 6px;font-size:12px}.col-session{min-width:130px;max-width:220px}.col-folder,.col-branch{min-width:90px;max-width:160px}}`;

function renderRecurringTable(
  recurring: IndexRecurring[],
  totalSessions: number,
): string {
  // Prioritize rules with active ACT sessions above WATCH-only rules in HTML output
  // while preserving collectIndex's recurring data sort contract.
  const sorted = [...recurring].sort((a, b) => {
    const aHasAct = a.actSessions > 0 ? 1 : 0;
    const bHasAct = b.actSessions > 0 ? 1 : 0;
    if (bHasAct !== aHasAct) return bHasAct - aHasAct;
    if (b.actSessions !== a.actSessions) return b.actSessions - a.actSessions;
    if (b.sessions !== a.sessions) return b.sessions - a.sessions;
    return a.rule.localeCompare(b.rule);
  });

  let rowsHtml = "";
  for (const item of sorted) {
    const ruleLabel = CANDIDATE_RULE_LABELS[item.rule] ?? "other";
    const destLabel = DESTINATION_LABELS[item.destination] ?? "other";
    const hasAct = item.actSessions > 0;
    const rowClass = hasAct ? "has-act" : "watch-only";
    const levelBadge = hasAct
      ? '<span class="badge act">ACT</span>'
      : '<span class="badge mute">WATCH only</span>';
    const actBadge = hasAct
      ? `<span class="badge act">${escapeHtml(plural(item.actSessions, "session"))}</span>`
      : `<span class="badge mute">${escapeHtml(plural(item.actSessions, "session"))}</span>`;
    rowsHtml += `<tr class="${rowClass}"><td>${escapeHtml(ruleLabel)}</td><td class="left">${escapeHtml(destLabel)}</td><td class="status">${levelBadge}</td><td class="num">${item.sessions} of ${totalSessions}</td><td class="num">${actBadge}</td></tr>\n`;
  }

  return `<h2>Recurring problems</h2>
<div class="table-wrap">
<table>
<thead>
<tr><th>Rule</th><th class="left">Owner</th><th class="status">Priority</th><th class="num">Sessions</th><th class="num">ACT in</th></tr>
</thead>
<tbody>
${rowsHtml}</tbody>
</table>
</div>`;
}

/** One cell: counts, or an explicit unknown — never a measured zero. */
function renderQuestionFormsCell(forms: IndexRow["questionForms"]): string {
  if (forms === null || forms === undefined) return "not recorded";
  if (forms.state !== "measured") return "not measured";
  return formatQuestionFormsBreakdown(
    {
      answered: forms.answered,
      cancelled: forms.cancelled,
      unreadable: forms.unreadable,
    },
    forms.mayBeIncomplete,
  );
}

function renderMonthlySections(rows: IndexRow[]): string {
  const monthsMap = new Map<string, IndexRow[]>();
  for (const row of rows) {
    const month = row.day.slice(0, 7);
    const list = monthsMap.get(month);
    if (list) {
      list.push(row);
    } else {
      monthsMap.set(month, [row]);
    }
  }

  // Checkbox must stay a direct preceding sibling of details.sec inside .wrap
  // so the pure-CSS #act-only:checked ~ details.sec tr.no-act selector matches.
  const sections: string[] = [
    '<input type="checkbox" id="act-only" class="act-filter">\n<label for="act-only" class="act-filter-label">Show ACT sessions only</label>',
  ];

  let monthIndex = 0;
  for (const [month, monthRows] of monthsMap) {
    const isOpen = monthIndex === 0;
    monthIndex++;

    const monthCost = monthRows
      .filter((row) => row.costCents !== null && row.costMeasured !== false)
      .reduce((sum, row) => sum + (row.costCents ?? 0), 0);
    const monthAct = monthRows.reduce((sum, row) => sum + row.act, 0);
    const monthUnmeasured = monthRows.filter(
      (row) => row.costCents === null || row.costMeasured === false,
    ).length;
    const monthCostNote =
      monthUnmeasured > 0 ? ` (${monthUnmeasured} not measured)` : "";
    const summaryText = `${plural(monthRows.length, "session")}, ${formatMoney(monthCost)} est.${monthCostNote}, ${monthAct} ACT`;

    let tableRows = "";
    for (const row of monthRows) {
      let sessionContent: string;
      if (row.title !== null && row.title.length > 0) {
        sessionContent = `<i>${escapeHtml(row.title)}</i>`;
      } else {
        sessionContent = escapeHtml(row.sessionShort);
      }
      if (row.generations > 1) {
        sessionContent += ` (+${row.generations - 1} earlier)`;
      }

      const folderContent = row.folderParent
        ? `${escapeHtml(row.folderParent)}/${escapeHtml(row.folderName ?? "")}`
        : row.folderName
          ? escapeHtml(row.folderName)
          : "-";

      const branchContent = row.branch !== null ? escapeHtml(row.branch) : "-";
      const treeContent =
        row.evidenceState === "not-measured"
          ? "not measured"
          : row.evidenceState !== undefined &&
              row.evidenceState !== "unknown" &&
              row.evidenceRead != null &&
              row.evidenceCreated != null
            ? `${row.evidenceRead}/${row.evidenceCreated} (${row.evidenceState}, ${row.evidenceConfidence}, ${row.evidenceProvenance}${row.evidenceKnown ? "" : ", inventory unverified"})`
            : row.treeCoverage == null ||
                row.treeCoverage.state === "not-measured"
              ? "not measured"
              : `${row.treeCoverage.agentsRead}/${row.treeCoverage.agentsCreated} (legacy; tree ${row.treeCoverage.state}; confidence unknown)`;

      const rowClass = row.act > 0 ? "has-act" : "no-act";
      const actBadge =
        row.act > 0
          ? `<span class="badge act">${row.act}</span>`
          : '<span class="badge mute">0</span>';
      const watchBadge =
        row.watch > 0
          ? `<span class="badge watch">${row.watch}</span>`
          : '<span class="badge mute">0</span>';
      const deniedBadge =
        row.denied === null || row.deniedMeasured === false
          ? '<span class="badge mute">not measured</span>'
          : row.denied > 0
            ? `<span class="badge act">${row.denied}</span>`
            : '<span class="badge mute">0</span>';
      const costContent =
        row.costCents === null || row.costMeasured === false
          ? "not measured"
          : `${formatMoney(row.costCents)} est.`;
      const questionFormsContent = renderQuestionFormsCell(row.questionForms);
      const reportContent =
        row.reportHref !== null
          ? `<a class="open-btn" href="${escapeHtml(row.reportHref)}">Open report</a>`
          : '<span class="badge mute">missing</span>';
      const decisionsContent =
        row.decisionsHighPending == null
          ? "not measured"
          : String(row.decisionsHighPending);

      tableRows += `<tr class="${rowClass}"><td class="date">${escapeHtml(row.day)}</td><td class="col-session">${sessionContent}</td><td class="col-folder">${folderContent}</td><td class="col-branch">${branchContent}</td><td class="num">${treeContent}</td><td class="outcome left">${escapeHtml(row.outcome)}</td><td class="money">${escapeHtml(costContent)}</td><td class="forms">${escapeHtml(questionFormsContent)}</td><td class="num">${decisionsContent}</td><td class="num">${actBadge}</td><td class="num">${watchBadge}</td><td class="num">${deniedBadge}</td><td class="action">${reportContent}</td></tr>\n`;
    }

    sections.push(`<details class="sec"${isOpen ? " open" : ""}>
<summary><h3>${escapeHtml(month)}</h3><span class="sum">${escapeHtml(summaryText)}</span></summary>
<div class="table-wrap">
<table>
<thead>
<tr><th class="date">Date</th><th class="col-session">Session (agent-supplied)</th><th class="col-folder">Folder</th><th class="col-branch">Branch</th><th class="num">Tree read/created (evidence)</th><th class="outcome left">Outcome</th><th class="money">Cost</th><th class="forms">Question forms</th><th class="num">High-impact default pending review</th><th class="num">ACT</th><th class="num">WATCH</th><th class="num">Denied</th><th class="action">Report</th></tr>
</thead>
<tbody>
${tableRows}</tbody>
</table>
</div>
</details>`);
  }

  return sections.join("\n");
}

export async function writeIndex(root: string, html: string): Promise<string> {
  const verifiedRoot = await verifyPrivateRoot(root);
  const target = path.join(verifiedRoot, "index.html");
  await writePrivateFileAtomic(target, html);
  return target;
}

/** Read current consent, and build/write the page while choices cannot change. */
export async function prepareIndexPage(
  consentPath: string | undefined,
  query: IndexQuery,
): Promise<
  | { state: "disabled"; reason: string }
  | { state: "written"; result: IndexResult; path: string }
> {
  const initial = await readConsent(consentPath);
  if (initial.state !== "enabled") {
    return { state: "disabled", reason: initial.reason };
  }
  return await withConsentLock(async () => {
    const consent = await readConsent(consentPath);
    if (consent.state !== "enabled") {
      return { state: "disabled" as const, reason: consent.reason };
    }
    const { result, records } = await scanIndex(
      consent.record.storeRoot,
      query,
    );
    const questions = collectIndexQuestions(
      records,
      consent.record.textChoices ?? [],
    );
    // The part is only there when text is on somewhere and a session is in range.
    const part =
      questions === null || records.length === 0
        ? undefined
        : {
            html: renderIndexQuestions(questions, records),
            hasText: questions.projects.length > 0,
          };
    const indexPath = await writeIndex(
      consent.record.storeRoot,
      renderIndexHtml(result, part),
    );
    return { state: "written" as const, result, path: indexPath };
  }, consentPath);
}
