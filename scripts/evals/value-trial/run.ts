import fs from "fs-extra";
import os from "node:os";
import path from "node:path";
import { parseUsageFromJsonl } from "../usage";
import type { UsageSample } from "../types";
import {
  COHORTS,
  TRIAL_MODEL,
  TRIAL_REASONING,
  buildBlocks,
  capDecision,
  estimateCostUsd,
  extractAgsUsage,
  extractSessionId,
  hasTurnCompleted,
  mcpAbortReason,
  newVisibleFailures,
  parseVisibleFailures,
  meanCostUsd,
  normalizeRunRecord,
  parseUsageRecord,
  spentUsd,
  type Cohort,
  type RecordUsage,
  type RunRecord,
  type TaskDefinition,
  type Tier,
} from "./core";
import {
  RUNS_ROOT,
  WORK_ROOT,
  canonicalProjectRoot,
  recordDir,
  recordPath,
  runRoot,
  tasksDir,
  templateDir,
  writeJson,
} from "./data";
import {
  assertDiskHeadroom,
  cloneRunCopy,
  runCommand,
  runShell,
  tail,
} from "./process";
import { readVisibleBaselines, type VisibleBaseline } from "./prepare";

const MAX_ATTEMPTS = 3;
const MAX_CONCURRENCY = 2;

export class QuotaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QuotaError";
  }
}

export class CapUnenforceableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CapUnenforceableError";
  }
}

export function resolveTier(explicit?: string): Tier {
  const value =
    explicit ?? process.env.AGS_VALUE_TRIAL_TIER ?? process.env.EVALS_TIER;
  if (value === undefined || value === "fast") return "fast";
  if (value === "standard") return "standard";
  throw new Error(`Unknown tier: ${value}. Use fast or standard.`);
}

function normalizeMcpEntry(entry: string): string {
  return path.resolve(entry);
}

export function mcpConfigArgs(
  runDir: string,
  mcpEntry: string | null,
): string[] {
  if (!mcpEntry) return [];
  const entry = normalizeMcpEntry(mcpEntry);
  const projectRoot = canonicalProjectRoot(runDir);
  return [
    "-c",
    'mcp_servers.agent-skills-standard.command="node"',
    "-c",
    `mcp_servers.agent-skills-standard.args=${JSON.stringify([entry])}`,
    "-c",
    `mcp_servers.agent-skills-standard.env.SKILLS_PROJECT_ROOT=${JSON.stringify(projectRoot)}`,
    // `codex exec` runs with approval policy "never": without this, every
    // AGS MCP tool call fails with "requires approval" and the agent sees no
    // skills over MCP.
    "-c",
    'mcp_servers.agent-skills-standard.default_tools_approval_mode="approve"',
  ];
}

function codexArgs(options: {
  runDir: string;
  tier: Tier;
  mcpEntry: string | null;
  outputLastMessage: string;
}): string[] {
  return [
    "exec",
    "--ignore-user-config",
    "--ignore-rules",
    "--model",
    TRIAL_MODEL,
    "--config",
    `model_reasoning_effort=${JSON.stringify(TRIAL_REASONING)}`,
    "--config",
    `service_tier=${JSON.stringify(options.tier === "fast" ? "priority" : "default")}`,
    "--sandbox",
    "workspace-write",
    "--json",
    "--output-last-message",
    options.outputLastMessage,
    "-C",
    options.runDir,
    ...mcpConfigArgs(options.runDir, options.mcpEntry),
    "-",
  ];
}

export function codexResumeArgs(options: {
  sessionId: string;
  runDir: string;
  tier: Tier;
  mcpEntry: string | null;
  outputLastMessage: string;
}): string[] {
  // `codex exec resume` accepts only its own option set: no `--sandbox`,
  // `--ask-for-approval`, or `-C`. Sandboxing is set through config, and the
  // caller supplies the working directory. The session id is positional.
  return [
    "exec",
    "resume",
    "--ignore-user-config",
    "--ignore-rules",
    "--model",
    TRIAL_MODEL,
    "--config",
    `model_reasoning_effort=${JSON.stringify(TRIAL_REASONING)}`,
    "--config",
    `service_tier=${JSON.stringify(options.tier === "fast" ? "priority" : "default")}`,
    "--config",
    'sandbox_mode="workspace-write"',
    "--json",
    "--output-last-message",
    options.outputLastMessage,
    ...mcpConfigArgs(options.runDir, options.mcpEntry),
    options.sessionId,
    "-",
  ];
}

