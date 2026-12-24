import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  identifyProject,
  isSameFolder,
  readFolderIdentity,
} from "../src/retrospective/project-identity";

const execFileAsync = promisify(execFile);

const signal = new AbortController().signal;
const tempDirs: string[] = [];

async function createTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ags-retro-identity-"));
  tempDirs.push(dir);
  return dir;
}

async function runGit(
  dir: string,
  args: string[],
  extraEnv?: Record<string, string>,
): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
    {
      cwd: dir,
      env: {
        ...process.env,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: os.devNull,
        ...extraEnv,
      },
    },
  );
}

async function initRepo(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  await runGit(dir, ["init", "-b", "main"]);
  await fs.writeFile(path.join(dir, "f.txt"), "x\n", "utf8");
  await runGit(dir, ["add", "."]);
  await runGit(dir, ["commit", "-m", "init"]);
}

async function readOwnGitDir(worktree: string): Promise<string> {
  const file = await fs.readFile(path.join(worktree, ".git"), "utf8");
  return file.replace(/^gitdir:\s*/, "").trim();
}

afterEach(async () => {
  for (const dir of tempDirs) {
    try {
      await fs.rm(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors in test teardown
    }
  }
  tempDirs.length = 0;
});

// These start real Git and Node processes, so the global 5 s default is too
// tight on shared CI runners.
vi.setConfig({ testTimeout: 30_000 });

describe("identifyProject", () => {
  it("gives a different ID after a clone is deleted and created again at the same path", async () => {
    const root = await createTempDir();
    const clone = path.join(root, "clone");

    await initRepo(clone);
    const dotGit = path.join(clone, ".git");
    const before = await fs.stat(dotGit, { bigint: true });
    const first = await identifyProject(clone, signal);
    expect(first).not.toBeNull();
    expect(first?.id).toMatch(/^[0-9a-f]{64}$/);

    await fs.rm(clone, { recursive: true, force: true });
    await initRepo(clone);

    const after = await fs.stat(dotGit, { bigint: true });
    const second = await identifyProject(clone, signal);
    expect(second).not.toBeNull();
    expect(second?.id).not.toBe(first?.id);

    const changed: string[] = [];
    if (before.dev !== after.dev) changed.push("device");
    if (before.ino !== after.ino) changed.push("file number");
    if (before.birthtimeNs !== after.birthtimeNs) changed.push("creation time");
    expect(changed.length).toBeGreaterThan(0);
  });

  it.skipIf(process.platform === "win32")(
    "keeps the ID when only the disk number changes, and changes it with the file number or creation time",
    async () => {
      const root = await createTempDir();
      const clone = path.join(root, "clone");
      await initRepo(clone);
      const identity = await identifyProject(clone, signal);
      if (identity === null)
        throw new Error("Expected project identity for the clone.");

      const realStat = fs.stat.bind(fs);
      const sharedGitDir = await fs.realpath(path.join(clone, ".git"));
      // macOS gives a disk a new number at every start, so only a stat that
      // reports another number may not change the ID.
      const restat = async (
        change: (stats: { dev: bigint; ino: bigint; birthtimeNs: bigint }) => {
          dev: bigint;
          ino: bigint;
          birthtimeNs: bigint;
        },
      ) => {
        const spy = vi
          .spyOn(fs, "stat")
          .mockImplementation(async (target, options) => {
            const stats = await realStat(target, options as { bigint: true });
            if (String(target) !== sharedGitDir) return stats;
            const changed = change({
              dev: stats.dev,
              ino: stats.ino,
              birthtimeNs: stats.birthtimeNs,
            });
            return new Proxy(stats, {
              get: (inner, property) =>
                property in changed
                  ? changed[property as keyof typeof changed]
                  : Reflect.get(inner, property, inner),
            }) as typeof stats;
          });
        try {
          return await identifyProject(clone, signal);
        } finally {
          spy.mockRestore();
        }
      };

      const movedDisk = await restat((stats) => ({
        ...stats,
        dev: stats.dev + 1n,
      }));
      expect(movedDisk?.id).toBe(identity.id);

      const otherFile = await restat((stats) => ({
        ...stats,
        ino: stats.ino + 1n,
      }));
      expect(otherFile?.id).not.toBe(identity.id);

      const otherBirth = await restat((stats) => ({
        ...stats,
        birthtimeNs: stats.birthtimeNs + 1_000_000n,
      }));
      expect(otherBirth?.id).not.toBe(identity.id);
    },
  );

  it("matches the documented versioned project ID hash", async () => {
    const root = await createTempDir();
    const clone = path.join(root, "clone");
    await initRepo(clone);

    const identity = await identifyProject(clone, signal);
    expect(identity).not.toBeNull();

    const sharedGitDir = await fs.realpath(path.join(clone, ".git"));
    const sharedStat = await fs.stat(sharedGitDir, { bigint: true });
    const expected = createHash("sha256")
      .update(
        JSON.stringify([
          "ags-project-1",
          sharedGitDir,
          sharedStat.ino.toString(),
          sharedStat.birthtimeNs.toString(),
        ]),
      )
      .digest("hex");
    expect(identity?.id).toBe(expected);
  });

  it("gives the same ID to a main checkout, its subfolder and its linked worktree, with a later creation time for the worktree", async () => {
    const root = await createTempDir();
    const clone = path.join(root, "clone");
    await initRepo(clone);

    const sub = path.join(clone, "packages", "app");
    await fs.mkdir(sub, { recursive: true });

    const worktree = path.join(root, "worktree");
    await runGit(clone, ["worktree", "add", "-b", "wt-branch", worktree]);

    const main = await identifyProject(clone, signal);
    const fromSub = await identifyProject(sub, signal);
    const fromWt = await identifyProject(worktree, signal);

    expect(main).not.toBeNull();
    expect(fromSub).toEqual(main);
    expect(fromWt).not.toBeNull();
    if (main === null || fromWt === null) return;

    expect(fromWt.id).toBe(main.id);
    expect(fromWt.name).toBe("clone");
    expect(fromWt.createdMs).toBeGreaterThan(main.createdMs);
  });

  it("gives different IDs and the same name to two clones with the same folder name in different places", async () => {
    const root = await createTempDir();
    const first = path.join(root, "one", "same-name");
    const second = path.join(root, "two", "same-name");
    await initRepo(first);
    await initRepo(second);

    const a = await identifyProject(first, signal);
    const b = await identifyProject(second, signal);

    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    if (a === null || b === null) return;
    expect(a.id).not.toBe(b.id);
    expect(a.name).toBe("same-name");
    expect(b.name).toBe("same-name");
  });

  it("gives another ID after a clone is moved to a different path", async () => {
    const root = await createTempDir();
    const clone = path.join(root, "clone");
    await initRepo(clone);
    const before = await identifyProject(clone, signal);

    const moved = path.join(root, "moved");
    await fs.rename(clone, moved);
    const after = await identifyProject(moved, signal);

    expect(before).not.toBeNull();
    expect(after).not.toBeNull();
    if (before === null || after === null) return;
    expect(after.id).not.toBe(before.id);
  });

  it("gives null for a bare repository, a worktree of one, a submodule and a separate Git folder", async () => {
    const root = await createTempDir();

    const seed = path.join(root, "seed");
    await initRepo(seed);

    const bare = path.join(root, "bare");
    await runGit(root, ["init", "--bare", bare]);
    await runGit(seed, ["push", bare, "main"]);
    const bareWorktree = path.join(root, "bare-worktree");
    await runGit(bare, ["worktree", "add", "--detach", bareWorktree, "main"]);
    expect(await identifyProject(bare, signal)).toBeNull();
    expect(await identifyProject(bareWorktree, signal)).toBeNull();

    const dotRoot = path.join(root, "dot-git-bare");
    await fs.mkdir(dotRoot, { recursive: true });
    const bareDotGit = path.join(dotRoot, ".git");
    await runGit(dotRoot, ["init", "--bare", bareDotGit]);
    await runGit(seed, ["push", bareDotGit, "main"]);
    const dotWorktree = path.join(dotRoot, "worktree");
    await runGit(bareDotGit, [
      "worktree",
      "add",
      "--detach",
      dotWorktree,
      "main",
    ]);
    expect(await identifyProject(dotWorktree, signal)).toBeNull();

    const dep = path.join(root, "dep");
    await initRepo(dep);
    const superRepo = path.join(root, "super-repo");
    await initRepo(superRepo);
    await runGit(superRepo, [
      "-c",
      "protocol.file.allow=always",
      "submodule",
      "add",
      dep,
      "dep",
    ]);
    expect(
      await identifyProject(path.join(superRepo, "dep"), signal),
    ).toBeNull();

    const separate = path.join(root, "separate");
    await fs.mkdir(separate, { recursive: true });
    const store = path.join(root, "store.git");
    await runGit(separate, [
      "init",
      "-b",
      "main",
      `--separate-git-dir=${store}`,
    ]);
    expect(await identifyProject(separate, signal)).toBeNull();
  });

  it("gives null for a folder outside Git, a missing folder and a file", async () => {
    const root = await createTempDir();
    const plain = path.join(root, "plain");
    await fs.mkdir(plain);

    expect(await identifyProject(plain, signal)).toBeNull();
    expect(await identifyProject(path.join(root, "gone"), signal)).toBeNull();

    const file = path.join(root, "file.txt");
    await fs.writeFile(file, "not a folder\n", "utf8");
    expect(await identifyProject(file, signal)).toBeNull();
  });

  it("treats a clone inside another clone as its own project", async () => {
    const root = await createTempDir();
    const outer = path.join(root, "outer");
    await initRepo(outer);
    const inner = path.join(outer, "inner");
    await initRepo(inner);

    const outerId = await identifyProject(outer, signal);
    const innerId = await identifyProject(inner, signal);

    expect(outerId).not.toBeNull();
    expect(innerId).not.toBeNull();
    expect(innerId?.id).not.toBe(outerId?.id);
  });

  it("gives null for a hand-written .git file that points at another clone's worktree or Git folder", async () => {
    const root = await createTempDir();
    const clone = path.join(root, "clone");
    await initRepo(clone);
    const worktree = path.join(root, "worktree");
    await runGit(clone, ["worktree", "add", "-b", "wt-branch", worktree]);

    const atWorktree = path.join(root, "fake-worktree");
    await fs.mkdir(atWorktree);
    const ownGitDir = await readOwnGitDir(worktree);
    await fs.writeFile(
      path.join(atWorktree, ".git"),
      `gitdir: ${ownGitDir}\n`,
      "utf8",
    );
    expect(await identifyProject(atWorktree, signal)).toBeNull();

    const atGitFolder = path.join(root, "fake-main");
    await fs.mkdir(atGitFolder);
    await fs.writeFile(
      path.join(atGitFolder, ".git"),
      `gitdir: ${path.join(clone, ".git")}\n`,
      "utf8",
    );
    expect(await identifyProject(atGitFolder, signal)).toBeNull();
  });

  it.skipIf(process.platform === "win32")(
    "returns null for gitdir named pipes and symbolic links",
    async () => {
      const root = await createTempDir();
      const clone = path.join(root, "clone");
      await initRepo(clone);
      const worktree = path.join(root, "worktree");
      await runGit(clone, ["worktree", "add", "-b", "wt-branch", worktree]);
      const gitDir = await readOwnGitDir(worktree);
      const pointer = path.join(gitDir, "gitdir");

      await fs.unlink(pointer);
      await execFileAsync("mkfifo", [pointer]);
      expect(await identifyProject(worktree, signal)).toBeNull();

      await fs.unlink(pointer);
      const target = path.join(root, "pointer-target");
      await fs.writeFile(target, "not a pointer");
      await fs.symlink(target, pointer);
      expect(await identifyProject(worktree, signal)).toBeNull();
    },
    4_000,
  );

  it("rejects an external Git folder that claims a clone's common directory", async () => {
    const root = await createTempDir();
    const clone = path.join(root, "clone");
    await initRepo(clone);
    const sharedGitDir = await fs.realpath(path.join(clone, ".git"));
    const fakeFolder = path.join(root, "fake-worktree");
    const fakeGitDir = path.join(root, "external-git-dir");
    await fs.mkdir(fakeFolder);
    await fs.mkdir(fakeGitDir);
    const realFakeFolder = await fs.realpath(fakeFolder);
    const realFakeGitDir = await fs.realpath(fakeGitDir);

    await fs.writeFile(
      path.join(fakeFolder, ".git"),
      `gitdir: ${realFakeGitDir}\n`,
      "utf8",
    );
    await fs.writeFile(
      path.join(realFakeGitDir, "HEAD"),
      "ref: refs/heads/main\n",
    );
    await fs.writeFile(
      path.join(realFakeGitDir, "commondir"),
      `${path.relative(realFakeGitDir, sharedGitDir)}\n`,
      "utf8",
    );
    await fs.writeFile(
      path.join(realFakeGitDir, "gitdir"),
      `${path.join(realFakeFolder, ".git")}\n`,
      "utf8",
    );

    const accepted = await runGit(fakeFolder, [
      "rev-parse",
      "--path-format=absolute",
      "--show-toplevel",
      "--absolute-git-dir",
      "--git-common-dir",
    ]);
    expect(accepted.stdout.trim().split("\n")).toEqual([
      realFakeFolder,
      realFakeGitDir,
      sharedGitDir,
    ]);
    expect(await identifyProject(fakeFolder, signal)).toBeNull();
  });

  it("gives null for a worktree folder that was moved by hand", async () => {
    const root = await createTempDir();
    const clone = path.join(root, "clone");
    await initRepo(clone);
    const worktree = path.join(root, "worktree");
    await runGit(clone, ["worktree", "add", "-b", "wt-branch", worktree]);
    expect(await identifyProject(worktree, signal)).not.toBeNull();

    const moved = path.join(root, "moved-worktree");
    await fs.rename(worktree, moved);
    expect(await identifyProject(moved, signal)).toBeNull();
  });

  it.skipIf(process.platform === "win32")(
    "gives null for a hand-made folder whose name ends in a carriage return beside a worktree",
    async () => {
      const root = await createTempDir();
      const clone = path.join(root, "clone");
      await initRepo(clone);
      const worktree = path.join(root, "wt");
      await runGit(clone, ["worktree", "add", "-b", "wt-branch", worktree]);
      expect(await identifyProject(worktree, signal)).not.toBeNull();

      const dotGitLine = await fs.readFile(path.join(worktree, ".git"), "utf8");
      const lookalike = path.join(root, "wt\r");
      await fs.mkdir(lookalike);
      await fs.writeFile(path.join(lookalike, ".git"), dotGitLine, "utf8");
      expect(await identifyProject(lookalike, signal)).toBeNull();
    },
  );

  it("does not change when GIT_DIR and GIT_WORK_TREE point at another clone", async () => {
    const root = await createTempDir();
    const clone = path.join(root, "clone");
    const other = path.join(root, "other");
    await initRepo(clone);
    await initRepo(other);
    const expected = await identifyProject(clone, signal);
    expect(expected).not.toBeNull();

    const previousDir = process.env.GIT_DIR;
    const previousWorkTree = process.env.GIT_WORK_TREE;
    process.env.GIT_DIR = path.join(other, ".git");
    process.env.GIT_WORK_TREE = other;
    try {
      expect(await identifyProject(clone, signal)).toEqual(expected);
    } finally {
      if (previousDir === undefined) delete process.env.GIT_DIR;
      else process.env.GIT_DIR = previousDir;
      if (previousWorkTree === undefined) delete process.env.GIT_WORK_TREE;
      else process.env.GIT_WORK_TREE = previousWorkTree;
    }
  });

  it("removes invisible format characters from the project name", async () => {
    const root = await createTempDir();
    const invisible = String.fromCodePoint(0x202e, 0x200b);
    const clone = path.join(root, `project${invisible}name`);
    await initRepo(clone);

    const identity = await identifyProject(clone, signal);
    expect(identity?.name).toBe("projectname");
  });

  it("handles a folder name with a space and an accent, and gives null for one with a line break", async () => {
    const root = await createTempDir();
    const accented = path.join(root, "my clone é");
    await initRepo(accented);
    const identity = await identifyProject(accented, signal);
    expect(identity).not.toBeNull();
    expect(identity?.name.normalize("NFC")).toBe("my clone é");

    const withBreak = path.join(root, "line\nbreak");
    await initRepo(withBreak);
    expect(await identifyProject(withBreak, signal)).toBeNull();
  });

  it("returns null when the file system gives no creation time", async () => {
    const root = await createTempDir();
    const clone = path.join(root, "clone");
    await initRepo(clone);

    const realStat = fs.stat;
    const spy = vi.spyOn(fs, "stat");
    spy.mockImplementation(async (candidate: unknown, options?: unknown) => {
      if (typeof candidate !== "string") {
        throw new Error("unexpected stat argument");
      }
      const wantsBigInt =
        options !== null &&
        typeof options === "object" &&
        "bigint" in options &&
        options.bigint === true;
      const st = wantsBigInt
        ? await realStat(candidate, { bigint: true })
        : await realStat(candidate);
      if (wantsBigInt) {
        return Object.assign(Object.create(Object.getPrototypeOf(st)), st, {
          birthtimeNs: 0n,
          birthtimeMs: 0,
          birthtime: new Date(0),
        });
      }
      return st;
    });

    try {
      expect(await identifyProject(clone, signal)).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });
});

describe("readFolderIdentity and isSameFolder", () => {
  it("compares the same folder as equal, also through a link, and null is never equal", async () => {
    const root = await createTempDir();
    const folder = path.join(root, "folder");
    await fs.mkdir(folder);
    const identity = await readFolderIdentity(folder);
    expect(identity).not.toBeNull();

    const link = path.join(root, "link");
    await fs.symlink(folder, link, "dir");
    const throughLink = await readFolderIdentity(link);

    expect(isSameFolder(identity, await readFolderIdentity(folder))).toBe(true);
    expect(isSameFolder(identity, throughLink)).toBe(true);
    expect(isSameFolder(null, null)).toBe(false);
    expect(isSameFolder(null, identity)).toBe(false);
    expect(isSameFolder(identity, null)).toBe(false);

    expect(await readFolderIdentity(path.join(root, "gone"))).toBeNull();
    const file = path.join(root, "file.txt");
    await fs.writeFile(file, "x\n", "utf8");
    expect(await readFolderIdentity(file)).toBeNull();
  });

  it("sees a folder created at the old path as different from the folder renamed away", async () => {
    const root = await createTempDir();
    const folder = path.join(root, "folder");
    await fs.mkdir(folder);
    const renamedAway = await readFolderIdentity(folder);
    expect(renamedAway).not.toBeNull();

    const oldPath = path.join(root, "old-folder");
    await fs.rename(folder, oldPath);
    await fs.mkdir(folder);
    const createdAtOldPath = await readFolderIdentity(folder);

    expect(createdAtOldPath).not.toBeNull();
    expect(isSameFolder(renamedAway, createdAtOldPath)).toBe(false);
    expect(await readFolderIdentity(oldPath)).toEqual(renamedAway);
  });

  it("sees another folder moved to that path as different", async () => {
    const root = await createTempDir();
    const first = path.join(root, "first");
    const second = path.join(root, "second");
    await fs.mkdir(first);
    await fs.mkdir(second);
    const firstIdentity = await readFolderIdentity(first);
    const secondIdentity = await readFolderIdentity(second);
    expect(firstIdentity).not.toBeNull();
    expect(secondIdentity).not.toBeNull();

    await fs.rm(first, { recursive: true, force: true });
    await fs.rename(second, first);
    const movedIntoPlace = await readFolderIdentity(first);

    expect(isSameFolder(firstIdentity, movedIntoPlace)).toBe(false);
    expect(isSameFolder(secondIdentity, movedIntoPlace)).toBe(true);
  });
});
