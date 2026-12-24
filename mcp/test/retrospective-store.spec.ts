import { rmSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { NodeKey } from "../src/retrospective/contracts";
import {
  assertDirectoryIdentity,
  assertDirectoryIdentities,
  decodeWindowsHelperResponse,
  encodeWindowsHelperRequest,
  ensurePrivateDirectory,
  ensurePrivateRoot,
  ensureWindowsPrivateRoot,
  ensureWindowsPrivateStoreLayout,
  removePrivateTree,
  resolveWindowsHelperPath,
  setWindowsHelperSpawnForTests,
  windowsPowerShellEnvironment,
  windowsPowerShellPath,
  writePrivateFileAtomic,
  type WindowsHelperSpawn,
} from "../src/retrospective/platform-private";
import {
  CLAIM_STALE_MS,
  STORE_LIMITS,
  STORE_LOCK_TIMEOUT_MS,
  StoreError,
  acquirePreparation,
  cancelRun,
  claimRun,
  deleteSession,
  latestPublishedBySession,
  listPublished,
  prepareStore,
  publishRun,
  resolveArtifact,
  resolvePublishedPreparation,
  sessionToken,
  waitForPublishedPreparation,
  whileNobodyPublishes,
  withSessionLock,
  type PublishArtifact,
  type StoreLayout,
} from "../src/retrospective/store";

const MAIN: NodeKey = { hostId: "host-main", sessionId: "main-session" };
const OTHER_MAIN: NodeKey = {
  hostId: "host-other",
  sessionId: "other-session",
};
const roots: string[] = [];
const ORIGINAL_SYSTEM_ROOT = process.env.SystemRoot;
const ORIGINAL_PLATFORM = process.platform;

function installFakeWindowsHelper(spawner: WindowsHelperSpawn): void {
  process.env.SystemRoot = path.parse(process.cwd()).root;
  setWindowsHelperSpawnForTests(spawner, "/fake/windows-private.ps1");
}

async function privateFixtureRoot(): Promise<string> {
  const realTmp = await fs.realpath(os.tmpdir());
  const dir = await fs.mkdtemp(path.join(realTmp, "ags-store-"));
  roots.push(dir);
  return dir;
}

/** Lock tokens are 32 hex digits: they become part of a file name. */
const RIGHT_A = "a".repeat(32);
const RIGHT_B = "b".repeat(32);
const RIGHT_C = "c".repeat(32);
const RIGHT_D = "d".repeat(32);

/** The pid of a process that has already ended. */
function endedProcess(): number {
  const finished = spawnSync(process.execPath, ["-e", ""], {
    encoding: "utf8",
  });
  expect(finished.status).toBe(0);
  if (finished.pid === null) throw new Error("No pid for the finished child.");
  return finished.pid;
}

/** A record in the shape a lock and the files that carry its takeover write. */
async function writeRecord(
  filePath: string,
  token: string,
  pid: number,
): Promise<void> {
  await fs.writeFile(
    filePath,
    JSON.stringify({
      schemaVersion: 1,
      token,
      pid,
      at: new Date().toISOString(),
    }),
    { mode: 0o600 },
  );
}

async function outsideDirectory(prefix: string): Promise<string> {
  const realTmp = await fs.realpath(os.tmpdir());
  const dir = await fs.mkdtemp(path.join(realTmp, `ags-${prefix}-`));
  roots.push(dir);
  return dir;
}

afterEach(async () => {
  Object.defineProperty(process, "platform", {
    value: ORIGINAL_PLATFORM,
    configurable: true,
  });
  setWindowsHelperSpawnForTests(null);
  if (ORIGINAL_SYSTEM_ROOT === undefined) delete process.env.SystemRoot;
  else process.env.SystemRoot = ORIGINAL_SYSTEM_ROOT;
  vi.useRealTimers();
  for (const dir of roots.splice(0))
    await fs.rm(dir, { recursive: true, force: true });
});

function safeArtifacts(tag: string): PublishArtifact[] {
  return [
    {
      artifactId: `artifact-${tag}-report`,
      kind: "report",
      content: `# Retrospective ${tag}\n`,
    },
    {
      artifactId: `artifact-${tag}-session`,
      kind: "session",
      content: JSON.stringify({ schemaVersion: 1, tag }),
    },
  ];
}

async function publishedIds(root: string): Promise<string[]> {
  const page = await listPublished(root, { limit: 100 });
  return page.entries.map((entry) => entry.artifactId);
}

async function allNames(root: string): Promise<string[]> {
  const names: string[] = [];
  const walk = async (directory: string): Promise<void> => {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      names.push(entry.name);
      if (entry.isDirectory()) await walk(path.join(directory, entry.name));
    }
  };
  await walk(root);
  return names;
}

async function treeBytes(directory: string): Promise<number> {
  let total = 0;
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    const stats = await fs.lstat(full);
    if (stats.isDirectory()) total += await treeBytes(full);
    else if (stats.isFile()) total += Number(stats.size);
  }
  return total;
}

function storeErrorFrom(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return null;
}

type FakeHelperItem = {
  path: string;
  mode: string;
  itemKind?: string;
};

type FakeHelperRequest = { id: number; items: FakeHelperItem[] };

class FakeHelperChild extends EventEmitter {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  killed = false;

  kill(): boolean {
    this.killed = true;
    this.emit("close", 0);
    return true;
  }
}

type FakeHelper = {
  readonly child: ChildProcessWithoutNullStreams;
  readonly raw: FakeHelperChild;
  readonly requests: FakeHelperRequest[];
  setResponder(responder: (request: FakeHelperRequest) => unknown | null): void;
  respondNow(response: unknown): void;
};

function fakeWindowsHelper(): FakeHelper {
  const raw = new FakeHelperChild();
  const requests: FakeHelperRequest[] = [];
  let responder: (request: FakeHelperRequest) => unknown | null = () => null;
  raw.stdin.setEncoding("utf8");
  let buffer = "";
  raw.stdin.on("data", (chunk: string) => {
    buffer += chunk;
    for (;;) {
      const newline = buffer.indexOf("\n");
      if (newline < 0) break;
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      if (line.length === 0) continue;
      const request = JSON.parse(line) as FakeHelperRequest;
      requests.push(request);
      const response = responder(request);
      if (response !== null) raw.stdout.write(`${JSON.stringify(response)}\n`);
    }
  });
  return {
    child: raw as unknown as ChildProcessWithoutNullStreams,
    raw,
    requests,
    setResponder(next) {
      responder = next;
    },
    respondNow(response) {
      raw.stdout.write(`${JSON.stringify(response)}\n`);
    },
  };
}

function respondOk(request: FakeHelperRequest): {
  id: number;
  results: Array<{ ok: true }>;
} {
  return {
    id: request.id,
    results: request.items.map(() => ({ ok: true as const })),
  };
}

