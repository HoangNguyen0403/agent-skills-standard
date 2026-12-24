import { createHash, randomBytes, randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import fsp from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  DEFAULT_LIMITS,
  artifactKindSchema,
  artifactReceiptSchema,
  identifierSchema,
  nodeKeySchema,
  sameNodeKey,
  timestampSchema,
  type ArtifactReceipt,
  type GenerationLayout,
  type NodeKey,
} from "./contracts";
import {
  StoreError,
  assertDirectoryIdentities,
  assertPrivateDirectory,
  assertPrivateFile,
  createPrivateDirectory,
  ensurePrivateDirectory,
  ensurePrivateRoot,
  ensureWindowsPrivateStoreLayout,
  installPrivateFileExclusive,
  lstatOrNull,
  readPrivateFileOptional,
  removePrivateFile,
  removePrivateTree,
  syncDirectory,
  verifyPrivateRoot,
  verifyWindowsPrivatePath,
  writePrivateFileAtomic,
  writePrivateFileExclusive,
} from "./platform-private";

export { StoreError } from "./platform-private";

/**
 * Absolute monotonic budget for a bounded observation. The deadline is
 * `performance.now()`-based; the signal aborts lock retries, sleeps, file
 * reads, and Windows helper processes.
 */
export type ObservationBound = {
  readonly deadline: number;
  readonly signal: AbortSignal;
};

function assertObservationBound(bound?: ObservationBound): void {
  if (!bound) return;
  if (bound.signal.aborted) throw new StoreError("ABORTED");
  if (!Number.isFinite(bound.deadline) || performance.now() >= bound.deadline)
    throw new StoreError("DEADLINE_EXCEEDED");
}

export const STORE_LIMITS = Object.freeze({
  bytes: 268_435_456,
  generations: 2_048,
});
export const CLAIM_STALE_MS = 15 * 60_000;
export const STORE_LOCK_TIMEOUT_MS = 5_000;
export const INDEX_PAGE_SIZE = 100;

export const ARTIFACT_FILES = Object.freeze({
  report: "report.md",
  proposals: "proposals.md",
  session: "session.json",
  receipt: "receipt.json",
  summary: "summary.md",
  ledger: "ledger.json",
  html: "report.html",
});

export type ArtifactKind = keyof typeof ARTIFACT_FILES;
export type ArtifactStatus = "complete" | "partial" | "failed";
export type { GenerationLayout };

export const SUPPORTED_INDEX_SCHEMA_VERSIONS: readonly number[] = Object.freeze(
  [1],
);
export const SUPPORTED_GENERATION_SCHEMA_VERSIONS: readonly number[] =
  Object.freeze([1, 2]);

export type LayoutDefinition = {
  readonly schemaVersion: number;
  readonly primaryKind: ArtifactKind;
  readonly kinds: readonly ArtifactKind[];
};

export const GENERATION_LAYOUTS: Readonly<
  Record<GenerationLayout, LayoutDefinition>
> = Object.freeze({
  v1: {
    schemaVersion: 1,
    primaryKind: "report",
    kinds: ["report", "proposals", "session", "receipt"],
  },
  v2: {
    schemaVersion: 2,
    primaryKind: "summary",
    kinds: ["summary", "ledger", "html"],
  },
});

export function primaryKindForLayout(layout: GenerationLayout): ArtifactKind {
  const def = GENERATION_LAYOUTS[layout];
  if (!def) throw new StoreError("INVALID_LAYOUT");
  return def.primaryKind;
}

const MAX_INDEX_BYTES = 4_194_304;
const MAX_INDEX_POINTER_BYTES = 256;
const MAX_META_BYTES = 65_536;
const MAX_RECORD_BYTES = 4_096;
const MAX_LABEL_LENGTH = 200;
const LOCK_RETRY_MS = 10;
const INDEX_GENERATIONS_KEPT = 3;
const MAX_MEASURE_DEPTH = 8;
const PREPARATION_WAIT_INTERVAL_MS = 25;
const PREPARATION_WAIT_READS = 128;
const PREPARATION_WAIT_MAX_MS = 30_000;

/**
 * Age guard for abandoned publication staging. Staging directories are
 * written only while the root and session locks are held, so a directory
 * observed under those locks has no live writer; the margin keeps collection
 * away from a just-interrupted publish that is recovered manually. Lock
 * reclamation is separate: a lock names its owner, and an abandoned one is
 * removed only by the process that holds the right to do so.
 */
const STAGING_STALE_MS = 24 * 60 * 60_000;

/**
 * ASCII control characters rejected in labels. Built from code points because
 * the literal range trips CI's `no-control-regex`.
 */
const CONTROL_CHARACTERS = new RegExp(
  `[${String.fromCharCode(0)}-${String.fromCharCode(0x1f)}${String.fromCharCode(
    0x7f,
  )}]`,
);

const labelSchema = z
  .string()
  .min(1)
  .max(MAX_LABEL_LENGTH)
  .refine((value) => !CONTROL_CHARACTERS.test(value), {
    message: "Control characters are not allowed",
  });

const fileIdentityValueSchema = z
  .string()
  .regex(/^-?\d+$/)
  .transform((value, ctx) => {
    try {
      return BigInt(value);
    } catch {
      ctx.addIssue({ code: "custom", message: "Invalid file identity." });
      return z.NEVER;
    }
  });

const sessionMetaSchema = z.strictObject({
  schemaVersion: z.literal(1),
  main: nodeKeySchema,
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  generationCount: z.number().int().nonnegative(),
  lastGenerationId: identifierSchema.nullable(),
  dev: fileIdentityValueSchema,
  ino: fileIdentityValueSchema,
  generations: z.strictObject({
    dev: fileIdentityValueSchema,
    ino: fileIdentityValueSchema,
  }),
  labels: z
    .strictObject({
      title: labelSchema.optional(),
      project: labelSchema.optional(),
    })
    .optional(),
});

const fenceRecordSchema = z.strictObject({
  schemaVersion: z.literal(1),
  tombstone: identifierSchema,
  deletedAt: timestampSchema,
});

const claimRecordSchema = z.strictObject({
  schemaVersion: z.literal(1),
  state: z.enum(["active", "published", "canceled"]),
  runId: identifierSchema,
  claimToken: z.string().regex(/^[0-9a-f]{64}$/),
  main: nodeKeySchema,
  checkpointId: identifierSchema,
  generation: z.number().int().positive(),
  fence: identifierSchema.nullable(),
  createdAt: timestampSchema,
  heartbeatAt: timestampSchema,
  publishedGenerationId: identifierSchema.optional(),
  canceledAt: timestampSchema.optional(),
  cancelReason: z.enum(["user", "deleted"]).optional(),
  /** Layout of the generation this claim will publish; absent legacy means v1. */
  layout: z.enum(["v1", "v2"]).optional(),
});

const indexEntrySchema = z.strictObject({
  artifactId: identifierSchema,
  sessionToken: z.string().regex(/^[0-9a-f]{32}$/),
  generationId: identifierSchema,
  runId: identifierSchema,
  checkpointId: identifierSchema,
  kind: artifactKindSchema,
  status: z.enum(["complete", "partial", "failed"]),
  publishedAt: timestampSchema,
  bytes: z.number().int().nonnegative(),
  /**
   * Deletion fence in force when this entry was published. Entries whose
   * fence differs from the session's current tombstone predate the latest
   * deletion and are not authoritative (partial deletion keeps them indexed).
   * Optional so an index written before fences were recorded still parses as
   * pre-fence state.
   */
  fence: identifierSchema.nullable().optional(),
  /** Serialization version of the generation that produced this entry. */
  schemaVersion: z.number().int().positive().optional(),
  /** Layout of that generation; absent legacy entries are v1. */
  layout: z.enum(["v1", "v2"]).optional(),
});
const indexGenerationSchema = z.strictObject({
  schemaVersion: z.number().int().positive(),
  generation: z.number().int().positive(),
  updatedAt: timestampSchema,
  counts: z.strictObject({
    artifacts: z.number().int().nonnegative(),
    sessions: z.number().int().nonnegative(),
  }),
  entries: z.array(indexEntrySchema),
});

type SessionMeta = z.infer<typeof sessionMetaSchema>;
type FenceRecord = z.infer<typeof fenceRecordSchema>;
type ClaimRecord = z.infer<typeof claimRecordSchema>;
type IndexEntry = z.infer<typeof indexEntrySchema>;
type IndexGeneration = z.infer<typeof indexGenerationSchema>;

export type StoreLayout = {
  root: string;
  locksDir: string;
  sessionsDir: string;
  claimsDir: string;
  stateDir: string;
  fencesDir: string;
  indexDir: string;
  indexGenerationsDir: string;
  indexPointer: string;
};

export type RunClaim = {
  root: string;
  runId: string;
  claimToken: string;
  main: NodeKey;
  checkpointId: string;
  generation: number;
  fence: string | null;
  createdAt: string;
  layout?: GenerationLayout;
};
export type PreparationAccess =
  | { readonly role: "owner"; readonly claim: RunClaim }
  | { readonly role: "join"; readonly runId: string };

export type PreparationResolution =
  | { readonly status: "published"; readonly receipt: ArtifactReceipt }
  | { readonly status: "in-progress"; readonly runId: string };

export type PreparationWaitOptions = {
  /** Absolute `performance.now()` deadline from this process. */
  readonly deadline: number;
  readonly signal: AbortSignal;
  /** Run the caller acquired or joined; any other run revokes the wait. */
  readonly expectedRunId: string;
  readonly layout?: GenerationLayout;
};

export type PublishArtifact = {
  artifactId: string;
  kind: ArtifactKind;
  content: string | Uint8Array;
};

export type PublishOptions = {
  status?: ArtifactStatus;
  labels?: { title?: string; project?: string };
  publishedAt?: string;
  layout?: GenerationLayout;
  schemaVersion?: number;
  /** Runs under the store lock, directly before anything is written. If it throws, nothing is published. */
  guard?: () => Promise<void>;
};

export type PublishResult = {
  generationId: string;
  status: ArtifactStatus;
  artifactIds: string[];
  publishedAt: string;
  bytes: number;
};

export type DeleteResult = {
  deleted: boolean;
  removedArtifacts: number;
  tombstone: string;
};

