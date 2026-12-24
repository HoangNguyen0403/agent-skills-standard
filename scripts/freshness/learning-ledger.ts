// scripts/freshness/learning-ledger.ts
import fs from "fs-extra";
import path from "path";
import { ROOT_DIR } from "../evals/constants";
import { daysBetween } from "./audit";
import {
  extractLearningEntryBlocks,
  LEARNING_ARCHIVE_PATH,
  LEARNING_LOG_PATH,
  parseLearningLog,
  readLearningArchive,
  readLearningLog,
  scanMarkdownLines,
  type LearningLogEntry,
} from "./signals/learning-log";
import { walkSkills } from "./skills";

export const VALID_CANDIDATE_STATUSES = [
  "proposed",
  "evaluating",
  "reviewed",
  "promoted",
  "rejected",
  "rolled-back",
] as const;

export type CandidateStatus = (typeof VALID_CANDIDATE_STATUSES)[number];

const VALID_STATUSES: Record<string, true> = {
  proposed: true,
  evaluating: true,
  reviewed: true,
  promoted: true,
  rejected: true,
  "rolled-back": true,
};
const PROTECTED_STATUSES: Record<string, true> = { proposed: true, rejected: true };
const UNRESOLVED_REF_RE =
  /^(?:pending|none|not-run|not-applicable|n\/a|tbd|tba|todo|unknown|unverified|-{2,}|[—–−…])(?:$|[\s;,:—–-]|[.!?]+(?:$|\s))/i;
const PLACEHOLDER_REF_RE = /^(?:\[.*\]|<.*>)$/;

export const VALID_LIFECYCLE_STATES = ["ACTIVE", "PROMOTED", "EXPIRED", "ENFORCED"] as const;
export type LifecycleState = (typeof VALID_LIFECYCLE_STATES)[number];
const CLOSED_LIFECYCLE_STATES = new Set<string>(["PROMOTED", "EXPIRED", "ENFORCED"]);
const EVIDENCE_PREFIX_RE = /^(failing-run|fixture|recreated):\s*(.+)$/i;
const CHECK_PATH_RE = /^`([^`]+)`(?:\s+.*)?$/;

export interface CandidateOccurrence {
  iteration: number;
  date: string;
  status: string;
  line: number;
}

export interface LearningLedgerRow {
  candidate: string;
  status: string;
  improvement: string | null;
  prevention: string | null;
  verification: string | null;
  evaluation: string | null;
  review: string | null;
  firstDate: string;
  latestDate: string;
  ageDays: number | null;
  occurrences: CandidateOccurrence[];
}

export interface LearningLedgerSummary {
  totalEntries: number;
  legacyEntries: number;
  candidateEntries: number;
  candidateCount: number;
  byStatus: Record<string, number>;
  lackingMechanism: number;
  noEvaluation: number;
}

export interface LearningLedger {
  generatedAt: string;
  rows: LearningLedgerRow[];
  summary: LearningLedgerSummary;
}

export interface LearningCheckIssue {
  candidate: string;
  iteration: number;
  line: number;
  status: string;
  reason: string;
  file?: string;
}

export interface LearningCheckResult {
  ok: boolean;
  issues: LearningCheckIssue[];
  ledger: LearningLedger;
  archiveChecked: boolean;
}

export interface DispositionRow {
  iteration: number;
  state: string;
  destination: string;
  line: number;
}

export interface EnforcementEvidenceRow {
  iteration: number;
  check: string;
  rejectionEvidence: string;
  review: string;
  line: number;
}

export function isValidCandidateStatus(status: string): status is CandidateStatus {
  return Object.hasOwn(VALID_STATUSES, status);
}

/**
 * Structural check only: rejects absent, empty, pending, TBD, or placeholder
 * text, including formatted variants such as `pending` or **TBD**.
 */
export function hasConcreteReference(value: string | undefined | null): boolean {
  if (!value) return false;
  const normalized = value.replace(/[`*_~]+/g, " ").replace(/\s+/g, " ").trim();
  if (!normalized) return false;
  if (UNRESOLVED_REF_RE.test(normalized)) return false;
  return !PLACEHOLDER_REF_RE.test(normalized);
}

