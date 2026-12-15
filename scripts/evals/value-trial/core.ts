// Pure helpers for the routing value trial. No filesystem or model calls here.
import { createHash } from "node:crypto";
import path from "node:path";
import type { UsageSample } from "../types";

export const COHORTS = ["C0-none", "C1-repo-wide", "C2-package-aware"] as const;
export type Cohort = (typeof COHORTS)[number];

export const TRIAL_MODEL = "gpt-6-luna";
export const TRIAL_REASONING = "high";
export const TRIAL_TIER = "fast" as const;
export type Tier = "fast" | "standard";

export const PRICE_PER_MILLION: Record<
  Tier,
  { input: number; cached: number; output: number }
> = {
  fast: { input: 0.2, cached: 0.02, output: 1.0 },
  standard: { input: 0.1, cached: 0.01, output: 0.5 },
};

export interface RecordUsage {
  input: number;
  cached: number;
  output: number;
}

export interface AgsUsage {
  mcpCalls: number;
  mcpFailures: number;
  mcpFailureMessages: string[];
  skillFilesRead: number;
  indexReads: number;
  skillsOffered: string[];
  skillsLoaded: string[];
  expectedOffered: string[];
  irrelevantOffered: string[];
  expectedLoaded: string[];
  irrelevantLoaded: string[];
}

type LegacyAgsUsage = Partial<AgsUsage> & {
  skills?: string[];
  expectedHits?: string[];
  irrelevantHits?: string[];
};

export function normalizeAgsUsage(raw: LegacyAgsUsage): AgsUsage {
  const loaded = raw.skillsLoaded ?? raw.skills ?? [];
  const offered = raw.skillsOffered ?? loaded;
  return {
    mcpCalls: raw.mcpCalls ?? 0,
    mcpFailures: raw.mcpFailures ?? 0,
    mcpFailureMessages: raw.mcpFailureMessages ?? [],
    skillFilesRead: raw.skillFilesRead ?? 0,
    indexReads: raw.indexReads ?? 0,
    skillsOffered: offered,
    skillsLoaded: loaded,
    expectedOffered: raw.expectedOffered ?? raw.expectedHits ?? [],
    irrelevantOffered: raw.irrelevantOffered ?? raw.irrelevantHits ?? [],
    expectedLoaded: raw.expectedLoaded ?? raw.expectedHits ?? [],
    irrelevantLoaded: raw.irrelevantLoaded ?? raw.irrelevantHits ?? [],
  };
}

export interface RunRecord {
  runId: string;
  taskId: string;
  cohort: Cohort;
  rep: number;
  model: string;
  tier: Tier;
  passAt1: boolean;
  attempts: number;
  finalPass: boolean;
  visibleRegression: boolean;
  passAt1Failure?: string | null;
  finalFailure?: string | null;
  attemptUsages?: Array<RecordUsage | null>;
  wallMs: number;
  usage: RecordUsage | null;
  estimatedUsd: number | null;
  ags: AgsUsage;
  startedAt: string;
  finishedAt: string;
  error?: string;
}

export interface TaskDefinition {
  id: string;
  fixture: string;
  title: string;
  prompt: string;
  testCommand: string;
  visibleTestCommand: string;
  timeoutSec: number;
  expectedSkills: string[];
  irrelevantSkillPatterns: string[];
}

/** Wilson score interval for a binomial proportion. Returns 0..1 bounds. */
export function wilsonInterval(
  successes: number,
  total: number,
  z = 1.96,
): [number, number] {
  if (total <= 0) return [0, 1];
  const p = Math.min(1, Math.max(0, successes / total));
  const z2 = z * z;
  const denominator = 1 + z2 / total;
  const center = p + z2 / (2 * total);
  const spread = z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total);
  const low = (center - spread) / denominator;
  const high = (center + spread) / denominator;
  return [Math.max(0, low), Math.min(1, high)];
}

export function formatPercent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export function formatInterval(successes: number, total: number): string {
  if (total <= 0) return "n/a";
  const [low, high] = wilsonInterval(successes, total);
  return `${formatPercent(successes / total)} [${formatPercent(low)}, ${formatPercent(high)}]`;
}

