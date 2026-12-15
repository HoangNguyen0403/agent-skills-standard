import fs from "fs-extra";
import path from "node:path";
import { parseUsageFromJsonl } from "../usage";
import {
  COHORTS,
  estimateCostUsd,
  extractAgsUsage,
  hasTurnCompleted,
  newVisibleFailures,
  parseTestLog,
  parseUsageRecord,
  parseVisibleFailures,
  type Cohort,
  type RunRecord,
  type TaskDefinition,
  type Tier,
} from "./core";
import {
  REPO_ROOT,
  readJson,
  recordPath,
  runRoot,
  templateDir,
  writeJson,
} from "./data";
import {
  readVisibleBaselines,
  recordVisibleBaselines,
  visibleCommandsForFixture,
  type VisibleBaseline,
} from "./prepare";
import { writeRunReport } from "./report";

interface RunManifest {
  runId: string;
  model: string;
  tier: Tier;
  capUsd: number;
  tasks?: TaskDefinition[];
}

interface AttemptOutcome {
  hiddenPass: boolean;
  hiddenTimedOut: boolean;
  visibleTimedOut: boolean;
  visibleRegression: string[];
}

async function readOptional(file: string): Promise<string> {
  return (await fs.pathExists(file)) ? fs.readFile(file, "utf8") : "";
}

async function ensureBaselines(tasks: TaskDefinition[]): Promise<void> {
  const fixtures = [...new Set(tasks.map((task) => task.fixture))];
  for (const fixture of fixtures) {
    const commands = await visibleCommandsForFixture(fixture);
    if (commands.length === 0) continue;
    const existing =
      (await readVisibleBaselines(templateDir(fixture, "C0-none"))) ?? {};
    const missing = commands.filter((command) => !existing[command]);
    if (missing.length > 0) {
      await recordVisibleBaselines(fixture, commands);
    }
  }
}

async function attemptOutcome(
  dir: string,
  attempt: number,
  baseline: VisibleBaseline | undefined,
): Promise<AttemptOutcome> {
  const hidden = parseTestLog(
    await readOptional(path.join(dir, `tests-attempt-${attempt}.log`)),
  );
  const visibleLog = await readOptional(
    path.join(dir, `visible-attempt-${attempt}.log`),
  );
  const visible = parseTestLog(visibleLog);
  const hiddenPass = hidden.exitCode === 0 && !hidden.timedOut;
  let visibleFailures = parseVisibleFailures(visible.text);
  if (
    visibleFailures.length === 0 &&
    !visible.timedOut &&
    (visible.exitCode !== 0 || (baseline?.failures.length ?? 0) > 0)
  ) {
    visibleFailures.push(
      visible.text.trim().length === 0
        ? "visible suite failed (no output)"
        : "visible suite failed (no parseable output)",
    );
  }
  return {
    hiddenPass,
    hiddenTimedOut: hidden.timedOut,
    visibleTimedOut: visible.timedOut,
    visibleRegression: newVisibleFailures(
      visibleFailures,
      baseline?.failures ?? [],
    ),
  };
}

function failureKind(outcome: AttemptOutcome): string {
  if (outcome.hiddenTimedOut || outcome.visibleTimedOut) return "timeout";
  if (!outcome.hiddenPass) return "hidden-test failure";
  if (outcome.visibleRegression.length > 0) {
    return `visible regression: ${outcome.visibleRegression.join(", ")}`;
  }
  return "model error";
}

async function attemptFiles(
  dir: string,
): Promise<Array<{ attempt: number; file: string }>> {
  if (!(await fs.pathExists(dir))) return [];
  const files = await fs.readdir(dir);
  return files
    .map((file) => {
      const match = file.match(/^attempt-(\d+)\.jsonl$/);
      return match
        ? { attempt: Number(match[1]), file: path.join(dir, file) }
        : null;
    })
    .filter(
      (entry): entry is { attempt: number; file: string } => entry !== null,
    )
    .sort((a, b) => a.attempt - b.attempt);
}

