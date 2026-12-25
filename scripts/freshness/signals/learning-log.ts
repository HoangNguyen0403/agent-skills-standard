// scripts/freshness/signals/learning-log.ts
import fs from "fs-extra";
import path from "path";
import { daysBetween } from "../audit";
import type { FreshnessIssue } from "../types";

/** One `## Agent Learning Log: Iteration #N` block. */
export interface LearningLogEntry {
  iteration: number;
  /** YYYY-MM-DD from the `**Date**:` line, or "" when missing. */
  date: string;
  task: string;
  signal: string;
  /** `category/skill` ids this entry concerns (explicit line ∪ known mentions). */
  skills: string[];
  /** 1-based line of the heading. */
  line: number;
  candidate?: string;
  status?: string;
  improvement?: string;
  prevention?: string;
  verification?: string;
  evaluation?: string;
  review?: string;
}

/** Repo-relative path of the log. */
export const LEARNING_LOG_PATH = "AGENTS_LEARNING.md";

/** Repo-relative path of the archive. */
export const LEARNING_ARCHIVE_PATH = "docs/learning/AGENTS_LEARNING_ARCHIVE.md";

const HEADING_RE = /^ {0,3}## Agent Learning Log: Iteration #(\d+)\s*(?:#+\s*)?$/;
const DATE_RE =
  /^\*\*Date\*\*:\s*(\d{4}-\d{2}-\d{2})(?:\s*\|\s*\*\*Task\*\*:\s*(.*?))?(?:\s*\|\s*\*\*Signal\*\*.*)?$/;
const SIGNAL_RE = /^\*\*Signal\*\*:\s*(.+?)\s*$/;
const SKILLS_RE = /^\*\*Skills\*\*:\s*(.+?)\s*$/;
const SKILL_ID_RE = /[a-z0-9-]+\/[a-z0-9-]+/g;
/** An explicit `**Skills**:` id must look exactly like `category/skill`. */
const SKILL_ID_EXACT = /^[a-z0-9-]+\/[a-z0-9-]+$/;
const SUBHEADING_RE = /^###\s+/;
const METADATA_LINE_RE = /^\*\*[A-Za-z]+\*\*:/;
const METADATA_FIELD_RE = /^\*\*([A-Za-z]+)\*\*:\s*(.*)$/;
interface FenceState {
  char: "`" | "~";
  len: number;
}