/** USD list-price estimate. Cached input is a subset of prompt tokens. */
export function estimateCostUsd(
  usage: UsageSample | null,
  tier: Tier,
): number | null {
  if (!usage) return null;
  const price = PRICE_PER_MILLION[tier];
  const cached = Math.min(usage.cachedPromptTokens ?? 0, usage.promptTokens);
  const uncached = Math.max(0, usage.promptTokens - cached);
  return (
    (uncached * price.input +
      cached * price.cached +
      usage.completionTokens * price.output) /
    1_000_000
  );
}

export interface CapDecision {
  allowed: boolean;
  projectedUsd: number;
  reason: string;
}

/** Protocol: stop when spent + block size × mean run cost would exceed the cap. */
export function capDecision(
  spentUsd: number,
  meanUsd: number,
  capUsd: number,
  blockSize: number = COHORTS.length,
): CapDecision {
  const projectedUsd = spentUsd + blockSize * Math.max(0, meanUsd);
  return {
    allowed: projectedUsd <= capUsd,
    projectedUsd,
    reason:
      projectedUsd > capUsd
        ? `projected $${projectedUsd.toFixed(4)} exceeds cap $${capUsd.toFixed(2)}`
        : `projected $${projectedUsd.toFixed(4)} within cap`,
  };
}

export function meanCostUsd(records: RunRecord[]): number {
  const known = records
    .map((record) => record.estimatedUsd)
    .filter((value): value is number => value !== null);
  if (known.length === 0) return 0;
  return known.reduce((sum, value) => sum + value, 0) / known.length;
}

export function spentUsd(records: RunRecord[]): number {
  return records.reduce((sum, record) => sum + (record.estimatedUsd ?? 0), 0);
}

export function parseUsageRecord(
  sample: UsageSample | null,
): RecordUsage | null {
  if (!sample) return null;
  return {
    input: sample.promptTokens,
    cached: sample.cachedPromptTokens ?? 0,
    output: sample.completionTokens,
  };
}

function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let index = out.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [out[index], out[swap]] = [out[swap], out[index]];
  }
  return out;
}

export interface Block {
  taskId: string;
  rep: number;
  cohorts: Cohort[];
}

/** One block = one task × one repetition × all cohorts, randomized. */
export function buildBlocks(
  taskIds: readonly string[],
  reps: number,
  seed: string,
): Block[] {
  const random = mulberry32(fnv1a(seed));
  const blocks: Block[] = [];
  for (const taskId of taskIds) {
    for (let rep = 1; rep <= reps; rep += 1) {
      blocks.push({
        taskId,
        rep,
        cohorts: shuffle(COHORTS, random),
      });
    }
  }
  return shuffle(blocks, random);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function visitObjects(
  value: unknown,
  visit: (object: Record<string, unknown>) => void,
): void {
  const object = asRecord(value);
  if (object) {
    visit(object);
    for (const child of Object.values(object)) visitObjects(child, visit);
    return;
  }
  if (Array.isArray(value)) {
    for (const child of value) visitObjects(child, visit);
  }
}

function stringsIn(value: unknown, out: string[]): void {
  if (typeof value === "string") {
    out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const child of value) stringsIn(child, out);
    return;
  }
  const object = asRecord(value);
  if (object) {
    for (const child of Object.values(object)) stringsIn(child, out);
  }
}

const SKILL_PATH_RE =
  /(?:^|[/\\])(?:skills|\.codex[/\\]skills|\.claude[/\\]skills|\.cursor[/\\]skills|\.agents[/\\]skills|\.opencode[/\\]skills|\.gemini[/\\]skills|\.kiro[/\\]skills|\.github[/\\]skills)[/\\]([a-z0-9._-]+(?:[/\\][a-z0-9._-]+)*)[/\\]SKILL\.md/gi;
const INDEX_PATH_RE =
  /(?:^|[/\\])(?:skills|\.codex[/\\]skills|\.claude[/\\]skills|\.cursor[/\\]skills|\.agents[/\\]skills|\.opencode[/\\]skills|\.gemini[/\\]skills|\.kiro[/\\]skills|\.github[/\\]skills)[/\\]([a-z0-9._-]+(?:\.md)?)(?:[/\\])?_INDEX\.md/gi;