export function isolatedCodexHomePath(workDir: string): string {
  return `${workDir}.codex-home`;
}

export async function copyCodexSessions(
  home: string,
  outDir: string,
): Promise<string | null> {
  const sessions = path.join(home, "sessions");
  if (!(await fs.pathExists(sessions))) return null;
  const destination = path.join(outDir, "codex-sessions");
  await fs.copy(sessions, destination, { overwrite: true });
  return destination;
}

export async function isolatedCodexHome(
  workDir: string,
  authSource = path.join(os.homedir(), ".codex", "auth.json"),
): Promise<string> {
  const home = isolatedCodexHomePath(workDir);
  await fs.ensureDir(home);
  const auth = authSource;
  if (await fs.pathExists(auth)) {
    await fs.copy(auth, path.join(home, "auth.json"), { overwrite: true });
  }
  return home;
}

async function initGitBaseline(dir: string): Promise<void> {
  await fs.remove(path.join(dir, ".git"));
  await fs.outputFile(
    path.join(dir, ".git", "info", "exclude"),
    [
      "node_modules/",
      "dist/",
      "build/",
      ".next/",
      "coverage/",
      ".ags-mcp/",
      "",
    ].join("\n"),
  );
  const commands = [
    "git init -q",
    'git config user.email "value-trial@example.invalid"',
    'git config user.name "AGS Value Trial"',
    "git add -A",
    "git commit -qm baseline",
  ];
  for (const command of commands) {
    const result = await runShell(command, { cwd: dir, timeoutSec: 120 });
    if (result.code !== 0) {
      throw new Error(
        `git baseline failed in ${dir}: ${result.stderr || result.stdout}`,
      );
    }
  }
}

async function hiddenPaths(root: string, prefix = ""): Promise<string[]> {
  if (!(await fs.pathExists(root))) return [];
  const entries = await fs.readdir(path.join(root, prefix), {
    withFileTypes: true,
  });
  const out: string[] = [];
  for (const entry of entries) {
    const rel = path.join(prefix, entry.name);
    if (entry.isDirectory()) out.push(...(await hiddenPaths(root, rel)));
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

async function captureDiff(
  dir: string,
  outDir: string,
  hiddenRoot: string,
): Promise<string> {
  const patch = path.join(outDir, "diff.patch");
  const staged = await runShell("git add -A -N", { cwd: dir, timeoutSec: 120 });
  if (staged.code !== 0) {
    throw new Error(`git add -N failed in ${dir}: ${staged.stderr}`);
  }
  const excludes = (await hiddenPaths(hiddenRoot)).map(
    (rel) => `:(exclude)${rel.replace(/\\/g, "/")}`,
  );
  const diff = await runCommand(
    "git",
    ["diff", "--binary", "--", ".", ...excludes],
    {
      cwd: dir,
      timeoutSec: 120,
      logPath: patch,
    },
  );
  if (diff.code !== 0) {
    throw new Error(`git diff failed in ${dir}: ${diff.stderr}`);
  }
  const status = await runShell("git status --porcelain", {
    cwd: dir,
    timeoutSec: 120,
  });
  await fs.outputFile(path.join(outDir, "status.txt"), status.stdout);
  return patch;
}

export class HarnessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HarnessError";
  }
}

