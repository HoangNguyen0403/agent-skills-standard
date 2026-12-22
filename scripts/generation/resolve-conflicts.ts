#!/usr/bin/env node
import fs from "fs-extra";

import path from "path";
import { randomUUID } from "crypto";
import { execFile, spawn } from "child_process";
import { promisify } from "util";
import {
  buildGenerationPlan,
  runIsolatedGeneration,
  type GenerationPlan,
  type IsolatedStageResult,
} from "./isolated-stage";

const execFileAsync = promisify(execFile);
const LOCK_PATH = ".skills-lock.json";
const GENERATED_SECTION_FILES = new Set([
  "AGENTS.md",
  "CLAUDE.md",
  "README.md",
  "cli/README.md",
  "server/AGENTS.md",
  "skills/README.md",
]);
const SECTION_START = "<!-- SKILLS_INDEX_START -->";
const SECTION_END = "<!-- SKILLS_INDEX_END -->";

type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;
type JsonObject = { [key: string]: JsonValue };

export interface ConflictClassification {
  generatedPaths: string[];
  metadataPath: string | null;
  blockedPaths: string[];
}

export function classifyConflictPaths(
  paths: string[],
  plan: GenerationPlan,
  conflictContents: ReadonlyMap<string, string> = new Map(),
  oursContents: ReadonlyMap<string, string> = new Map(),
): ConflictClassification {
  const planned = new Set(plan.declaredFiles);
  const generatedPaths: string[] = [];
  const blockedPaths: string[] = [];
  let metadataPath: string | null = null;
  for (const file of [...new Set(paths)].sort()) {
    if (file === "skills/metadata.json" && planned.has(file)) {
      metadataPath = file;
      continue;
    }
    if (
      !planned.has(file) ||
      !isConflictInsideGeneratedSection(
        file,
        conflictContents.get(file),
        oursContents.get(file),
      )
    ) {
      blockedPaths.push(file);
      continue;
    }
    generatedPaths.push(file);
  }
  return { generatedPaths, metadataPath, blockedPaths };
}

function isConflictInsideGeneratedSection(
  file: string,
  content: string | undefined,
  ours: string | undefined,
): boolean {
  if (!GENERATED_SECTION_FILES.has(file)) return true;
  if (content === undefined || ours === undefined) return false;
  const start = content.indexOf(SECTION_START);
  const end = content.indexOf(SECTION_END, start + SECTION_START.length);
  const oursStart = ours.indexOf(SECTION_START);
  const oursEnd = ours.indexOf(SECTION_END, oursStart + SECTION_START.length);
  if (start < 0 || end < 0 || oursStart < 0 || oursEnd < 0) return false;
  const left = content.slice(0, start);
  const generated = content.slice(start, end + SECTION_END.length);
  const right = content.slice(end + SECTION_END.length);
  return (
    left === ours.slice(0, oursStart) &&
    right === ours.slice(oursEnd + SECTION_END.length) &&
    !containsConflict(left) &&
    containsConflict(generated) &&
    !containsConflict(right)
  );
}

function containsConflict(content: string): boolean {
  return /^(<<<<<<<|=======|>>>>>>>)(?: |$)/m.test(content);
}

const MISSING = Symbol("missing");
type MaybeJson = JsonValue | typeof MISSING;

export function mergeMetadataStages(
  base: JsonValue,
  ours: JsonValue,
  theirs: JsonValue,
): { value: JsonValue; conflicts: string[] } {
  const conflicts: string[] = [];
  const value = mergeValue(base, ours, theirs, [], conflicts);
  return { value: value === MISSING ? null : value, conflicts };
}

function mergeValue(
  base: MaybeJson,
  ours: MaybeJson,
  theirs: MaybeJson,
  keyPath: string[],
  conflicts: string[],
): MaybeJson {
  const key = keyPath.at(-1);
  if (key === "token_metrics") return ours;
  if (isObject(ours) && isObject(theirs)) {
    const result: JsonObject = {};
    for (const child of [
      ...Object.keys(ours),
      ...Object.keys(theirs).filter((item) => !(item in ours)),
    ]) {
      const merged = mergeValue(
        property(base, child),
        property(ours, child),
        property(theirs, child),
        [...keyPath, child],
        conflicts,
      );
      if (merged !== MISSING) result[child] = merged;
    }
    return result;
  }
  if (jsonEqual(ours, theirs) || jsonEqual(base, theirs)) return ours;
  if (jsonEqual(base, ours)) return theirs;
  if (
    key === "last_updated" &&
    typeof ours === "string" &&
    typeof theirs === "string"
  ) {
    return ours > theirs ? ours : theirs;
  }
  conflicts.push(keyPath.join("."));
  return ours;
}