export type ResolvedArtifact = {
  artifactId: string;
  kind: ArtifactKind;
  status: ArtifactStatus;
  sessionToken: string;
  generationId: string;
  absolutePath: string;
  bytes: number;
  publishedAt: string;
};

export type PublishedEntry = {
  artifactId: string;
  kind: ArtifactKind;
  status: ArtifactStatus;
  publishedAt: string;
  bytes: number;
};

export type PublishedPage = {
  entries: PublishedEntry[];
  nextCursor: string | null;
};

type SessionContext = {
  meta: SessionMeta;
  dir: string;
  metaPath: string;
  generationsDir: string;
  stagingDir: string;
};

type PreparedArtifact = {
  artifactId: string;
  kind: ArtifactKind;
  fileName: string;
  data: Buffer;
};

function randomHex(bytes: number): string {
  return randomBytes(bytes).toString("hex");
}

function parseIdentifier(value: unknown, code: string): string {
  const parsed = identifierSchema.safeParse(value);
  if (!parsed.success) throw new StoreError(code);
  return parsed.data;
}

function parseNodeKey(value: unknown, code: string): NodeKey {
  const parsed = nodeKeySchema.safeParse(value);
  if (!parsed.success) throw new StoreError(code);
  return parsed.data;
}

function serializeSessionMeta(meta: SessionMeta): string {
  // File IDs on Windows can exceed Number.MAX_SAFE_INTEGER; persist their
  // exact integer digits so Zod's safe-integer check cannot reject them.
  return JSON.stringify({
    ...meta,
    dev: meta.dev.toString(),
    ino: meta.ino.toString(),
    generations: {
      dev: meta.generations.dev.toString(),
      ino: meta.generations.ino.toString(),
    },
  });
}

function parseRecord<T>(schema: z.ZodType<T>, buffer: Buffer, code: string): T {
  let value: unknown;
  try {
    value = JSON.parse(buffer.toString("utf8"));
  } catch {
    throw new StoreError(code);
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new StoreError(code);
  return parsed.data;
}

function resolveTimestamp(value: string | undefined): string {
  if (value === undefined) return new Date().toISOString();
  const parsed = timestampSchema.safeParse(value);
  if (!parsed.success) throw new StoreError("INVALID_TIMESTAMP");
  return parsed.data;
}

function resolveStatus(value: ArtifactStatus | undefined): ArtifactStatus {
  if (value === undefined) return "complete";
  if (value === "complete" || value === "partial" || value === "failed")
    return value;
  throw new StoreError("INVALID_STATUS");
}

function countEntries(entries: IndexEntry[]): IndexGeneration["counts"] {
  return {
    artifacts: entries.length,
    sessions: new Set(entries.map((entry) => entry.sessionToken)).size,
  };
}

export function storeLayout(root: string): StoreLayout {
  return {
    root,
    locksDir: path.join(root, "locks"),
    sessionsDir: path.join(root, "sessions"),
    claimsDir: path.join(root, "claims"),
    stateDir: path.join(root, "state"),
    fencesDir: path.join(root, "fences"),
    indexDir: path.join(root, "index"),
    indexGenerationsDir: path.join(root, "index", "generations"),
    indexPointer: path.join(root, "index", "current"),
  };
}

/** Deterministic neutral directory token; full identifiers stay in metadata. */
export function sessionToken(main: NodeKey): string {
  const key = parseNodeKey(main, "INVALID_NODE_KEY");
  return createHash("sha256")
    .update(`${key.hostId}\u0000${key.sessionId}`, "utf8")
    .digest("hex")
    .slice(0, 32);
}

function layoutDirectories(layout: StoreLayout): string[] {
  return [
    layout.locksDir,
    layout.claimsDir,
    layout.sessionsDir,
    layout.stateDir,
    layout.fencesDir,
    layout.indexDir,
    layout.indexGenerationsDir,
  ];
}

export async function prepareStore(
  root: string,
  bound?: ObservationBound,
): Promise<StoreLayout> {
  assertObservationBound(bound);
  if (process.platform === "win32") {
    const requested = storeLayout(root);
    const resolved = await ensureWindowsPrivateStoreLayout(
      root,
      layoutDirectories(requested),
      bound,
    );
    return storeLayout(resolved);
  }
  const resolved = await ensurePrivateRoot(root, bound);
  const layout = storeLayout(resolved);
  for (const directory of layoutDirectories(layout)) {
    assertObservationBound(bound);
    await ensurePrivateDirectory(directory, bound);
  }
  return layout;
}

async function releaseLock(lockPath: string, token: string): Promise<void> {
  const buffer = await readPrivateFileOptional(lockPath, MAX_RECORD_BYTES);
  if (!buffer) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(buffer.toString("utf8"));
  } catch {
    throw new StoreError(
      "STORE_BUSY",
      "Lock record is unreadable during release.",
    );
  }
  if (parsed === null || typeof parsed !== "object")
    throw new StoreError(
      "STORE_BUSY",
      "Lock record is unreadable during release.",
    );
  if (Reflect.get(parsed, "token") !== token)
    throw new StoreError(
      "STORE_BUSY",
      "Lock ownership changed during release.",
    );
  await fsp.rm(lockPath, { force: true });
}

/**
 * A lock record that cannot name its owner is abandoned only after this long.
 * Current code never leaves such a file: locks are complete before their name
 * exists, and a draft is never read. This stays for stores written by older
 * versions.
 */
const LOCK_ABANDONED_MS = 60_000;
/** A token becomes part of a file name, so only this shape is ever used. */
const LOCK_TOKEN = /^[0-9a-f]{32}$/;

/**
 * A name for what a dead process left here, or null while its owner may still
 * be working (or the file is gone). A file without a usable record has no
 * owner to ask, so only there the age decides. A lock is complete before its
 * name exists now, so only a store written by an older version holds one.
 */
async function abandonedName(filePath: string): Promise<string | null> {
  const buffer = await readPrivateFileOptional(filePath, MAX_RECORD_BYTES);
  if (!buffer) return null;
  let record: unknown;
  try {
    record = JSON.parse(buffer.toString("utf8"));
  } catch {
    record = null;
  }
  const fields =
    record !== null && typeof record === "object"
      ? (record as Record<string, unknown>)
      : null;
  const pid = fields?.pid;
  const token = fields?.token;
  if (
    typeof pid === "number" &&
    Number.isInteger(pid) &&
    pid > 0 &&
    typeof token === "string" &&
    LOCK_TOKEN.test(token)
  ) {
    try {
      process.kill(pid, 0);
      return null;
    } catch (error) {
      // `EPERM` means the process exists but belongs to somebody else.
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") return null;
    }
    // Between the read above and this question the creator may have deleted
    // its right and ended, which frees the file for a new holder. A file that
    // still holds the same content after its creator has ended cannot be taken
    // back by it any more, so only then may its token name a new right.
    const again = await readPrivateFileOptional(filePath, MAX_RECORD_BYTES);
    return again?.equals(buffer) ? token : null;
  }
  // Cut off while being written, or a record that cannot name its owner.
  const stats = await lstatOrNull(filePath);
  if (!stats) return null;
  if (Date.now() - Number(stats.mtimeMs) <= LOCK_ABANDONED_MS) return null;
  return `unreadable-${Math.trunc(Number(stats.mtimeMs))}`;
}

/**
 * Delete a lock whose owner has gone, by following the right to do so.
 *
 * The right to delete a lock belongs to whoever creates a file named after
 * that lock's record. If its creator dies, the right passes on in the same
 * way, to a file named after the creator's record. While the dead lock
 * exists, only one living process can hold its chain: every right a caller
 * walked past stays where it is, so the next caller meets the same chain and
 * stops at its newest link. Once the lock is gone its name never comes back,
 * so a late right for it deletes nothing. Age never decides, except for a
 * file written by an older version.
 *
 * Returns true when a lock may have been removed, so the caller competes again.
 */
async function takeOverAbandonedLock(
  lockPath: string,
  bound?: ObservationBound,
): Promise<boolean> {
  const dead = await abandonedName(lockPath);
  if (dead === null) return false;
  const tried = new Set<string>();
  // Rights of dead holders this caller walked past, in the order it met them.
  const older: string[] = [];
  let own: string;
  let name = dead;
  for (;;) {
    if (tried.has(name)) return false;
    tried.add(name);
    const right = `${lockPath}.${name}.takeover`;
    try {
      await installPrivateFileExclusive(
        right,
        JSON.stringify({
          schemaVersion: 1,
          token: randomHex(16),
          pid: process.pid,
          at: new Date().toISOString(),
        }),
        bound ? { bound } : {},
      );
      own = right;
      break;
    } catch (error) {
      const taken =
        (error as NodeJS.ErrnoException).code === "EEXIST" ||
        (error instanceof StoreError && error.code === "FILE_EXISTS");
      // Its creator is at work or just finished, or the creation failed on its
      // own: this caller has created nothing, so it leaves every file in place.
      if (!taken) return false;
      const next = await abandonedName(right);
      if (next === null) return false;
      older.push(right);
      name = next;
    }
  }
  // From here on this caller holds the right. It is the only process allowed
  // to touch these files until its own right is gone again.
  let removed = false;
  try {
    if ((await abandonedName(lockPath)) !== dead) return false;
    await fsp.rm(lockPath, { force: true });
    removed = true;
    return true;
  } finally {
    // The older rights may go only after the dead lock itself: while it
    // exists, a missing one would let a second process claim it. However else
    // this attempt ended, only its own right goes, so that the next caller can
    // try again.
    if (removed) {
      for (const right of older) {
        await fsp.rm(right, { force: true }).catch(() => undefined);
      }
    }
    await fsp.rm(own, { force: true }).catch(() => undefined);
  }
}