async function runTests(
  task: TaskDefinition,
  dir: string,
  outDir: string,
  attempt: number,
  baseline: VisibleBaseline | undefined,
  forceCorrection: boolean,
): Promise<{
  hiddenPass: boolean;
  visiblePass: boolean;
  visibleRegression: string[];
  visibleTimedOut: boolean;
  hiddenTimedOut: boolean;
  output: string;
}> {
  const hidden = await runShell(task.testCommand, {
    cwd: dir,
    timeoutSec: task.timeoutSec,
    logPath: path.join(outDir, `tests-attempt-${attempt}.log`),
  });
  const hiddenPass =
    hidden.code === 0 &&
    !hidden.timedOut &&
    !(forceCorrection && attempt === 1);
  let visiblePass = true;
  let visibleTimedOut = false;
  let visibleOutput = "";
  if (task.visibleTestCommand.trim().length > 0) {
    const visible = await runShell(task.visibleTestCommand, {
      cwd: dir,
      timeoutSec: task.timeoutSec,
      logPath: path.join(outDir, `visible-attempt-${attempt}.log`),
    });
    visiblePass = visible.code === 0 && !visible.timedOut;
    visibleTimedOut = visible.timedOut;
    visibleOutput = `${visible.stdout}\n${visible.stderr}`;
  }
  const currentFailures = parseVisibleFailures(visibleOutput);
  if (
    currentFailures.length === 0 &&
    (!visiblePass || (baseline?.failures.length ?? 0) > 0)
  ) {
    currentFailures.push(
      visibleOutput.trim().length === 0
        ? "visible suite failed (no output)"
        : "visible suite failed (no parseable output)",
    );
  }
  const visibleRegression = newVisibleFailures(
    currentFailures,
    baseline?.failures ?? [],
  );
  return {
    hiddenPass,
    visiblePass,
    visibleRegression,
    visibleTimedOut,
    hiddenTimedOut: hidden.timedOut,
    output: [hidden.stdout, hidden.stderr, visibleOutput].join("\n"),
  };
}

function isQuotaFailure(text: string): boolean {
  return /usage limit|rate limit|quota|try again at/i.test(text);
}

export interface RunOneOptions {
  runId: string;
  runRootDir: string;
  task: TaskDefinition;
  cohort: Cohort;
  rep: number;
  tier: Tier;
  mcpEntry: string | null;
  maxCorrections?: number;
  force?: boolean;
  forceCorrection?: boolean;
  isolateCodexHome?: boolean;
}