function toLedgerRow(candidate: string, group: LearningLogEntry[], today: Date): LearningLedgerRow {
  const sorted = [...group].sort((a, b) => a.iteration - b.iteration || a.line - b.line);
  const first = sorted[0];
  const latest = sorted[sorted.length - 1];
  const ageDays = first.date ? daysBetween(first.date, today) : null;
  return {
    candidate,
    status: latest.status?.trim() ?? "",
    improvement: latest.improvement?.trim() || null,
    prevention: latest.prevention?.trim() || null,
    verification: latest.verification?.trim() || null,
    evaluation: latest.evaluation?.trim() || null,
    review: latest.review?.trim() || null,
    firstDate: first.date,
    latestDate: latest.date,
    ageDays: ageDays !== null && Number.isFinite(ageDays) ? ageDays : null,
    occurrences: sorted.map((e) => ({
      iteration: e.iteration,
      date: e.date,
      status: e.status?.trim() ?? "",
      line: e.line,
    })),
  };
}

function summarizeLedger(
  entries: LearningLogEntry[],
  rows: LearningLedgerRow[],
  legacyEntries: number,
  candidateEntries: number,
): LearningLedgerSummary {
  const byStatus: Record<string, number> = {};
  let lackingMechanism = 0;
  let noEvaluation = 0;
  for (const row of rows) {
    const key = row.status || "(missing)";
    byStatus[key] = (byStatus[key] ?? 0) + 1;
    if (!hasConcreteReference(row.prevention)) lackingMechanism += 1;
    if (!hasConcreteReference(row.evaluation)) noEvaluation += 1;
  }
  return {
    totalEntries: entries.length,
    legacyEntries,
    candidateEntries,
    candidateCount: rows.length,
    byStatus,
    lackingMechanism,
    noEvaluation,
  };
}

/** Builds a deduplicated candidate ledger (one row per candidate id, latest status). */
export function buildLearningLedger(entries: LearningLogEntry[], options: { today?: Date } = {}): LearningLedger {
  const today = options.today ?? new Date();
  const grouped = new Map<string, LearningLogEntry[]>();
  let legacyEntries = 0;
  let candidateEntries = 0;
  for (const entry of entries) {
    if (entry.candidate === undefined) {
      legacyEntries += 1;
      continue;
    }
    candidateEntries += 1;
    const list = grouped.get(entry.candidate);
    if (list) list.push(entry);
    else grouped.set(entry.candidate, [entry]);
  }
  const rows = [...grouped.entries()]
    .map(([candidate, group]) => toLedgerRow(candidate, group, today))
    .sort((a, b) => a.occurrences[0].iteration - b.occurrences[0].iteration || a.candidate.localeCompare(b.candidate));
  return {
    generatedAt: today.toISOString(),
    rows,
    summary: summarizeLedger(entries, rows, legacyEntries, candidateEntries),
  };
}

function checkEntryProofReferences(
  entry: LearningLogEntry,
  candidate: string,
  status: string,
  issues: LearningCheckIssue[],
): void {
  if (!isValidCandidateStatus(status) || Object.hasOwn(PROTECTED_STATUSES, status)) return;
  const label = candidate || "(empty)";
  if (!hasConcreteReference(entry.prevention)) {
    issues.push({
      candidate: label,
      iteration: entry.iteration,
      line: entry.line,
      status,
      reason: `status "${status}" requires a concrete Prevention mechanism`,
    });
  }
  if (!hasConcreteReference(entry.verification)) {
    issues.push({
      candidate: label,
      iteration: entry.iteration,
      line: entry.line,
      status,
      reason: `status "${status}" requires a non-pending Verification reference`,
    });
  }
  if (!hasConcreteReference(entry.review)) {
    issues.push({
      candidate: label,
      iteration: entry.iteration,
      line: entry.line,
      status,
      reason: `status "${status}" requires a non-pending Review reference`,
    });
  }
}