async function withFileLock<T>(
  locksDir: string,
  name: string,
  task: () => Promise<T>,
  bound?: ObservationBound,
): Promise<T> {
  const lockPath = path.join(locksDir, `${name}.lock`);
  const token = randomHex(16);
  const wallDeadline = Date.now() + STORE_LOCK_TIMEOUT_MS;
  for (;;) {
    assertObservationBound(bound);
    try {
      // A fresh lock is a private file like any other; creating it through the
      // private primitive establishes the owner/ACL on Windows so the release
      // read can verify it. Directly opening it left the default token owner.
      // The hard link makes the record complete before the lock name exists,
      // so a waiter never sees an empty lock it might take for abandoned.
      await installPrivateFileExclusive(
        lockPath,
        JSON.stringify({
          schemaVersion: 1,
          token,
          pid: process.pid,
          at: new Date().toISOString(),
        }),
        bound ? { bound } : {},
      );
      assertObservationBound(bound);
      break;
    } catch (error) {
      const busy =
        (error as NodeJS.ErrnoException).code === "EEXIST" ||
        (error instanceof StoreError && error.code === "FILE_EXISTS");
      if (!busy) {
        await releaseLock(lockPath, token).catch(() => undefined);
        throw error;
      }
      const wallRemaining = wallDeadline - Date.now();
      const boundRemaining = bound
        ? bound.deadline - performance.now()
        : Number.POSITIVE_INFINITY;
      const remaining = Math.min(wallRemaining, boundRemaining);
      if (remaining <= 0) {
        if (boundRemaining <= 0) throw new StoreError("DEADLINE_EXCEEDED");
        throw new StoreError("STORE_BUSY");
      }
      // A run that was killed leaves its lock behind; without this every
      // later write, also a hand-made report, fails until somebody deletes it.
      // A takeover that fails on its own changes nothing and is retried.
      const takenOver = await takeOverAbandonedLock(lockPath, bound).catch(
        () => false,
      );
      if (takenOver) continue;
      try {
        await delay(
          Math.min(LOCK_RETRY_MS, remaining),
          undefined,
          bound ? { signal: bound.signal } : undefined,
        );
      } catch {
        if (bound?.signal.aborted) throw new StoreError("ABORTED");
        throw new StoreError("DEADLINE_EXCEEDED");
      }
    }
  }
  let outcome:
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly error: unknown };
  try {
    assertObservationBound(bound);
    outcome = { ok: true, value: await task() };
  } catch (error) {
    outcome = { ok: false, error };
  }
  try {
    await releaseLock(lockPath, token);
  } catch (releaseError) {
    if (!outcome.ok) {
      // Never replace the task's original failure with the release failure.
      // Cause attachment is best-effort: a frozen error or throwing setter
      // must not prevent the original value from being rethrown unchanged.
      try {
        if (outcome.error instanceof StoreError)
          outcome.error.cause = releaseError;
        else if (outcome.error !== null && typeof outcome.error === "object")
          Object.assign(outcome.error, { cause: releaseError });
      } catch {
        // Best effort only; identity of the original error is what matters.
      }
      throw outcome.error;
    }
    throw releaseError;
  }
  if (!outcome.ok) throw outcome.error;
  return outcome.value;
}

/**
 * Run a task while no publication is running. A publication checks the consent
 * and saves its report under this lock, so a consent deleted inside the task
 * cannot have a report between the check and the save. This sets up a store
 * that doesn't exist yet: without its lock, nobody could wait for the very
 * first publication.
 */
export async function whileNobodyPublishes<T>(
  root: string,
  task: () => Promise<T>,
): Promise<T> {
  const layout = await prepareStore(root);
  return await withFileLock(layout.locksDir, "root-mutation", task);
}

/**
 * Serialize root-wide mutations before the per-session lock. The stable order
 * prevents index/capacity lost updates and avoids cross-session lock cycles.
 * A supplied bound caps lock acquisition and is honored by bounded reads.
 */
export async function withSessionLock<T>(
  root: string,
  main: NodeKey,
  task: (layout: StoreLayout, token: string) => Promise<T>,
  bound?: ObservationBound,
): Promise<T> {
  const layout = await prepareStore(root, bound);
  const token = sessionToken(main);
  return await withFileLock(
    layout.locksDir,
    "root-mutation",
    async () =>
      await withFileLock(
        layout.locksDir,
        token,
        () => task(layout, token),
        bound,
      ),
    bound,
  );
}

async function readMeta(
  layout: StoreLayout,
  token: string,
): Promise<SessionMeta | null> {
  const buffer = await readPrivateFileOptional(
    path.join(layout.sessionsDir, token, "meta.json"),
    MAX_META_BYTES,
  );
  if (!buffer) return null;
  return parseRecord(sessionMetaSchema, buffer, "INVALID_SESSION_META");
}

async function readClaimRecord(
  layout: StoreLayout,
  token: string,
  bound?: ObservationBound,
): Promise<ClaimRecord | null> {
  const buffer = await readPrivateFileOptional(
    path.join(layout.claimsDir, `${token}.json`),
    MAX_RECORD_BYTES,
    bound,
  );
  if (!buffer) return null;
  return parseRecord(claimRecordSchema, buffer, "INVALID_CLAIM_RECORD");
}

async function readFence(
  layout: StoreLayout,
  token: string,
  bound?: ObservationBound,
): Promise<FenceRecord | null> {
  const buffer = await readPrivateFileOptional(
    path.join(layout.fencesDir, `${token}.json`),
    MAX_RECORD_BYTES,
    bound,
  );
  if (!buffer) return null;
  return parseRecord(fenceRecordSchema, buffer, "INVALID_FENCE_RECORD");
}

/**
 * The verified store root's current device number. It is read from the root,
 * outside the session subtree being validated, and refuses a `sessions/`
 * directory that lives elsewhere. APFS device numbers change when the machine
 * restarts, so a persisted one is never trusted.
 */
async function storeRootDevice(layout: StoreLayout): Promise<bigint> {
  const rootStats = await lstatOrNull(layout.root);
  const sessionsStats = await lstatOrNull(layout.sessionsDir);
  if (!rootStats || !sessionsStats)
    throw new StoreError("UNSAFE_PATH", "Store directory disappeared.");
  assertPrivateDirectory(layout.root, rootStats);
  assertPrivateDirectory(layout.sessionsDir, sessionsStats);
  if (sessionsStats.dev !== rootStats.dev)
    throw new StoreError(
      "PATH_CHANGED",
      "Sessions directory is not on the store root's volume.",
    );
  return rootStats.dev;
}

/**
 * A session tree must live on the store root's volume: `sessions/`, the
 * session directory and its `generations/` all have to carry the root's
 * current device number, whether or not metadata exists yet. Persisted
 * identities are compared by inode only, and only when `meta` exists.
 *
 * A missing `generations/` beside existing metadata is refused, because a
 * claim issued there could never publish. Deletion alone allows it: an
 * interrupted removal leaves exactly that shape and must stay finishable.
 */
async function assertSessionTreeOnStoreVolume(
  layout: StoreLayout,
  token: string,
  meta: SessionMeta | null,
  options: { allowMissingGenerations?: boolean } = {},
): Promise<void> {
  const dev = await storeRootDevice(layout);
  const sessionDir = path.join(layout.sessionsDir, token);
  const generationsDir = path.join(sessionDir, "generations");
  const sessionStats = await lstatOrNull(sessionDir);
  if (sessionStats) assertPrivateDirectory(sessionDir, sessionStats);
  else if (meta)
    throw new StoreError("UNSAFE_PATH", "Session directory disappeared.");
  const generationsStats = sessionStats
    ? await lstatOrNull(generationsDir)
    : null;
  if (!generationsStats && meta && !options.allowMissingGenerations)
    throw new StoreError(
      "UNSAFE_PATH",
      "Session generations directory disappeared.",
    );
  if (generationsStats)
    assertPrivateDirectory(generationsDir, generationsStats);
  for (const entry of [
    ...(sessionStats ? [{ target: sessionDir, dev: sessionStats.dev }] : []),
    ...(generationsStats
      ? [{ target: generationsDir, dev: generationsStats.dev }]
      : []),
  ]) {
    if (entry.dev !== dev)
      throw new StoreError(
        "PATH_CHANGED",
        `Not on the store root's volume: ${entry.target}`,
      );
  }
  if (!meta) return;
  await assertDirectoryIdentities([
    { target: sessionDir, expected: { dev, ino: meta.ino } },
    ...(generationsStats
      ? [
          {
            target: generationsDir,
            expected: { dev, ino: meta.generations.ino },
          },
        ]
      : []),
  ]);
}

async function ensureSession(
  layout: StoreLayout,
  main: NodeKey,
  token: string,
  options: { create: boolean },
): Promise<SessionContext | null> {
  const dir = path.join(layout.sessionsDir, token);
  let dirStats = await lstatOrNull(dir);
  if (!dirStats) {
    if (!options.create) return null;
    // Refuse a store whose sessions directory is not on the root's volume
    // before creating anything for a session that has no metadata yet.
    await assertSessionTreeOnStoreVolume(layout, token, null);
    await createPrivateDirectory(dir);
    dirStats = await fsp.lstat(dir, { bigint: true });
  } else {
    assertPrivateDirectory(dir, dirStats);
  }
  if (dirStats.isSymbolicLink() || !dirStats.isDirectory())
    throw new StoreError(
      "UNSAFE_PATH",
      "Session path is not a real directory.",
    );
  const metaPath = path.join(dir, "meta.json");
  const metaBuffer = await readPrivateFileOptional(metaPath, MAX_META_BYTES);
  const generationsDir = path.join(dir, "generations");
  const stagingDir = path.join(dir, "staging");
  if (!metaBuffer) {
    if (!options.create) return null;
    await assertSessionTreeOnStoreVolume(layout, token, null);
    const generations = await ensurePrivateDirectory(generationsDir);
    await ensurePrivateDirectory(stagingDir);
    const now = new Date().toISOString();
    const meta: SessionMeta = {
      schemaVersion: 1,
      main: { ...main },
      createdAt: now,
      updatedAt: now,
      generationCount: 0,
      lastGenerationId: null,
      dev: dirStats.dev,
      ino: dirStats.ino,
      generations,
    };
    // File IDs on Windows can exceed Number.MAX_SAFE_INTEGER; persist their
    // exact integer digits so Zod's safe-integer check cannot reject them.
    await writePrivateFileAtomic(metaPath, serializeSessionMeta(meta));
    return { meta, dir, metaPath, generationsDir, stagingDir };
  }
  const meta = parseRecord(
    sessionMetaSchema,
    metaBuffer,
    "INVALID_SESSION_META",
  );
  if (!sameNodeKey(meta.main, main))
    throw new StoreError(
      "SESSION_MISMATCH",
      "Session metadata belongs to another key.",
    );
  await assertSessionTreeOnStoreVolume(layout, token, meta);
  await ensurePrivateDirectory(stagingDir);
  return { meta, dir, metaPath, generationsDir, stagingDir };
}