export async function runOne(options: RunOneOptions): Promise<RunRecord> {
  const outDir = recordDir(
    options.runRootDir,
    options.task.id,
    options.cohort,
    options.rep,
  );
  const recordFile = recordPath(
    options.runRootDir,
    options.task.id,
    options.cohort,
    options.rep,
  );
  if (!options.force && (await fs.pathExists(recordFile))) {
    return fs.readJson(recordFile) as Promise<RunRecord>;
  }
  const template = templateDir(options.task.fixture, options.cohort);
  if (!(await fs.pathExists(template))) {
    throw new Error(
      `Missing prepared template: ${template}. Run prepare first.`,
    );
  }
  const workDir = canonicalProjectRoot(
    path.join(
      WORK_ROOT,
      options.runId,
      `${options.task.id}-${options.cohort}-${options.rep}`,
    ),
  );
  await fs.ensureDir(outDir);
  const startedAt = new Date().toISOString();
  const started = Date.now();
  let usage: UsageSample | null = null;
  let attemptUsages: Array<RecordUsage | null> = [];
  let usageKnown = true;
  let attempts = 0;
  let passAt1 = false;
  let finalPass = false;
  let visibleRegression = false;
  let passAt1Failure: string | null = null;
  let finalFailure: string | null = null;
  let sessionId: string | null = null;
  let error: string | undefined;
  let harnessError: string | undefined;
  let previousVisibleRegression = false;
  let codexHome: string | undefined;
  const jsonlFiles: string[] = [];
  const maxCorrections = options.maxCorrections ?? MAX_ATTEMPTS - 1;
  const hiddenSource = path.join(tasksDir(), options.task.id, "hidden");

  try {
    await cloneRunCopy(template, workDir);
    const localMcpEntry = path.join(
      workDir,
      ".ags-mcp",
      "node_modules",
      "agent-skills-standard-mcp",
      "dist",
      "index.js",
    );
    const mcpEntry =
      options.mcpEntry && (await fs.pathExists(localMcpEntry))
        ? localMcpEntry
        : options.mcpEntry;
    codexHome =
      options.isolateCodexHome === false
        ? undefined
        : await isolatedCodexHome(workDir);
    await initGitBaseline(workDir);
    const baselines = await readVisibleBaselines(template);
    const baseline = baselines[options.task.visibleTestCommand];
    await fs.outputFile(path.join(outDir, "prompt.txt"), options.task.prompt);

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      attempts = attempt;
      const outputLast = path.join(outDir, `attempt-${attempt}.last.md`);
      const args =
        attempt === 1 || !sessionId
          ? codexArgs({
              runDir: workDir,
              tier: options.tier,
              mcpEntry,
              outputLastMessage: outputLast,
            })
          : codexResumeArgs({
              sessionId,
              runDir: workDir,
              tier: options.tier,
              mcpEntry,
              outputLastMessage: outputLast,
            });
      const prompt =
        attempt === 1
          ? options.task.prompt
          : `The acceptance tests failed:\n\n${tail(
              (
                await Promise.all(
                  [
                    path.join(outDir, `tests-attempt-${attempt - 1}.log`),
                    ...(previousVisibleRegression
                      ? [
                          path.join(
                            outDir,
                            `visible-attempt-${attempt - 1}.log`,
                          ),
                        ]
                      : []),
                  ].map((file) => fs.readFile(file, "utf8").catch(() => "")),
                )
              ).join("\n"),
            )}\n\nFix the failure without weakening the tests.`;
      const codex = await runCommand("codex", args, {
        cwd: workDir,
        timeoutSec: options.task.timeoutSec,
        input: prompt,
        env: codexHome ? { CODEX_HOME: codexHome } : undefined,
        logPath: path.join(outDir, `attempt-${attempt}.codex.log`),
      });
      const jsonlPath = path.join(outDir, `attempt-${attempt}.jsonl`);
      await fs.outputFile(jsonlPath, codex.stdout);
      await fs.outputFile(
        path.join(outDir, `attempt-${attempt}.stderr.log`),
        codex.stderr,
      );
      jsonlFiles.push(jsonlPath);
      if (!hasTurnCompleted(codex.stdout)) {
        harnessError = `attempt ${attempt} produced no turn.completed event (exit ${codex.code ?? "signal"}): ${tail(codex.stderr || codex.stdout, 1000)}`;
        error = harnessError;
        finalFailure = "harness error";
        if (attempt === 1) passAt1Failure = "harness error";
        break;
      }
      sessionId ??= extractSessionId(codex.stdout);
      const attemptUsage = parseUsageFromJsonl(codex.stdout, codex.wallMs);
      attemptUsages.push(parseUsageRecord(attemptUsage));
      // Codex reports cumulative thread usage on each turn.completed, so the
      // last attempt already includes earlier turns. Summing would double-count.
      usage = attemptUsage;
      if (!attemptUsage) usageKnown = false;
      if (codex.code !== 0 || codex.timedOut) {
        const detail = `${codex.stderr}\n${codex.stdout}`;
        if (isQuotaFailure(detail)) {
          throw new QuotaError(`Codex quota/rate limit: ${tail(detail, 1000)}`);
        }
        error = codex.timedOut
          ? `attempt ${attempt} timed out`
          : `attempt ${attempt} exited ${codex.code}: ${tail(detail, 1000)}`;
      }

      if (await fs.pathExists(hiddenSource)) {
        await fs.copy(hiddenSource, workDir, { overwrite: true });
      }
      const tests = await runTests(
        options.task,
        workDir,
        outDir,
        attempt,
        baseline,
        options.forceCorrection === true,
      );
      finalPass = tests.hiddenPass && tests.visibleRegression.length === 0;
      visibleRegression = tests.visibleRegression.length > 0;
      previousVisibleRegression = visibleRegression;
      finalFailure = finalPass
        ? null
        : tests.hiddenTimedOut || tests.visibleTimedOut
          ? "timeout"
          : !tests.hiddenPass
            ? "hidden-test failure"
            : visibleRegression
              ? `visible regression: ${tests.visibleRegression.join(", ")}`
              : "model error";
      if (attempt === 1) {
        passAt1 = finalPass;
        passAt1Failure = finalPass ? null : finalFailure;
      }
      if (finalPass) {
        error = undefined;
        break;
      }
      if (attempt >= MAX_ATTEMPTS || attempt - 1 >= maxCorrections) {
        break;
      }
      if (!sessionId) {
        error = "Codex session id was not found in JSONL; cannot resume.";
        break;
      }
    }
    await captureDiff(workDir, outDir, hiddenSource);
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
    if (caught instanceof QuotaError || caught instanceof HarnessError) {
      throw caught;
    }
  } finally {
    if (codexHome) {
      await copyCodexSessions(codexHome, outDir).catch((error: unknown) => {
        // Session files back the per-request cost breakdown; keep going, but say so.
        console.warn(
          `warning: could not copy Codex sessions to ${outDir}: ${String(error)}`,
        );
      });
      await fs.remove(codexHome).catch(() => undefined);
    }
    await fs.remove(workDir).catch(() => undefined);
  }

  const combinedJsonl = (
    await Promise.all(
      jsonlFiles.map((file) => fs.readFile(file, "utf8").catch(() => "")),
    )
  ).join("\n");
  const ags = extractAgsUsage(
    combinedJsonl,
    options.task.expectedSkills,
    options.task.irrelevantSkillPatterns,
  );
  const record: RunRecord = {
    runId: options.runId,
    taskId: options.task.id,
    cohort: options.cohort,
    rep: options.rep,
    model: TRIAL_MODEL,
    tier: options.tier,
    passAt1,
    attempts,
    finalPass,
    visibleRegression,
    passAt1Failure,
    finalFailure,
    attemptUsages,
    wallMs: Date.now() - started,
    usage: usageKnown ? parseUsageRecord(usage) : null,
    estimatedUsd: usageKnown ? estimateCostUsd(usage, options.tier) : null,
    ags,
    startedAt,
    finishedAt: new Date().toISOString(),
    ...(error ? { error } : {}),
  };
  await writeJson(recordFile, record);
  if (harnessError) throw new HarnessError(harnessError);
  return record;
}