function parseIterationCell(cell: string): number | null {
  const match = cell.trim().match(/^#?(\d+)$/);
  return match ? Number(match[1]) : null;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim();
  const content = trimmed.slice(1, trimmed.endsWith("|") ? -1 : undefined);
  const cells: string[] = [];
  let cell = "";
  let escaped = false;
  for (const char of content) {
    if (char === "|" && !escaped) {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += char;
    }
    escaped = char.charCodeAt(0) === 92 ? !escaped : false;
  }
  cells.push(cell.trim());
  return cells;
}

export interface ArchiveTable {
  /** How many `## <heading>` sections the archive has. */
  sectionCount: number;
  rows: Array<{ cells: string[]; line: number }>;
  issues: Array<{ line: number; reason: string }>;
}

/**
 * Reads one archive table from visible Markdown only: fenced and commented-out
 * tables are ignored. The documented header, a separator row and the column
 * count are required, and a required section must exist exactly once.
 */
export function parseArchiveTable(
  archiveText: string,
  heading: string,
  headers: string[],
  options: { required: boolean },
): ArchiveTable {
  const issues: Array<{ line: number; reason: string }> = [];
  const sectionHeading = `## ${heading}`;
  const visible = scanMarkdownLines(archiveText).filter((line) => !line.fenced && !line.hidden);
  const sectionStarts = visible.filter((line) => line.text.trim() === sectionHeading).map((line) => line.line);

  if (sectionStarts.length === 0) {
    if (options.required) issues.push({ line: 1, reason: `Archive is missing the "${sectionHeading}" section` });
    return { sectionCount: 0, rows: [], issues };
  }
  if (sectionStarts.length > 1) {
    issues.push({
      line: sectionStarts[1],
      reason: `Archive has more than one "${sectionHeading}" section`,
    });
  }

  const start = sectionStarts[0];
  const end =
    visible.find(
      (line) => line.line > start && (line.text.trim().startsWith("## ") || line.text.trim() === "---"),
    )?.line ?? Number.POSITIVE_INFINITY;
  const body = visible.filter((line) => line.line > start && line.line < end);

  const tableStart = body.findIndex((line) => line.text.trim().startsWith("|"));
  if (tableStart === -1) {
    issues.push({ line: start, reason: `"${sectionHeading}" section has no table` });
    return { sectionCount: sectionStarts.length, rows: [], issues };
  }
  const headerLine = body[tableStart];
  const headerCells = splitTableRow(headerLine.text);
  if (
    headerCells.length !== headers.length ||
    headerCells.some((cell, index) => cell.toLowerCase() !== headers[index].toLowerCase())
  ) {
    issues.push({
      line: headerLine.line,
      reason: `"${sectionHeading}" header must be "| ${headers.join(" | ")} |"`,
    });
    return { sectionCount: sectionStarts.length, rows: [], issues };
  }
  const separator = body[tableStart + 1];
  const separatorCells = separator ? splitTableRow(separator.text) : [];
  if (
    !separator ||
    separatorCells.length !== headers.length ||
    !separatorCells.every((cell) => /^:?-{3,}:?$/.test(cell))
  ) {
    issues.push({
      line: separator ? separator.line : headerLine.line,
      reason: `"${sectionHeading}" table is missing its separator row`,
    });
    return { sectionCount: sectionStarts.length, rows: [], issues };
  }

  const rows: Array<{ cells: string[]; line: number }> = [];
  for (const line of body.slice(tableStart + 2)) {
    if (!line.text.trim().startsWith("|")) break;
    const cells = splitTableRow(line.text);
    if (cells.length !== headers.length) {
      issues.push({
        line: line.line,
        reason: `"${sectionHeading}" row has ${cells.length} columns; expected ${headers.length}`,
      });
      continue;
    }
    rows.push({ cells, line: line.line });
  }
  return { sectionCount: sectionStarts.length, rows, issues };
}

function checkEnforcedEvidence(
  iteration: number,
  dispositionLine: number,
  evidenceRows: EnforcementEvidenceRow[],
  rootDir: string,
  issues: LearningCheckIssue[],
): void {
  const label = `Iteration #${iteration}`;
  if (evidenceRows.length === 0) {
    issues.push({
      candidate: label,
      iteration,
      line: dispositionLine,
      status: "ENFORCED",
      file: LEARNING_ARCHIVE_PATH,
      reason: `ENFORCED ${label} is missing an Enforcement evidence row (Check, Rejection evidence, Review)`,
    });
    return;
  }
  if (evidenceRows.length > 1) {
    issues.push({
      candidate: label,
      iteration,
      line: evidenceRows[1].line,
      status: "ENFORCED",
      file: LEARNING_ARCHIVE_PATH,
      reason: `ENFORCED ${label} has duplicate Enforcement evidence rows`,
    });
  }
  const ev = evidenceRows[0];
  const checkMatch = ev.check.trim().match(CHECK_PATH_RE);
  if (!checkMatch) {
    issues.push({
      candidate: label,
      iteration,
      line: ev.line,
      status: "ENFORCED",
      file: LEARNING_ARCHIVE_PATH,
      reason: `ENFORCED ${label} Check field must start with a backticked repository-relative path`,
    });
  } else {
    const relPath = checkMatch[1];
    const checkProblem = (() => {
      if (path.isAbsolute(relPath)) return `must be repository-relative`;
      let rootReal: string;
      try {
        rootReal = fs.realpathSync(path.resolve(rootDir));
      } catch {
        return `cannot be checked: repository root is unavailable`;
      }
      const resolvedCheck = path.resolve(rootReal, relPath);
      if (!fs.existsSync(resolvedCheck)) return `does not exist: ${relPath}`;
      let checkReal: string;
      try {
        checkReal = fs.realpathSync(resolvedCheck);
      } catch {
        return `cannot be resolved: ${relPath}`;
      }
      if (checkReal !== rootReal && !checkReal.startsWith(`${rootReal}${path.sep}`)) {
        return `resolves outside the repository: ${relPath}`;
      }
      return fs.statSync(checkReal).isFile() ? null : `is not a file: ${relPath}`;
    })();
    if (checkProblem) {
      issues.push({
        candidate: label,
        iteration,
        line: ev.line,
        status: "ENFORCED",
        file: LEARNING_ARCHIVE_PATH,
        reason: `ENFORCED ${label} Check file ${checkProblem}`,
      });
    }
  }

  const evMatch = ev.rejectionEvidence.trim().match(EVIDENCE_PREFIX_RE);
  if (!evMatch || !hasConcreteReference(evMatch[2])) {
    issues.push({
      candidate: label,
      iteration,
      line: ev.line,
      status: "ENFORCED",
      file: LEARNING_ARCHIVE_PATH,
      reason: `ENFORCED ${label} Rejection evidence must start with failing-run:, fixture:, or recreated: followed by a concrete reference`,
    });
  }

  if (!hasConcreteReference(ev.review)) {
    issues.push({
      candidate: label,
      iteration,
      line: ev.line,
      status: "ENFORCED",
      file: LEARNING_ARCHIVE_PATH,
      reason: `ENFORCED ${label} Review must be a concrete reference`,
    });
  }
}

function checkArchiveConsistency(options: {
  activeText: string;
  archiveText: string;
  rootDir: string;
  issues: LearningCheckIssue[];
}): void {
  const { activeText, archiveText, rootDir, issues } = options;
  const active = extractLearningEntryBlocks(activeText);
  const archived = extractLearningEntryBlocks(archiveText);
  const activeBlocks = active.blocks;
  const archiveBlocks = archived.blocks;

  for (const [iteration, block] of archiveBlocks) {
    if (block.split(/\r?\n/).slice(1).some((line) => line.trim())) continue;
    issues.push({
      candidate: `Iteration #${iteration}`,
      iteration,
      line: 1,
      status: "",
      file: LEARNING_ARCHIVE_PATH,
      reason: `Archived Iteration #${iteration} in ${LEARNING_ARCHIVE_PATH} has no entry body`,
    });
  }

  for (const [file, duplicates] of [
    [LEARNING_LOG_PATH, active.duplicateIterations],
    [LEARNING_ARCHIVE_PATH, archived.duplicateIterations],
  ] as const) {
    for (const iteration of new Set(duplicates)) {
      issues.push({
        candidate: `Iteration #${iteration}`,
        iteration,
        line: 1,
        status: "",
        file,
        reason: `Iteration #${iteration} appears more than once in ${file}`,
      });
    }
  }

  const dispositionTable = parseArchiveTable(archiveText, "Disposition", ["Iteration", "State", "Destination"], {
    required: true,
  });
  const enforcedRow = dispositionTable.rows.some((row) => (row.cells[1] ?? "").trim() === "ENFORCED");
  const evidenceTable = parseArchiveTable(
    archiveText,
    "Enforcement evidence",
    ["Iteration", "Check", "Rejection evidence", "Review"],
    { required: enforcedRow },
  );
  for (const issue of [...dispositionTable.issues, ...evidenceTable.issues]) {
    issues.push({
      candidate: "(archive)",
      iteration: 0,
      line: issue.line,
      status: "",
      file: LEARNING_ARCHIVE_PATH,
      reason: issue.reason,
    });
  }

  const dispositionRows: DispositionRow[] = dispositionTable.rows.flatMap(({ cells, line }) => {
    const iteration = parseIterationCell(cells[0] ?? "");
    return iteration === null ? [] : [{ iteration, state: cells[1] ?? "", destination: cells[2] ?? "", line }];
  });
  const evidenceRows: EnforcementEvidenceRow[] = evidenceTable.rows.flatMap(({ cells, line }) => {
    const iteration = parseIterationCell(cells[0] ?? "");
    return iteration === null
      ? []
      : [{ iteration, check: cells[1] ?? "", rejectionEvidence: cells[2] ?? "", review: cells[3] ?? "", line }];
  });

  const dispositionByIter = new Map<number, DispositionRow[]>();
  for (const row of dispositionRows) {
    const list = dispositionByIter.get(row.iteration);
    if (list) list.push(row);
    else dispositionByIter.set(row.iteration, [row]);
  }

  const evidenceByIter = new Map<number, EnforcementEvidenceRow[]>();
  for (const row of evidenceRows) {
    const list = evidenceByIter.get(row.iteration);
    if (list) list.push(row);
    else evidenceByIter.set(row.iteration, [row]);
  }

  const allIterations = new Set<number>([
    ...activeBlocks.keys(),
    ...archiveBlocks.keys(),
    ...dispositionByIter.keys(),
  ]);

  for (const iteration of [...allIterations].sort((a, b) => a - b)) {
    const label = `Iteration #${iteration}`;
    const rows = dispositionByIter.get(iteration) ?? [];
    if (rows.length === 0) {
      issues.push({
        candidate: label,
        iteration,
        line: 1,
        status: "",
        file: LEARNING_ARCHIVE_PATH,
        reason: `${label} has no status row in ${LEARNING_ARCHIVE_PATH}`,
      });
      continue;
    }
    if (rows.length > 1) {
      issues.push({
        candidate: label,
        iteration,
        line: rows[1].line,
        status: rows[1].state,
        file: LEARNING_ARCHIVE_PATH,
        reason: `${label} has ${rows.length} status rows in ${LEARNING_ARCHIVE_PATH}`,
      });
      continue;
    }

    const row = rows[0];
    if (!VALID_LIFECYCLE_STATES.includes(row.state as LifecycleState)) {
      issues.push({
        candidate: label,
        iteration,
        line: row.line,
        status: row.state,
        file: LEARNING_ARCHIVE_PATH,
        reason: `${label} has unknown lifecycle state "${row.state}" (expected one of: ${VALID_LIFECYCLE_STATES.join(", ")})`,
      });
      continue;
    }

    if (row.state === "ACTIVE") {
      if (!activeBlocks.has(iteration)) {
        issues.push({
          candidate: label,
          iteration,
          line: row.line,
          status: row.state,
          file: LEARNING_LOG_PATH,
          reason: `ACTIVE ${label} is missing from ${LEARNING_LOG_PATH}`,
        });
      } else if (archiveBlocks.has(iteration) && activeBlocks.get(iteration) !== archiveBlocks.get(iteration)) {
        issues.push({
          candidate: label,
          iteration,
          line: row.line,
          status: row.state,
          file: LEARNING_ARCHIVE_PATH,
          reason: `ACTIVE ${label} copy in ${LEARNING_LOG_PATH} differs from ${LEARNING_ARCHIVE_PATH}`,
        });
      }
      continue;
    }

    if (CLOSED_LIFECYCLE_STATES.has(row.state)) {
      if (activeBlocks.has(iteration)) {
        issues.push({
          candidate: label,
          iteration,
          line: row.line,
          status: row.state,
          file: LEARNING_LOG_PATH,
          reason: `closed (${row.state}) ${label} is still in ${LEARNING_LOG_PATH}`,
        });
      }
      if (!archiveBlocks.has(iteration)) {
        issues.push({
          candidate: label,
          iteration,
          line: row.line,
          status: row.state,
          file: LEARNING_ARCHIVE_PATH,
          reason: `closed (${row.state}) ${label} is missing from ${LEARNING_ARCHIVE_PATH}`,
        });
      }
    }

    if (row.state === "ENFORCED") {
      checkEnforcedEvidence(iteration, row.line, evidenceByIter.get(iteration) ?? [], rootDir, issues);
    }
  }
}

/**
 * Checks structural integrity of candidate entries per occurrence.
 * Legacy entries (no Candidate line) are skipped and never fail.
 * Structural reference presence does not authenticate human approval.
 */
export function checkLearningLedger(
  entries: LearningLogEntry[],
  options: { today?: Date; activeText?: string; archiveText?: string | null; rootDir?: string } = {},
): LearningCheckResult {
  const ledger = buildLearningLedger(entries, options);
  const issues: LearningCheckIssue[] = [];
  for (const entry of entries) {
    if (entry.candidate === undefined) continue;
    const candidate = entry.candidate.trim();
    if (!candidate) {
      issues.push({
        candidate: "(empty)",
        iteration: entry.iteration,
        line: entry.line,
        status: entry.status ?? "",
        reason: "Candidate id is empty",
      });
    }
    const status = entry.status?.trim() ?? "";
    if (!isValidCandidateStatus(status)) {
      issues.push({
        candidate: candidate || "(empty)",
        iteration: entry.iteration,
        line: entry.line,
        status,
        reason: `unknown status "${status || "(missing)"}" (expected one of: ${VALID_CANDIDATE_STATUSES.join(", ")})`,
      });
      continue;
    }
    checkEntryProofReferences(entry, candidate, status, issues);
  }

  const archiveChecked = typeof options.archiveText === "string";
  if (archiveChecked && options.archiveText !== undefined && options.archiveText !== null) {
    checkArchiveConsistency({
      activeText: options.activeText ?? "",
      archiveText: options.archiveText,
      rootDir: options.rootDir ?? ROOT_DIR,
      issues,
    });
  }

  return { ok: issues.length === 0, issues, ledger, archiveChecked };
}

function truncate(value: string | null, max = 30): string {
  if (!value) return "-";
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

export function formatLedgerTable(ledger: LearningLedger): string {
  const { summary, rows } = ledger;
  const statusList = Object.entries(summary.byStatus)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}: ${v}`)
    .join(", ");
  const lines = [
    `Learning Ledger (${summary.candidateCount} unique candidates from ${summary.candidateEntries} candidate entries, ${summary.legacyEntries} legacy entries, ${summary.totalEntries} total entries)`,
    `Statuses: ${statusList || "none"} | Lacking mechanism: ${summary.lackingMechanism} | No evaluation: ${summary.noEvaluation}`,
    "Note: reference fields indicate structural presence only, not human approval authentication.",
  ];
  if (rows.length === 0) return lines.join("\n");
  const headers = ["Candidate", "Status", "Mechanism", "Verification", "Review", "Age(d)", "Occurrences"];
  const tableRows = rows.map((r) => [
    r.candidate || "(empty)",
    r.status || "(missing)",
    truncate(r.prevention, 18),
    truncate(r.verification, 28),
    truncate(r.review, 28),
    r.ageDays === null ? "-" : String(r.ageDays),
    r.occurrences.map((o) => `#${o.iteration}`).join(","),
  ]);
  const widths = headers.map((h, i) => Math.max(h.length, ...tableRows.map((row) => row[i].length)));
  const renderRow = (cells: string[]): string => cells.map((c, i) => c.padEnd(widths[i])).join("  ").trimEnd();
  lines.push("", renderRow(headers), renderRow(widths.map((w) => "-".repeat(w))));
  for (const row of tableRows) lines.push(renderRow(row));
  return lines.join("\n");
}