async function sweepStaging(stagingDir: string): Promise<void> {
  const entries = await fsp
    .readdir(stagingDir, { withFileTypes: true })
    .catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const full = path.join(stagingDir, entry.name);
    const stats = await lstatOrNull(full);
    if (!stats || stats.isSymbolicLink() || !stats.isDirectory()) continue;
    if (Date.now() - Number(stats.mtimeMs) > STAGING_STALE_MS)
      await removePrivateTree(full);
  }
}

async function removeRunStaging(
  stagingDir: string,
  runId: string,
): Promise<void> {
  const entries = await fsp
    .readdir(stagingDir, { withFileTypes: true })
    .catch(() => []);
  for (const entry of entries) {
    if (entry.name !== runId && !entry.name.startsWith(`${runId}-`)) continue;
    await removePrivateTree(path.join(stagingDir, entry.name));
  }
}

/**
 * Fail closed before any read-through or deletion. Only the total absence of
 * `generation.json` means a legacy v1 generation; a present but unreadable or
 * unsupported record is unknown state, never silently v1.
 */
async function assertGenerationSupported(generationDir: string): Promise<void> {
  const genMetaPath = path.join(generationDir, "generation.json");
  const genMetaBuffer = await readPrivateFileOptional(
    genMetaPath,
    MAX_RECORD_BYTES,
  );
  if (!genMetaBuffer) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(genMetaBuffer.toString("utf8"));
  } catch {
    throw new StoreError("UNSUPPORTED_SCHEMA_VERSION");
  }
  const schemaVersion =
    parsed !== null && typeof parsed === "object"
      ? Reflect.get(parsed, "schemaVersion")
      : undefined;
  if (
    typeof schemaVersion !== "number" ||
    !SUPPORTED_GENERATION_SCHEMA_VERSIONS.includes(schemaVersion)
  )
    throw new StoreError("UNSUPPORTED_SCHEMA_VERSION");
}

async function readIndex(
  layout: StoreLayout,
  bound?: ObservationBound,
): Promise<IndexGeneration | null> {
  const pointer = await readPrivateFileOptional(
    layout.indexPointer,
    MAX_INDEX_POINTER_BYTES,
    bound,
  );
  if (!pointer) return null;
  const name = pointer.toString("utf8").trim();
  if (!/^[a-z0-9][a-z0-9-]{0,63}\.json$/.test(name))
    throw new StoreError("INDEX_CORRUPT");
  const buffer = await readPrivateFileOptional(
    path.join(layout.indexGenerationsDir, name),
    MAX_INDEX_BYTES,
    bound,
  );
  if (!buffer) throw new StoreError("INDEX_CORRUPT");
  let rawJson: unknown;
  try {
    rawJson = JSON.parse(buffer.toString("utf8"));
  } catch {
    throw new StoreError("INDEX_CORRUPT");
  }
  if (rawJson && typeof rawJson === "object" && "schemaVersion" in rawJson) {
    const sv = rawJson.schemaVersion;
    if (
      typeof sv === "number" &&
      !SUPPORTED_INDEX_SCHEMA_VERSIONS.includes(sv)
    ) {
      throw new StoreError("UNSUPPORTED_SCHEMA_VERSION");
    }
  }
  const parsed = parseRecord(indexGenerationSchema, buffer, "INDEX_CORRUPT");
  if (!SUPPORTED_INDEX_SCHEMA_VERSIONS.includes(parsed.schemaVersion)) {
    throw new StoreError("UNSUPPORTED_SCHEMA_VERSION");
  }
  for (const entry of parsed.entries) {
    if (
      entry.schemaVersion !== undefined &&
      !SUPPORTED_GENERATION_SCHEMA_VERSIONS.includes(entry.schemaVersion)
    ) {
      throw new StoreError("UNSUPPORTED_SCHEMA_VERSION");
    }
  }
  return parsed;
}

async function writeIndexGeneration(
  layout: StoreLayout,
  index: IndexGeneration,
): Promise<void> {
  const serialized = JSON.stringify(index);
  const bytes = Buffer.byteLength(serialized, "utf8");
  if (bytes > MAX_INDEX_BYTES) throw new StoreError("INDEX_TOO_LARGE");
  await assertStoreCapacity(layout.root, bytes + MAX_INDEX_POINTER_BYTES);
  const name = `${Date.now().toString(36)}-${randomHex(6)}.json`;
  await writePrivateFileAtomic(
    path.join(layout.indexGenerationsDir, name),
    serialized,
  );
  await writePrivateFileAtomic(layout.indexPointer, name);
  try {
    const files = await fsp.readdir(layout.indexGenerationsDir);
    const ranked: Array<{ file: string; mtime: number }> = [];
    for (const file of files) {
      if (file === name) continue;
      const stats = await lstatOrNull(
        path.join(layout.indexGenerationsDir, file),
      );
      if (stats?.isFile()) ranked.push({ file, mtime: Number(stats.mtimeMs) });
    }
    ranked.sort((left, right) => right.mtime - left.mtime);
    for (const stale of ranked.slice(INDEX_GENERATIONS_KEPT - 1))
      await removePrivateFile(
        path.join(layout.indexGenerationsDir, stale.file),
        MAX_INDEX_BYTES,
      );
  } catch {
    // Index pruning is post-commit maintenance; never roll back published data.
  }
}

async function measureStore(
  root: string,
): Promise<{ generations: number; bytes: number }> {
  let generations = 0;
  let bytes = 0;
  const walk = async (directory: string, depth: number): Promise<void> => {
    if (depth > MAX_MEASURE_DEPTH) throw new StoreError("STORE_DEPTH_LIMIT");
    const entries = await fsp.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(directory, entry.name);
      const stats = await fsp.lstat(full);
      if (stats.isSymbolicLink()) throw new StoreError("UNSAFE_PATH");
      if (stats.isDirectory()) await walk(full, depth + 1);
      else if (stats.isFile()) bytes += Number(stats.size);
      else throw new StoreError("UNSAFE_PATH");
    }
  };
  const sessions = await lstatOrNull(path.join(root, "sessions"));
  if (sessions?.isDirectory() && !sessions.isSymbolicLink()) {
    for (const entry of await fsp.readdir(path.join(root, "sessions"), {
      withFileTypes: true,
    })) {
      if (!entry.isDirectory()) continue;
      const generationDir = path.join(
        root,
        "sessions",
        entry.name,
        "generations",
      );
      const stats = await lstatOrNull(generationDir);
      if (!stats) continue;
      if (stats.isSymbolicLink() || !stats.isDirectory())
        throw new StoreError("UNSAFE_PATH");
      generations += (
        await fsp.readdir(generationDir, { withFileTypes: true })
      ).filter((child) => child.isDirectory()).length;
    }
  }
  await walk(root, 0);
  return { generations, bytes };
}
/** Reserve bounded serialized state while the root mutation lock is held. */
export async function assertStoreCapacity(
  root: string,
  additionalBytes: number,
): Promise<void> {
  if (
    !Number.isSafeInteger(additionalBytes) ||
    additionalBytes < 0 ||
    additionalBytes > STORE_LIMITS.bytes
  )
    throw new StoreError("STORE_BYTE_LIMIT");
  const measured = await measureStore(root);
  if (measured.bytes + additionalBytes > STORE_LIMITS.bytes)
    throw new StoreError("STORE_BYTE_LIMIT");
}

function toPublicClaim(record: ClaimRecord, root: string): RunClaim {
  return {
    root,
    runId: record.runId,
    claimToken: record.claimToken,
    main: { ...record.main },
    checkpointId: record.checkpointId,
    generation: record.generation,
    fence: record.fence,
    createdAt: record.createdAt,
    layout: record.layout,
  };
}

function validateClaim(claim: RunClaim): {
  main: NodeKey;
  runId: string;
  claimToken: string;
  checkpointId: string;
  generation: number;
} {
  if (claim === null || typeof claim !== "object")
    throw new StoreError("INVALID_CLAIM");
  if (typeof claim.root !== "string" || claim.root.length === 0)
    throw new StoreError("INVALID_CLAIM");
  if (
    typeof claim.claimToken !== "string" ||
    !/^[0-9a-f]{64}$/.test(claim.claimToken)
  )
    throw new StoreError("INVALID_CLAIM");
  const generation = claim.generation;
  if (
    typeof generation !== "number" ||
    !Number.isInteger(generation) ||
    generation < 1
  )
    throw new StoreError("INVALID_CLAIM");
  return {
    main: parseNodeKey(claim.main, "INVALID_CLAIM"),
    runId: parseIdentifier(claim.runId, "INVALID_CLAIM"),
    claimToken: claim.claimToken,
    checkpointId: parseIdentifier(claim.checkpointId, "INVALID_CLAIM"),
    generation,
  };
}

/**
 * A committed publication is identified by any indexed entry for its run, not
 * by a report: the store accepts arbitrary supported artifact sets.
 */
function findCommittedRun(
  index: IndexGeneration | null,
  token: string,
  runId: string,
  fence: FenceRecord | null,
): IndexEntry | null {
  return (
    index?.entries.find(
      (entry) =>
        entry.sessionToken === token &&
        entry.runId === runId &&
        isCurrentGeneration(entry, fence),
    ) ?? null
  );
}

/**
 * The swapped index pointer is authoritative. Reconcile a claim whose state
 * write failed after commit so later cancel/acquire decisions see the committed
 * run instead of an active, cancellable claim.
 */
async function reconcileCommittedClaim(
  layout: StoreLayout,
  token: string,
  record: ClaimRecord,
  committed: IndexEntry,
): Promise<void> {
  if (
    record.state === "published" &&
    record.publishedGenerationId === committed.generationId
  )
    return;
  const published: ClaimRecord = {
    ...record,
    state: "published",
    heartbeatAt: committed.publishedAt,
    publishedGenerationId: committed.generationId,
  };
  await writePrivateFileAtomic(
    path.join(layout.claimsDir, `${token}.json`),
    JSON.stringify(published),
  );
}

