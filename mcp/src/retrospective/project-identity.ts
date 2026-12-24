import { createHash } from "node:crypto";
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import path from "node:path";
import { runGitCommand } from "./git-command";

const WORKTREE_POINTER_READ_FLAGS =
  fs.constants.O_RDONLY |
  (fs.constants.O_NOFOLLOW ?? 0) |
  (fs.constants.O_NONBLOCK ?? 0);

const MAX_FOLDER_LENGTH = 1024;
const MAX_GITDIR_BYTES = 4096;
const PROJECT_HASH_PREFIX = "ags-project-1";
const MAX_NAME_LENGTH = 100;

const CONTROL_OR_FORMAT_REGEX = /[\p{Cc}\p{Cf}]/gu;

export type ProjectIdentity = {
  readonly id: string;
  readonly name: string;
  readonly createdMs: number;
};

export type FolderIdentity = {
  readonly dev: bigint;
  readonly ino: bigint;
};

function isFolderArgument(folder: unknown): folder is string {
  return (
    typeof folder === "string" &&
    path.isAbsolute(folder) &&
    folder.length <= MAX_FOLDER_LENGTH &&
    !folder.includes("\0")
  );
}

async function resolveOwnedRealFolder(folder: string): Promise<string | null> {
  try {
    const real = await fsPromises.realpath(folder);
    const st = await fsPromises.stat(real);
    if (!st.isDirectory()) {
      return null;
    }
    if (process.platform !== "win32" && typeof process.getuid === "function") {
      if (st.uid !== process.getuid()) {
        return null;
      }
    }
    return real;
  } catch {
    return null;
  }
}

async function readGitLocation(
  folder: string,
  signal: AbortSignal,
): Promise<{ top: string; ownGitDir: string; sharedGitDir: string } | null> {
  const result = await runGitCommand(
    folder,
    [
      "rev-parse",
      "--path-format=absolute",
      "--show-toplevel",
      "--absolute-git-dir",
      "--git-common-dir",
    ],
    signal,
  );
  if (result.exitCode !== 0) {
    return null;
  }
  const lines = result.stdout.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  if (lines.length !== 3) {
    return null;
  }
  const [top, ownGitDir, sharedGitDir] = await Promise.all(
    lines.map((line) => fsPromises.realpath(line)),
  );
  return { top, ownGitDir, sharedGitDir };
}

async function isBareRepository(
  folder: string,
  signal: AbortSignal,
): Promise<boolean | null> {
  const result = await runGitCommand(
    folder,
    ["config", "--type=bool", "--get", "core.bare"],
    signal,
  );
  if (result.exitCode === 1) {
    return false;
  }
  if (result.exitCode !== 0) {
    return null;
  }
  const value = result.stdout.trim();
  if (value === "true") {
    return true;
  }
  if (value === "false") {
    return false;
  }
  return null;
}

async function matchesRealFolder(
  candidate: string,
  expected: string,
): Promise<boolean> {
  try {
    const st = await fsPromises.lstat(candidate, { bigint: true });
    if (!st.isDirectory()) {
      return false;
    }
    return (await fsPromises.realpath(candidate)) === expected;
  } catch {
    return false;
  }
}

async function isPlainFile(candidate: string): Promise<boolean> {
  try {
    const st = await fsPromises.lstat(candidate, { bigint: true });
    return st.isFile();
  } catch {
    return false;
  }
}

