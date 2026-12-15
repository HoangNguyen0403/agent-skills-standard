import fs from "fs-extra";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Cohort, TaskDefinition } from "./core";
import { COHORTS } from "./core";

export const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
export const EVALS_ROOT = path.join(REPO_ROOT, "evals", "value-trial");

function canonicalDir(dir: string): string {
  const resolved = path.resolve(dir);
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}

const DEFAULT_CACHE_BASE = path.join(os.tmpdir(), "ags-value-trial");

export interface CacheDirs {
  root: string;
  templates: string;
  runs: string;
  work: string;
  mcpPackages: string;
}

export function cacheDirs(base: string = DEFAULT_CACHE_BASE): CacheDirs {
  const root = canonicalDir(base);
  return {
    root,
    templates: path.join(root, "templates"),
    runs: path.join(root, "runs"),
    work: path.join(root, "work"),
    mcpPackages: path.join(root, "mcp-packages"),
  };
}

export const CACHE_ROOT = cacheDirs().root;
export const TEMPLATES_ROOT = cacheDirs().templates;
export const RUNS_ROOT = cacheDirs().runs;
export const WORK_ROOT = cacheDirs().work;
export const MCP_PACKAGES_ROOT = cacheDirs().mcpPackages;

export function canonicalProjectRoot(dir: string): string {
  return canonicalDir(dir);
}

export interface FixtureManifest {
  installCommand: string;
  packageManager: string;
  categories?: string[];
  probeFiles?: string[];
  expectRoutingDifference?: boolean;
  skills?: Record<string, { ref?: string; exclude?: string[] }>;
}

export function fixtureDir(name: string): string {
  return path.join(EVALS_ROOT, "fixtures", name);
}

export function tasksDir(): string {
  return path.join(EVALS_ROOT, "tasks");
}

export function templateDir(fixture: string, cohort: Cohort): string {
  return path.join(TEMPLATES_ROOT, fixture, cohort);
}

export function runRoot(runId: string): string {
  return path.join(RUNS_ROOT, runId);
}

export function recordPath(
  runRootDir: string,
  taskId: string,
  cohort: Cohort,
  rep: number,
): string {
  return path.join(runRootDir, taskId, cohort, String(rep), "record.json");
}

export function recordDir(
  runRootDir: string,
  taskId: string,
  cohort: Cohort,
  rep: number,
): string {
  return path.dirname(recordPath(runRootDir, taskId, cohort, rep));
}

export async function readJson<T>(file: string): Promise<T> {
  return (await fs.readJson(file)) as T;
}

export async function writeJson(file: string, value: unknown): Promise<void> {
  await fs.ensureDir(path.dirname(file));
  await fs.writeJson(file, value, { spaces: 2 });
}

export async function loadFixture(name: string): Promise<FixtureManifest> {
  const file = path.join(fixtureDir(name), "fixture.json");
  if (!(await fs.pathExists(file))) {
    throw new Error(
      `Missing fixture manifest: ${file}. The fixture builder must provide fixture.json.`,
    );
  }
  const manifest = await readJson<FixtureManifest>(file);
  if (typeof manifest.installCommand !== "string") {
    throw new Error(`${file} must declare installCommand.`);
  }
  if (typeof manifest.packageManager !== "string") {
    throw new Error(`${file} must declare packageManager.`);
  }
  return manifest;
}

export async function listFixtures(): Promise<string[]> {
  const root = path.join(EVALS_ROOT, "fixtures");
  if (!(await fs.pathExists(root))) return [];
  const entries = await fs.readdir(root, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

export async function loadTask(taskId: string): Promise<TaskDefinition> {
  const file = path.join(tasksDir(), taskId, "task.json");
  if (!(await fs.pathExists(file))) {
    throw new Error(`Task ${taskId} not found at ${file}`);
  }
  const raw = await readJson<Partial<TaskDefinition> & { id?: string }>(file);
  const id = typeof raw.id === "string" ? raw.id : taskId;
  const required = ["fixture", "title", "prompt", "testCommand"] as const;
  for (const field of required) {
    if (typeof raw[field] !== "string" || raw[field].length === 0) {
      throw new Error(`${file} must declare a non-empty ${field}.`);
    }
  }
  return {
    id,
    fixture: raw.fixture as string,
    title: raw.title as string,
    prompt: raw.prompt as string,
    testCommand: raw.testCommand as string,
    visibleTestCommand: raw.visibleTestCommand ?? "",
    timeoutSec:
      typeof raw.timeoutSec === "number" && raw.timeoutSec > 0
        ? raw.timeoutSec
        : 900,
    expectedSkills: Array.isArray(raw.expectedSkills)
      ? raw.expectedSkills.filter(
          (value): value is string => typeof value === "string",
        )
      : [],
    irrelevantSkillPatterns: Array.isArray(raw.irrelevantSkillPatterns)
      ? raw.irrelevantSkillPatterns.filter(
          (value): value is string => typeof value === "string",
        )
      : [],
  };
}

export async function listTaskIds(): Promise<string[]> {
  const root = tasksDir();
  if (!(await fs.pathExists(root))) return [];
  const entries = await fs.readdir(root, { withFileTypes: true });
  return entries
    .filter(
      (entry) =>
        entry.isDirectory() &&
        fs.existsSync(path.join(root, entry.name, "task.json")),
    )
    .map((entry) => entry.name)
    .sort();
}

export async function resolveTaskIds(options: {
  tasks?: string;
  plan?: string;
}): Promise<string[]> {
  if (options.plan) {
    const planFile = path.resolve(options.plan);
    if (!(await fs.pathExists(planFile))) {
      throw new Error(`Plan file not found: ${planFile}`);
    }
    const raw = await readJson<unknown>(planFile);
    const ids = planTaskIds(raw);
    if (ids.length === 0) throw new Error(`No tasks in plan: ${planFile}`);
    return [...new Set(ids)];
  }
  if (options.tasks === "all") {
    const ids = await listTaskIds();
    if (ids.length === 0) throw new Error(`No tasks found under ${tasksDir()}`);
    return ids;
  }
  throw new Error("Pass --plan <file> or --tasks all.");
}

function planTaskIds(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.flatMap((entry) => {
      if (typeof entry === "string") return [entry];
      if (entry && typeof entry === "object" && "id" in entry) {
        const id = (entry as { id?: unknown }).id;
        return typeof id === "string" ? [id] : [];
      }
      return [];
    });
  }
  if (raw && typeof raw === "object") {
    const object = raw as {
      tasks?: unknown;
      taskIds?: unknown;
      plan?: unknown;
      blocks?: unknown;
    };
    if (Array.isArray(object.tasks)) return planTaskIds(object.tasks);
    if (Array.isArray(object.taskIds)) return planTaskIds(object.taskIds);
    if (Array.isArray(object.plan)) return planTaskIds(object.plan);
    if (Array.isArray(object.blocks)) {
      return object.blocks.flatMap((block) => {
        if (typeof block === "string") return [block];
        if (block && typeof block === "object") {
          const record = block as { taskId?: unknown; task?: unknown };
          if (typeof record.taskId === "string") return [record.taskId];
          if (typeof record.task === "string") return [record.task];
        }
        return [];
      });
    }
  }
  return [];
}

export async function loadTasksByIds(
  ids: readonly string[],
): Promise<TaskDefinition[]> {
  const out: TaskDefinition[] = [];
  for (const id of ids) out.push(await loadTask(id));
  return out;
}

export function cohortDirs(records: Array<{ cohort: Cohort }>): Cohort[] {
  return COHORTS.filter((cohort) =>
    records.some((record) => record.cohort === cohort),
  );
}