function publishedGenerationError(
  message: string,
  generationId: string | undefined,
): StoreError {
  const error = new StoreError("RUN_ALREADY_PUBLISHED", message);
  error.generationId = generationId;
  return error;
}

/**
 * One fence-authority predicate for every persisted record that names a
 * deletion generation: an index entry or claim is authoritative only while it
 * carries the session's current tombstone (or both are null before any
 * deletion). A partial deletion leaves stale records; they must never be
 * presented as current, but a claim created under the current tombstone may
 * still publish.
 */
function isCurrentGeneration(
  record: { fence?: string | null },
  fence: FenceRecord | null,
): boolean {
  return (record.fence ?? null) === (fence?.tombstone ?? null);
}

/**
 * Shared read projection: keep only entries that still carry their session's
 * current generation. One fence read per distinct session, so listing,
 * resolution, publication uniqueness, and preparation all agree on what is
 * available.
 */
async function currentIndexEntries(
  layout: StoreLayout,
  entries: readonly IndexEntry[],
): Promise<IndexEntry[]> {
  const fences = new Map<string, FenceRecord | null>();
  const current: IndexEntry[] = [];
  for (const entry of entries) {
    if (!fences.has(entry.sessionToken))
      fences.set(
        entry.sessionToken,
        await readFence(layout, entry.sessionToken),
      );
    if (isCurrentGeneration(entry, fences.get(entry.sessionToken) ?? null))
      current.push(entry);
  }
  return current;
}

/**
 * Claim the single run allowed for a main session.
 *
 * - Identical checkpoint while active returns the same run and owner handle.
 * - A different checkpoint while active is refused (one concurrent run).
 * - A published checkpoint is terminal; a new checkpoint may open a new run.
 * - A stale claim is never replaced automatically; the user cancels first.
 */
export async function claimRun(
  root: string,
  main: NodeKey,
  checkpointId: string,
  options?: { layout?: GenerationLayout },
): Promise<RunClaim> {
  const checkpoint = parseIdentifier(checkpointId, "INVALID_CHECKPOINT_ID");
  const key = parseNodeKey(main, "INVALID_NODE_KEY");
  const targetLayout: GenerationLayout = options?.layout ?? "v1";
  const primaryKind = primaryKindForLayout(targetLayout);
  return await withSessionLock(root, key, async (layout, token) => {
    const sessionDir = path.join(layout.sessionsDir, token);
    if (!(await lstatOrNull(sessionDir)))
      await assertStoreCapacity(layout.root, MAX_META_BYTES);
    const session = await ensureSession(layout, key, token, { create: true });
    if (!session) throw new StoreError("SESSION_UNAVAILABLE");
    await sweepStaging(session.stagingDir);
    const fence = await readFence(layout, token);
    const index = await readIndex(layout);
    const existing = await readClaimRecord(layout, token);
    if (existing) {
      if (
        existing.state !== "canceled" &&
        !isCurrentGeneration(existing, fence)
      )
        throw new StoreError(
          "CLAIM_REVOKED",
          "This run was revoked by a deletion or cancellation; re-run deletion or cancel explicitly to recover.",
        );
      const committed = findCommittedRun(index, token, existing.runId, fence);
      if (committed) {
        await reconcileCommittedClaim(layout, token, existing, committed).catch(
          () => undefined,
        );
        if (existing.checkpointId === checkpoint) {
          const claimLayout = existing.layout ?? "v1";
          if (claimLayout === targetLayout) {
            throw publishedGenerationError(
              "This checkpoint already produced a published generation.",
              committed.generationId,
            );
          }
        }
      } else if (existing.state === "active") {
        if (Date.now() - Date.parse(existing.heartbeatAt) > CLAIM_STALE_MS)
          throw new StoreError("STALE_CLAIM");
        const claimLayout = existing.layout ?? "v1";
        if (
          existing.checkpointId !== checkpoint ||
          claimLayout !== targetLayout
        )
          throw new StoreError("RUN_ACTIVE");
        return toPublicClaim(existing, layout.root);
      } else if (
        existing.state === "published" &&
        existing.checkpointId === checkpoint
      ) {
        const claimLayout = existing.layout ?? "v1";
        if (claimLayout === targetLayout) {
          throw publishedGenerationError(
            "This checkpoint already produced a published generation.",
            existing.publishedGenerationId,
          );
        }
      }
    }
    // A committed generation is identified by its layout's primary kind, so a
    // v1 report and a v2 summary of the same checkpoint are separate
    // publications and each is refused only against its own layout. This holds
    // after a later layout replaced the single claim record.
    const published = index?.entries.find(
      (entry) =>
        entry.sessionToken === token &&
        entry.checkpointId === checkpoint &&
        entry.kind === primaryKind &&
        (entry.layout ?? "v1") === targetLayout &&
        isCurrentGeneration(entry, fence),
    );
    if (published)
      throw publishedGenerationError(
        "This checkpoint already produced a published generation.",
        published.generationId,
      );
    const now = new Date().toISOString();
    const record: ClaimRecord = {
      schemaVersion: 1,
      state: "active",
      runId: randomUUID(),
      claimToken: randomHex(32),
      main: { ...key },
      checkpointId: checkpoint,
      generation: session.meta.generationCount + 1,
      fence: fence?.tombstone ?? null,
      createdAt: now,
      heartbeatAt: now,
      // A v1 claim records nothing new: absent means v1 to every reader.
      ...(targetLayout === "v1" ? {} : { layout: targetLayout }),
    };
    await assertStoreCapacity(layout.root, MAX_RECORD_BYTES);
    await writePrivateFileAtomic(
      path.join(layout.claimsDir, `${token}.json`),
      JSON.stringify(record),
    );
    return toPublicClaim(record, layout.root);
  });
}

function receiptFromRun(
  entries: IndexEntry[],
  runId: string,
  layout?: GenerationLayout,
): ArtifactReceipt {
  const runEntries = entries.filter((entry) => entry.runId === runId);
  if (runEntries.length === 0)
    throw new StoreError("PREPARATION_RECEIPT_UNAVAILABLE");

  // The layout is authoritative, never the artifact kind: a recorded layout
  // wins, and an entry written before layouts existed is v1 by policy.
  const effectiveLayout: GenerationLayout =
    layout ??
    runEntries.find((entry) => entry.layout !== undefined)?.layout ??
    "v1";

  const primaryKind = primaryKindForLayout(effectiveLayout);
  const primary = runEntries.find((entry) => entry.kind === primaryKind);
  if (!primary) throw new StoreError("PREPARATION_RECEIPT_UNAVAILABLE");

  return artifactReceiptSchema.parse({
    schemaVersion: 1,
    artifactId: primary.artifactId,
    runId,
    status: primary.status,
    modelCalls: 0,
    outboundRequests: 0,
  });
}

/** Atomically grants one owner-only publication capability; joiners get only a run ID. */
export async function acquirePreparation(
  root: string,
  main: NodeKey,
  checkpointId: string,
  options?: { layout?: GenerationLayout },
): Promise<PreparationAccess> {
  const checkpoint = parseIdentifier(checkpointId, "INVALID_CHECKPOINT_ID");
  const key = parseNodeKey(main, "INVALID_NODE_KEY");
  const targetLayout: GenerationLayout = options?.layout ?? "v1";
  const primaryKind = primaryKindForLayout(targetLayout);

  return await withSessionLock(root, key, async (layout, token) => {
    const sessionDir = path.join(layout.sessionsDir, token);
    if (!(await lstatOrNull(sessionDir)))
      await assertStoreCapacity(layout.root, MAX_META_BYTES);
    const session = await ensureSession(layout, key, token, { create: true });
    if (!session) throw new StoreError("SESSION_UNAVAILABLE");
    const fence = await readFence(layout, token);
    const index = await readIndex(layout);
    const previous = index?.entries.find(
      (entry) =>
        entry.sessionToken === token &&
        entry.checkpointId === checkpoint &&
        entry.kind === primaryKind &&
        (entry.layout ?? "v1") === targetLayout &&
        isCurrentGeneration(entry, fence),
    );
    if (previous) return { role: "join", runId: previous.runId };

    const existing = await readClaimRecord(layout, token);
    if (existing) {
      if (
        existing.state !== "canceled" &&
        !isCurrentGeneration(existing, fence)
      )
        throw new StoreError(
          "CLAIM_REVOKED",
          "This run was revoked by a deletion or cancellation; re-run deletion or cancel explicitly to recover.",
        );
      const committed = findCommittedRun(index, token, existing.runId, fence);
      if (committed) {
        await reconcileCommittedClaim(layout, token, existing, committed).catch(
          () => undefined,
        );
        if (existing.checkpointId === checkpoint) {
          const claimLayout = existing.layout ?? "v1";
          if (claimLayout === targetLayout) {
            throw publishedGenerationError(
              "This checkpoint already produced a published generation.",
              committed.generationId,
            );
          }
        }
      } else if (existing.state === "active") {
        if (Date.now() - Date.parse(existing.heartbeatAt) > CLAIM_STALE_MS) {
          // The run that held this claim was killed. Replacing it is safe:
          // publishRun already refuses a stale claim, and the dead owner's
          // claim token no longer matches the new record. Its staging folder
          // belongs to nobody now.
          await removeRunStaging(session.stagingDir, existing.runId);
        } else {
          const claimLayout = existing.layout ?? "v1";
          if (
            existing.checkpointId !== checkpoint ||
            claimLayout !== targetLayout
          )
            throw new StoreError("RUN_ACTIVE");
          return { role: "join", runId: existing.runId };
        }
      }
    }

    const now = new Date().toISOString();
    const record: ClaimRecord = {
      schemaVersion: 1,
      state: "active",
      runId: randomUUID(),
      claimToken: randomHex(32),
      main: { ...key },
      checkpointId: checkpoint,
      generation: session.meta.generationCount + 1,
      fence: fence?.tombstone ?? null,
      createdAt: now,
      heartbeatAt: now,
      // A v1 claim records nothing new: absent means v1 to every reader.
      ...(targetLayout === "v1" ? {} : { layout: targetLayout }),
    };
    await assertStoreCapacity(layout.root, MAX_RECORD_BYTES);
    await writePrivateFileAtomic(
      path.join(layout.claimsDir, `${token}.json`),
      JSON.stringify(record),
    );
    return { role: "owner", claim: toPublicClaim(record, layout.root) };
  });
}