export async function rescoreRun(runId: string): Promise<string> {
  const runRootDir = runRoot(runId);
  const manifestFile = path.join(runRootDir, "run.json");
  if (!(await fs.pathExists(manifestFile))) {
    throw new Error(`Run not found: ${runRootDir}`);
  }
  const manifest = await readJson<RunManifest>(manifestFile);
  const tasks = manifest.tasks ?? [];
  await ensureBaselines(tasks);
  const taskById = new Map(tasks.map((task) => [task.id, task]));

  for (const taskId of await fs.readdir(runRootDir)) {
    const taskDir = path.join(runRootDir, taskId);
    if (!(await fs.stat(taskDir)).isDirectory()) continue;
    const task = taskById.get(taskId);
    if (!task) continue;
    const baselines = await readVisibleBaselines(
      templateDir(task.fixture, "C0-none"),
    );
    const baseline = baselines[task.visibleTestCommand];
    for (const cohort of await fs.readdir(taskDir)) {
      if (!COHORTS.includes(cohort as Cohort)) continue;
      for (const rep of await fs.readdir(path.join(taskDir, cohort))) {
        const dir = path.join(taskDir, cohort, rep);
        if (!(await fs.stat(dir)).isDirectory()) continue;
        const attempts = await attemptFiles(dir);
        if (attempts.length === 0) continue;
        const oldFile = recordPath(
          runRootDir,
          taskId,
          cohort as Cohort,
          Number(rep),
        );
        const old = (await fs.pathExists(oldFile))
          ? await readJson<RunRecord>(oldFile)
          : undefined;
        const jsonl = (
          await Promise.all(attempts.map((entry) => readOptional(entry.file)))
        ).join("\n");
        const attemptUsages = await Promise.all(
          attempts.map(async (entry) =>
            parseUsageRecord(
              parseUsageFromJsonl(await readOptional(entry.file), 0),
            ),
          ),
        );
        const lastUsageSample = parseUsageFromJsonl(
          await readOptional(attempts[attempts.length - 1].file),
          0,
        );
        const outcomes = [];
        for (const entry of attempts) {
          outcomes.push(await attemptOutcome(dir, entry.attempt, baseline));
        }
        const first = outcomes[0];
        const last = outcomes[outcomes.length - 1];
        const missingTurn = (
          await Promise.all(
            attempts.map((entry) =>
              readOptional(entry.file).then((text) => hasTurnCompleted(text)),
            ),
          )
        ).some((complete) => !complete);
        const passAt1 =
          first.hiddenPass && first.visibleRegression.length === 0;
        const finalPass =
          last.hiddenPass && last.visibleRegression.length === 0;
        const passAt1Failure = passAt1
          ? null
          : missingTurn
            ? "harness error"
            : failureKind(first);
        const finalFailure = finalPass
          ? null
          : missingTurn
            ? "harness error"
            : failureKind(last);
        const record: RunRecord = {
          runId,
          taskId,
          cohort: cohort as Cohort,
          rep: Number(rep),
          model: manifest.model,
          tier: manifest.tier,
          passAt1,
          attempts: attempts.length,
          finalPass,
          visibleRegression: last.visibleRegression.length > 0,
          passAt1Failure,
          finalFailure,
          attemptUsages,
          wallMs: old?.wallMs ?? 0,
          usage: parseUsageRecord(lastUsageSample),
          estimatedUsd: estimateCostUsd(lastUsageSample, manifest.tier),
          ags: extractAgsUsage(
            jsonl,
            task.expectedSkills,
            task.irrelevantSkillPatterns,
          ),
          startedAt: old?.startedAt ?? new Date().toISOString(),
          finishedAt: old?.finishedAt ?? new Date().toISOString(),
          ...(missingTurn
            ? { error: "harness error: missing turn.completed" }
            : {}),
        };
        await writeJson(oldFile, record);
      }
    }
  }

  const report = await writeRunReport(runId);
  const resultsRoot = path.join(
    REPO_ROOT,
    "evals",
    "value-trial",
    "results",
    runId,
  );
  for (const taskId of await fs.readdir(runRootDir)) {
    const taskDir = path.join(runRootDir, taskId);
    if (!(await fs.stat(taskDir)).isDirectory()) continue;
    for (const cohort of COHORTS) {
      const cohortDir = path.join(taskDir, cohort);
      if (!(await fs.pathExists(cohortDir))) continue;
      for (const rep of await fs.readdir(cohortDir)) {
        const file = path.join(cohortDir, rep, "record.json");
        if (await fs.pathExists(file)) {
          await fs.copy(
            file,
            path.join(resultsRoot, taskId, cohort, rep, "record.json"),
          );
        }
      }
    }
  }
  await fs.copy(report, path.join(resultsRoot, "report.md"));
  return report;
}