const SKILL_COMMENT_RE = /<!--\s*skill:\s*([a-z0-9-]+\/[a-z0-9-]+)/gi;

const READER_COMMANDS = new Set([
  "cat",
  "sed",
  "head",
  "tail",
  "less",
  "nl",
  "bat",
  "awk",
  "rg",
  "grep",
  "get-content",
]);

function commandSegments(command: string): string[] {
  return command.split(/\||&&|;|\n/);
}

function shellWords(segment: string): string[] {
  const words: string[] = [];
  const re = /'([^']*)'|"([^"]*)"|([^\s]+)/g;
  for (const match of segment.matchAll(re)) {
    words.push(match[1] ?? match[2] ?? match[3]);
  }
  return words;
}

/** Paths named as reader arguments in a command string, never its output. */
export function extractSkillReadPaths(command: string): {
  skills: string[];
  indexes: string[];
} {
  const skills = new Set<string>();
  const indexes = new Set<string>();
  for (const segment of commandSegments(command)) {
    const words = shellWords(segment);
    const reader = words.findIndex((word) =>
      READER_COMMANDS.has(path.basename(word).toLowerCase()),
    );
    if (reader < 0) {
      for (const word of words) {
        if (
          /\s/.test(word) &&
          /\b(?:cat|sed|head|tail|less|nl|bat|awk|rg|grep|get-content)\b/i.test(
            word,
          )
        ) {
          const nested = extractSkillReadPaths(word);
          for (const skill of nested.skills) skills.add(skill);
          for (const index of nested.indexes) indexes.add(index);
        }
      }
      continue;
    }
    for (const word of words.slice(reader + 1)) {
      if (/\s/.test(word)) {
        const nested = extractSkillReadPaths(word);
        for (const skill of nested.skills) skills.add(skill);
        for (const index of nested.indexes) indexes.add(index);
        continue;
      }
      if (!(word.includes("SKILL.md") || word.includes("_INDEX.md"))) continue;
      const normalized = word.replace(/\\/g, "/");
      for (const match of normalized.matchAll(SKILL_PATH_RE)) {
        skills.add(match[1].replace(/^\/+/, ""));
      }
      for (const match of normalized.matchAll(INDEX_PATH_RE)) {
        indexes.add(match[0]);
      }
    }
  }
  return { skills: [...skills], indexes: [...indexes] };
}

const SKILL_TOOL_NAMES = new Set([
  "load_skills_for_files",
  "load_skills_for_keywords",
  "get_skill",
]);

function isAgsMcpItem(item: Record<string, unknown>): boolean {
  const server = typeof item.server === "string" ? item.server : "";
  const tool =
    typeof item.tool === "string"
      ? item.tool
      : typeof item.name === "string"
        ? item.name
        : "";
  return /agent-skills-standard/.test(server) || SKILL_TOOL_NAMES.has(tool);
}

function mcpFailureMessage(item: Record<string, unknown>): string {
  const error = asRecord(item.error);
  const message =
    typeof error?.message === "string"
      ? error.message
      : typeof item.error === "string"
        ? item.error
        : "MCP tool call failed without an error message";
  return message.length > 300 ? `${message.slice(0, 300)}...` : message;
}