/** Resolve only a primary entry committed by the indexed run generation. */
export async function resolvePublishedPreparation(
  root: string,
  main: NodeKey,
  checkpointId: string,
  bound?: ObservationBound,
  options?: { layout?: GenerationLayout },
): Promise<PreparationResolution> {
  const checkpoint = parseIdentifier(checkpointId, "INVALID_CHECKPOINT_ID");
  const key = parseNodeKey(main, "INVALID_NODE_KEY");
  const targetLayout: GenerationLayout = options?.layout ?? "v1";
  const primaryKind = primaryKindForLayout(targetLayout);

  return await withSessionLock(
    root,
    key,
    async (layout, token) => {
      assertObservationBound(bound);
      const fence = await readFence(layout, token, bound);
      assertObservationBound(bound);
      const index = await readIndex(layout, bound);
      const primaryEntry = index?.entries.find(
        (entry) =>
          entry.sessionToken === token &&
          entry.checkpointId === checkpoint &&
          entry.kind === primaryKind &&
          (entry.layout ?? "v1") === targetLayout &&
          isCurrentGeneration(entry, fence),
      );
      assertObservationBound(bound);
      if (primaryEntry)
        return {
          status: "published",
          receipt: receiptFromRun(
            (index?.entries ?? []).filter(
              (entry) =>
                entry.sessionToken === token &&
                isCurrentGeneration(entry, fence),
            ),
            primaryEntry.runId,
            targetLayout,
          ),
        };
      const claim = await readClaimRecord(layout, token, bound);
      assertObservationBound(bound);
      if (!claim) throw new StoreError("RUN_NOT_FOUND");
      if (claim.checkpointId !== checkpoint)
        throw new StoreError("RUN_NOT_FOUND");
      const claimLayout = claim.layout ?? "v1";
      if (claimLayout !== targetLayout) throw new StoreError("RUN_NOT_FOUND");
      if (!isCurrentGeneration(claim, fence))
        throw new StoreError(
          "CLAIM_REVOKED",
          "This run was revoked by a deletion or cancellation; re-run deletion or cancel explicitly to recover.",
        );
      if (claim.state !== "published") {
        const committed = findCommittedRun(index, token, claim.runId, fence);
        if (committed) throw new StoreError("PREPARATION_RECEIPT_UNAVAILABLE");
      }
      if (claim.state === "canceled") throw new StoreError("CLAIM_REVOKED");
      if (claim.state === "published")
        throw new StoreError("PREPARATION_RECEIPT_UNAVAILABLE");
      if (Date.now() - Date.parse(claim.heartbeatAt) > CLAIM_STALE_MS)
        throw new StoreError("STALE_CLAIM");
      assertObservationBound(bound);
      return { status: "in-progress", runId: claim.runId };
    },
    bound,
  );
}

/**
 * Settle one observation at the caller's absolute deadline or abort while the
 * started operation keeps ownership of anything it acquires. The operation is
 * not abandoned: its own bound checks stop it at the first late await, and its
 * `finally` blocks close file handles and release locks. A late settlement is
 * discarded, so it can never return a receipt.
 *
 * ES2022 target: `Promise.withResolvers` is not available.
 */
async function settleObservation<T>(
  bound: ObservationBound,
  start: () => Promise<T>,
): Promise<T> {
  assertObservationBound(bound);
  const operation = start();
  const remaining = bound.deadline - performance.now();
  if (remaining <= 0) {
    operation.catch(() => undefined);
    throw new StoreError("DEADLINE_EXCEEDED");
  }
  let timer: NodeJS.Timeout | undefined;
  let onAbort: (() => void) | undefined;
  const guard = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new StoreError("DEADLINE_EXCEEDED")),
      remaining,
    );
    timer.unref?.();
    onAbort = () => reject(new StoreError("ABORTED"));
    if (bound.signal.aborted) onAbort();
    else bound.signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([operation, guard]);
  } finally {
    clearTimeout(timer);
    if (onAbort) bound.signal.removeEventListener("abort", onAbort);
  }
}

/** Observe an existing local run without holding a lock while waiting or restarting it. */
export async function waitForPublishedPreparation(
  root: string,
  main: NodeKey,
  checkpointId: string,
  options: PreparationWaitOptions,
): Promise<ArtifactReceipt> {
  const validateOptions = (): void => {
    if (
      !options ||
      !options.signal ||
      typeof options.signal.aborted !== "boolean" ||
      !Number.isFinite(options.deadline) ||
      options.deadline <= performance.now() ||
      options.deadline - performance.now() > PREPARATION_WAIT_MAX_MS
    )
      throw new StoreError("PREPARATION_WAIT_DEADLINE");
    if (options.signal.aborted)
      throw new StoreError("PREPARATION_WAIT_ABORTED");
  };
  validateOptions();
  const expectedRunId = parseIdentifier(
    options.expectedRunId,
    "INVALID_RUN_ID",
  );
  const bound: ObservationBound = {
    deadline: options.deadline,
    signal: options.signal,
  };
  const mapObservationError = (error: unknown): never => {
    if (error instanceof StoreError) {
      if (error.code === "RUN_NOT_FOUND") throw new StoreError("CLAIM_REVOKED");
      if (error.code === "DEADLINE_EXCEEDED")
        throw new StoreError("PREPARATION_WAIT_DEADLINE");
      if (error.code === "ABORTED")
        throw new StoreError("PREPARATION_WAIT_ABORTED");
    }
    throw error;
  };
  const observeOnce = async (): Promise<PreparationResolution> => {
    try {
      return await settleObservation(bound, () =>
        resolvePublishedPreparation(root, main, checkpointId, bound, {
          layout: options.layout,
        }),
      );
    } catch (error) {
      return mapObservationError(error);
    }
  };
  const initial = await observeOnce();
  validateOptions();
  if (initial.status === "published") {
    if (initial.receipt.runId !== expectedRunId)
      throw new StoreError("CLAIM_REVOKED");
    return initial.receipt;
  }
  if (initial.runId !== expectedRunId) throw new StoreError("CLAIM_REVOKED");
  for (let read = 1; read < PREPARATION_WAIT_READS; read += 1) {
    validateOptions();
    if (options.deadline - performance.now() < PREPARATION_WAIT_INTERVAL_MS)
      throw new StoreError("PREPARATION_WAIT_DEADLINE");
    try {
      await delay(PREPARATION_WAIT_INTERVAL_MS, undefined, {
        signal: options.signal,
      });
    } catch {
      throw new StoreError("PREPARATION_WAIT_ABORTED");
    }
    validateOptions();
    const result = await observeOnce();
    validateOptions();
    const resultRunId =
      result.status === "published" ? result.receipt.runId : result.runId;
    if (expectedRunId !== resultRunId) throw new StoreError("CLAIM_REVOKED");
    if (result.status === "published") return result.receipt;
  }
  throw new StoreError("PREPARATION_WAIT_READ_LIMIT");
}

function prepareArtifacts(artifacts: PublishArtifact[]): PreparedArtifact[] {
  if (!Array.isArray(artifacts) || artifacts.length === 0)
    throw new StoreError("INVALID_ARTIFACTS");
  const prepared: PreparedArtifact[] = [];
  const seenIds = new Set<string>();
  const seenKinds = new Set<string>();
  let totalBytes = 0;
  for (const artifact of artifacts) {
    if (artifact === null || typeof artifact !== "object")
      throw new StoreError("INVALID_ARTIFACTS");
    const artifactId = parseIdentifier(
      artifact.artifactId,
      "INVALID_ARTIFACT_ID",
    );
    const kind = artifact.kind;
    if (
      typeof kind !== "string" ||
      !Object.prototype.hasOwnProperty.call(ARTIFACT_FILES, kind)
    )
      throw new StoreError("INVALID_ARTIFACTS");
    if (seenIds.has(artifactId) || seenKinds.has(kind))
      throw new StoreError("INVALID_ARTIFACTS");
    let data: Buffer;
    if (typeof artifact.content === "string")
      data = Buffer.from(artifact.content, "utf8");
    else if (artifact.content instanceof Uint8Array)
      data = Buffer.from(artifact.content);
    else throw new StoreError("INVALID_ARTIFACTS");
    totalBytes += data.length;
    if (totalBytes > DEFAULT_LIMITS.outputBytes)
      throw new StoreError("ARTIFACT_TOO_LARGE");
    seenIds.add(artifactId);
    seenKinds.add(kind);
    prepared.push({
      artifactId,
      kind: kind as ArtifactKind,
      fileName: ARTIFACT_FILES[kind as ArtifactKind],
      data,
    });
  }
  return prepared;
}

function validateLabels(labels: PublishOptions["labels"]): void {
  if (labels === undefined) return;
  if (labels === null || typeof labels !== "object" || Array.isArray(labels))
    throw new StoreError("INVALID_LABELS");
  for (const key of Object.keys(labels)) {
    if (key !== "title" && key !== "project")
      throw new StoreError("INVALID_LABELS");
  }
  for (const value of [labels.title, labels.project]) {
    if (value !== undefined && !labelSchema.safeParse(value).success)
      throw new StoreError("INVALID_LABELS");
  }
}

/**
 * Publish a complete generation for the claimed run.
 *
 * Ordering inside the session lock: recheck claim/fence, stage artifacts
 * privately on the same filesystem, flush and close, rename the staging
 * directory, then atomically replace the neutral index pointer. A failure
 * before the pointer swap removes its own generation so nothing partial is
 * advertised. Only this claim can publish; canceled/deleted claims cannot.
 */