describe("private store claims and publication", () => {
  it("creates owner-private storage and an unguessable claim", async () => {
    const root = await privateFixtureRoot();
    const claim = await claimRun(root, MAIN, "cp-1");
    expect(claim.runId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(claim.claimToken).toMatch(/^[0-9a-f]{64}$/);
    if (process.platform !== "win32")
      expect((await fs.lstat(root)).mode & 0o777).toBe(0o700);
    const sessions = await fs.readdir(path.join(root, "sessions"));
    expect(sessions).toEqual([sessionToken(MAIN)]);
    const sessionDir = path.join(root, "sessions", sessions[0]);
    if (process.platform !== "win32") {
      expect((await fs.lstat(sessionDir)).mode & 0o777).toBe(0o700);
      const claimFile = path.join(root, "claims", `${sessionToken(MAIN)}.json`);
      expect((await fs.lstat(claimFile)).mode & 0o777).toBe(0o600);
    }
  });

  it("returns the same active run to simultaneous claims", async () => {
    const root = await privateFixtureRoot();
    const [first, second] = await Promise.all([
      claimRun(root, MAIN, "cp-1"),
      claimRun(root, MAIN, "cp-1"),
    ]);
    expect(second.runId).toBe(first.runId);
    expect(second.claimToken).toBe(first.claimToken);
    await expect(claimRun(root, MAIN, "cp-2")).rejects.toMatchObject({
      code: "RUN_ACTIVE",
    });
  });

  it("publishes one immutable generation and resolves only validated paths", async () => {
    const root = await privateFixtureRoot();
    const claim = await claimRun(root, MAIN, "cp-1");
    const result = await publishRun(claim, safeArtifacts("one"));
    expect(result.status).toBe("complete");
    expect(await publishedIds(root)).toEqual(result.artifactIds);
    const resolved = await resolveArtifact(root, result.artifactIds[0]);
    expect(resolved.kind).toBe("report");
    if (process.platform !== "win32")
      expect((await fs.lstat(resolved.absolutePath)).mode & 0o777).toBe(0o600);
    expect(await fs.readFile(resolved.absolutePath, "utf8")).toContain(
      "Retrospective one",
    );
    const names = await allNames(root);
    expect(names.some((name) => name.includes(MAIN.hostId))).toBe(false);
    expect(names.some((name) => name.includes(MAIN.sessionId))).toBe(false);
    const pointer = (
      await fs.readFile(path.join(root, "index", "current"), "utf8")
    ).trim();
    const indexBody = await fs.readFile(
      path.join(root, "index", "generations", pointer),
      "utf8",
    );
    expect(indexBody).not.toContain("Retrospective one");
    await expect(
      publishRun(claim, safeArtifacts("again")),
    ).rejects.toMatchObject({ code: "CLAIM_CONSUMED" });
    await expect(claimRun(root, MAIN, "cp-1")).rejects.toMatchObject({
      code: "RUN_ALREADY_PUBLISHED",
    });
    expect(await publishedIds(root)).toEqual(result.artifactIds);
  });

  it("cancels a claim and never lets it publish", async () => {
    const root = await privateFixtureRoot();
    const claim = await claimRun(root, MAIN, "cp-1");
    await cancelRun(claim);
    await expect(
      publishRun(claim, safeArtifacts("canceled")),
    ).rejects.toMatchObject({ code: "CLAIM_REVOKED" });
    expect(await publishedIds(root)).toEqual([]);
    const retry = await claimRun(root, MAIN, "cp-1");
    expect(retry.runId).not.toBe(claim.runId);
    const result = await publishRun(retry, safeArtifacts("retry"));
    expect(await publishedIds(root)).toEqual(result.artifactIds);
  });

  it("does not resurrect output after deletion", async () => {
    const root = await privateFixtureRoot();
    const claim = await claimRun(root, MAIN, "cp-1");
    const first = await publishRun(claim, safeArtifacts("before-delete"));
    expect(await publishedIds(root)).toEqual(first.artifactIds);
    const deleted = await deleteSession(root, MAIN);
    expect(deleted.deleted).toBe(true);
    expect(deleted.removedArtifacts).toBe(2);
    await expect(
      publishRun(claim, safeArtifacts("ghost")),
    ).rejects.toMatchObject({ code: "CLAIM_REVOKED" });
    expect(await publishedIds(root)).toEqual([]);
    await expect(
      fs.lstat(path.join(root, "sessions", sessionToken(MAIN))),
    ).rejects.toMatchObject({ code: "ENOENT" });
    const retry = await claimRun(root, MAIN, "cp-1");
    expect(retry.fence).toBe(deleted.tombstone);
    expect(retry.fence).not.toBe(claim.fence);
    const republished = await publishRun(retry, safeArtifacts("after-delete"));
    expect(await publishedIds(root)).toEqual(republished.artifactIds);
  });

  it("requires explicit cancellation before retrying a stale claim", async () => {
    const root = await privateFixtureRoot();
    const claim = await claimRun(root, MAIN, "cp-1");
    const claimPath = path.join(root, "claims", `${sessionToken(MAIN)}.json`);
    const record = JSON.parse(await fs.readFile(claimPath, "utf8")) as {
      createdAt: string;
      heartbeatAt: string;
    };
    const stale = new Date(Date.now() - 3_600_000).toISOString();
    record.createdAt = stale;
    record.heartbeatAt = stale;
    await fs.writeFile(claimPath, JSON.stringify(record));
    await expect(claimRun(root, MAIN, "cp-2")).rejects.toMatchObject({
      code: "STALE_CLAIM",
    });
    await expect(
      publishRun(claim, safeArtifacts("stale")),
    ).rejects.toMatchObject({ code: "CLAIM_STALE" });
    await cancelRun(claim);
    const retry = await claimRun(root, MAIN, "cp-1");
    expect(retry.runId).not.toBe(claim.runId);
    expect(await publishedIds(root)).toEqual([]);
  });

  it("keeps crashed staging invisible and publishes nothing before the index swap", async () => {
    const root = await privateFixtureRoot();
    const claim = await claimRun(root, MAIN, "cp-1");
    const sessionDir = path.join(root, "sessions", sessionToken(MAIN));
    const crashed = path.join(sessionDir, "staging", "crashed-run");
    await fs.mkdir(crashed, { mode: 0o700 });
    await fs.writeFile(path.join(crashed, "report.md"), "partial", {
      mode: 0o600,
    });
    expect(await publishedIds(root)).toEqual([]);
    const result = await publishRun(claim, safeArtifacts("after-crash"));
    expect(await publishedIds(root)).toEqual(result.artifactIds);
    expect(await fs.readdir(path.join(sessionDir, "generations"))).toHaveLength(
      1,
    );
  });

  it.skipIf(process.platform === "win32")(
    "refuses permissive roots, symlinked roots, and symlink replacement",
    async () => {
      const permissive = await privateFixtureRoot();
      await fs.chmod(permissive, 0o755);
      await expect(claimRun(permissive, MAIN, "cp-1")).rejects.toMatchObject({
        code: "ROOT_PERMISSIVE",
      });

      const base = await privateFixtureRoot();
      const dangling = path.join(base, "dangling-root");
      await fs.symlink(path.join(base, "missing-target"), dangling);
      await expect(claimRun(dangling, MAIN, "cp-1")).rejects.toMatchObject({
        code: "ROOT_SYMLINK",
      });

      const root = await privateFixtureRoot();
      const claim = await claimRun(root, MAIN, "cp-1");
      await publishRun(claim, safeArtifacts("first"));
      const sessionDir = path.join(root, "sessions", sessionToken(MAIN));
      const outside = await outsideDirectory("outside");
      const generations = path.join(sessionDir, "generations");
      await fs.rm(generations, { recursive: true, force: true });
      await fs.symlink(outside, generations);
      await expect(claimRun(root, MAIN, "cp-2")).rejects.toMatchObject({
        code: "UNSAFE_PATH",
      });
      expect(await fs.readdir(outside)).toEqual([]);
    },
  );

  it("rejects traversal artifact IDs without creating partial links", async () => {
    const root = await privateFixtureRoot();
    const claim = await claimRun(root, MAIN, "cp-1");
    await expect(
      publishRun(claim, [
        {
          artifactId: "../escape",
          kind: "report",
          content: "escape",
        },
      ]),
    ).rejects.toMatchObject({ code: "INVALID_ARTIFACT_ID" });
    await expect(resolveArtifact(root, "../escape")).rejects.toMatchObject({
      code: "INVALID_ARTIFACT_ID",
    });
    await expect(
      publishRun(claim, [
        { artifactId: "artifact-good", kind: "report", content: "ok" },
        { artifactId: "artifact-bad/../x", kind: "session", content: "{}" },
      ]),
    ).rejects.toMatchObject({ code: "INVALID_ARTIFACT_ID" });
    const sessionDir = path.join(root, "sessions", sessionToken(MAIN));
    expect(await fs.readdir(path.join(sessionDir, "staging"))).toEqual([]);
    expect(await publishedIds(root)).toEqual([]);
  });

  it("refuses a full store without deleting published output", async () => {
    const root = await privateFixtureRoot();
    const layout = await prepareStore(root);
    const firstClaim = await claimRun(root, MAIN, "cp-1");
    await publishRun(firstClaim, safeArtifacts("keep"));
    const before = await listPublished(root);
    const seeded = path.join(layout.sessionsDir, "a".repeat(32), "generations");
    await fs.mkdir(path.join(seeded, `000001-${"b".repeat(12)}`), {
      recursive: true,
      mode: 0o700,
    });
    const next = await claimRun(root, MAIN, "cp-2");
    const realReaddir = fs.readdir;
    // One folder listed again and again fills the store as well as thousands
    // of real ones, which a busy disk needs many seconds to create and delete.
    const spy = vi.spyOn(fs, "readdir").mockImplementation((async (
      ...args: unknown[]
    ) => {
      const entries = await (
        realReaddir as unknown as (...inner: unknown[]) => Promise<unknown[]>
      )(...args);
      return String(args[0]) === seeded
        ? new Array(STORE_LIMITS.generations - 1).fill(entries[0])
        : entries;
    }) as unknown as typeof fs.readdir);
    try {
      await expect(
        publishRun(next, safeArtifacts("overflow")),
      ).rejects.toMatchObject({ code: "STORE_GENERATION_LIMIT" });
    } finally {
      spy.mockRestore();
    }
    const after = await listPublished(root);
    expect(after.entries).toEqual(before.entries);
    const kept = await resolveArtifact(root, before.entries[0].artifactId);
    expect(kept.bytes).toBeGreaterThan(0);
  });

  it("refuses a byte-full store without deleting published output", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const claim = await claimRun(root, MAIN, "cp-1");
    const filler = path.join(root, "index", "filler.bin");
    await fs.writeFile(filler, "", { mode: 0o600 });
    await fs.truncate(filler, STORE_LIMITS.bytes);
    await expect(
      publishRun(claim, safeArtifacts("too-big")),
    ).rejects.toMatchObject({ code: "STORE_BYTE_LIMIT" });
    expect(await publishedIds(root)).toEqual([]);
  });

  it("reports the latest publication time per session without reading a report", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    expect(await latestPublishedBySession(path.join(root, "absent"))).toEqual(
      new Map(),
    );
    expect(await latestPublishedBySession(root)).toEqual(new Map());

    const first = await claimRun(root, MAIN, "cp-1");
    await publishRun(first, safeArtifacts("one"), {
      publishedAt: "2026-12-20T10:00:00.000Z",
    });
    expect((await latestPublishedBySession(root)).get(sessionToken(MAIN))).toBe(
      "2026-12-20T10:00:00.000Z",
    );

    const second = await claimRun(root, MAIN, "cp-2");
    await publishRun(second, safeArtifacts("two"), {
      publishedAt: "2026-12-21T10:00:00.000Z",
    });
    const latest = await latestPublishedBySession(root);
    expect(latest.get(sessionToken(MAIN))).toBe("2026-12-21T10:00:00.000Z");
    expect(latest.has(sessionToken(OTHER_MAIN))).toBe(false);
  });

  it("deletes only managed session data", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const keep = path.join(root, "keep.txt");
    await fs.writeFile(keep, "keep", { mode: 0o600 });
    const claim = await claimRun(root, MAIN, "cp-1");
    await publishRun(claim, safeArtifacts("managed"));
    await deleteSession(root, MAIN);
    expect(await fs.readFile(keep, "utf8")).toBe("keep");
  });

  it("removes retained index snapshots that list a deleted session", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const first = await claimRun(root, MAIN, "cp-history-1");
    await publishRun(first, safeArtifacts("history-one"));
    const second = await claimRun(root, MAIN, "cp-history-2");
    await publishRun(second, safeArtifacts("history-two"));
    const kept = await claimRun(root, OTHER_MAIN, "cp-history-keep");
    await publishRun(kept, safeArtifacts("history-keep"));
    const generationsDir = path.join(root, "index", "generations");
    expect((await fs.readdir(generationsDir)).length).toBeGreaterThan(1);
    await deleteSession(root, MAIN);
    const remaining = await fs.readdir(generationsDir);
    expect(remaining).toHaveLength(1);
    const pointer = (
      await fs.readFile(path.join(root, "index", "current"), "utf8")
    ).trim();
    expect(remaining).toEqual([pointer]);
    for (const file of remaining) {
      const body = await fs.readFile(path.join(generationsDir, file), "utf8");
      expect(body).not.toContain(sessionToken(MAIN));
      expect(body).not.toContain("artifact-history-one");
      expect(body).not.toContain("artifact-history-two");
      expect(body).toContain("artifact-history-keep-report");
    }
    expect(
      (await resolveArtifact(root, "artifact-history-keep-report")).kind,
    ).toBe("report");
  });

  it("reports incomplete history cleanup and completes it on retry", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const claim = await claimRun(root, MAIN, "cp-history-retry");
    await publishRun(claim, safeArtifacts("history-retry"));
    const blocker = path.join(root, "index", "generations", "blocked-history");
    await fs.mkdir(blocker, { mode: 0o700 });
    await expect(deleteSession(root, MAIN)).rejects.toMatchObject({
      code: "DELETE_INDEX_HISTORY_INCOMPLETE",
    });
    await expect(
      fs.lstat(path.join(root, "sessions", sessionToken(MAIN))),
    ).rejects.toMatchObject({ code: "ENOENT" });
    await fs.rmdir(blocker);
    const retried = await deleteSession(root, MAIN);
    expect(retried.deleted).toBe(false);
    expect(
      await fs.readdir(path.join(root, "index", "generations")),
    ).toHaveLength(1);
  });

  it("reports incomplete history cleanup when enumeration fails and retries", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const other = await claimRun(root, OTHER_MAIN, "cp-enumeration-other");
    await publishRun(other, safeArtifacts("enumeration-other"));
    const second = await claimRun(root, OTHER_MAIN, "cp-enumeration-other-2");
    await publishRun(second, safeArtifacts("enumeration-other-2"));
    await claimRun(root, MAIN, "cp-enumeration-target");
    const generationsDir = path.join(root, "index", "generations");
    const sessionDir = path.join(root, "sessions", sessionToken(MAIN));
    expect((await fs.readdir(generationsDir)).length).toBeGreaterThan(1);
    const realReaddir = fs.readdir;
    // Fail enumeration only once the target session data is gone, i.e. at the
    // final history-prune step, while capacity walks still succeed.
    const spy = vi.spyOn(fs, "readdir").mockImplementation((async (
      ...args: unknown[]
    ) => {
      if (String(args[0]) === generationsDir) {
        const sessionPresent = await fs.lstat(sessionDir).then(
          () => true,
          () => false,
        );
        if (!sessionPresent)
          throw Object.assign(new Error("EIO"), { code: "EIO" });
      }
      return (
        realReaddir as unknown as (...inner: unknown[]) => Promise<unknown>
      )(...args);
    }) as unknown as typeof fs.readdir);
    try {
      await expect(deleteSession(root, MAIN)).rejects.toMatchObject({
        code: "DELETE_INDEX_HISTORY_INCOMPLETE",
      });
    } finally {
      spy.mockRestore();
    }
    await expect(fs.lstat(sessionDir)).rejects.toMatchObject({
      code: "ENOENT",
    });
    const retried = await deleteSession(root, MAIN);
    expect(retried.deleted).toBe(false);
    expect(await fs.readdir(generationsDir)).toHaveLength(1);
  });

  it("publishes despite an unreadable fence of an unrelated session", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const other = await claimRun(root, OTHER_MAIN, "cp-unrelated-fence");
    await publishRun(other, safeArtifacts("unrelated"));
    await fs.writeFile(
      path.join(root, "fences", `${sessionToken(OTHER_MAIN)}.json`),
      JSON.stringify({
        schemaVersion: 1,
        tombstone: "c".repeat(32),
        deletedAt: new Date().toISOString(),
      }),
      { mode: 0o644 },
    );
    const claim = await claimRun(root, MAIN, "cp-independent");
    const result = await publishRun(claim, safeArtifacts("independent"));
    const pointer = (
      await fs.readFile(path.join(root, "index", "current"), "utf8")
    ).trim();
    const body = await fs.readFile(
      path.join(root, "index", "generations", pointer),
      "utf8",
    );
    for (const artifactId of result.artifactIds)
      expect(body).toContain(artifactId);
  });

  it.skipIf(process.platform === "win32")(
    "refuses the Windows ACL helper off Windows without a chmod fallback",
    async () => {
      const root = await privateFixtureRoot();
      await expect(ensureWindowsPrivateRoot(root)).rejects.toMatchObject({
        code: "WINDOWS_HELPER_UNSUPPORTED_PLATFORM",
      });
      expect((await fs.lstat(root)).mode & 0o777).toBe(0o700);
    },
  );

  it("resolves the Windows helper and shell only from trusted absolute anchors", async () => {
    const moduleDir = await privateFixtureRoot();
    let missingHelper: unknown;
    try {
      resolveWindowsHelperPath(moduleDir);
    } catch (error) {
      missingHelper = error;
    }
    expect(missingHelper).toMatchObject({ code: "WINDOWS_HELPER_MISSING" });
    const helper = path.join(moduleDir, "windows-private.ps1");
    await fs.writeFile(helper, "# fixed helper\n", { mode: 0o600 });
    expect(resolveWindowsHelperPath(moduleDir)).toBe(helper);
    const systemRoot = path.join(path.parse(process.cwd()).root, "Windows");
    expect(windowsPowerShellPath(systemRoot)).toBe(
      path.join(
        systemRoot,
        "System32",
        "WindowsPowerShell",
        "v1.0",
        "powershell.exe",
      ),
    );
    for (const invalid of [undefined, "", "relative-root"]) {
      let missingShell: unknown;
      try {
        windowsPowerShellPath(invalid);
      } catch (error) {
        missingShell = error;
      }
      expect(missingShell).toMatchObject({ code: "WINDOWS_HELPER_MISSING" });
    }
  });

  it("encodes batched Windows ACL helper requests and rejects invalid shapes", () => {
    const items = [
      { path: "C:\\root", mode: "establish", itemKind: "Directory" },
      { path: "C:\\root\\locks", mode: "verify" },
    ] as const;
    const line = encodeWindowsHelperRequest(7, items);
    expect(line.endsWith("\n")).toBe(true);
    expect(JSON.parse(line)).toEqual({ id: 7, items });
    for (const id of [0, -1, 1.5]) {
      expect(
        storeErrorFrom(() => encodeWindowsHelperRequest(id, items)),
      ).toMatchObject({ code: "WINDOWS_HELPER_FAILED" });
    }
    expect(
      storeErrorFrom(() => encodeWindowsHelperRequest(1, [])),
    ).toMatchObject({ code: "WINDOWS_HELPER_FAILED" });
    const tooMany = Array.from({ length: 65 }, (_, index) => ({
      path: `C:\\p${index}`,
      mode: "verify" as const,
    }));
    expect(
      storeErrorFrom(() => encodeWindowsHelperRequest(1, tooMany)),
    ).toMatchObject({ code: "WINDOWS_HELPER_FAILED" });
    const tooLarge = [
      { path: `C:\\${"x".repeat(1_048_576)}`, mode: "verify" as const },
    ];
    expect(
      storeErrorFrom(() => encodeWindowsHelperRequest(1, tooLarge)),
    ).toMatchObject({ code: "WINDOWS_HELPER_FAILED" });
  });

  it("strictly validates Windows ACL helper responses and refuses malformed ones", () => {
    expect(
      decodeWindowsHelperResponse(
        JSON.stringify({
          id: 3,
          results: [{ ok: true }, { ok: true }],
        }),
        3,
        2,
      ),
    ).toEqual([{ ok: true }, { ok: true }]);
    expect(
      decodeWindowsHelperResponse(
        JSON.stringify({
          id: 3,
          results: [
            { ok: true },
            { ok: false, code: "AGS-REPARSE-POINT", detail: "denied" },
          ],
        }),
        3,
        3,
      ),
    ).toEqual([
      { ok: true },
      { ok: false, code: "AGS-REPARSE-POINT", detail: "denied" },
    ]);
    const malformed = [
      JSON.stringify({ id: 4, results: [{ ok: true }] }),
      "not-json",
      JSON.stringify({ id: 3, results: [] }),
      JSON.stringify({ id: 3, results: [{ ok: true }] }),
      JSON.stringify({
        id: 3,
        results: [{ ok: true }, { ok: true }, { ok: true }],
      }),
      JSON.stringify({
        id: 3,
        results: [
          { ok: false, code: "AGS-ACL-FAILED", detail: "x" },
          { ok: true },
        ],
      }),
      JSON.stringify({
        id: 3,
        results: [{ ok: false, code: "AGS-OTHER", detail: "x" }],
      }),
      JSON.stringify({
        id: 3,
        results: [
          { ok: false, code: "AGS-ACL-FAILED", detail: "x".repeat(5_000) },
        ],
      }),
      "x".repeat(1_048_577),
    ];
    for (const line of malformed) {
      expect(
        storeErrorFrom(() => decodeWindowsHelperResponse(line, 3, 2)),
      ).toMatchObject({ code: "WINDOWS_ACL_FAILED" });
    }
  });

  it("reuses one helper, establishes the root first, and orders fresh before existing", async () => {
    const root = await privateFixtureRoot();
    const helper = fakeWindowsHelper();
    helper.setResponder(respondOk);
    let spawns = 0;
    let captured: { file: string; args: string[]; options: unknown } | null =
      null;
    installFakeWindowsHelper((file, args, options) => {
      spawns += 1;
      captured = { file, args, options };
      return helper.child;
    });
    const fresh = path.join(root, "fresh");
    const existing = path.join(root, "existing");
    await fs.mkdir(existing, { mode: 0o700 });
    await ensureWindowsPrivateStoreLayout(root, [fresh, existing]);
    expect(spawns).toBe(1);
    expect(helper.requests[0]?.items).toEqual([
      { path: root, mode: "establish", itemKind: "Directory" },
    ]);
    expect(
      (helper.requests[1]?.items ?? []).map((item) => ({
        path: path.relative(root, item.path),
        mode: item.mode,
        itemKind: item.itemKind,
      })),
    ).toEqual([
      { path: "fresh", mode: "establish", itemKind: "Directory" },
      { path: "existing", mode: "verify", itemKind: undefined },
    ]);
    if (!captured) throw new Error("Expected a helper spawn.");
    const spawnOptions = captured.options as {
      shell?: boolean;
      windowsHide?: boolean;
      env?: NodeJS.ProcessEnv;
    };
    expect(captured.args.at(-1)).toBe("-Serve");
    expect(spawnOptions.shell).toBe(false);
    expect(spawnOptions.windowsHide).toBe(true);
    expect(
      Object.keys(spawnOptions.env ?? {}).some(
        (key) => key.toLowerCase() === "psmodulepath",
      ),
    ).toBe(false);
    helper.requests.length = 0;
    await ensureWindowsPrivateStoreLayout(root, [fresh, existing]);
    expect(spawns).toBe(1);
    expect(
      (helper.requests[1]?.items ?? []).every((item) => item.mode === "verify"),
    ).toBe(true);
  });

  it("removes a directory created by a failed layout batch", async () => {
    const root = await privateFixtureRoot();
    const helper = fakeWindowsHelper();
    helper.setResponder((request) =>
      request.items.length === 1
        ? respondOk(request)
        : {
            id: request.id,
            results: [
              { ok: true },
              { ok: false, code: "AGS-ACL-FAILED", detail: "stop" },
            ],
          },
    );
    installFakeWindowsHelper(() => helper.child);
    const fresh = path.join(root, "fresh");
    const existing = path.join(root, "existing");
    await fs.mkdir(existing, { mode: 0o700 });
    await expect(
      ensureWindowsPrivateStoreLayout(root, [fresh, existing]),
    ).rejects.toMatchObject({ code: "WINDOWS_ACL_FAILED" });
    await expect(fs.lstat(fresh)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await fs.lstat(existing)).toBeTruthy();
  });

  it("poisons malformed responses and restarts on the next request", async () => {
    const root = await privateFixtureRoot();
    const first = fakeWindowsHelper();
    first.setResponder((request) => ({
      id: request.id,
      results: [{ ok: true }, { ok: true }],
    }));
    const second = fakeWindowsHelper();
    second.setResponder(respondOk);
    let spawns = 0;
    installFakeWindowsHelper(() =>
      spawns++ === 0 ? first.child : second.child,
    );
    await expect(
      ensureWindowsPrivateStoreLayout(root, []),
    ).rejects.toMatchObject({ code: "WINDOWS_ACL_FAILED" });
    expect(first.raw.killed).toBe(true);
    await ensureWindowsPrivateStoreLayout(root, []);
    expect(spawns).toBe(2);
  });

  it("poisons stdin stream errors and rejects the pending request", async () => {
    const root = await privateFixtureRoot();
    const helper = fakeWindowsHelper();
    installFakeWindowsHelper(() => helper.child);
    const pending = ensureWindowsPrivateStoreLayout(root, []);
    while (helper.requests.length === 0)
      await new Promise((resolve) => setImmediate(resolve));
    helper.raw.stdin.emit("error", new Error("EPIPE"));
    await expect(pending).rejects.toMatchObject({
      code: "WINDOWS_ACL_FAILED",
    });
    expect(helper.raw.killed).toBe(true);
  });

  it("rejects an aborted queued request without sending it", async () => {
    const root = await privateFixtureRoot();
    const helper = fakeWindowsHelper();
    installFakeWindowsHelper(() => helper.child);
    const first = ensureWindowsPrivateStoreLayout(root, [
      path.join(root, "first"),
    ]);
    while (helper.requests.length === 0)
      await new Promise((resolve) => setImmediate(resolve));
    const controller = new AbortController();
    const queued = ensureWindowsPrivateStoreLayout(
      root,
      [path.join(root, "queued")],
      {
        deadline: performance.now() + 5_000,
        signal: controller.signal,
      },
    );
    controller.abort(new Error("stop"));
    await expect(queued).rejects.toMatchObject({ code: "ABORTED" });
    expect(helper.requests).toHaveLength(1);
    helper.setResponder(respondOk);
    helper.respondNow(respondOk(helper.requests[0]));
    await first;
  });

  it("keeps a queued request behind an in-flight request after an abort", async () => {
    const root = await privateFixtureRoot();
    const helper = fakeWindowsHelper();
    installFakeWindowsHelper(() => helper.child);
    const first = ensureWindowsPrivateStoreLayout(root, [
      path.join(root, "first-dir"),
    ]);
    while (helper.requests.length === 0)
      await new Promise((resolve) => setImmediate(resolve));
    const controller = new AbortController();
    const queued = ensureWindowsPrivateStoreLayout(
      root,
      [path.join(root, "queued-dir")],
      {
        deadline: performance.now() + 5_000,
        signal: controller.signal,
      },
    );
    controller.abort(new Error("stop"));
    await expect(queued).rejects.toMatchObject({ code: "ABORTED" });
    expect(helper.requests).toHaveLength(1);
    const third = ensureWindowsPrivateStoreLayout(root, [
      path.join(root, "third-dir"),
    ]);
    // Give the queued layout enough event-loop turns to reach the helper if the
    // queue tail were released early. With the allSettled tail it must remain
    // unsent while A's root request is unanswered.
    for (let turn = 0; turn < 20; turn += 1)
      await new Promise((resolve) => setImmediate(resolve));
    expect(helper.requests).toHaveLength(1);
    helper.setResponder(respondOk);
    helper.respondNow(respondOk(helper.requests[0]));
    // A and C must both resolve with their own layout result. Any overlap
    // would be poisoned by the production guard and reject with
    // WINDOWS_ACL_FAILED, so these assertions prove no request was rejected.
    await expect(first).resolves.toBe(root);
    await expect(third).resolves.toBe(root);
    expect(helper.raw.killed).toBe(false);
    expect(helper.requests).toHaveLength(4);
    const rootRequest = helper.requests[0];
    if (!rootRequest) throw new Error("Expected the first root request.");
    const thirdRoot = helper.requests.find(
      (request) =>
        request.id > rootRequest.id &&
        request.items.length === 1 &&
        request.items[0]?.path === root,
    );
    const thirdBatch = helper.requests.find((request) =>
      request.items.some((item) => item.path === path.join(root, "third-dir")),
    );
    expect(thirdRoot).toBeDefined();
    expect(thirdBatch).toBeDefined();
    if (!thirdRoot || !thirdBatch)
      throw new Error("Expected all queued requests.");
    expect(thirdRoot.id).toBeGreaterThan(rootRequest.id);
    expect(thirdBatch.id).toBeGreaterThan(thirdRoot.id);
  });

  it("times out a pending request and restarts the helper", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const root = await privateFixtureRoot();
    const first = fakeWindowsHelper();
    const second = fakeWindowsHelper();
    second.setResponder(respondOk);
    let spawns = 0;
    installFakeWindowsHelper(() =>
      spawns++ === 0 ? first.child : second.child,
    );
    const pending = ensureWindowsPrivateStoreLayout(root, [], {
      deadline: performance.now() + 500,
      signal: new AbortController().signal,
    });
    // Attach the rejection handler before advancing fake timers, otherwise the
    // rejection is briefly unhandled and Vitest reports a handled-late warning.
    const rejection = expect(pending).rejects.toMatchObject({
      code: "DEADLINE_EXCEEDED",
    });
    while (first.requests.length === 0)
      await new Promise((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(500);
    await rejection;
    expect(first.raw.killed).toBe(true);
    await ensureWindowsPrivateStoreLayout(root, []);
    expect(spawns).toBe(2);
  });

  it("unrefs while idle and shuts the helper down after the idle interval", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const root = await privateFixtureRoot();
    const helper = fakeWindowsHelper();
    helper.setResponder(respondOk);
    let spawns = 0;
    installFakeWindowsHelper(() => {
      spawns += 1;
      return helper.child;
    });
    await ensureWindowsPrivateStoreLayout(root, []);
    expect(spawns).toBe(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(helper.raw.killed).toBe(true);
    await ensureWindowsPrivateStoreLayout(root, []);
    expect(spawns).toBe(2);
  });

  it("strips inherited PowerShell module paths from the helper child environment", () => {
    const original: NodeJS.ProcessEnv = {
      Path: "C:\\bin",
      SystemRoot: "C:\\Windows",
      PSModulePath: "C:\\Program Files\\PowerShell\\7\\Modules",
      psmodulepath: "C:\\Users\\test\\Documents\\PowerShell\\Modules",
      PSMODULEPATH: "C:\\extra",
    };
    const environment = windowsPowerShellEnvironment(original);
    expect(environment).not.toBe(original);
    expect(environment).toEqual({
      Path: "C:\\bin",
      SystemRoot: "C:\\Windows",
    });
    expect(original).toEqual({
      Path: "C:\\bin",
      SystemRoot: "C:\\Windows",
      PSModulePath: "C:\\Program Files\\PowerShell\\7\\Modules",
      psmodulepath: "C:\\Users\\test\\Documents\\PowerShell\\Modules",
      PSMODULEPATH: "C:\\extra",
    });
  });

  it("batches independent ACL verification for one claim and one publish", async () => {
    const helper = fakeWindowsHelper();
    helper.setResponder(respondOk);
    installFakeWindowsHelper(() => helper.child);
    Object.defineProperty(process, "platform", {
      value: "win32",
      configurable: true,
    });
    const root = await privateFixtureRoot();
    const claim = await claimRun(root, MAIN, "cp-request-count");
    expect(helper.requests).toHaveLength(13);
    helper.requests.length = 0;
    await publishRun(claim, safeArtifacts("request-count"));
    expect(helper.requests).toHaveLength(23);
    const batchedVerify = helper.requests.find(
      (request) =>
        request.items.length === 2 &&
        request.items.every((item) => item.mode === "verify"),
    );
    expect(batchedVerify?.items).toHaveLength(2);
  });

  it("fails the batched verification with the helper refusal code", async () => {
    const helper = fakeWindowsHelper();
    helper.setResponder(respondOk);
    installFakeWindowsHelper(() => helper.child);
    Object.defineProperty(process, "platform", {
      value: "win32",
      configurable: true,
    });
    const root = await privateFixtureRoot();
    const first = path.join(root, "first");
    const second = path.join(root, "second");
    await ensurePrivateDirectory(first);
    await ensurePrivateDirectory(second);
    const firstStats = await fs.lstat(first, { bigint: true });
    const secondStats = await fs.lstat(second, { bigint: true });
    helper.requests.length = 0;
    helper.setResponder((request) => ({
      id: request.id,
      results: request.items.map((_, index) =>
        index === request.items.length - 1
          ? {
              ok: false as const,
              code: "AGS-ACL-FAILED" as const,
              detail: "batch item failed",
            }
          : { ok: true as const },
      ),
    }));
    await expect(
      assertDirectoryIdentities([
        {
          target: first,
          expected: { dev: firstStats.dev, ino: firstStats.ino },
        },
        {
          target: second,
          expected: { dev: secondStats.dev, ino: secondStats.ino },
        },
      ]),
    ).rejects.toMatchObject({ code: "WINDOWS_ACL_FAILED" });
    expect(helper.requests).toHaveLength(1);
    expect(helper.requests[0]?.items).toHaveLength(2);
  });

  it.skipIf(process.platform !== "win32")(
    "refuses a Windows junction root",
    async () => {
      const base = await privateFixtureRoot();
      const target = path.join(base, "target");
      await fs.mkdir(target, { mode: 0o700 });
      const junction = path.join(base, "junction-root");
      await fs.symlink(target, junction, "junction");
      await expect(claimRun(junction, MAIN, "cp-1")).rejects.toMatchObject({
        code: "WINDOWS_REPARSE_POINT",
      });
    },
  );

  it.skipIf(process.platform !== "win32")(
    "refuses an existing child directory with a permissive ACL",
    async () => {
      const root = await privateFixtureRoot();
      await ensurePrivateRoot(root);
      const child = path.join(root, "permissive-child");
      await fs.mkdir(child, { mode: 0o700 });
      const acl = spawnSync(
        "icacls.exe",
        [child, "/inheritance:r", "/grant", "*S-1-1-0:(OI)(CI)F"],
        { encoding: "utf8", windowsHide: true },
      );
      expect(acl.status).toBe(0);
      await expect(ensurePrivateDirectory(child)).rejects.toMatchObject({
        code: "WINDOWS_ACL_FAILED",
      });
    },
  );
  it.skipIf(process.platform !== "win32")(
    "establishes a verified owner ACL before publishing",
    async () => {
      const root = await privateFixtureRoot();
      await ensurePrivateRoot(root);
      const claim = await claimRun(root, MAIN, "cp-win");
      const result = await publishRun(claim, safeArtifacts("win"));
      expect(await publishedIds(root)).toEqual(result.artifactIds);
    },
  );
  it("keeps distinct concurrent session publications in the shared index", async () => {
    const root = await privateFixtureRoot();
    const first = await claimRun(root, MAIN, "cp-first");
    const second = await claimRun(root, OTHER_MAIN, "cp-second");
    const [one, two] = await Promise.all([
      publishRun(first, safeArtifacts("parallel-one")),
      publishRun(second, safeArtifacts("parallel-two")),
    ]);
    expect((await publishedIds(root)).sort()).toEqual(
      [...one.artifactIds, ...two.artifactIds].sort(),
    );
  });

  it("does not let one session deletion overwrite another publication", async () => {
    const root = await privateFixtureRoot();
    const deleted = await claimRun(root, MAIN, "cp-delete-race");
    await publishRun(deleted, safeArtifacts("delete-race"));
    const retained = await claimRun(root, OTHER_MAIN, "cp-retain-race");
    const [result] = await Promise.all([
      publishRun(retained, safeArtifacts("retain-race")),
      deleteSession(root, MAIN),
    ]);
    expect(await publishedIds(root)).toEqual(result.artifactIds);
  });
  it("rejects artifact IDs already owned by another session", async () => {
    const root = await privateFixtureRoot();
    const first = await claimRun(root, MAIN, "cp-first");
    await publishRun(first, [
      { artifactId: "global-report", kind: "report", content: "first" },
    ]);
    const second = await claimRun(root, OTHER_MAIN, "cp-second");
    await expect(
      publishRun(second, [
        { artifactId: "global-report", kind: "report", content: "second" },
      ]),
    ).rejects.toMatchObject({ code: "ARTIFACT_ID_EXISTS" });
    expect(await publishedIds(root)).toEqual(["global-report"]);
  });

  it.skipIf(process.platform === "win32")(
    "refuses a replaced leaf generation directory during artifact resolution",
    async () => {
      const root = await privateFixtureRoot();
      const claim = await claimRun(root, MAIN, "cp-generation-link");
      await publishRun(claim, safeArtifacts("generation-link"));
      const report = await resolveArtifact(
        root,
        "artifact-generation-link-report",
      );
      const outside = await outsideDirectory("generation-leaf");
      await fs.rm(path.dirname(report.absolutePath), {
        recursive: true,
        force: true,
      });
      await fs.symlink(outside, path.dirname(report.absolutePath));
      await expect(
        resolveArtifact(root, report.artifactId),
      ).rejects.toMatchObject({ code: "UNSAFE_PATH" });
      expect(await fs.readdir(outside)).toEqual([]);
    },
  );

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "keeps a generation visible and consumes its claim after index commit",
    async () => {
      const root = await privateFixtureRoot();
      const claim = await claimRun(root, MAIN, "cp-commit-point");
      const claimsDir = path.join(root, "claims");
      await fs.chmod(claimsDir, 0o500);
      try {
        await expect(
          publishRun(claim, safeArtifacts("committed")),
        ).rejects.toMatchObject({
          code: "EACCES",
        });
      } finally {
        await fs.chmod(claimsDir, 0o700);
      }
      const ids = await publishedIds(root);
      expect(ids).toEqual([
        "artifact-committed-report",
        "artifact-committed-session",
      ]);
      await expect(
        publishRun(claim, safeArtifacts("duplicate-commit")),
      ).rejects.toMatchObject({ code: "CLAIM_CONSUMED" });
      expect(await publishedIds(root)).toEqual(ids);
    },
  );

  it("rejects identities that differ only above 2^53", async () => {
    const root = await privateFixtureRoot();
    const directory = path.join(root, "identity-probe");
    await ensurePrivateDirectory(directory);
    const real = await fs.lstat(directory, { bigint: true });
    const forged = Object.assign(
      Object.create(Object.getPrototypeOf(real)) as typeof real,
      real,
      { dev: 9007199254740992n, ino: 9007199254740992n },
    );
    const original = fs.lstat.bind(fs);
    const spy = vi.spyOn(fs, "lstat").mockImplementation((async (
      target: string,
      options?: { bigint?: boolean },
    ) => {
      if (target === directory) return forged;
      return await original(target, options as never);
    }) as never);
    try {
      await expect(
        assertDirectoryIdentity(directory, {
          dev: 9007199254740992n,
          ino: 9007199254740993n,
        }),
      ).rejects.toMatchObject({ code: "PATH_CHANGED" });
      await expect(
        removePrivateTree(directory, {
          dev: 9007199254740992n,
          ino: 9007199254740993n,
        }),
      ).rejects.toMatchObject({ code: "PATH_CHANGED" });
    } finally {
      spy.mockRestore();
    }
    const remaining = await fs.lstat(directory, { bigint: true });
    expect(remaining.isDirectory()).toBe(true);
  });

  it("accepts a persisted device change when every inode still matches", async () => {
    const root = await privateFixtureRoot();
    const claim = await claimRun(root, MAIN, "cp-dev-change");
    await publishRun(claim, safeArtifacts("dev-change"));
    const metaPath = path.join(
      root,
      "sessions",
      sessionToken(MAIN),
      "meta.json",
    );
    const raw = JSON.parse(await fs.readFile(metaPath, "utf8")) as {
      dev: string;
      generations: { dev: string };
    } & Record<string, unknown>;
    raw.dev = (BigInt(raw.dev) + 1n).toString();
    raw.generations.dev = (BigInt(raw.generations.dev) + 1n).toString();
    await fs.writeFile(metaPath, JSON.stringify(raw), { mode: 0o600 });

    // ensureSession path
    const next = await claimRun(root, MAIN, "cp-dev-change-next");
    expect(next.runId).toEqual(expect.any(String));
    // resolveEntry path
    await expect(
      resolveArtifact(root, "artifact-dev-change-report"),
    ).resolves.toBeTruthy();
  });

  it("still rejects a persisted inode change", async () => {
    const root = await privateFixtureRoot();
    await claimRun(root, MAIN, "cp-ino-change");
    const metaPath = path.join(
      root,
      "sessions",
      sessionToken(MAIN),
      "meta.json",
    );
    const sessionRaw = JSON.parse(
      await fs.readFile(metaPath, "utf8"),
    ) as Record<string, unknown>;
    sessionRaw.ino = (BigInt(sessionRaw.ino as string) + 1n).toString();
    await fs.writeFile(metaPath, JSON.stringify(sessionRaw), { mode: 0o600 });
    await expect(
      claimRun(root, MAIN, "cp-ino-change-session"),
    ).rejects.toMatchObject({ code: "PATH_CHANGED" });

    const generationRaw = JSON.parse(
      await fs.readFile(metaPath, "utf8"),
    ) as Record<string, unknown>;
    generationRaw.generations = {
      ...(generationRaw.generations as Record<string, unknown>),
      ino: (
        BigInt(
          (generationRaw.generations as Record<string, unknown>).ino as string,
        ) + 1n
      ).toString(),
    };
    await fs.writeFile(metaPath, JSON.stringify(generationRaw), {
      mode: 0o600,
    });
    await expect(
      claimRun(root, MAIN, "cp-ino-change-generation"),
    ).rejects.toMatchObject({ code: "PATH_CHANGED" });
  });

  it("normalizes a malformed persisted identity to INVALID_SESSION_META", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    await claimRun(root, MAIN, "cp-malformed-setup");
    const metaPath = path.join(
      root,
      "sessions",
      sessionToken(MAIN),
      "meta.json",
    );
    const raw = JSON.parse(await fs.readFile(metaPath, "utf8")) as Record<
      string,
      unknown
    >;
    raw.dev = "12a";
    await fs.writeFile(metaPath, JSON.stringify(raw), { mode: 0o600 });
    await expect(
      claimRun(root, MAIN, "cp-malformed-read"),
    ).rejects.toMatchObject({ code: "INVALID_SESSION_META" });
  });

  it("round-trips identities above 2^53 through session metadata", async () => {
    const root = await privateFixtureRoot();
    const claim = await claimRun(root, MAIN, "cp-big-identity");
    const sessionDir = path.join(root, "sessions", sessionToken(MAIN));
    const generationsDir = path.join(sessionDir, "generations");
    const metaPath = path.join(sessionDir, "meta.json");
    const raw = JSON.parse(await fs.readFile(metaPath, "utf8")) as Record<
      string,
      unknown
    >;
    raw.dev = "9007199254740992";
    raw.ino = "9007199254740993";
    raw.generations = {
      dev: "9007199254740994",
      ino: "9007199254740995",
    };
    await fs.writeFile(metaPath, JSON.stringify(raw), { mode: 0o600 });
    const realSession = await fs.lstat(sessionDir, { bigint: true });
    const realGenerations = await fs.lstat(generationsDir, { bigint: true });
    // Only the inode is authoritative for a persisted identity; the saved
    // device number is metadata that must still round-trip unchanged.
    const forge = (real: typeof realSession, ino: bigint): typeof realSession =>
      Object.assign(
        Object.create(Object.getPrototypeOf(real)) as typeof real,
        real,
        { ino },
      );
    const forgedSession = forge(realSession, 9007199254740993n);
    const forgedGenerations = forge(realGenerations, 9007199254740995n);
    const original = fs.lstat.bind(fs);
    const spy = vi.spyOn(fs, "lstat").mockImplementation((async (
      target: string,
      options?: { bigint?: boolean },
    ) => {
      if (target === sessionDir) return forgedSession;
      if (target === generationsDir) return forgedGenerations;
      return await original(target, options as never);
    }) as never);
    try {
      await publishRun(claim, [
        {
          artifactId: "meta-round-trip",
          kind: "report",
          content: "exact identity",
        },
      ]);
    } finally {
      spy.mockRestore();
    }
    const record: unknown = JSON.parse(await fs.readFile(metaPath, "utf8"));
    expect(record).toMatchObject({
      dev: "9007199254740992",
      ino: "9007199254740993",
      generations: {
        dev: "9007199254740994",
        ino: "9007199254740995",
      },
    });
  });

  it("accepts a persisted identity whose device number changed, inode unchanged", async () => {
    const root = await privateFixtureRoot();
    const claim = await claimRun(root, MAIN, "cp-restart");
    const published = await publishRun(claim, safeArtifacts("restart"));
    const sessionDir = path.join(root, "sessions", sessionToken(MAIN));
    const metaPath = path.join(sessionDir, "meta.json");
    const raw = JSON.parse(await fs.readFile(metaPath, "utf8")) as Record<
      string,
      unknown
    >;
    const current = await fs.lstat(sessionDir, { bigint: true });
    const staleDev = (current.dev + 1n).toString();
    const generations = raw.generations as Record<string, unknown>;
    raw.dev = staleDev;
    raw.generations = { ...generations, dev: staleDev };
    await fs.writeFile(metaPath, JSON.stringify(raw), { mode: 0o600 });

    // Opening the session rebuilds state under the new device number.
    const reopened = await claimRun(root, MAIN, "cp-after-startup");
    const republished = await publishRun(
      reopened,
      safeArtifacts("after-startup"),
    );
    const resolved = await resolveArtifact(root, published.artifactIds[0]);
    expect(await fs.readFile(resolved.absolutePath, "utf8")).toContain(
      "Retrospective restart",
    );
    const ids = await publishedIds(root);
    expect([...ids].sort()).toEqual(
      [...published.artifactIds, ...republished.artifactIds].sort(),
    );

    const deleted = await deleteSession(root, MAIN);
    expect(deleted.deleted).toBe(true);
    expect(deleted.removedArtifacts).toBe(4);
    expect(await publishedIds(root)).toEqual([]);
    await expect(fs.lstat(sessionDir)).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("still refuses a persisted inode that differs from the directory", async () => {
    const root = await privateFixtureRoot();
    const claim = await claimRun(root, MAIN, "cp-forged-inode");
    const published = await publishRun(claim, safeArtifacts("forged-inode"));
    const sessionDir = path.join(root, "sessions", sessionToken(MAIN));
    const metaPath = path.join(sessionDir, "meta.json");
    const raw = JSON.parse(await fs.readFile(metaPath, "utf8")) as Record<
      string,
      unknown
    >;
    const current = await fs.lstat(sessionDir, { bigint: true });
    raw.ino = (current.ino + 1n).toString();
    await fs.writeFile(metaPath, JSON.stringify(raw), { mode: 0o600 });

    await expect(
      claimRun(root, MAIN, "cp-forged-higher"),
    ).rejects.toMatchObject({ code: "PATH_CHANGED" });
    await expect(
      resolveArtifact(root, published.artifactIds[0]),
    ).rejects.toMatchObject({ code: "PATH_CHANGED" });
    await expect(deleteSession(root, MAIN)).rejects.toMatchObject({
      code: "PATH_CHANGED",
    });
    // The refusal precedes every state change: no tombstone, the claim is
    // untouched, and the index still lists both artifacts.
    await expect(
      fs.lstat(path.join(root, "fences", `${sessionToken(MAIN)}.json`)),
    ).rejects.toMatchObject({ code: "ENOENT" });
    expect(
      JSON.parse(
        await fs.readFile(
          path.join(root, "claims", `${sessionToken(MAIN)}.json`),
          "utf8",
        ),
      ) as { state: string; claimToken: string },
    ).toMatchObject({ state: "published", claimToken: claim.claimToken });
    expect(await publishedIds(root)).toEqual(published.artifactIds);
    expect((await fs.lstat(sessionDir)).isDirectory()).toBe(true);
  });

  it("refuses a session tree on another volume than the store root", async () => {
    const root = await privateFixtureRoot();
    const claim = await claimRun(root, MAIN, "cp-other-volume");
    const published = await publishRun(claim, safeArtifacts("other-volume"));
    const sessionsDir = path.join(root, "sessions");
    const sessionDir = path.join(sessionsDir, sessionToken(MAIN));
    const generationsDir = path.join(sessionDir, "generations");
    const original = fs.lstat.bind(fs);
    // The device number is taken from the store root, so every directory in
    // the session subtree must agree with it even though inodes still match.
    const spy = vi.spyOn(fs, "lstat").mockImplementation((async (
      target: string,
      options?: { bigint?: boolean },
    ) => {
      const stats = await original(target, options as never);
      if (
        options?.bigint !== true ||
        (target !== sessionsDir &&
          target !== sessionDir &&
          target !== generationsDir)
      )
        return stats;
      return Object.assign(
        Object.create(Object.getPrototypeOf(stats)) as typeof stats,
        stats,
        { dev: stats.dev + 1n },
      );
    }) as never);
    try {
      await expect(
        claimRun(root, MAIN, "cp-other-volume-sibling"),
      ).rejects.toMatchObject({ code: "PATH_CHANGED" });
      await expect(
        resolveArtifact(root, published.artifactIds[0]),
      ).rejects.toMatchObject({ code: "PATH_CHANGED" });
      await expect(deleteSession(root, MAIN)).rejects.toMatchObject({
        code: "PATH_CHANGED",
      });
      expect(await publishedIds(root)).toEqual(published.artifactIds);
      await expect(
        fs.lstat(path.join(root, "fences", `${sessionToken(MAIN)}.json`)),
      ).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      spy.mockRestore();
    }
    expect((await fs.lstat(sessionDir)).isDirectory()).toBe(true);

    // The same guard applies before metadata exists: claiming and deleting a
    // session tree on another volume must refuse without creating, writing or
    // removing anything.
    const bareRoot = await privateFixtureRoot();
    await prepareStore(bareRoot);
    const bareToken = sessionToken(MAIN);
    const bareSessions = path.join(bareRoot, "sessions");
    const bareDir = path.join(bareSessions, bareToken);
    const bareGenerations = path.join(bareDir, "generations");
    await ensurePrivateDirectory(bareDir);
    await ensurePrivateDirectory(bareGenerations);
    const bareSpy = vi.spyOn(fs, "lstat").mockImplementation((async (
      target: string,
      options?: { bigint?: boolean },
    ) => {
      const stats = await original(target, options as never);
      if (
        options?.bigint !== true ||
        (target !== bareSessions &&
          target !== bareDir &&
          target !== bareGenerations)
      )
        return stats;
      return Object.assign(
        Object.create(Object.getPrototypeOf(stats)) as typeof stats,
        stats,
        { dev: stats.dev + 1n },
      );
    }) as never);
    try {
      await expect(
        claimRun(bareRoot, MAIN, "cp-no-meta"),
      ).rejects.toMatchObject({ code: "PATH_CHANGED" });
      await expect(deleteSession(bareRoot, MAIN)).rejects.toMatchObject({
        code: "PATH_CHANGED",
      });
      expect(await fs.readdir(bareSessions)).toEqual([bareToken]);
      expect(await fs.readdir(bareDir)).toEqual(["generations"]);
      expect(await fs.readdir(bareGenerations)).toEqual([]);
      for (const control of ["claims", "fences", "state"])
        expect(await fs.readdir(path.join(bareRoot, control))).toEqual([]);
      await expect(
        fs.lstat(path.join(bareDir, "meta.json")),
      ).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      bareSpy.mockRestore();
    }
    expect((await fs.lstat(bareDir)).isDirectory()).toBe(true);
  });

  it("finishes deleting a session whose generations directory is gone", async () => {
    const root = await privateFixtureRoot();
    const claim = await claimRun(root, MAIN, "cp-partial-removal");
    const published = await publishRun(claim, safeArtifacts("partial-removal"));
    const sessionDir = path.join(root, "sessions", sessionToken(MAIN));
    await fs.rm(path.join(sessionDir, "generations"), {
      recursive: true,
      force: true,
    });

    // Opening the session is still refused: a claim there could never
    // publish, and the refusal must not touch the existing claim record.
    const claimPath = path.join(root, "claims", `${sessionToken(MAIN)}.json`);
    const claimBefore = await fs.readFile(claimPath, "utf8");
    await expect(
      claimRun(root, MAIN, "cp-partial-removal-retry"),
    ).rejects.toMatchObject({ code: "UNSAFE_PATH" });
    expect(await fs.readFile(claimPath, "utf8")).toBe(claimBefore);

    const deleted = await deleteSession(root, MAIN);
    expect(deleted.deleted).toBe(true);
    expect(deleted.removedArtifacts).toBe(published.artifactIds.length);
    expect(await publishedIds(root)).toEqual([]);
    await expect(fs.lstat(sessionDir)).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("reserves serialized metadata and index growth against the byte cap", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const claim = await claimRun(root, MAIN, "cp-near-byte-cap");
    const filler = path.join(root, "index", "filler.bin");
    await fs.writeFile(filler, "", { mode: 0o600 });
    await fs.truncate(filler, STORE_LIMITS.bytes - 8_192);
    await expect(
      publishRun(claim, safeArtifacts("near-cap")),
    ).rejects.toMatchObject({
      code: "STORE_BYTE_LIMIT",
    });
    expect(await publishedIds(root)).toEqual([]);
  });

  it("takes over a lock whose process has ended, without waiting", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const finished = endedProcess();
    const lock = path.join(root, "locks", "root-mutation.lock");
    await writeRecord(lock, RIGHT_A, finished);

    const started = performance.now();
    await withSessionLock(root, MAIN, async () => undefined);
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(await fs.readdir(path.join(root, "locks"))).toEqual([]);
  });

  it("takes over an unreadable lock only when it is old", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const lock = path.join(root, "locks", "root-mutation.lock");
    await fs.writeFile(lock, "half a record", { mode: 0o600 });

    // Fresh: the writer may still be in the middle of writing it.
    const controller = new AbortController();
    await expect(
      withSessionLock(root, MAIN, async () => undefined, {
        signal: controller.signal,
        deadline: performance.now() + 300,
      }),
    ).rejects.toMatchObject({ code: "DEADLINE_EXCEEDED" });
    expect(await fs.readFile(lock, "utf8")).toBe("half a record");

    // Old: that writer died while writing.
    const old = new Date(Date.now() - 2 * 60_000);
    await fs.utimes(lock, old, old);
    await withSessionLock(root, MAIN, async () => undefined);
    expect(await fs.readdir(path.join(root, "locks"))).toEqual([]);
  });

  it("never deletes the lock of a new owner who was faster", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const lock = path.join(root, "locks", "root-mutation.lock");
    await writeRecord(lock, RIGHT_A, endedProcess());

    // Between our look at the dead lock and our takeover, another process
    // has already taken it over.
    const realLink = fs.link.bind(fs);
    const link = vi.spyOn(fs, "link").mockImplementation(async (from, to) => {
      if (String(to).endsWith(".takeover"))
        await writeRecord(lock, RIGHT_D, process.pid);
      return await realLink(from, to);
    });
    try {
      await expect(
        withSessionLock(root, MAIN, async () => undefined, {
          signal: new AbortController().signal,
          deadline: performance.now() + 300,
        }),
      ).rejects.toMatchObject({ code: "DEADLINE_EXCEEDED" });
    } finally {
      link.mockRestore();
    }
    expect(await fs.readFile(lock, "utf8")).toContain(RIGHT_D);
  });

  it("passes the right to remove a dead lock on to the next caller", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const locks = path.join(root, "locks");
    const lock = path.join(locks, "root-mutation.lock");
    const deadLock = endedProcess();
    const deadHolder = endedProcess();
    const deadHolderAgain = endedProcess();

    // The first holder of the right died, so the right moved to a file named
    // after its record. Waiting a minute for that leftover is not needed.
    await writeRecord(lock, RIGHT_A, deadLock);
    await writeRecord(`${lock}.${RIGHT_A}.takeover`, RIGHT_B, deadHolder);
    const started = performance.now();
    await withSessionLock(root, MAIN, async () => undefined);
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(await fs.readdir(locks)).toEqual([]);

    // Two dead holders in a row: the same chain, two links longer.
    await writeRecord(lock, RIGHT_A, deadLock);
    await writeRecord(`${lock}.${RIGHT_A}.takeover`, RIGHT_B, deadHolder);
    await writeRecord(`${lock}.${RIGHT_B}.takeover`, RIGHT_C, deadHolderAgain);
    await withSessionLock(root, MAIN, async () => undefined);
    expect(await fs.readdir(locks)).toEqual([]);
  });

  it("leaves the right of a living process alone", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const locks = path.join(root, "locks");
    const lock = path.join(locks, "root-mutation.lock");
    const right = `${lock}.${RIGHT_A}.takeover`;
    await writeRecord(lock, RIGHT_A, endedProcess());
    await writeRecord(right, RIGHT_B, process.pid);
    const held = await fs.readFile(right, "utf8");

    await expect(
      withSessionLock(root, MAIN, async () => undefined, {
        signal: new AbortController().signal,
        deadline: performance.now() + 400,
      }),
    ).rejects.toMatchObject({ code: "DEADLINE_EXCEEDED" });
    expect(await fs.readFile(right, "utf8")).toBe(held);
    expect(await fs.readFile(lock, "utf8")).toContain(RIGHT_A);
  });

  it("keeps others waiting while the next holder of the right is at work", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const locks = path.join(root, "locks");
    const lock = path.join(locks, "root-mutation.lock");
    await writeRecord(lock, RIGHT_A, endedProcess());
    await writeRecord(`${lock}.${RIGHT_A}.takeover`, RIGHT_B, endedProcess());

    // The first caller inherits the right and stops just before it removes
    // the dead lock. If a second one could get the right as well, the first
    // one would then remove the lock of a caller that is already inside.
    const stopped = Promise.withResolvers<void>();
    const goOn = Promise.withResolvers<void>();
    let first = true;
    const realRm = fs.rm.bind(fs);
    const rm = vi
      .spyOn(fs, "rm")
      .mockImplementation(async (target, options) => {
        if (first && String(target) === lock) {
          first = false;
          stopped.resolve();
          await goOn.promise;
        }
        return await realRm(target, options);
      });

    let inside = 0;
    let mostInside = 0;
    const entered = Promise.withResolvers<void>();
    const turn = async (): Promise<void> => {
      inside += 1;
      mostInside = Math.max(mostInside, inside);
      entered.resolve();
      await delay(300);
      inside -= 1;
    };
    try {
      const one = withSessionLock(root, MAIN, turn);
      await stopped.promise;
      const two = withSessionLock(root, OTHER_MAIN, turn);
      // Half a second is enough for many tries of the second caller.
      await Promise.race([entered.promise, delay(500)]);
      goOn.resolve();
      const turns = await Promise.allSettled([one, two]);
      expect(mostInside).toBe(1);
      expect(turns.map((result) => result.status)).toEqual([
        "fulfilled",
        "fulfilled",
      ]);
    } finally {
      goOn.resolve();
      rm.mockRestore();
    }
    expect(await fs.readdir(locks)).toEqual([]);
  });

  it("keeps the older rights when the dead lock cannot be removed", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const locks = path.join(root, "locks");
    const lock = path.join(locks, "root-mutation.lock");
    await writeRecord(lock, RIGHT_A, endedProcess());
    await writeRecord(`${lock}.${RIGHT_A}.takeover`, RIGHT_B, endedProcess());

    // Windows refuses to delete a file that somebody else has open.
    const realRm = fs.rm.bind(fs);
    const rm = vi
      .spyOn(fs, "rm")
      .mockImplementation(async (target, options) => {
        if (String(target) === lock)
          throw Object.assign(new Error("in use"), { code: "EBUSY" });
        return await realRm(target, options);
      });
    try {
      await expect(
        withSessionLock(root, MAIN, async () => undefined, {
          signal: new AbortController().signal,
          deadline: performance.now() + 400,
        }),
      ).rejects.toMatchObject({ code: "DEADLINE_EXCEEDED" });
    } finally {
      rm.mockRestore();
    }
    // Its own right is gone, so the next caller can try again.
    expect((await fs.readdir(locks)).sort()).toEqual([
      "root-mutation.lock",
      `root-mutation.lock.${RIGHT_A}.takeover`,
    ]);
    await withSessionLock(root, MAIN, async () => undefined);
    expect(await fs.readdir(locks)).toEqual([]);
  });

  it("doesn't inherit a right that its holder took back before it ended", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const locks = path.join(root, "locks");
    const lock = path.join(locks, "root-mutation.lock");
    const right = `${lock}.${RIGHT_A}.takeover`;
    const holder = endedProcess();
    await writeRecord(lock, RIGHT_A, endedProcess());
    await writeRecord(right, RIGHT_B, holder);

    // We read the right while its holder is alive. Before we ask whether it
    // is, the holder gives up, deletes its right and ends. The first right is
    // free again now, so one named after the holder would be a second one.
    const realKill = process.kill.bind(process);
    const kill = vi.spyOn(process, "kill").mockImplementation((pid, signal) => {
      if (pid === holder) rmSync(right, { force: true });
      return realKill(pid, signal);
    });
    const opened: string[] = [];
    const realOpen = fs.open.bind(fs);
    const open = vi.spyOn(fs, "open").mockImplementation(async (...args) => {
      opened.push(path.basename(String(args[0])));
      return await realOpen(...args);
    });
    // A right is created by giving it its name, so watch that too.
    const realLink = fs.link.bind(fs);
    const link = vi.spyOn(fs, "link").mockImplementation(async (from, to) => {
      opened.push(path.basename(String(to)));
      return await realLink(from, to);
    });
    try {
      await withSessionLock(root, MAIN, async () => undefined);
    } finally {
      link.mockRestore();
      open.mockRestore();
      kill.mockRestore();
    }
    expect(opened).toContain(path.basename(right));
    expect(opened).not.toContain(`root-mutation.lock.${RIGHT_B}.takeover`);
    expect(await fs.readdir(locks)).toEqual([]);
  });

  it("never names a file outside the locks folder for an unusable token", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const locks = path.join(root, "locks");
    const lock = path.join(locks, "root-mutation.lock");
    await writeRecord(lock, "../../x", endedProcess());
    // The record is unusable, so only its age can make it abandoned.
    const old = new Date(Date.now() - 2 * 60_000);
    await fs.utimes(lock, old, old);

    await withSessionLock(root, MAIN, async () => undefined);
    expect(await fs.readdir(locks)).toEqual([]);
    expect((await fs.readdir(root)).sort()).toEqual([
      "claims",
      "fences",
      "index",
      "locks",
      "sessions",
      "state",
    ]);
  });

  it("keeps ten waiting callers to one writer at a time after an abandoned lock", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const lock = path.join(root, "locks", "root-mutation.lock");
    await writeRecord(lock, RIGHT_A, endedProcess());

    let inside = 0;
    let mostInside = 0;
    let turns = 0;
    await Promise.all(
      Array.from(
        { length: 10 },
        async () =>
          await withSessionLock(root, MAIN, async () => {
            inside += 1;
            mostInside = Math.max(mostInside, inside);
            await delay(5);
            turns += 1;
            inside -= 1;
          }),
      ),
    );
    expect(turns).toBe(10);
    expect(mostInside).toBe(1);
  });

  it("gives its lock a complete record before the name exists", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const lock = path.join(root, "locks", "root-mutation.lock");
    const seen: Array<{
      draftHasSuffix: boolean;
      pid: unknown;
      token: unknown;
      nameTaken: boolean;
    }> = [];
    const realLink = fs.link.bind(fs);
    const link = vi.spyOn(fs, "link").mockImplementation(async (from, to) => {
      if (String(to) === lock) {
        const record = JSON.parse(await fs.readFile(String(from), "utf8")) as {
          pid?: unknown;
          token?: unknown;
        };
        seen.push({
          draftHasSuffix: String(from).endsWith(".draft"),
          pid: record.pid,
          token: record.token,
          nameTaken: await fs
            .lstat(lock)
            .then(() => true)
            .catch(() => false),
        });
      }
      return await realLink(from, to);
    });
    try {
      await withSessionLock(root, MAIN, async () => undefined);
    } finally {
      link.mockRestore();
    }

    expect(seen).toHaveLength(1);
    expect(seen[0]?.draftHasSuffix).toBe(true);
    expect(seen[0]?.pid).toBe(process.pid);
    expect(seen[0]?.token).toMatch(/^[0-9a-f]{32}$/);
    expect(seen[0]?.nameTaken).toBe(false);
    expect(await fs.readdir(path.join(root, "locks"))).toEqual([]);
  });

  it("lets others go first while a caller is suspended before its lock exists", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const lock = path.join(root, "locks", "root-mutation.lock");
    const stopped = Promise.withResolvers<void>();
    const goOn = Promise.withResolvers<void>();
    let first = true;
    const realLink = fs.link.bind(fs);
    const link = vi.spyOn(fs, "link").mockImplementation(async (from, to) => {
      if (first && String(to) === lock) {
        first = false;
        stopped.resolve();
        await goOn.promise;
      }
      return await realLink(from, to);
    });

    let inside = 0;
    let mostInside = 0;
    let turns = 0;
    const turn = async (): Promise<void> => {
      inside += 1;
      mostInside = Math.max(mostInside, inside);
      await delay(50);
      turns += 1;
      inside -= 1;
    };
    try {
      const one = withSessionLock(root, MAIN, turn);
      await stopped.promise;
      const two = withSessionLock(root, OTHER_MAIN, turn);
      // The other session finishes its whole turn while the first one waits
      // with a draft that nobody reads as a lock.
      for (let wait = 0; wait < 100 && turns < 1; wait += 1) await delay(20);
      expect(turns).toBe(1);
      goOn.resolve();
      await Promise.all([one, two]);
    } finally {
      goOn.resolve();
      link.mockRestore();
    }

    expect(turns).toBe(2);
    expect(mostInside).toBe(1);
    expect(await fs.readdir(path.join(root, "locks"))).toEqual([]);
  });

  it("refuses a disk without hard links instead of writing a lock directly", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const link = vi.spyOn(fs, "link").mockImplementation(async () => {
      throw Object.assign(new Error("no hard links here"), {
        code: "ENOTSUP",
      });
    });

    const task = vi.fn(async () => undefined);
    try {
      await expect(withSessionLock(root, MAIN, task)).rejects.toMatchObject({
        code: "STORE_LINK_FAILED",
      });
    } finally {
      link.mockRestore();
    }

    expect(task).not.toHaveBeenCalled();
    expect(await fs.readdir(path.join(root, "locks"))).toEqual([]);
  });

  it("holds back the very first publication until the task is done", async () => {
    // There is no store yet when the task starts.
    const root = await privateFixtureRoot();
    const started = Promise.withResolvers<void>();
    const goOn = Promise.withResolvers<void>();
    const task = whileNobodyPublishes(root, async () => {
      started.resolve();
      await goOn.promise;
    });
    await started.promise;
    expect(await fs.readdir(path.join(root, "locks"))).toEqual([
      "root-mutation.lock",
    ]);
    let published = false;
    const publication = withSessionLock(root, MAIN, async () => {
      published = true;
    });
    await delay(300);
    expect(published).toBe(false);
    goOn.resolve();
    await Promise.all([task, publication]);
    expect(published).toBe(true);
  });

  it("never lets two callers inside when the right changes hands at once", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const lock = path.join(root, "locks", "root-mutation.lock");
    await writeRecord(lock, RIGHT_A, endedProcess());
    await writeRecord(`${lock}.${RIGHT_A}.takeover`, RIGHT_B, endedProcess());

    // Deleting the dead lock and the files that carry its right is where two
    // winners could meet: slow every removal down, so a second caller sees the
    // dead lock at the same moment.
    const realRm = fs.rm.bind(fs);
    const rm = vi.spyOn(fs, "rm").mockImplementation((async (
      target: Parameters<typeof fs.rm>[0],
      options?: Parameters<typeof fs.rm>[1],
    ) => {
      if (String(target).includes("root-mutation")) await delay(5);
      return await realRm(target as never, options as never);
    }) as typeof fs.rm);

    let inside = 0;
    let mostInside = 0;
    let turns = 0;
    try {
      await Promise.all(
        Array.from(
          { length: 10 },
          async () =>
            await withSessionLock(root, MAIN, async () => {
              inside += 1;
              mostInside = Math.max(mostInside, inside);
              await delay(5);
              turns += 1;
              inside -= 1;
            }),
        ),
      );
    } finally {
      rm.mockRestore();
    }
    expect(turns).toBe(10);
    expect(mostInside).toBe(1);
    expect(await fs.readdir(path.join(root, "locks"))).toEqual([]);
  });

  it("replaces a stale preparation claim and retires its old owner", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const first = await acquirePreparation(root, MAIN, "cp-takeover");
    expect(first.role).toBe("owner");
    if (first.role !== "owner") throw new Error("Expected preparation owner.");
    const claimPath = path.join(root, "claims", `${sessionToken(MAIN)}.json`);
    const record = JSON.parse(await fs.readFile(claimPath, "utf8")) as {
      heartbeatAt: string;
      runId: string;
    };
    record.heartbeatAt = new Date(
      Date.now() - CLAIM_STALE_MS - 60_000,
    ).toISOString();
    await fs.writeFile(claimPath, JSON.stringify(record), { mode: 0o600 });
    const staging = path.join(
      root,
      "sessions",
      sessionToken(MAIN),
      "staging",
      record.runId,
    );
    await fs.mkdir(staging, { recursive: true, mode: 0o700 });
    await fs.writeFile(path.join(staging, "summary.md"), "partial", {
      mode: 0o600,
    });

    const second = await acquirePreparation(root, MAIN, "cp-takeover");
    expect(second.role).toBe("owner");
    if (second.role !== "owner") throw new Error("Expected preparation owner.");
    expect(second.claim.runId).not.toBe(first.claim.runId);
    const published = await publishRun(
      second.claim,
      safeArtifacts("after-takeover"),
    );
    expect(published.artifactIds.length).toBeGreaterThan(0);
    await expect(
      publishRun(first.claim, safeArtifacts("old-owner")),
    ).rejects.toMatchObject({ code: "CLAIM_REVOKED" });
    await expect(fs.access(staging)).rejects.toThrow();
  });

  it("does not reclaim an old lock record without an explicit safe owner", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const lock = path.join(root, "locks", "root-mutation.lock");
    await fs.writeFile(
      lock,
      JSON.stringify({
        schemaVersion: 1,
        token: "old-owner",
        pid: process.pid,
        at: "2000-01-01T00:00:00.000Z",
      }),
      { mode: 0o600 },
    );
    const started = Date.now();
    await expect(claimRun(root, MAIN, "cp-locked")).rejects.toMatchObject({
      code: "STORE_BUSY",
    });
    expect(Date.now() - started).toBeLessThan(2 * STORE_LOCK_TIMEOUT_MS);
    expect(await fs.readFile(lock, "utf8")).toContain("old-owner");
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "surfaces a lock release failure instead of swallowing it",
    async () => {
      const root = await privateFixtureRoot();
      await prepareStore(root);
      const task = async (layout: StoreLayout): Promise<void> => {
        await fs.chmod(path.join(layout.locksDir, "root-mutation.lock"), 0o000);
      };
      await expect(withSessionLock(root, MAIN, task)).rejects.toMatchObject({
        code: "EACCES",
      });
    },
  );

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "preserves the task error when lock release also fails",
    async () => {
      const root = await privateFixtureRoot();
      await prepareStore(root);
      const taskError = new StoreError(
        "CLAIM_REVOKED",
        "synthetic task failure",
      );
      const task = async (layout: StoreLayout): Promise<void> => {
        await fs.chmod(path.join(layout.locksDir, "root-mutation.lock"), 0o000);
        throw taskError;
      };
      let failure: unknown;
      try {
        await withSessionLock(root, MAIN, task);
      } catch (error) {
        failure = error;
      }
      if (!(failure instanceof Error))
        throw new Error("Expected the task error to propagate.");
      expect(failure).toBe(taskError);
      expect(failure).toMatchObject({ code: "CLAIM_REVOKED" });
      expect(Reflect.get(failure, "cause")).toMatchObject({ code: "EACCES" });
    },
  );

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "rethrows a frozen task error unchanged when release also fails",
    async () => {
      const root = await privateFixtureRoot();
      await prepareStore(root);
      const taskError = Object.freeze(
        new StoreError("CLAIM_REVOKED", "frozen task failure"),
      );
      const task = async (layout: StoreLayout): Promise<void> => {
        await fs.chmod(path.join(layout.locksDir, "root-mutation.lock"), 0o000);
        throw taskError;
      };
      let failure: unknown;
      try {
        await withSessionLock(root, MAIN, task);
      } catch (error) {
        failure = error;
      }
      expect(failure).toBe(taskError);
      if (!(failure instanceof Error))
        throw new Error("Expected the frozen task error to propagate.");
      expect(failure).toMatchObject({ code: "CLAIM_REVOKED" });
      expect(Reflect.get(failure, "cause")).toBeUndefined();
    },
  );

  it("grants one preparation owner and lets joiners observe the indexed receipt", async () => {
    const root = await privateFixtureRoot();
    const [first, second] = await Promise.all([
      acquirePreparation(root, MAIN, "cp-prepare-owner"),
      acquirePreparation(root, MAIN, "cp-prepare-owner"),
    ]);
    const owner = first.role === "owner" ? first : second;
    if (owner.role !== "owner") throw new Error("Expected a single owner.");
    const joiner = first === owner ? second : first;
    if (joiner.role !== "join") throw new Error("Expected a join-only result.");
    expect("claim" in joiner).toBe(false);
    const receiptArtifact: PublishArtifact = {
      artifactId: "prepared-report",
      kind: "report",
      content: "private report",
    };
    const waiting = waitForPublishedPreparation(
      root,
      MAIN,
      "cp-prepare-owner",
      {
        signal: new AbortController().signal,
        deadline: performance.now() + 2_000,
        expectedRunId: owner.claim.runId,
      },
    );
    await delay(75);
    await publishRun(owner.claim, [receiptArtifact]);
    const joinedReceipt = await waiting;
    expect(joinedReceipt).toEqual({
      schemaVersion: 1,
      artifactId: "prepared-report",
      runId: owner.claim.runId,
      status: "complete",
      modelCalls: 0,
      outboundRequests: 0,
    });
    expect(
      await resolvePublishedPreparation(root, MAIN, "cp-prepare-owner"),
    ).toEqual({ status: "published", receipt: joinedReceipt });
    const repeated = await acquirePreparation(root, MAIN, "cp-prepare-owner");
    expect(repeated).toEqual({ role: "join", runId: owner.claim.runId });
  });

  it("stops preparation observation on cancellation without retrying", async () => {
    const root = await privateFixtureRoot();
    const access = await acquirePreparation(root, MAIN, "cp-prepare-cancel");
    expect(access.role).toBe("owner");
    if (access.role !== "owner") throw new Error("Expected preparation owner.");
    await cancelRun(access.claim);
    await expect(
      waitForPublishedPreparation(root, MAIN, "cp-prepare-cancel", {
        signal: new AbortController().signal,
        deadline: performance.now() + 2_000,
        expectedRunId: access.claim.runId,
      }),
    ).rejects.toMatchObject({ code: "CLAIM_REVOKED" });
  });
  it("refuses a replacement run instead of returning its receipt", async () => {
    const root = await privateFixtureRoot();
    const first = await acquirePreparation(root, MAIN, "cp-prepare-replaced");
    expect(first.role).toBe("owner");
    if (first.role !== "owner") throw new Error("Expected preparation owner.");
    await cancelRun(first.claim);
    const second = await acquirePreparation(root, MAIN, "cp-prepare-replaced");
    expect(second.role).toBe("owner");
    if (second.role !== "owner") throw new Error("Expected replacement owner.");
    expect(second.claim.runId).not.toBe(first.claim.runId);
    await expect(
      waitForPublishedPreparation(root, MAIN, "cp-prepare-replaced", {
        signal: new AbortController().signal,
        deadline: performance.now() + 2_000,
        expectedRunId: first.claim.runId,
      }),
    ).rejects.toMatchObject({ code: "CLAIM_REVOKED" });
    await publishRun(second.claim, [
      { artifactId: "replacement-report", kind: "report", content: "B" },
    ]);
    await expect(
      waitForPublishedPreparation(root, MAIN, "cp-prepare-replaced", {
        signal: new AbortController().signal,
        deadline: performance.now() + 2_000,
        expectedRunId: first.claim.runId,
      }),
    ).rejects.toMatchObject({ code: "CLAIM_REVOKED" });
  });
  it("terminates preparation observation on abort and deletion", async () => {
    const abortedRoot = await privateFixtureRoot();
    const abortedAccess = await acquirePreparation(
      abortedRoot,
      MAIN,
      "cp-prepare-abort",
    );
    expect(abortedAccess.role).toBe("owner");
    if (abortedAccess.role !== "owner")
      throw new Error("Expected preparation owner.");
    const controller = new AbortController();
    controller.abort();
    await expect(
      waitForPublishedPreparation(abortedRoot, MAIN, "cp-prepare-abort", {
        signal: controller.signal,
        deadline: performance.now() + 2_000,
        expectedRunId: abortedAccess.claim.runId,
      }),
    ).rejects.toMatchObject({ code: "PREPARATION_WAIT_ABORTED" });

    const deletedRoot = await privateFixtureRoot();
    const deletedAccess = await acquirePreparation(
      deletedRoot,
      MAIN,
      "cp-prepare-delete",
    );
    expect(deletedAccess.role).toBe("owner");
    if (deletedAccess.role !== "owner")
      throw new Error("Expected preparation owner.");
    await deleteSession(deletedRoot, MAIN);
    await expect(
      waitForPublishedPreparation(deletedRoot, MAIN, "cp-prepare-delete", {
        signal: new AbortController().signal,
        deadline: performance.now() + 2_000,
        expectedRunId: deletedAccess.claim.runId,
      }),
    ).rejects.toMatchObject({ code: "CLAIM_REVOKED" });
  });
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "reconciles a committed report-free publication before cancel or retry",
    async () => {
      const root = await privateFixtureRoot();
      const claim = await claimRun(root, MAIN, "cp-report-free");
      const claimsDir = path.join(root, "claims");
      await fs.chmod(claimsDir, 0o500);
      try {
        await expect(
          publishRun(claim, [
            {
              artifactId: "report-free-session",
              kind: "session",
              content: "{}",
            },
          ]),
        ).rejects.toMatchObject({ code: "EACCES" });
      } finally {
        await fs.chmod(claimsDir, 0o700);
      }
      expect(await publishedIds(root)).toEqual(["report-free-session"]);
      await expect(cancelRun(claim)).rejects.toMatchObject({
        code: "CLAIM_CONSUMED",
      });
      await expect(
        resolvePublishedPreparation(root, MAIN, "cp-report-free"),
      ).rejects.toMatchObject({ code: "PREPARATION_RECEIPT_UNAVAILABLE" });
      await expect(
        publishRun(claim, [
          { artifactId: "report-free-receipt", kind: "receipt", content: "{}" },
        ]),
      ).rejects.toMatchObject({ code: "CLAIM_CONSUMED" });
      expect(await publishedIds(root)).toEqual(["report-free-session"]);
      await expect(
        claimRun(root, MAIN, "cp-report-free"),
      ).rejects.toMatchObject({
        code: "RUN_ALREADY_PUBLISHED",
      });
      await expect(
        acquirePreparation(root, MAIN, "cp-report-free"),
      ).rejects.toMatchObject({ code: "RUN_ALREADY_PUBLISHED" });
    },
  );
  it("deletes a published session near the byte cap without eviction", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const claim = await claimRun(root, MAIN, "cp-near-cap-delete");
    await publishRun(claim, safeArtifacts("retention"));
    const filler = path.join(root, "index", "filler.bin");
    await fs.writeFile(filler, "", { mode: 0o600 });
    await fs.truncate(filler, STORE_LIMITS.bytes - 1_048_576);
    const result = await deleteSession(root, MAIN);
    expect(result.deleted).toBe(true);
    expect(result.removedArtifacts).toBe(2);
    expect(await publishedIds(root)).toEqual([]);
    expect((await fs.stat(filler)).size).toBe(STORE_LIMITS.bytes - 1_048_576);
  });
  it("bounds wait resolution by the caller deadline and abort under contention", async () => {
    const root = await privateFixtureRoot();
    const access = await acquirePreparation(root, MAIN, "cp-wait-budget");
    expect(access.role).toBe("owner");
    if (access.role !== "owner") throw new Error("Expected preparation owner.");
    const expectedRunId = access.claim.runId;
    const lock = path.join(root, "locks", "root-mutation.lock");
    await fs.writeFile(
      lock,
      JSON.stringify({
        schemaVersion: 1,
        token: "held-owner",
        pid: process.pid,
        at: new Date().toISOString(),
      }),
      { mode: 0o600 },
    );
    const started = performance.now();
    await expect(
      waitForPublishedPreparation(root, MAIN, "cp-wait-budget", {
        signal: new AbortController().signal,
        deadline: performance.now() + 100,
        expectedRunId,
      }),
    ).rejects.toMatchObject({ code: "PREPARATION_WAIT_DEADLINE" });
    expect(performance.now() - started).toBeLessThan(2_000);

    const controller = new AbortController();
    const aborter = setTimeout(() => controller.abort(), 50);
    const abortStarted = performance.now();
    try {
      await expect(
        waitForPublishedPreparation(root, MAIN, "cp-wait-budget", {
          signal: controller.signal,
          deadline: performance.now() + 5_000,
          expectedRunId,
        }),
      ).rejects.toMatchObject({ code: "PREPARATION_WAIT_ABORTED" });
    } finally {
      clearTimeout(aborter);
    }
    expect(performance.now() - abortStarted).toBeLessThan(2_000);
  });
  it("refuses a stale receipt after a partial deletion and allows a new generation", async () => {
    const root = await privateFixtureRoot();
    await prepareStore(root);
    const claim = await claimRun(root, MAIN, "cp-stale");
    await publishRun(claim, safeArtifacts("stale"));
    const kept = await claimRun(root, OTHER_MAIN, "cp-keep");
    await publishRun(kept, safeArtifacts("keep"));

    const pointerPath = path.join(root, "index", "current");
    const pointer = (await fs.readFile(pointerPath, "utf8")).trim();
    const index = JSON.parse(
      await fs.readFile(
        path.join(root, "index", "generations", pointer),
        "utf8",
      ),
    ) as { generation: number; entries: Array<Record<string, unknown>> };
    const syntheticToken = "f".repeat(32);
    const synthetic = Array.from({ length: 800 }, (_, position) => ({
      artifactId: `synthetic-${position}`,
      sessionToken: syntheticToken,
      generationId: "000001-abcdef",
      runId: `synthetic-run-${position}`,
      checkpointId: `synthetic-checkpoint-${position}`,
      kind: "session",
      status: "complete",
      publishedAt: new Date().toISOString(),
      bytes: 0,
      fence: null,
    }));
    const entries = [...index.entries, ...synthetic];
    const sessions = new Set(
      entries.map((entry) => String(entry.sessionToken)),
    );
    const nextName = "synthetic-index.json";
    await writePrivateFileAtomic(
      path.join(root, "index", "generations", nextName),
      JSON.stringify({
        schemaVersion: 1,
        generation: index.generation + 1,
        updatedAt: new Date().toISOString(),
        counts: { artifacts: entries.length, sessions: sessions.size },
        entries,
      }),
    );
    await writePrivateFileAtomic(pointerPath, nextName);
    await writePrivateFileAtomic(
      path.join(root, "fences", `${syntheticToken}.json`),
      JSON.stringify({
        schemaVersion: 1,
        tombstone: "b".repeat(32),
        deletedAt: new Date().toISOString(),
      }),
    );

    const used = await treeBytes(root);
    const filler = path.join(root, "retained.bin");
    await fs.writeFile(filler, "", { mode: 0o600 });
    await fs.truncate(filler, STORE_LIMITS.bytes - used - 120_000);

    await expect(deleteSession(root, MAIN)).rejects.toMatchObject({
      code: "STORE_BYTE_LIMIT",
    });
    await expect(
      fs.lstat(path.join(root, "sessions", sessionToken(MAIN))),
    ).rejects.toMatchObject({ code: "ENOENT" });
    await expect(
      fs.lstat(path.join(root, "claims", `${sessionToken(MAIN)}.json`)),
    ).rejects.toMatchObject({ code: "ENOENT" });
    await expect(
      fs.lstat(path.join(root, "fences", `${sessionToken(MAIN)}.json`)),
    ).resolves.toBeTruthy();
    await expect(
      resolveArtifact(root, "artifact-stale-report"),
    ).rejects.toMatchObject({ code: "ARTIFACT_NOT_FOUND" });
    const allPublished = await listPublished(root, { limit: 100 });
    expect(allPublished.entries.map((entry) => entry.artifactId)).toEqual([
      "artifact-keep-report",
      "artifact-keep-session",
    ]);
    const firstPage = await listPublished(root, { limit: 1 });
    expect(firstPage.entries.map((entry) => entry.artifactId)).toEqual([
      "artifact-keep-report",
    ]);
    expect(firstPage.nextCursor).toBe("artifact-keep-report");
    const pageCursor = firstPage.nextCursor;
    if (pageCursor === null) throw new Error("Expected a next page.");
    const secondPage = await listPublished(root, {
      limit: 1,
      cursor: pageCursor,
    });
    expect(secondPage.entries.map((entry) => entry.artifactId)).toEqual([
      "artifact-keep-session",
    ]);
    expect(secondPage.nextCursor).toBeNull();
    await expect(
      resolvePublishedPreparation(root, MAIN, "cp-stale"),
    ).rejects.toMatchObject({ code: "RUN_NOT_FOUND" });
    await expect(
      waitForPublishedPreparation(root, MAIN, "cp-stale", {
        signal: new AbortController().signal,
        deadline: performance.now() + 1_000,
        expectedRunId: claim.runId,
      }),
    ).rejects.toMatchObject({ code: "CLAIM_REVOKED" });
    const replacement = await acquirePreparation(root, MAIN, "cp-stale");
    expect(replacement.role).toBe("owner");
    if (replacement.role !== "owner")
      throw new Error("Expected preparation owner.");
    expect(replacement.claim.runId).not.toBe(claim.runId);
    expect((await resolveArtifact(root, "artifact-keep-report")).kind).toBe(
      "report",
    );

    await fs.rm(filler, { force: true });
    const completed = await deleteSession(root, MAIN);
    expect(completed.removedArtifacts).toBe(2);
    await expect(
      resolvePublishedPreparation(root, MAIN, "cp-stale"),
    ).rejects.toMatchObject({ code: "RUN_NOT_FOUND" });

    const fresh = await acquirePreparation(root, MAIN, "cp-stale");
    expect(fresh.role).toBe("owner");
    if (fresh.role !== "owner") throw new Error("Expected preparation owner.");
    const published = await publishRun(
      fresh.claim,
      safeArtifacts("post-delete"),
    );
    expect(await resolvePublishedPreparation(root, MAIN, "cp-stale")).toEqual({
      status: "published",
      receipt: {
        schemaVersion: 1,
        artifactId: published.artifactIds[0],
        runId: fresh.claim.runId,
        status: "complete",
        modelCalls: 0,
        outboundRequests: 0,
      },
    });
  });
  it.skipIf(process.platform === "win32").for([
    { when: "at the deadline", code: "PREPARATION_WAIT_DEADLINE" },
    { when: "on abort", code: "PREPARATION_WAIT_ABORTED" },
  ])(
    "settles a pending observation $when and releases late locks",
    async ({ code }, { signal }) => {
      const root = await privateFixtureRoot();
      const locks = path.join(root, "locks");
      const access = await acquirePreparation(root, MAIN, "cp-pending-io");
      if (access.role !== "owner")
        throw new Error("Expected preparation owner.");
      const pointer = path.join(root, "index", "current");
      const reached = Promise.withResolvers<void>();
      const goOn = Promise.withResolvers<void>();
      const realOpen = fs.open.bind(fs);
      const open = vi.spyOn(fs, "open").mockImplementation(async (...args) => {
        if (String(args[0]) === pointer) {
          reached.resolve();
          await goOn.promise;
        }
        return await realOpen(...args);
      });
      // How soon the observation gets to the pointer depends on the disk, so
      // the clock stands still until it is there and holds both locks.
      let now = performance.now();
      const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      // Unlike `finally`, this also runs when the test hits its time limit.
      onTestFinished(() => {
        goOn.resolve();
        open.mockRestore();
        clock.mockRestore();
      });

      const controller = new AbortController();
      const settled = expect(
        waitForPublishedPreparation(root, MAIN, "cp-pending-io", {
          signal: controller.signal,
          deadline: now + 100,
          expectedRunId: access.claim.runId,
        }),
      ).rejects.toMatchObject({ code });
      await Promise.race([reached.promise, settled]);
      if (code === "PREPARATION_WAIT_ABORTED") controller.abort();
      else {
        now += 100;
        await vi.advanceTimersByTimeAsync(100);
      }
      await settled;
      expect(await fs.readdir(locks)).toHaveLength(2);

      goOn.resolve();
      while ((await fs.readdir(locks)).length > 0)
        await delay(25, undefined, { signal });
    },
  );
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "invalidates published reads when deletion fails before physical removal",
    async () => {
      const root = await privateFixtureRoot();
      await prepareStore(root);
      const claim = await claimRun(root, MAIN, "cp-tombstone-only");
      await publishRun(claim, safeArtifacts("tombstone-only"));
      const kept = await claimRun(root, OTHER_MAIN, "cp-tombstone-keep");
      await publishRun(kept, safeArtifacts("tombstone-keep"));
      const claimsDir = path.join(root, "claims");
      await fs.chmod(claimsDir, 0o500);
      try {
        await expect(deleteSession(root, MAIN)).rejects.toMatchObject({
          code: "EACCES",
        });
      } finally {
        await fs.chmod(claimsDir, 0o700);
      }
      await expect(
        fs.lstat(
          path.join(root, "sessions", sessionToken(MAIN), "generations"),
        ),
      ).resolves.toBeTruthy();
      await expect(
        resolveArtifact(root, "artifact-tombstone-only-report"),
      ).rejects.toMatchObject({ code: "ARTIFACT_NOT_FOUND" });
      const listing = await listPublished(root, { limit: 100 });
      expect(listing.entries.map((entry) => entry.artifactId)).toEqual([
        "artifact-tombstone-keep-report",
        "artifact-tombstone-keep-session",
      ]);
      await expect(
        acquirePreparation(root, MAIN, "cp-tombstone-only"),
      ).rejects.toMatchObject({ code: "CLAIM_REVOKED" });
      await expect(
        resolvePublishedPreparation(root, MAIN, "cp-tombstone-only"),
      ).rejects.toMatchObject({ code: "CLAIM_REVOKED" });
      const completed = await deleteSession(root, MAIN);
      expect(completed.removedArtifacts).toBe(2);
      expect(await publishedIds(root)).toEqual([
        "artifact-tombstone-keep-report",
        "artifact-tombstone-keep-session",
      ]);
    },
  );
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "does not advertise a surviving active claim after a failed tombstone cancel write",
    async () => {
      const root = await privateFixtureRoot();
      const access = await acquirePreparation(root, MAIN, "cp-active-stale");
      expect(access.role).toBe("owner");
      if (access.role !== "owner")
        throw new Error("Expected preparation owner.");
      const staleClaim = access.claim;
      const claimsDir = path.join(root, "claims");
      await fs.chmod(claimsDir, 0o500);
      try {
        await expect(deleteSession(root, MAIN)).rejects.toMatchObject({
          code: "EACCES",
        });
      } finally {
        await fs.chmod(claimsDir, 0o700);
      }
      await expect(
        fs.lstat(path.join(root, "sessions", sessionToken(MAIN))),
      ).resolves.toBeTruthy();
      await expect(
        claimRun(root, MAIN, "cp-active-stale"),
      ).rejects.toMatchObject({ code: "CLAIM_REVOKED" });
      await expect(
        acquirePreparation(root, MAIN, "cp-active-stale"),
      ).rejects.toMatchObject({ code: "CLAIM_REVOKED" });
      await expect(
        resolvePublishedPreparation(root, MAIN, "cp-active-stale"),
      ).rejects.toMatchObject({ code: "CLAIM_REVOKED" });
      await expect(
        waitForPublishedPreparation(root, MAIN, "cp-active-stale", {
          signal: new AbortController().signal,
          deadline: performance.now() + 1_000,
          expectedRunId: staleClaim.runId,
        }),
      ).rejects.toMatchObject({ code: "CLAIM_REVOKED" });
      await expect(
        publishRun(staleClaim, safeArtifacts("revoked")),
      ).rejects.toMatchObject({ code: "CLAIM_REVOKED" });

      await cancelRun(staleClaim);
      const fresh = await acquirePreparation(root, MAIN, "cp-active-stale");
      expect(fresh.role).toBe("owner");
      if (fresh.role !== "owner")
        throw new Error("Expected preparation owner.");
      expect(fresh.claim.runId).not.toBe(staleClaim.runId);
      const published = await publishRun(
        fresh.claim,
        safeArtifacts("recovered"),
      );
      expect(published.generationId).toBeTruthy();
      expect(
        await resolvePublishedPreparation(root, MAIN, "cp-active-stale"),
      ).toEqual({
        status: "published",
        receipt: {
          schemaVersion: 1,
          artifactId: published.artifactIds[0],
          runId: fresh.claim.runId,
          status: "complete",
          modelCalls: 0,
          outboundRequests: 0,
        },
      });
    },
  );
});