async function readWorktreePointer(ownGitDir: string): Promise<string | null> {
  try {
    const handle = await fsPromises.open(
      path.join(ownGitDir, "gitdir"),
      WORKTREE_POINTER_READ_FLAGS,
    );
    try {
      if (!(await handle.stat()).isFile()) return null;
      const buffer = Buffer.alloc(MAX_GITDIR_BYTES + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      if (bytesRead > MAX_GITDIR_BYTES) return null;
      const content = buffer.subarray(0, bytesRead).toString("utf8");
      const named = content.endsWith("\n") ? content.slice(0, -1) : content;
      return named === "" ? null : path.resolve(ownGitDir, named);
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}

function toProjectName(folderName: string): string {
  const cleaned = folderName.replace(CONTROL_OR_FORMAT_REGEX, "");
  const limited = Array.from(cleaned).slice(0, MAX_NAME_LENGTH).join("");
  return limited.length > 0 ? limited : "unnamed";
}

/**
 * Finds the project a folder belongs to, or null when anything is unclear.
 *
 * A project is one Git clone and its registered worktrees. The ID is a hash of
 * the shared Git folder's real path, file number and creation time. The device
 * number stays out: macOS can give a disk a new one at every start, and text
 * would be off for every project without a word.
 */
export async function identifyProject(
  folder: string,
  signal: AbortSignal,
): Promise<ProjectIdentity | null> {
  try {
    if (!isFolderArgument(folder) || signal.aborted) {
      return null;
    }
    const realFolder = await resolveOwnedRealFolder(folder);
    if (realFolder === null) {
      return null;
    }

    const location = await readGitLocation(realFolder, signal);
    if (location === null) {
      return null;
    }
    const { top, ownGitDir, sharedGitDir } = location;

    const bare = await isBareRepository(realFolder, signal);
    if (bare !== false) {
      return null;
    }

    const sharedLinkStat = await fsPromises.lstat(sharedGitDir, {
      bigint: true,
    });
    if (
      !sharedLinkStat.isDirectory() ||
      path.basename(sharedGitDir) !== ".git"
    ) {
      return null;
    }

    const isMainCheckout = ownGitDir === sharedGitDir;
    if (isMainCheckout) {
      if (!(await matchesRealFolder(path.join(top, ".git"), sharedGitDir))) {
        return null;
      }
    } else {
      if (path.dirname(ownGitDir) !== path.join(sharedGitDir, "worktrees")) {
        return null;
      }
      if (!(await isPlainFile(path.join(top, ".git")))) {
        return null;
      }
      const pointer = await readWorktreePointer(ownGitDir);
      if (pointer === null) {
        return null;
      }
      const [pointerReal, topDotGitReal] = await Promise.all([
        fsPromises.realpath(pointer),
        fsPromises.realpath(path.join(top, ".git")),
      ]);
      if (pointerReal !== topDotGitReal) {
        return null;
      }
    }

    const sharedStat = await fsPromises.stat(sharedGitDir, { bigint: true });
    const ownStat = isMainCheckout
      ? sharedStat
      : await fsPromises.stat(ownGitDir, { bigint: true });
    if (sharedStat.birthtimeNs <= 0n || ownStat.birthtimeNs <= 0n) {
      return null;
    }

    const id = createHash("sha256")
      .update(
        JSON.stringify([
          PROJECT_HASH_PREFIX,
          sharedGitDir,
          sharedStat.ino.toString(),
          sharedStat.birthtimeNs.toString(),
        ]),
      )
      .digest("hex");

    return {
      id,
      name: toProjectName(path.basename(path.dirname(sharedGitDir))),
      createdMs: Number(ownStat.birthtimeNs / 1_000_000n),
    };
  } catch {
    return null;
  }
}

/**
 * Reads the device and file number of a folder, following links.
 *
 * A missing folder, or something that is not a folder, gives null.
 */
export async function readFolderIdentity(
  folder: string,
): Promise<FolderIdentity | null> {
  try {
    const st = await fsPromises.stat(folder, { bigint: true });
    if (!st.isDirectory()) {
      return null;
    }
    return { dev: st.dev, ino: st.ino };
  } catch {
    return null;
  }
}

export function isSameFolder(
  left: FolderIdentity | null,
  right: FolderIdentity | null,
): boolean {
  if (left === null || right === null) {
    return false;
  }
  return left.dev === right.dev && left.ino === right.ino;
}