function property(value: MaybeJson, key: string): MaybeJson {
  return isObject(value) && Object.hasOwn(value, key) ? value[key] : MISSING;
}

function isObject(value: MaybeJson): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function jsonEqual(left: MaybeJson, right: MaybeJson): boolean {
  if (left === MISSING || right === MISSING) return left === right;
  return JSON.stringify(left) === JSON.stringify(right);
}

interface GitEntry {
  mode: string;
  hash: string;
  stage: string;
  file: string;
}

interface Generator {
  (options: {
    repoRoot: string;
    adoptBase?: string;
    checkOnly?: boolean;
  }): Promise<IsolatedStageResult>;
}
type PlanBuilder = (repoRoot: string) => Promise<GenerationPlan>;

export async function resolveConflicts(
  repoRoot: string,
  generator: Generator = runIsolatedGeneration,
  planBuilder: PlanBuilder = buildGenerationPlan,
): Promise<number> {
  const root = await fs.realpath(path.resolve(repoRoot));
  const git = (args: string[]) => gitOutput(root, args);
  const gitRoot = (await git(["rev-parse", "--show-toplevel"])).trim();
  if (path.resolve(gitRoot) !== root) {
    console.error("Refusing: run this command from the repository root.");
    return 1;
  }
  if (!(await isRebase(root, git))) {
    console.error(
      "Refusing: no rebase is in progress (merge and cherry-pick are unsupported).",
    );
    return 1;
  }
  const unmerged = await git(["diff", "--name-only", "--diff-filter=U", "-z"]);
  const paths = unmerged.split("\0").filter(Boolean);
  if (paths.length === 0) {
    console.error("Refusing: no unmerged paths.");
    return 1;
  }

  const plan = await planBuilder(root);
  const entries = parseUnmergedEntries(await git(["ls-files", "-u", "-z"]));
  const stage2Files = new Set(
    entries.filter(({ stage }) => stage === "2").map(({ file }) => file),
  );
  const conflictContents = new Map<string, string>();
  const oursContents = new Map<string, string>();
  const worktreeSnapshots = new Map<string, Buffer | null>();
  for (const file of paths) {
    try {
      const bytes = await fs.readFile(path.join(root, file));
      worktreeSnapshots.set(file, bytes);
      if (GENERATED_SECTION_FILES.has(file)) {
        conflictContents.set(file, bytes.toString("utf8"));
        if (stage2Files.has(file))
          oursContents.set(file, await git(["show", `:2:${file}`]));
      }
    } catch (error: unknown) {
      if (!isMissingFile(error)) throw error;
      worktreeSnapshots.set(file, null);
    }
  }
  const classification = classifyConflictPaths(
    paths,
    plan,
    conflictContents,
    oursContents,
  );
  const metadata = classification.metadataPath
    ? await readMetadataStages(root, classification.metadataPath)
    : null;
  const metadataWorktree = classification.metadataPath
    ? worktreeSnapshots.get(classification.metadataPath)
    : undefined;
  const editedMetadata =
    metadata !== null &&
    metadata.conflicts.length === 0 &&
    metadataWorktree !== null &&
    metadataWorktree !== undefined &&
    hasHandEditedMetadata(
      metadataWorktree.toString("utf8"),
      metadata.ours,
      metadata.theirs,
    );
  const blockers = [
    ...(editedMetadata && classification.metadataPath
      ? [
          `Edited by hand: ${classification.metadataPath} (finish it and run git add first)`,
        ]
      : []),
    ...(metadata?.conflicts.length
      ? [
          `Hand-written metadata fields conflict: ${metadata.conflicts.join(", ")}`,
        ]
      : []),
    ...(classification.blockedPaths.length
      ? [
          `Hand-written or unsupported conflicts: ${classification.blockedPaths.join(", ")}`,
        ]
      : []),
  ];
  if (blockers.length) {
    console.error(`Refusing: ${blockers.join("; ")}`);
    return 1;
  }

  const head = (await git(["rev-parse", "HEAD"])).trim();
  const lock = path.join(root, LOCK_PATH);
  const lockAside = path.join(
    root,
    "artifacts",
    `rebase-lock-${randomUUID()}`,
    LOCK_PATH,
  );
  const hadLock = await fs.pathExists(lock);
  let lockMoved = false;
  let rollbackTree: string | null = null;
  const publishedPaths = new Set<string>();
  try {
    if (hadLock) {
      await fs.ensureDir(path.dirname(lockAside));
      await fs.move(lock, lockAside);
      lockMoved = true;
    }
    for (const file of classification.generatedPaths)
      await git(["checkout", "--ours", "--", file]);
    if (metadata && classification.metadataPath) {
      await fs.writeFile(
        path.join(root, classification.metadataPath),
        `${JSON.stringify(metadata.value, null, 2)}\n`,
      );
    }
    const stagePaths = [
      ...classification.generatedPaths,
      ...(classification.metadataPath ? [classification.metadataPath] : []),
    ];
    for (const file of stagePaths) await git(["add", "--", file]);
    const remainingEntries = parseUnmergedEntries(
      await git(["ls-files", "-u", "-z"]),
    );
    if (remainingEntries.length) {
      throw new Error(
        `Could not stage resolved conflict paths: ${[...new Set(remainingEntries.map(({ file }) => file))].join(", ")}`,
      );
    }

    rollbackTree = (await git(["write-tree"])).trim();
    const adopted = await generator({ repoRoot: root, adoptBase: head });
    rememberPublishedFiles(adopted, publishedPaths);
    if (!adopted.success)
      throw new Error(
        `Generator refused: ${adopted.error}; log: ${adopted.logPath}`,
      );
    await stagePublishedFiles(git, adopted.copiedBackFiles);
    const regenerated = await generator({ repoRoot: root });
    rememberPublishedFiles(regenerated, publishedPaths);
    if (!regenerated.success)
      throw new Error(
        `Generator refused: ${regenerated.error}; log: ${regenerated.logPath}`,
      );
    await stagePublishedFiles(git, regenerated.copiedBackFiles);
    const checked = await generator({ repoRoot: root, checkOnly: true });
    rememberPublishedFiles(checked, publishedPaths);
    if (!checked.success)
      throw new Error(
        `Generator check failed: ${checked.error}; log: ${checked.logPath}`,
      );
    if (lockMoved) {
      await fs.remove(lockAside);
      lockMoved = false;
    }
    console.log("Generated conflicts resolved. Next: git rebase --continue");
    console.log("After the rebase: pnpm generate-indices");
    return 0;
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : String(error));
    if (rollbackTree && publishedPaths.size) {
      await restorePublishedFiles(git, root, rollbackTree, [...publishedPaths]);
    }
    await restoreConflictEntries(root, entries, worktreeSnapshots);
    if (lockMoved) {
      await fs.move(lockAside, lock, { overwrite: true });
      lockMoved = false;
    } else if (!hadLock) {
      await fs.remove(lock);
    }
    return 1;
  } finally {
    if (lockMoved) await fs.move(lockAside, lock, { overwrite: true });
    await fs.remove(path.dirname(lockAside));
  }
}