export async function publishRun(
  claim: RunClaim,
  artifacts: PublishArtifact[],
  options: PublishOptions = {},
): Promise<PublishResult> {
  const identity = validateClaim(claim);
  const key = identity.main;
  return await withSessionLock(claim.root, key, async (layout, token) => {
    const session = await ensureSession(layout, key, token, { create: false });
    if (!session) throw new StoreError("CLAIM_REVOKED");
    const record = await readClaimRecord(layout, token);
    if (
      !record ||
      record.runId !== identity.runId ||
      record.claimToken !== identity.claimToken ||
      record.checkpointId !== identity.checkpointId ||
      record.generation !== identity.generation
    )
      throw new StoreError("CLAIM_REVOKED");
    const fence = await readFence(layout, token);
    if (!isCurrentGeneration(record, fence))
      throw new StoreError("CLAIM_REVOKED");
    if (record.state === "canceled") throw new StoreError("CLAIM_REVOKED");
    if (record.state === "published") throw new StoreError("CLAIM_CONSUMED");
    const committedIndex = await readIndex(layout);
    const committedRun = findCommittedRun(
      committedIndex,
      token,
      record.runId,
      fence,
    );
    if (committedRun) {
      await reconcileCommittedClaim(layout, token, record, committedRun);
      throw new StoreError("CLAIM_CONSUMED");
    }
    if (Date.now() - Date.parse(record.heartbeatAt) > CLAIM_STALE_MS)
      throw new StoreError("CLAIM_STALE");

    const prepared = prepareArtifacts(artifacts);
    // An explicit layout, or the one the claim was acquired for; artifact
    // kinds never select a layout, so generations without an explicit layout
    // publish as v1.
    const layoutId: GenerationLayout = options.layout ?? claim.layout ?? "v1";
    const layoutDef = GENERATION_LAYOUTS[layoutId];
    const generationSchemaVersion =
      options.schemaVersion ?? layoutDef.schemaVersion;
    // Never write a generation this store could not read back.
    if (!SUPPORTED_GENERATION_SCHEMA_VERSIONS.includes(generationSchemaVersion))
      throw new StoreError("UNSUPPORTED_SCHEMA_VERSION");
    validateLabels(options.labels);
    const status = resolveStatus(options.status);
    const publishedAt = resolveTimestamp(options.publishedAt);
    const artifactBytes = prepared.reduce(
      (total, artifact) => total + artifact.data.length,
      0,
    );
    // Uniqueness is checked against every persisted entry before anything is
    // staged. IDs are run-derived, so stale rows cannot collide with a fresh
    // run; this avoids reading other sessions' fences inside the commit window.
    const artifactIds = new Set(
      (committedIndex?.entries ?? []).map((entry) => entry.artifactId),
    );
    await removeRunStaging(session.stagingDir, claim.runId);

    const measured = await measureStore(layout.root);
    if (measured.generations + 1 > STORE_LIMITS.generations)
      throw new StoreError("STORE_GENERATION_LIMIT");

    const stageDir = path.join(
      session.stagingDir,
      `${claim.runId}-${randomHex(4)}`,
    );
    const generationId = `${String(session.meta.generationCount + 1).padStart(
      6,
      "0",
    )}-${randomHex(6)}`;
    const generationDir = path.join(session.generationsDir, generationId);
    const publicationReserve =
      artifactBytes +
      MAX_INDEX_BYTES +
      MAX_META_BYTES +
      MAX_RECORD_BYTES +
      2 * MAX_INDEX_POINTER_BYTES;
    if (measured.bytes + publicationReserve > STORE_LIMITS.bytes)
      throw new StoreError("STORE_BYTE_LIMIT");
    let published = false;
    await options.guard?.();
    await createPrivateDirectory(stageDir);
    try {
      for (const artifact of prepared)
        await writePrivateFileExclusive(
          path.join(stageDir, artifact.fileName),
          artifact.data,
        );
      // A v1 generation must stay byte-compatible with what the store wrote
      // before layouts existed: four artifact files and nothing else. Only a
      // v2 generation records its layout and serialization version here.
      if (layoutId === "v2") {
        const generationMeta = {
          schemaVersion: generationSchemaVersion,
          layout: layoutId,
          generationId,
          runId: record.runId,
          checkpointId: record.checkpointId,
          publishedAt,
        };
        await writePrivateFileExclusive(
          path.join(stageDir, "generation.json"),
          JSON.stringify(generationMeta),
        );
      }
      await syncDirectory(stageDir);
      await fsp.rename(stageDir, generationDir);
      await syncDirectory(session.generationsDir);

      const index = committedIndex;
      const entries: IndexEntry[] = [...(index?.entries ?? [])];
      for (const artifact of prepared) {
        if (artifactIds.has(artifact.artifactId))
          throw new StoreError("ARTIFACT_ID_EXISTS");
        artifactIds.add(artifact.artifactId);
        entries.push({
          artifactId: artifact.artifactId,
          sessionToken: token,
          generationId,
          runId: record.runId,
          checkpointId: record.checkpointId,
          kind: artifact.kind,
          status,
          publishedAt,
          bytes: artifact.data.length,
          fence: record.fence ?? null,
          // v1 entries stay byte-compatible: absent means v1/1 to readers.
          ...(layoutId === "v1"
            ? {}
            : { schemaVersion: generationSchemaVersion, layout: layoutId }),
        });
      }
      const nextIndex: IndexGeneration = {
        schemaVersion: 1,
        generation: (index?.generation ?? 0) + 1,
        updatedAt: publishedAt,
        counts: countEntries(entries),
        entries,
      };
      const indexBytes = Buffer.byteLength(JSON.stringify(nextIndex), "utf8");
      if (indexBytes > MAX_INDEX_BYTES) throw new StoreError("INDEX_TOO_LARGE");
      const afterStaging = await measureStore(layout.root);
      const metadataReserve =
        MAX_INDEX_POINTER_BYTES * 2 + MAX_META_BYTES + MAX_RECORD_BYTES;
      if (
        afterStaging.bytes + indexBytes + metadataReserve >
        STORE_LIMITS.bytes
      )
        throw new StoreError("STORE_BYTE_LIMIT");
      await writeIndexGeneration(layout, nextIndex);
      published = true;

      const nextMeta: SessionMeta = {
        ...session.meta,
        updatedAt: publishedAt,
        generationCount: session.meta.generationCount + 1,
        lastGenerationId: generationId,
        ...(options.labels
          ? { labels: { ...(session.meta.labels ?? {}), ...options.labels } }
          : {}),
      };
      await writePrivateFileAtomic(
        session.metaPath,
        serializeSessionMeta(nextMeta),
      );
      await writePrivateFileAtomic(
        path.join(session.dir, "current"),
        generationId,
      );
      const consumed: ClaimRecord = {
        ...record,
        state: "published",
        heartbeatAt: publishedAt,
        publishedGenerationId: generationId,
      };
      await writePrivateFileAtomic(
        path.join(layout.claimsDir, `${token}.json`),
        JSON.stringify(consumed),
      );
      return {
        generationId,
        status,
        artifactIds: prepared.map((artifact) => artifact.artifactId),
        publishedAt,
        bytes: artifactBytes,
      };
    } finally {
      await removePrivateTree(stageDir).catch(() => undefined);
      let visible = published;
      if (!visible) {
        try {
          visible =
            (await readIndex(layout))?.entries.some(
              (entry) =>
                entry.runId === record.runId &&
                entry.generationId === generationId,
            ) ?? false;
        } catch {
          visible = true;
        }
      }
      if (!visible)
        await removePrivateTree(generationDir).catch(() => undefined);
    }
  });
}

/** Cancel an active claim. Published generations are not cancellable. */
export async function cancelRun(claim: RunClaim): Promise<void> {
  const identity = validateClaim(claim);
  const key = identity.main;
  await withSessionLock(claim.root, key, async (layout, token) => {
    const record = await readClaimRecord(layout, token);
    if (!record) return;
    if (
      record.runId !== identity.runId ||
      record.claimToken !== identity.claimToken
    )
      throw new StoreError("CLAIM_REVOKED");
    const fence = await readFence(layout, token);
    const committed = findCommittedRun(
      await readIndex(layout),
      token,
      record.runId,
      fence,
    );
    if (committed) {
      await reconcileCommittedClaim(layout, token, record, committed).catch(
        () => undefined,
      );
      throw new StoreError("CLAIM_CONSUMED");
    }
    if (record.state === "published" && isCurrentGeneration(record, fence))
      throw new StoreError("CLAIM_CONSUMED");
    if (record.state === "active" || record.state === "published") {
      const now = new Date().toISOString();
      const canceled: ClaimRecord = {
        ...record,
        state: "canceled",
        heartbeatAt: now,
        canceledAt: now,
        cancelReason: "user",
      };
      await assertStoreCapacity(layout.root, MAX_RECORD_BYTES);
      await writePrivateFileAtomic(
        path.join(layout.claimsDir, `${token}.json`),
        JSON.stringify(canceled),
      );
    }
    const session = await ensureSession(layout, key, token, { create: false });
    if (session) await removeRunStaging(session.stagingDir, record.runId);
  });
}

/**
 * Manual retention deletion. Writes the tombstone first so every claim issued
 * before this point is invalid, then removes managed artifacts and index
 * entries. Source transcripts and unrelated files are untouched.
 *
 * Every persisted version is validated before the tombstone or any unlink, so
 * a store holding an unknown generation/index version is left untouched.
 */
