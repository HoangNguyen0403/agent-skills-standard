#!/usr/bin/env node
import fs from "fs-extra";
import { COHORTS, type Cohort, type TaskDefinition, type Tier } from "./core";
import { loadTask, loadTasksByIds, resolveTaskIds, templateDir } from "./data";
import { ensureMcpPackage, prepareAll } from "./prepare";
import { writeRunReport } from "./report";
import { rescoreRun } from "./rescore";
import {
  CapUnenforceableError,
  HarnessError,
  QuotaError,
  executeRun,
  resolveTier,
  smoke,
} from "./run";
import { DiskLimitError } from "./process";

type Flags = Record<string, string | true>;

function parseFlags(argv: string[]): Flags {
  const flags: Flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith("--")) {
      throw new Error(`Unexpected argument: ${arg}`);
    }
    const name = arg.slice(2);
    const next = argv[index + 1];
    if (next === undefined || next.startsWith("--")) {
      flags[name] = true;
    } else {
      flags[name] = next;
      index += 1;
    }
  }
  return flags;
}

function stringFlag(flags: Flags, name: string): string | undefined {
  const value = flags[name];
  return typeof value === "string" ? value : undefined;
}

function numberFlag(flags: Flags, name: string, fallback: number): number {
  const value = stringFlag(flags, name);
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`--${name} must be a positive number.`);
  }
  return parsed;
}

function cohortFlag(flags: Flags): Cohort {
  const value = stringFlag(flags, "cohort");
  if (!value || !COHORTS.includes(value as Cohort)) {
    throw new Error(`--cohort must be one of: ${COHORTS.join(", ")}`);
  }
  return value as Cohort;
}

function taskFlag(flags: Flags): string {
  const value = stringFlag(flags, "task");
  if (!value) throw new Error("--task is required.");
  return value;
}

function defaultRunId(): string {
  return `run-${new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "")}`;
}

async function requireTemplates(
  tasks: TaskDefinition[],
  cohorts: readonly Cohort[] = COHORTS,
): Promise<void> {
  for (const task of tasks) {
    for (const cohort of cohorts) {
      const dir = templateDir(task.fixture, cohort);
      if (!(await fs.pathExists(dir))) {
        throw new Error(
          `Missing template ${dir}. Run \`prepare --fixture ${task.fixture}\` first.`,
        );
      }
    }
  }
}

async function commandPrepare(flags: Flags): Promise<void> {
  const prepared = await prepareAll({
    fixture: stringFlag(flags, "fixture"),
    all: flags.all === true,
    force: flags.force === true,
  });
  for (const item of prepared) {
    console.log(`prepared ${item.fixture} ${item.cohort}: ${item.templateDir}`);
  }
}

async function commandSmoke(flags: Flags): Promise<void> {
  const task = await loadTask(taskFlag(flags));
  const cohort = cohortFlag(flags);
  const tier = resolveTier(stringFlag(flags, "tier")) as Tier;
  await requireTemplates([task], [cohort]);
  const mcpEntry = cohort === "C0-none" ? null : await ensureMcpPackage();
  const record = await smoke({
    task,
    cohort,
    tier,
    mcpEntry,
    forceCorrection: flags["force-correction"] === true,
    isolateCodexHome: flags["no-isolate-codex-home"] !== true,
  });
  console.log(JSON.stringify(record, null, 2));
}

async function commandRun(flags: Flags): Promise<void> {
  const ids = await resolveTaskIds({
    plan: stringFlag(flags, "plan"),
    tasks: stringFlag(flags, "tasks"),
  });
  const tasks = await loadTasksByIds(ids);
  await requireTemplates(tasks);
  const reps = numberFlag(flags, "reps", 3);
  if (!Number.isInteger(reps)) throw new Error("--reps must be an integer.");
  const capUsd = numberFlag(flags, "cap-usd", 20);
  const seed = stringFlag(flags, "seed") ?? "value-trial-v1";
  const runId = stringFlag(flags, "run-id") ?? defaultRunId();
  const tier = resolveTier(stringFlag(flags, "tier")) as Tier;
  const mcpEntry = await ensureMcpPackage();
  let result;
  try {
    result = await executeRun({
      runId,
      tasks,
      reps,
      capUsd,
      seed,
      tier,
      mcpEntry,
      isolateCodexHome: flags["no-isolate-codex-home"] !== true,
    });
  } catch (caught) {
    if (caught instanceof HarnessError) {
      await writeRunReport(runId).catch(() => undefined);
    }
    throw caught;
  }
  if (result.records.length > 0) {
    await writeRunReport(result.runId);
  }
  console.log(
    JSON.stringify(
      {
        runId: result.runId,
        records: result.records.length,
        stopped: result.stopped ?? null,
        reportHint: `pnpm evals:value-trial report --run ${result.runId}`,
      },
      null,
      2,
    ),
  );
}

async function commandReport(flags: Flags): Promise<void> {
  const runId = stringFlag(flags, "run");
  if (!runId) throw new Error("--run is required.");
  const output =
    flags.rescore === true
      ? await rescoreRun(runId)
      : await writeRunReport(runId);
  console.log(`wrote ${output}`);
}

function usage(): string {
  return [
    "Usage:",
    "  tsx scripts/evals/value-trial/cli.ts prepare --fixture <name> | --all [--force]",
    "  tsx scripts/evals/value-trial/cli.ts smoke --task <id> --cohort <C0-none|C1-repo-wide|C2-package-aware> [--tier fast|standard]",
    "  tsx scripts/evals/value-trial/cli.ts run --plan <file> | --tasks all [--reps 3] [--cap-usd 20] [--seed <seed>] [--run-id <id>] [--tier fast|standard]",
    "  tsx scripts/evals/value-trial/cli.ts report --run <runId> [--rescore]",
  ].join("\n");
}

async function main(argv: string[]): Promise<void> {
  const [command, ...rest] = argv;
  if (!command || command === "--help" || command === "help") {
    console.log(usage());
    return;
  }
  const flags = parseFlags(rest);
  switch (command) {
    case "prepare":
      await commandPrepare(flags);
      return;
    case "smoke":
      await commandSmoke(flags);
      return;
    case "run":
      await commandRun(flags);
      return;
    case "report":
      await commandReport(flags);
      return;
    default:
      throw new Error(`Unknown command: ${command}\n${usage()}`);
  }
}

main(process.argv.slice(2)).catch((error: unknown) => {
  if (
    error instanceof DiskLimitError ||
    error instanceof QuotaError ||
    error instanceof CapUnenforceableError
  ) {
    console.error(`STOPPED: ${error.message}`);
    process.exitCode = 2;
    return;
  }
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