function rememberPublishedFiles(
  result: IsolatedStageResult,
  publishedPaths: Set<string>,
): void {
  for (const file of result.copiedBackFiles) {
    if (file !== LOCK_PATH) publishedPaths.add(file);
  }
}

async function stagePublishedFiles(
  git: (args: string[]) => Promise<string>,
  files: string[],
): Promise<void> {
  for (const file of files) {
    if (file !== LOCK_PATH) await git(["add", "--", file]);
  }
}

async function restorePublishedFiles(
  git: (args: string[]) => Promise<string>,
  root: string,
  tree: string,
  files: string[],
): Promise<void> {
  const treePaths = new Set(
    (await git(["ls-tree", "-r", "--name-only", "-z", tree]))
      .split("\0")
      .filter(Boolean),
  );
  for (const file of files) {
    if (treePaths.has(file)) {
      await git([
        "restore",
        `--source=${tree}`,
        "--staged",
        "--worktree",
        "--",
        file,
      ]);
    } else {
      const indexed = await git(["ls-files", "-z", "--", file]);
      if (indexed) await git(["rm", "-f", "--cached", "--", file]);
      await fs.remove(path.join(root, file));
    }
  }
}
async function readMetadataStages(
  root: string,
  file: string,
): Promise<{
  value: JsonValue;
  conflicts: string[];
  ours: JsonValue;
  theirs: JsonValue;
}> {
  const stageTexts = await Promise.all(
    [1, 2, 3].map(async (stage) =>
      gitOutput(root, ["show", `:${stage}:${file}`]),
    ),
  );
  const [base, ours, theirs] = stageTexts.map(
    (text) => JSON.parse(text) as JsonValue,
  );
  return {
    ...mergeMetadataStages(base, ours, theirs),
    ours,
    theirs,
  };
}