export async function deleteSession(
  root: string,
  main: NodeKey,
): Promise<DeleteResult> {
  const key = parseNodeKey(main, "INVALID_NODE_KEY");
  return await withSessionLock(root, key, async (layout, token) => {
    const index = await readIndex(layout);
    const sessionDir = path.join(layout.sessionsDir, token);
    const generationsDir = path.join(sessionDir, "generations");
    const meta = await readMeta(layout, token);
    // Validate the volume and, when metadata exists, the persisted identity
    // before any traversal or state change: a substituted session tree must be
    // refused without writing a tombstone, touching the index or removing
    // anything. An interrupted removal can leave meta.json without
    // generations/; that remnant must stay deletable.
    await assertSessionTreeOnStoreVolume(layout, token, meta, {
      allowMissingGenerations: true,
    });
    // An unreadable generation directory is unknown state, not an empty one.
    const generationsStats = await lstatOrNull(generationsDir);
    if (generationsStats) {
      if (generationsStats.isSymbolicLink() || !generationsStats.isDirectory())
        throw new StoreError("UNSAFE_PATH");
      const genEntries = await fsp.readdir(generationsDir, {
        withFileTypes: true,
      });
      for (const genEntry of genEntries) {
        if (!genEntry.isDirectory()) continue;
        await assertGenerationSupported(
          path.join(generationsDir, genEntry.name),
        );
      }
    }
    const remaining = index
      ? index.entries.filter((entry) => entry.sessionToken !== token)
      : [];
    const removedArtifacts = index
      ? index.entries.length - remaining.length
      : 0;
    const now = new Date().toISOString();
    const fence: FenceRecord = {
      schemaVersion: 1,
      tombstone: randomHex(16),
      deletedAt: now,
    };
    const fenceBody = JSON.stringify(fence);
    // Retention deletion must start near the byte cap. Reserve only the
    // control writes that precede freeing managed data; the index rewrite
    // happens after the session tree is removed.
    await assertStoreCapacity(
      layout.root,
      Buffer.byteLength(fenceBody, "utf8") +
        MAX_RECORD_BYTES +
        MAX_INDEX_POINTER_BYTES,
    );
    await writePrivateFileAtomic(
      path.join(layout.fencesDir, `${token}.json`),
      fenceBody,
    );
    const claimPath = path.join(layout.claimsDir, `${token}.json`);
    const claimBuffer = await readPrivateFileOptional(
      claimPath,
      MAX_RECORD_BYTES,
    );
    if (claimBuffer) {
      const record = parseRecord(
        claimRecordSchema,
        claimBuffer,
        "INVALID_CLAIM_RECORD",
      );
      if (record.state === "active")
        await writePrivateFileAtomic(
          claimPath,
          JSON.stringify({
            ...record,
            state: "canceled",
            heartbeatAt: now,
            canceledAt: now,
            cancelReason: "deleted",
          }),
        );
      await removePrivateFile(claimPath, MAX_RECORD_BYTES);
    }
    const nextIndex: IndexGeneration | null =
      index && removedArtifacts > 0
        ? {
            schemaVersion: 1,
            generation: index.generation + 1,
            updatedAt: now,
            counts: countEntries(remaining),
            entries: remaining,
          }
        : null;
    // Prefer dropping the entries before removing data so deleted artifacts
    // are never listed. Near the cap this reservation can fail; then freeing
    // the session first makes the same bounded rewrite fit.
    let indexed = false;
    if (nextIndex) {
      try {
        await writeIndexGeneration(layout, nextIndex);
        indexed = true;
      } catch (error) {
        if (!(error instanceof StoreError && error.code === "STORE_BYTE_LIMIT"))
          throw error;
      }
    }

    if (meta) {
      await removePrivateTree(sessionDir, {
        dev: await storeRootDevice(layout),
        ino: meta.ino,
      });
    } else {
      const remnant = await lstatOrNull(sessionDir);
      if (remnant) {
        if (remnant.isSymbolicLink() || !remnant.isDirectory())
          throw new StoreError("UNSAFE_PATH");
        await removePrivateTree(sessionDir);
      }
    }

    if (nextIndex && !indexed) await writeIndexGeneration(layout, nextIndex);

    await removePrivateFile(
      path.join(layout.stateDir, `${token}.json`),
      MAX_META_BYTES,
    );
    try {
      await pruneIndexHistory(layout);
    } catch {
      throw new StoreError(
        "DELETE_INDEX_HISTORY_INCOMPLETE",
        "Session data removed; re-run delete to finish index history cleanup.",
      );
    }
    return {
      deleted: meta !== null,
      removedArtifacts,
      tombstone: fence.tombstone,
    };
  });
}

/**
 * Drop every retained index snapshot except the pointer target. Deletion uses
 * this so older generations cannot keep listing a removed session's neutral
 * IDs/timestamps; the current generation is authoritative and already rebuilt
 * without that session. Fence records persist by design as opaque residue.
 */
async function pruneIndexHistory(layout: StoreLayout): Promise<void> {
  const pointer = await readPrivateFileOptional(
    layout.indexPointer,
    MAX_INDEX_POINTER_BYTES,
  );
  if (!pointer) return;
  const keep = pointer.toString("utf8").trim();
  // Only a genuinely absent directory means there is nothing to prune; any
  // other enumeration failure is unknown history state and must reach the
  // delete wrapper so it reports DELETE_INDEX_HISTORY_INCOMPLETE.
  let files: string[];
  try {
    files = await fsp.readdir(layout.indexGenerationsDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  for (const file of files) {
    if (file === keep) continue;
    await removePrivateFile(
      path.join(layout.indexGenerationsDir, file),
      MAX_INDEX_BYTES,
    );
  }
}

/** Resolve one neutral artifact ID to a validated owner-private path. */
export async function resolveArtifact(
  root: string,
  artifactId: string,
): Promise<ResolvedArtifact> {
  const id = parseIdentifier(artifactId, "INVALID_ARTIFACT_ID");
  const layout = storeLayout(await verifyPrivateRoot(root));
  const index = await readIndex(layout);
  let entry: IndexEntry | null = null;
  for (const candidate of index?.entries ?? []) {
    if (candidate.artifactId !== id) continue;
    const fence = await readFence(layout, candidate.sessionToken);
    if (isCurrentGeneration(candidate, fence)) {
      entry = candidate;
      break;
    }
  }
  if (!entry) throw new StoreError("ARTIFACT_NOT_FOUND");
  return await resolveEntry(layout, entry);
}

/** The validated paths of an index entry that was current when the caller read the index. */
async function resolveEntry(
  layout: StoreLayout,
  entry: IndexEntry,
): Promise<ResolvedArtifact> {
  const sessionDir = path.join(layout.sessionsDir, entry.sessionToken);
  const meta = await readMeta(layout, entry.sessionToken);
  if (!meta) throw new StoreError("ARTIFACT_MISSING");
  await assertSessionTreeOnStoreVolume(layout, entry.sessionToken, meta);
  const generationDir = path.join(
    sessionDir,
    "generations",
    entry.generationId,
  );
  const generationStats = await lstatOrNull(generationDir);
  if (!generationStats) throw new StoreError("ARTIFACT_MISSING");
  assertPrivateDirectory(generationDir, generationStats);
  if (process.platform === "win32")
    await verifyWindowsPrivatePath(generationDir);
  await assertGenerationSupported(generationDir);
  const absolutePath = path.join(generationDir, ARTIFACT_FILES[entry.kind]);
  const stats = await lstatOrNull(absolutePath);
  if (!stats) throw new StoreError("ARTIFACT_MISSING");
  assertPrivateFile(absolutePath, stats);
  if (process.platform === "win32")
    await verifyWindowsPrivatePath(absolutePath);
  if (Number(stats.size) !== entry.bytes)
    throw new StoreError("ARTIFACT_CHANGED");
  return {
    artifactId: entry.artifactId,
    kind: entry.kind,
    status: entry.status,
    sessionToken: entry.sessionToken,
    generationId: entry.generationId,
    absolutePath,
    bytes: entry.bytes,
    publishedAt: entry.publishedAt,
  };
}

export type PublishedLedger = {
  readonly bytes: number;
  /** Validates the stored files now, like `resolveArtifact`. */
  resolve(): Promise<ResolvedArtifact>;
};

/**
 * Every current ledger, from one read of the index.
 *
 * The cross-session views and the nightly sweep need all of them at once.
 * Resolving each artifact on its own reads and validates the whole index
 * again, which takes about 47 seconds for a store of 2,000 reports. So the
 * index is read once here, and `resolve()` reuses the entry it found; the
 * stored files are still validated before they are handed out. The order is
 * the order of the index, and deleted or replaced reports stay out.
 */
export async function listPublishedLedgers(
  root: string,
): Promise<PublishedLedger[]> {
  const layout = storeLayout(await verifyPrivateRoot(root));
  const index = await readIndex(layout);
  if (!index) return [];
  const entries = await currentIndexEntries(layout, index.entries);
  const ledgers: PublishedLedger[] = [];
  for (const entry of entries) {
    if (entry.kind !== "ledger") continue;
    ledgers.push({
      bytes: entry.bytes,
      resolve: () => resolveEntry(layout, entry),
    });
  }
  return ledgers;
}

/**
 * Latest publication time per session token. This is the read-only view the
 * nightly `prepare --finished` sweep uses to skip sessions whose stored report
 * is still current: it reads the index only, never a report or a session file.
 * A store that does not exist yet has nothing prepared.
 */
export async function latestPublishedBySession(
  root: string,
): Promise<ReadonlyMap<string, string>> {
  let layout: StoreLayout;
  try {
    layout = storeLayout(await verifyPrivateRoot(root));
  } catch (error) {
    if (error instanceof StoreError && error.code === "ROOT_MISSING")
      return new Map();
    throw error;
  }
  const index = await readIndex(layout);
  if (!index) return new Map();
  const entries = await currentIndexEntries(layout, index.entries);
  const latest = new Map<string, string>();
  for (const entry of entries) {
    const previous = latest.get(entry.sessionToken);
    if (
      previous === undefined ||
      Date.parse(entry.publishedAt) > Date.parse(previous)
    ) {
      latest.set(entry.sessionToken, entry.publishedAt);
    }
  }
  return latest;
}

/** Bounded neutral index page; page size is fixed at 100. */
export async function listPublished(
  root: string,
  options: { limit?: number; cursor?: string } = {},
): Promise<PublishedPage> {
  const layout = storeLayout(await verifyPrivateRoot(root));
  const index = await readIndex(layout);
  if (!index) return { entries: [], nextCursor: null };
  // Filter before pagination so invalidated entries cannot occupy page slots
  // or cursor positions.
  const entries = await currentIndexEntries(layout, index.entries);
  const requested = options.limit ?? INDEX_PAGE_SIZE;
  const limit = Math.min(
    Math.max(
      Number.isFinite(requested) ? Math.trunc(requested) : INDEX_PAGE_SIZE,
      1,
    ),
    INDEX_PAGE_SIZE,
  );
  let start = 0;
  if (options.cursor !== undefined) {
    const cursor = parseIdentifier(options.cursor, "INVALID_CURSOR");
    const found = entries.findIndex((entry) => entry.artifactId === cursor);
    if (found < 0) throw new StoreError("INVALID_CURSOR");
    start = found + 1;
  }
  const page = entries.slice(start, start + limit).map((entry) => ({
    artifactId: entry.artifactId,
    kind: entry.kind,
    status: entry.status,
    publishedAt: entry.publishedAt,
    bytes: entry.bytes,
  }));
  const nextCursor =
    start + limit < entries.length && page.length > 0
      ? page[page.length - 1].artifactId
      : null;
  return { entries: page, nextCursor };
}