function nextFenceState(line: string, fence: FenceState | null): { fence: FenceState | null; fenced: boolean } {
  if (!fence) {
    const open = line.match(/^[ ]{0,3}(`{3,}|~{3,})(.*)$/);
    if (!open) return { fence: null, fenced: false };
    const marker = open[1];
    if (marker[0] === "`" && open[2].includes("`")) return { fence: null, fenced: false };
    return { fence: { char: marker[0] as "`" | "~", len: marker.length }, fenced: true };
  }
  const close = line.trimEnd().match(/^[ ]{0,3}(`{3,}|~{3,})$/);
  if (close && close[1][0] === fence.char && close[1].length >= fence.len) {
    return { fence: null, fenced: true };
  }
  return { fence, fenced: true };
}

function parseCandidateMetadata(line: string, entry: LearningLogEntry): void {
  if (!METADATA_LINE_RE.test(line)) return;
  for (const segment of line.split(/\s*\|\s*(?=\*\*[A-Za-z]+\*\*:)/)) {
    const match = segment.match(METADATA_FIELD_RE);
    if (!match) continue;
    const [, key, rawValue] = match;
    const value = rawValue.trim();
    if (key === "Candidate") entry.candidate = value;
    else if (key === "Status") entry.status = value;
    else if (key === "Improvement") entry.improvement = value;
    else if (key === "Prevention") entry.prevention = value;
    else if (key === "Verification") entry.verification = value;
    else if (key === "Evaluation") entry.evaluation = value;
    else if (key === "Review") entry.review = value;
  }
}
/**
 * Strips a trailing HTML comment (e.g. the template's inline hint) before
 * parsing a line. Matching paired comment delimiters with a regex is a
 * known-bypassable pattern — adjacent or malformed markers can reassemble
 * a new, unterminated `<!--` that survives even a fixed-point removal
 * loop, and a closer written as the legacy `--!>` form slips past a regex
 * that only recognizes `-->`. Comments in the log template are always a
 * trailing annotation, so nothing after one is ever needed: truncating at
 * the first literal `<!--` sidesteps comment-syntax parsing entirely, and
 * the result can never contain `<!--` by construction — it is either the
 * unchanged text (no `<!--` present) or a strict prefix ending before it.
 */
function stripHtmlComments(text: string): string {
  const index = text.indexOf("<!--");
  return index === -1 ? text : text.slice(0, index);
}

/** Reads AGENTS_LEARNING.md; null when the repo has none. */
export function readLearningLog(repoRoot: string): string | null {
  const file = path.join(repoRoot, LEARNING_LOG_PATH);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
}

/** Reads docs/learning/AGENTS_LEARNING_ARCHIVE.md; null when the repo has none. */
export function readLearningArchive(repoRoot: string): string | null {
  const file = path.join(repoRoot, LEARNING_ARCHIVE_PATH);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
}

export interface MarkdownLine {
  /** 1-based line number. */
  line: number;
  /** Comment-stripped text; empty for lines fully inside an HTML comment. */
  text: string;
  /** True for fenced-block lines (markers included), which keep comments literally. */
  fenced: boolean;
  /** True when nothing outside an HTML comment remains on the line. */
  hidden: boolean;
}

function stripCommentSegments(line: string, inComment: boolean): { text: string; inComment: boolean } {
  let out = "";
  let index = 0;
  let open = inComment;
  let codeTicks = 0;
  while (index < line.length) {
    if (open) {
      const end = line.indexOf("-->", index);
      if (end === -1) return { text: out, inComment: true };
      index = end + 3;
      open = false;
      continue;
    }
    if (line[index] === "\`") {
      let end = index + 1;
      while (line[end] === "\`") end += 1;
      const count = end - index;
      if (codeTicks === 0) codeTicks = count;
      else if (codeTicks === count) codeTicks = 0;
      out += line.slice(index, end);
      index = end;
      continue;
    }
    if (codeTicks === 0 && line.startsWith("<!--", index)) {
      open = true;
      index += 4;
      continue;
    }
    out += line[index];
    index += 1;
  }
  return { text: out, inComment: open };
}

/**
 * One pass over Markdown: fences and HTML comments are tracked across lines.
 * Fenced lines keep their literal text; commented-out text never reaches `text`.
 */
export function scanMarkdownLines(text: string): MarkdownLine[] {
  const result: MarkdownLine[] = [];
  let fence: FenceState | null = null;
  let commentOpen = false;
  text.split(/\r?\n/).forEach((raw, index) => {
    if (fence) {
      fence = nextFenceState(raw, fence).fence;
      result.push({ line: index + 1, text: raw, fenced: true, hidden: false });
      return;
    }
    const stripped = stripCommentSegments(raw, commentOpen);
    commentOpen = stripped.inComment;
    const fenceStep = nextFenceState(stripped.text, null);
    if (fenceStep.fenced) {
      fence = fenceStep.fence;
      result.push({ line: index + 1, text: stripped.text, fenced: true, hidden: false });
      return;
    }
    const visible = stripped.text.trim() !== "";
    result.push({ line: index + 1, text: stripped.text, fenced: false, hidden: !visible && stripped.inComment });
  });
  return result;
}

export interface LearningEntryBlocks {
  /** Normalized block per iteration; a duplicate iteration keeps the last block. */
  blocks: Map<number, string>;
  /** Iterations whose heading appears more than once in this file. */
  duplicateIterations: number[];
}

/**
 * Extracts each `## Agent Learning Log: Iteration #N` block using one
 * Markdown-aware pass: a heading with a trailing HTML comment counts, while a
 * heading inside a fence or a multiline HTML comment does not. A block ends at
 * the next `##` section, so later prose never becomes part of a copy.
 * Normalization drops only blank lines and `---` separators outside fences.
 */
export function extractLearningEntryBlocks(text: string): LearningEntryBlocks {
  const blocks = new Map<number, string[]>();
  const duplicateIterations: number[] = [];
  let current: number | null = null;
  for (const line of scanMarkdownLines(text)) {
    if (line.hidden) continue;
    if (!line.fenced) {
      const heading = line.text.match(HEADING_RE);
      if (heading) {
        const iteration = Number(heading[1]);
        if (blocks.has(iteration)) duplicateIterations.push(iteration);
        current = iteration;
        blocks.set(iteration, [line.text.trimEnd()]);
        continue;
      }
      if (line.text.trim().startsWith("## ")) {
        current = null;
        continue;
      }
    }
    if (current === null) continue;
    if (line.fenced) {
      blocks.get(current)?.push(line.text);
      continue;
    }
    const trimmed = line.text.trim();
    if (!trimmed || trimmed === "---") continue;
    blocks.get(current)?.push(line.text.trimEnd());
  }
  const normalized = new Map<number, string>();
  for (const [iteration, lines] of blocks) normalized.set(iteration, lines.join("\n"));
  return { blocks: normalized, duplicateIterations };
}

/**
 * Splits the log into iterations. Skills are collected from an explicit
 * `**Skills**:` line and from any `category/skill` token in the body
 * that names a skill in `knownSkills` (so older entries count too).
 * Explicit ids are kept only when they name a known skill; unknown or
 * malformed ids are reported via `onUnknown` and otherwise ignored.
 */
export function parseLearningLog(
  text: string,
  knownSkills: ReadonlySet<string>,
  onUnknown: (id: string, line: number) => void = () => {},
): LearningLogEntry[] {
  const lines = text.split(/\r?\n/);
  const entries: LearningLogEntry[] = [];
  let current: LearningLogEntry | null = null;
  let inBody = false;
  let fence: FenceState | null = null;
  const add = (entry: LearningLogEntry, id: string) => {
    if (!entry.skills.includes(id)) entry.skills.push(id);
  };
  lines.forEach((raw, index) => {
    const line = stripHtmlComments(raw).trimEnd();
    const fenceStep = nextFenceState(line, fence);
    fence = fenceStep.fence;
    if (!fenceStep.fenced) {
      const heading = line.match(HEADING_RE);
      if (heading) {
        current = { iteration: Number(heading[1]), date: "", task: "", signal: "", skills: [], line: index + 1 };
        inBody = false;
        entries.push(current);
        return;
      }
      if (!current) return;
      if (SUBHEADING_RE.test(line)) {
        inBody = true;
      }
      if (!inBody) parseCandidateMetadata(line, current);
      const date = line.match(DATE_RE);
      if (date) {
        current.date = date[1];
        current.task = (date[2] ?? "").trim();
        return;
      }
      const signal = line.match(SIGNAL_RE);
      if (signal) {
        current.signal = signal[1];
        return;
      }
      const explicit = line.match(SKILLS_RE);
      if (explicit) {
        for (const id of explicit[1].split(",").map((s) => s.trim()).filter(Boolean)) {
          if (!SKILL_ID_EXACT.test(id) || !knownSkills.has(id)) {
            onUnknown(id, index + 1);
            continue;
          }
          add(current, id);
        }
        return;
      }
    }
    if (!current) return;
    for (const id of line.match(SKILL_ID_RE) ?? []) {
      if (knownSkills.has(id)) add(current, id);
    }
  });
  return entries;
}

interface LearningLogOptions {
  today: Date;
  /** Entries older than this many days are ignored. */
  windowDays: number;
}

/** One low issue per skill named by at least one entry inside the window. */
export function learningLogIssues(entries: LearningLogEntry[], options: LearningLogOptions): FreshnessIssue[] {
  const bySkill = new Map<string, { iterations: number[]; line: number }>();
  for (const entry of entries) {
    if (!entry.date || daysBetween(entry.date, options.today) > options.windowDays) continue;
    for (const id of entry.skills) {
      const hit = bySkill.get(id);
      if (hit) hit.iterations.push(entry.iteration);
      else bySkill.set(id, { iterations: [entry.iteration], line: entry.line });
    }
  }
  const issues: FreshnessIssue[] = [];
  for (const [id, { iterations, line }] of bySkill) {
    const slash = id.indexOf("/");
    issues.push({
      type: "learning-log-gap",
      severity: "low",
      category: id.slice(0, slash),
      skillName: id.slice(slash + 1),
      message: `${iterations.length} learning-log entr${iterations.length === 1 ? "y" : "ies"} in the last ${options.windowDays} days name this skill (${iterations.map((n) => `#${n}`).join(", ")})`,
      file: LEARNING_LOG_PATH,
      line,
    });
  }
  return issues;
}