function hasHandEditedMetadata(
  workingCopy: string,
  ours: JsonValue,
  theirs: JsonValue,
): boolean {
  const [oursText, theirsText] = splitMetadataConflictVersions(workingCopy);
  return (
    !isUneditedVersion(oursText, ours, theirs) ||
    !isUneditedVersion(theirsText, ours, theirs)
  );
}

function isUneditedVersion(
  text: string,
  ours: JsonValue,
  theirs: JsonValue,
): boolean {
  try {
    const value = JSON.parse(text) as JsonValue;
    // JSON.parse drops the first of duplicate object keys.
    return (
      `${JSON.stringify(value, null, 2)}\n` === text &&
      isExplainedMetadataValue(value, ours, theirs)
    );
  } catch {
    return false;
  }
}

function splitMetadataConflictVersions(content: string): [string, string] {
  const ours: string[] = [];
  const theirs: string[] = [];
  let section: "shared" | "ours" | "base" | "theirs" = "shared";
  for (const line of content.split(/\r?\n/)) {
    if (line.startsWith("<<<<<<<")) section = "ours";
    else if (line.startsWith("|||||||")) section = "base";
    else if (line.startsWith("=======")) section = "theirs";
    else if (line.startsWith(">>>>>>>")) section = "shared";
    else if (section === "shared") {
      ours.push(line);
      theirs.push(line);
    } else if (section === "ours") ours.push(line);
    else if (section === "theirs") theirs.push(line);
  }
  return [ours.join("\n"), theirs.join("\n")];
}

function isExplainedMetadataValue(
  value: MaybeJson,
  ours: MaybeJson,
  theirs: MaybeJson,
  key?: string,
): boolean {
  if (
    key === "token_metrics" ||
    jsonEqual(value, ours) ||
    jsonEqual(value, theirs)
  )
    return true;
  if (!isObject(value) || (!isObject(ours) && !isObject(theirs))) return false;
  const keys = new Set([
    ...Object.keys(value),
    ...(isObject(ours) ? Object.keys(ours) : []),
    ...(isObject(theirs) ? Object.keys(theirs) : []),
  ]);
  return [...keys].every((child) =>
    isExplainedMetadataValue(
      property(value, child),
      property(ours, child),
      property(theirs, child),
      child,
    ),
  );
}

function parseUnmergedEntries(output: string): GitEntry[] {
  return output
    .split("\0")
    .filter(Boolean)
    .map((record) => {
      const tab = record.indexOf("\t");
      const [mode, hash, stage] = record.slice(0, tab).split(" ");
      return { mode, hash, stage, file: record.slice(tab + 1) };
    });
}

async function restoreConflictEntries(
  root: string,
  entries: GitEntry[],
  snapshots: ReadonlyMap<string, Buffer | null>,
): Promise<void> {
  if (entries.length === 0) return;
  const paths = [...new Set(entries.map(({ file }) => file))];
  const zeroHash = "0".repeat(entries[0]?.hash.length ?? 40);
  const removals = paths.map((file) => `0 ${zeroHash}\t${file}\0`).join("");
  const stageRecords = entries
    .map(({ mode, hash, stage, file }) => `${mode} ${hash} ${stage}\t${file}\0`)
    .join("");
  const indexData = removals + stageRecords;
  await new Promise<void>((resolve, reject) => {
    const child = spawn("git", ["update-index", "-z", "--index-info"], {
      cwd: root,
    });
    child.once("error", reject);
    child.once("close", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`git update-index exited ${code}`)),
    );
    child.stdin.end(indexData);
  });
  for (const [file, bytes] of snapshots) {
    const destination = path.join(root, file);
    if (bytes === null) await fs.remove(destination);
    else {
      await fs.ensureDir(path.dirname(destination));
      await fs.writeFile(destination, bytes);
    }
  }
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

async function isRebase(
  root: string,
  git: (args: string[]) => Promise<string>,
): Promise<boolean> {
  const mergePath = (
    await git(["rev-parse", "--git-path", "rebase-merge"])
  ).trim();
  if (await fs.pathExists(path.resolve(root, mergePath))) return true;
  const applyMarker = (
    await git(["rev-parse", "--git-path", "rebase-apply/rebasing"])
  ).trim();
  return fs.pathExists(path.resolve(root, applyMarker));
}

async function gitOutput(root: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return stdout;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename)
) {
  resolveConflicts(process.cwd())
    .then((code) => process.exit(code))
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    });
}