async function loadExistingRecords(runRootDir: string): Promise<RunRecord[]> {
  if (!(await fs.pathExists(runRootDir))) return [];
  const records: RunRecord[] = [];
  for (const task of await fs.readdir(runRootDir)) {
    const taskDirPath = path.join(runRootDir, task);
    if (!(await fs.stat(taskDirPath)).isDirectory()) continue;
    for (const cohort of await fs.readdir(taskDirPath)) {
      if (!COHORTS.includes(cohort as Cohort)) continue;
      const cohortDir = path.join(taskDirPath, cohort);
      for (const rep of await fs.readdir(cohortDir)) {
        const file = path.join(cohortDir, rep, "record.json");
        if (await fs.pathExists(file)) {
          records.push(normalizeRunRecord(await fs.readJson(file)));
        }
      }
    }
  }
  return records;
}

async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let cursor = 0;
  const runners = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (cursor < items.length) {
        const index = cursor;
        cursor += 1;
        results[index] = await worker(items[index]);
      }
    },
  );
  await Promise.all(runners);
  return results;
}

export interface RunOptions {
  runId: string;
  tasks: TaskDefinition[];
  reps: number;
  capUsd: number;
  seed: string;
  tier: Tier;
  mcpEntry: string | null;
  isolateCodexHome?: boolean;
}