/** Extract AGS MCP tool calls and skill-file reads from codex exec JSONL. */
export function extractAgsUsage(
  jsonl: string,
  expectedSkills: readonly string[] = [],
  irrelevantPatterns: readonly string[] = [],
): AgsUsage {
  const completedIds = new Set<string>();
  const failedIds = new Set<string>();
  const failureMessages: string[] = [];
  const offered = new Set<string>();
  const loaded = new Set<string>();
  const skillPaths = new Set<string>();
  const indexPaths = new Set<string>();

  for (const line of jsonl.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      continue;
    }
    const event = asRecord(parsed);
    if (!event) continue;
    const item = asRecord(event.item);
    if (item) {
      const itemType =
        typeof item.type === "string" ? item.type.toLowerCase() : "";
      if (
        event.type === "item.completed" &&
        itemType === "mcp_tool_call" &&
        isAgsMcpItem(item)
      ) {
        const id =
          (typeof item.id === "string" && item.id) ||
          (typeof event.id === "string" && event.id) ||
          `${completedIds.size + failedIds.size}`;
        if (item.status === "completed") {
          completedIds.add(id);
          const tool =
            typeof item.tool === "string"
              ? item.tool
              : typeof item.name === "string"
                ? item.name
                : "";
          if (SKILL_TOOL_NAMES.has(tool)) {
            const resultStrings: string[] = [];
            stringsIn(item.result, resultStrings);
            for (const text of resultStrings) {
              for (const match of text.matchAll(SKILL_COMMENT_RE)) {
                offered.add(match[1]);
              }
            }
          }
        } else {
          failedIds.add(id);
          if (failureMessages.length < 3) {
            failureMessages.push(mcpFailureMessage(item));
          }
        }
      }
      if (
        itemType === "command_execution" &&
        typeof item.command === "string"
      ) {
        const pathsRead = extractSkillReadPaths(item.command);
        for (const skill of pathsRead.skills) {
          loaded.add(skill);
          skillPaths.add(skill);
        }
        for (const indexPath of pathsRead.indexes) {
          indexPaths.add(indexPath);
        }
      }
    }
  }

  const irrelevant = (skills: Iterable<string>) =>
    [...skills]
      .filter((skill) =>
        irrelevantPatterns.some((pattern) => new RegExp(pattern).test(skill)),
      )
      .sort();
  const expected = (skills: Set<string>) =>
    expectedSkills.filter((skill) => skills.has(skill));
  return {
    mcpCalls: completedIds.size,
    mcpFailures: failedIds.size,
    mcpFailureMessages: failureMessages,
    skillFilesRead: skillPaths.size,
    indexReads: indexPaths.size,
    skillsOffered: [...offered].sort(),
    skillsLoaded: [...loaded].sort(),
    expectedOffered: expected(offered),
    irrelevantOffered: irrelevant(offered),
    expectedLoaded: expected(loaded),
    irrelevantLoaded: irrelevant(loaded),
  };
}

export function extractSessionId(jsonl: string): string | null {
  for (const line of jsonl.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      continue;
    }
    const object = asRecord(parsed);
    if (!object) continue;
    if (object.type === "thread.started") {
      if (typeof object.thread_id === "string") return object.thread_id;
      if (typeof object.session_id === "string") return object.session_id;
    }
    if (object.type === "session_configured") {
      if (typeof object.session_id === "string") return object.session_id;
      if (typeof object.thread_id === "string") return object.thread_id;
    }
  }
  return null;
}

export interface CohortStats {
  cohort: Cohort;
  runs: number;
  passAt1: number;
  finalPass: number;
  meanAttempts: number;
  regressions: number;
  offeredIrrelevantRate: number;
  loadedIrrelevantRate: number;
  mcpOfferedSkills: number;
  directSkillReads: number;
  indexReads: number;
  expectedRecallOffered: number;
  expectedRecallLoaded: number;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  estimatedUsd: number;
  unknownUsageRuns: number;
  verifiedTasks: number;
  usdPerVerifiedTask: number | null;
}

function expectedRecall(
  records: RunRecord[],
  expected: number,
  field: "expectedOffered" | "expectedLoaded",
): number {
  if (expected === 0) return 1;
  const hits = records.reduce(
    (sum, record) => sum + record.ags[field].length,
    0,
  );
  return Math.min(1, hits / expected);
}