function formatCheckText(result: LearningCheckResult): string {
  const { ledger, issues, archiveChecked } = result;
  const scopeNote = archiveChecked
    ? "Archive checked; checks the record, not whether evidence is true or human approval is authentic."
    : "No archive was checked; only AGENTS_LEARNING.md was read. Structural integrity only; does not authenticate approval.";
  if (result.ok) {
    return `Learning check PASS: ${ledger.summary.candidateCount} candidate(s) across ${ledger.summary.candidateEntries} candidate entries (${ledger.summary.legacyEntries} legacy skipped). ${scopeNote}`;
  }
  const lines = [`Learning check FAIL: ${issues.length} issue(s):`, scopeNote];
  for (const issue of issues) {
    const file = issue.file ?? LEARNING_LOG_PATH;
    const where = issue.iteration > 0 ? `Iteration #${issue.iteration}` : "archive structure";
    lines.push(`  - ${issue.candidate} [${file}:${issue.line}, ${where}]: ${issue.reason}`);
  }
  return lines.join("\n");
}

function flagValue(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  if (index === -1) return undefined;
  if (index + 1 >= argv.length) throw new Error(`${name} requires a value`);
  return argv[index + 1];
}

function loadKnownSkills(rootDir: string): Set<string> {
  const skillsDir = path.join(rootDir, "skills");
  if (!fs.existsSync(skillsDir)) return new Set();
  return new Set(walkSkills(skillsDir).map((s) => `${s.category}/${s.name}`));
}

export function run(argv: string[] = process.argv.slice(2), today: Date = new Date()): { exitCode: number; output: string } {
  const rootDir = path.resolve(flagValue(argv, "--root") ?? ROOT_DIR);
  const wantJson = argv.includes("--json");
  const isCheck = argv.includes("--check");
  const rawLog = readLearningLog(rootDir);
  const entries = rawLog ? parseLearningLog(rawLog, loadKnownSkills(rootDir)) : [];

  if (isCheck) {
    const rawArchive = readLearningArchive(rootDir);
    const result = checkLearningLedger(entries, {
      today,
      activeText: rawLog ?? "",
      archiveText: rawArchive,
      rootDir,
    });
    const output = wantJson
      ? JSON.stringify(
          { ok: result.ok, archiveChecked: result.archiveChecked, issues: result.issues, summary: result.ledger.summary },
          null,
          2,
        )
      : formatCheckText(result);
    return { exitCode: result.ok ? 0 : 1, output };
  }

  const ledger = buildLearningLedger(entries, { today });
  return { exitCode: 0, output: wantJson ? JSON.stringify(ledger, null, 2) : formatLedgerTable(ledger) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  try {
    const { exitCode, output } = run();
    console.log(output);
    process.exitCode = exitCode;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