export async function executeRun(options: RunOptions): Promise<{
  runId: string;
  records: RunRecord[];
  stopped?: string;
}> {
  const runRootDir = runRoot(options.runId);
  await fs.ensureDir(runRootDir);
  await writeJson(path.join(runRootDir, "run.json"), {
    runId: options.runId,
    model: TRIAL_MODEL,
    tier: options.tier,
    reps: options.reps,
    capUsd: options.capUsd,
    seed: options.seed,
    tasks: options.tasks,
    createdAt: new Date().toISOString(),
  });
  const records = await loadExistingRecords(runRootDir);
  const taskById = new Map(options.tasks.map((task) => [task.id, task]));
  const blocks = buildBlocks(
    options.tasks.map((task) => task.id),
    options.reps,
    options.seed,
  );
  let unknownStreak = 0;
  for (const record of [...records].sort((a, b) =>
    a.finishedAt.localeCompare(b.finishedAt),
  )) {
    unknownStreak = record.usage === null ? unknownStreak + 1 : 0;
  }
  if (unknownStreak >= 2) {
    throw new CapUnenforceableError(
      "The latest 2 completed runs have unknown usage; the cap cannot be enforced.",
    );
  }
  const priorFailure = records
    .map((record) => mcpAbortReason(record))
    .find((reason): reason is string => reason !== null);
  if (priorFailure) {
    return { runId: options.runId, records, stopped: priorFailure };
  }
  let stopped: string | undefined;

  for (const block of blocks) {
    const task = taskById.get(block.taskId);
    if (!task) continue;
    const missing = block.cohorts.filter(
      (cohort) =>
        !records.some(
          (record) =>
            record.taskId === block.taskId &&
            record.cohort === cohort &&
            record.rep === block.rep,
        ),
    );
    if (missing.length === 0) continue;
    try {
      assertDiskHeadroom();
    } catch (error) {
      stopped = error instanceof Error ? error.message : String(error);
      break;
    }
    const plannedRuns = Math.max(
      1,
      options.tasks.length * options.reps * COHORTS.length,
    );
    const decision = capDecision(
      spentUsd(records),
      meanCostUsd(records) || options.capUsd / plannedRuns,
      options.capUsd,
      missing.length,
    );
    if (!decision.allowed) {
      stopped = decision.reason;
      break;
    }
    const produced = await mapLimit(missing, MAX_CONCURRENCY, (cohort) =>
      runOne({
        runId: options.runId,
        runRootDir,
        task,
        cohort,
        rep: block.rep,
        tier: options.tier,
        mcpEntry: options.mcpEntry,
        isolateCodexHome: options.isolateCodexHome,
      }),
    );
    for (const record of produced) {
      records.push(record);
      if (!stopped) {
        stopped = mcpAbortReason(record) ?? undefined;
      }
      if (record.usage === null) {
        unknownStreak += 1;
        if (unknownStreak >= 2) {
          throw new CapUnenforceableError(
            "Usage was unknown for 2 consecutive runs; the cap cannot be enforced.",
          );
        }
      } else {
        unknownStreak = 0;
      }
    }
    if (stopped) break;
  }
  return { runId: options.runId, records, stopped };
}

export interface SmokeOptions {
  task: TaskDefinition;
  cohort: Cohort;
  tier: Tier;
  mcpEntry: string | null;
  forceCorrection?: boolean;
  isolateCodexHome?: boolean;
}

export async function smoke(options: SmokeOptions): Promise<RunRecord> {
  const runId = `smoke-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const runRootDir = path.join(RUNS_ROOT, runId);
  const record = await runOne({
    runId,
    runRootDir,
    task: options.task,
    cohort: options.cohort,
    rep: 1,
    tier: options.tier,
    mcpEntry: options.mcpEntry,
    maxCorrections: options.forceCorrection ? 1 : 0,
    forceCorrection: options.forceCorrection,
    isolateCodexHome: options.isolateCodexHome,
  });
  if (record.ags.mcpFailures > 0) {
    throw new Error(
      `Smoke failed: ${record.cohort} had ${record.ags.mcpFailures} failed AGS MCP call(s): ${record.ags.mcpFailureMessages.join(" | ")}`,
    );
  }
  const observed =
    record.ags.mcpCalls > 0 ||
    record.ags.skillFilesRead > 0 ||
    record.ags.skillsOffered.length > 0 ||
    record.ags.skillsLoaded.length > 0;
  if (options.cohort === "C0-none") {
    if (observed) {
      throw new Error(
        `Smoke failed: C0 produced AGS usage ${JSON.stringify(record.ags)}`,
      );
    }
  } else if (!observed) {
    throw new Error(
      `Smoke failed: ${options.cohort} produced no AGS MCP call or skill-file read (${JSON.stringify(record.ags)})`,
    );
  }
  return record;
}