export function cohortStats(
  records: RunRecord[],
  cohort: Cohort,
  expectedPerRun: number,
): CohortStats {
  const runs = records.filter((record) => record.cohort === cohort);
  const passAt1 = runs.filter((record) => record.passAt1).length;
  const finalPass = runs.filter((record) => record.finalPass).length;
  const attempts = runs.reduce((sum, record) => sum + record.attempts, 0);
  const delivered = runs.filter(
    (record) =>
      record.ags.mcpCalls > 0 ||
      record.ags.skillFilesRead > 0 ||
      record.ags.skillsOffered.length > 0 ||
      record.ags.skillsLoaded.length > 0,
  );
  const offeredIrrelevant = delivered.filter(
    (record) => record.ags.irrelevantOffered.length > 0,
  ).length;
  const loadedIrrelevant = delivered.filter(
    (record) => record.ags.irrelevantLoaded.length > 0,
  ).length;
  const usageRuns = runs.filter((record) => record.usage !== null);
  const totals = usageRuns.reduce(
    (sum, record) => {
      const usage = record.usage;
      if (!usage) return sum;
      sum.input += usage.input;
      sum.cached += usage.cached;
      sum.output += usage.output;
      return sum;
    },
    { input: 0, cached: 0, output: 0 },
  );
  const estimatedUsd = runs.reduce(
    (sum, record) => sum + (record.estimatedUsd ?? 0),
    0,
  );
  const mcpOfferedSkills = runs.reduce(
    (sum, record) => sum + record.ags.skillsOffered.length,
    0,
  );
  const directSkillReads = runs.reduce(
    (sum, record) => sum + record.ags.skillFilesRead,
    0,
  );
  const indexReads = runs.reduce(
    (sum, record) => sum + record.ags.indexReads,
    0,
  );
  const verifiedTasks = runs.filter((record) => record.finalPass).length;
  return {
    cohort,
    runs: runs.length,
    passAt1,
    finalPass,
    meanAttempts: runs.length === 0 ? 0 : attempts / runs.length,
    regressions: runs.filter((record) => record.visibleRegression).length,
    offeredIrrelevantRate:
      delivered.length === 0 ? 0 : offeredIrrelevant / delivered.length,
    loadedIrrelevantRate:
      delivered.length === 0 ? 0 : loadedIrrelevant / delivered.length,
    mcpOfferedSkills,
    directSkillReads,
    indexReads,
    expectedRecallOffered:
      runs.length === 0
        ? 0
        : expectedRecall(runs, expectedPerRun * runs.length, "expectedOffered"),
    expectedRecallLoaded:
      runs.length === 0
        ? 0
        : expectedRecall(runs, expectedPerRun * runs.length, "expectedLoaded"),
    inputTokens: totals.input,
    cachedTokens: totals.cached,
    outputTokens: totals.output,
    estimatedUsd,
    unknownUsageRuns: runs.length - usageRuns.length,
    verifiedTasks,
    usdPerVerifiedTask:
      verifiedTasks === 0 ? null : estimatedUsd / verifiedTasks,
  };
}

export interface TaskCohortStats extends CohortStats {
  taskId: string;
}

export function taskStats(
  records: RunRecord[],
  taskId: string,
  expectedPerRun: number,
): TaskCohortStats[] {
  const taskRecords = records.filter((record) => record.taskId === taskId);
  return COHORTS.map((cohort) => ({
    taskId,
    ...cohortStats(taskRecords, cohort, expectedPerRun),
  }));
}

export function normalizeRunRecord(
  record: RunRecord & { ags: LegacyAgsUsage | AgsUsage },
): RunRecord {
  return { ...record, ags: normalizeAgsUsage(record.ags) };
}

export function hasTurnCompleted(jsonl: string): boolean {
  return jsonl.split(/\r?\n/).some((line) => {
    if (line.trim().length === 0) return false;
    try {
      const event = JSON.parse(line) as { type?: unknown };
      return event.type === "turn.completed";
    } catch {
      return false;
    }
  });
}

export interface TestLogOutcome {
  exitCode: number | null;
  timedOut: boolean;
  text: string;
}

export function parseTestLog(log: string): TestLogOutcome {
  const match = log.match(/^exit: (\d+|signal)( \(timeout\))?$/m);
  return {
    exitCode: match && match[1] !== "signal" ? Number(match[1]) : null,
    timedOut: Boolean(match?.[2]),
    text: log,
  };
}

const ANSI_RE = /\u001b\[[0-9;]*m/g;
const VISIBLE_FAILURE_RE = /^(?:FAIL|\u00d7|\u2717|not ok)\b/;

export function parseVisibleFailures(output: string): string[] {
  const failures = output
    .replace(ANSI_RE, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => VISIBLE_FAILURE_RE.test(line));
  if (failures.length === 0 && output.trim().length > 0) {
    const lowered = output.toLowerCase();
    if (/fail|error|no test suite found/.test(lowered)) {
      failures.push("visible suite failed (unparsed output)");
    }
  }
  return [...new Set(failures)];
}

export function newVisibleFailures(
  current: string[],
  baseline: string[],
): string[] {
  return current.filter((failure) => !baseline.includes(failure));
}

export function mcpAbortReason(
  record: Pick<RunRecord, "taskId" | "cohort" | "ags">,
): string | null {
  if (record.cohort === "C0-none" || record.ags.mcpFailures === 0) {
    return null;
  }
  return `MCP failure in ${record.taskId}/${record.cohort}: ${record.ags.mcpFailureMessages[0] ?? "unknown MCP failure"}`;
}

export function classifyFailure(
  records: RunRecord[],
  cohort: Cohort,
  expectedSkills: readonly string[],
  stage: "passAt1" | "final" = "final",
): string {
  const failing = records.filter(
    (record) =>
      record.cohort === cohort &&
      !(stage === "passAt1" ? record.passAt1 : record.finalPass),
  );
  if (failing.length === 0) return "pass";
  const field = stage === "passAt1" ? "passAt1Failure" : "finalFailure";
  const explicit = failing
    .map((record) => record[field])
    .filter(
      (value): value is string => typeof value === "string" && value.length > 0,
    );
  if (explicit.length > 0) {
    const counts = new Map<string, number>();
    for (const value of explicit)
      counts.set(value, (counts.get(value) ?? 0) + 1);
    return [...counts.entries()]
      .map(([value, count]) => `${value} (${count})`)
      .join("; ");
  }
  if (
    expectedSkills.length > 0 &&
    failing.every(
      (record) =>
        record.ags.expectedOffered.length === 0 &&
        record.ags.expectedLoaded.length === 0,
    )
  ) {
    return "wrong skill selection";
  }
  if (
    failing.some(
      (record) =>
        record.ags.irrelevantOffered.length > 0 ||
        record.ags.irrelevantLoaded.length > 0,
    )
  ) {
    return "wrong skill selection / irrelevant guidance";
  }
  if (failing.every((record) => record.attempts >= 3)) return "model error";
  return "unclear guidance or task defect";
}

export interface PairedTaskSummary {
  taskId: string;
  c1Only: number;
  c2Only: number;
  both: number;
  neither: number;
  sign: "C1 > C2" | "C2 > C1" | "tie";
}

export function pairedTaskSummary(
  records: RunRecord[],
  taskIds: readonly string[],
): PairedTaskSummary[] {
  return taskIds.map((taskId) => {
    const byRep = new Map<number, { c1?: boolean; c2?: boolean }>();
    for (const record of records.filter((r) => r.taskId === taskId)) {
      if (
        record.cohort !== "C1-repo-wide" &&
        record.cohort !== "C2-package-aware"
      )
        continue;
      const entry = byRep.get(record.rep) ?? {};
      if (record.cohort === "C1-repo-wide") entry.c1 = record.passAt1;
      else entry.c2 = record.passAt1;
      byRep.set(record.rep, entry);
    }
    let c1Only = 0;
    let c2Only = 0;
    let both = 0;
    let neither = 0;
    for (const entry of byRep.values()) {
      if (entry.c1 && entry.c2) both += 1;
      else if (entry.c1) c1Only += 1;
      else if (entry.c2) c2Only += 1;
      else neither += 1;
    }
    return {
      taskId,
      c1Only,
      c2Only,
      both,
      neither,
      sign: c1Only > c2Only ? "C1 > C2" : c2Only > c1Only ? "C2 > C1" : "tie",
    };
  });
}

export function renderReport(
  records: RunRecord[],
  meta: {
    runId: string;
    capUsd: number;
    model: string;
    tier: Tier;
    tasks: TaskDefinition[];
  },
): string {
  const expectedPerTask = new Map(
    meta.tasks.map((task) => [task.id, task.expectedSkills.length]),
  );
  const expectedPerRun =
    meta.tasks.length === 0
      ? 0
      : meta.tasks.reduce((sum, task) => sum + task.expectedSkills.length, 0) /
        meta.tasks.length;
  const cohorts = COHORTS.map((cohort) =>
    cohortStats(records, cohort, expectedPerRun),
  );
  const totalUsd = cohorts.reduce((sum, stats) => sum + stats.estimatedUsd, 0);
  const taskIds = [...new Set(records.map((record) => record.taskId))].sort();
  const taskById = new Map(meta.tasks.map((task) => [task.id, task]));
  const lines: string[] = [
    `# Routing value trial report — ${meta.runId}`,
    "",
    `Model: \`${meta.model}\`, reasoning effort: \`${TRIAL_REASONING}\`, service tier: \`priority\` (${meta.tier}), cap: $${meta.capUsd.toFixed(2)}. Wilson intervals use z = 1.96.`,
    "",
    "Runs are clustered by task: treat each task × repetition as the sampling unit, not each run independently.",
    "",
    "## Cohort summary",
    "",
    "| Cohort | Runs (tasks × reps) | pass@1 (95% CI) | Mean attempts | Final pass (95% CI) | Regressions | Other-framework skills (MCP-offered) | MCP-offered skills | Direct SKILL.md reads | _INDEX.md reads | Input tokens | Cached input | Output tokens | Est. USD | Unknown usage runs | USD / verified task |",
    "|---|---:|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
  ];
  for (const stats of cohorts) {
    lines.push(
      `| ${stats.cohort} | ${stats.runs} | ${formatInterval(stats.passAt1, stats.runs)} | ${stats.meanAttempts.toFixed(2)} | ${formatInterval(stats.finalPass, stats.runs)} | ${stats.regressions} | ${formatPercent(stats.offeredIrrelevantRate)} | ${stats.mcpOfferedSkills} | ${stats.directSkillReads} | ${stats.indexReads} | ${stats.inputTokens} | ${stats.cachedTokens} | ${stats.outputTokens} | $${stats.estimatedUsd.toFixed(4)} | ${stats.unknownUsageRuns} | ${stats.usdPerVerifiedTask === null ? "n/a" : `$${stats.usdPerVerifiedTask.toFixed(4)}`} |`,
    );
  }
  lines.push(
    "",
    `Total estimated spend: **$${totalUsd.toFixed(4)}** of $${meta.capUsd.toFixed(2)}.`,
    "",
    "## pass@1 failure classifications",
    "",
    "| Task | Cohort | pass@1 failures | Classification |",
    "|---|---|---:|---|",
  );
  for (const taskId of taskIds) {
    const taskRecords = records.filter((record) => record.taskId === taskId);
    const task = taskById.get(taskId);
    for (const cohort of COHORTS) {
      const stats = cohortStats(
        taskRecords,
        cohort,
        expectedPerTask.get(taskId) ?? 0,
      );
      const failures = stats.runs - stats.passAt1;
      if (failures === 0) continue;
      lines.push(
        `| ${taskId} | ${cohort} | ${failures}/${stats.runs} | ${classifyFailure(taskRecords, cohort, task?.expectedSkills ?? [], "passAt1")} |`,
      );
    }
  }
  lines.push(
    "",
    "## Per task",
    "",
    "| Task | Fixture | Cohort | Runs | pass@1 | Final pass | Mean attempts | Regressions | Other-framework skills (MCP-offered) | MCP-offered skills | SKILL.md reads | _INDEX.md reads | Tokens (in/cached/out) | Est. USD | USD / verified task | pass@1 failures | Final failure classification |",
    "|---|---|---|---:|---|---|---:|---:|---:|---:|---:|---:|---|---:|---:|---|---|",
  );
  for (const taskId of taskIds) {
    const taskRecords = records.filter((record) => record.taskId === taskId);
    const task = taskById.get(taskId);
    const expected = expectedPerTask.get(taskId) ?? 0;
    for (const stats of taskStats(records, taskId, expected)) {
      lines.push(
        `| ${taskId} | ${task?.fixture ?? "unknown"} | ${stats.cohort} | ${stats.runs} | ${formatInterval(stats.passAt1, stats.runs)} | ${formatInterval(stats.finalPass, stats.runs)} | ${stats.meanAttempts.toFixed(2)} | ${stats.regressions} | ${formatPercent(stats.offeredIrrelevantRate)} | ${stats.mcpOfferedSkills} | ${stats.directSkillReads} | ${stats.indexReads} | ${stats.inputTokens}/${stats.cachedTokens}/${stats.outputTokens} | $${stats.estimatedUsd.toFixed(4)} | ${stats.usdPerVerifiedTask === null ? "n/a" : `$${stats.usdPerVerifiedTask.toFixed(4)}`} | ${classifyFailure(taskRecords, stats.cohort, task?.expectedSkills ?? [], "passAt1")} | ${classifyFailure(taskRecords, stats.cohort, task?.expectedSkills ?? [])} |`,
      );
    }
  }
  const fixtureIds = [
    ...new Set(meta.tasks.map((task) => task.fixture)),
  ].sort();
  lines.push(
    "",
    "## Per-fixture C1 vs C2",
    "",
    "| Fixture | Tasks | Reps per cohort | C1 pass@1 | C2 pass@1 | C1 final | C2 final | C1 USD | C2 USD |",
    "|---|---:|---:|---|---|---|---|---:|---:|",
  );
  for (const fixture of fixtureIds) {
    const fixtureTaskIds = meta.tasks
      .filter((task) => task.fixture === fixture)
      .map((task) => task.id);
    const fixtureRecords = records.filter((record) =>
      fixtureTaskIds.includes(record.taskId),
    );
    const c1 = cohortStats(fixtureRecords, "C1-repo-wide", expectedPerRun);
    const c2 = cohortStats(fixtureRecords, "C2-package-aware", expectedPerRun);
    lines.push(
      `| ${fixture} | ${fixtureTaskIds.length} | ${c1.runs / Math.max(1, fixtureTaskIds.length)} | ${formatInterval(c1.passAt1, c1.runs)} | ${formatInterval(c2.passAt1, c2.runs)} | ${formatInterval(c1.finalPass, c1.runs)} | ${formatInterval(c2.finalPass, c2.runs)} | $${c1.estimatedUsd.toFixed(4)} | $${c2.estimatedUsd.toFixed(4)} |`,
    );
  }
  const paired = pairedTaskSummary(records, taskIds);
  const c1Tasks = paired.filter((task) => task.sign === "C1 > C2").length;
  const c2Tasks = paired.filter((task) => task.sign === "C2 > C1").length;
  const tiedTasks = paired.filter((task) => task.sign === "tie").length;
  lines.push(
    "",
    "## Task-clustered paired summary (pass@1, C1 vs C2)",
    "",
    `Task-level sign: C1 > C2 in ${c1Tasks} tasks, C2 > C1 in ${c2Tasks} tasks, tie in ${tiedTasks}. These are paired within task; do not treat the run count as independent samples.`,
    "",
    "| Task | C1 only | C2 only | Both pass | Neither pass | Sign |",
    "|---|---:|---:|---:|---:|---|",
  );
  for (const task of paired) {
    lines.push(
      `| ${task.taskId} | ${task.c1Only} | ${task.c2Only} | ${task.both} | ${task.neither} | ${task.sign} |`,
    );
  }
  lines.push(
    "",
    "Other-framework skills (MCP-offered) = runs with at least one skill matching the task's irrelevant patterns in a completed MCP result / runs with any AGS delivery. Channel counts are sums over runs: MCP-offered skill ids, direct `SKILL.md` reads, and `_INDEX.md` reads. Unknown usage is excluded from spend and counted separately.",
    "",
    "## Known limitations",
    "",
    "- C0 is not fully isolated: `--ignore-user-config` does not change `CODEX_HOME`, so the operator's personal Codex skills and plugins remain visible.",
    "- In C1/C2 the native skill catalog lists every installed AGS skill; package-aware routing changes the MCP channel, not the catalog.",
    "- The harness now has an isolated `CODEX_HOME` option (default on) that copies only `auth.json`; the 2026-12-15 run predates that option and was not rerun.",
    "- Small-sample caveat: intervals overlap easily at these run counts; do not claim significance the data cannot support. Cost figures are equivalent list-price estimates, not subscription charges.",
    "- Recorded failures are classified from visible/hidden logs and JSONL; a run with no `turn.completed` is a harness error, not a model outcome.",
    "",
  );
  return lines.join("\n");
}

export function describeOutputPath(
  runRoot: string,
  ...parts: string[]
): string {
  return path.join(runRoot, ...parts);
}

export function recordKey(
  record: Pick<RunRecord, "taskId" | "cohort" | "rep">,
): string {
  return `${record.taskId}/${record.cohort}/${record.rep}`;
}

export function stableHash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
