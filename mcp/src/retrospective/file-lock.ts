import { randomBytes } from "node:crypto";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import fsp from "node:fs/promises";
import {
  StoreError,
  installPrivateFileExclusive,
  lstatOrNull,
  readPrivateFileOptional,
} from "./platform-private";

export const STORE_LOCK_TIMEOUT_MS = 5_000;
const LOCK_RETRY_MS = 10;
const MAX_LOCK_BYTES = 4_096;

/**
 * The budget of a bounded observation: a monotonic deadline and an abort
 * signal. The store uses the same shape for its own reads.
 */
export type FileLockBound = {
  readonly deadline: number;
  readonly signal: AbortSignal;
};

export function assertBound(bound?: FileLockBound): void {
  if (!bound) return;
  if (bound.signal.aborted) throw new StoreError("ABORTED");
  if (!Number.isFinite(bound.deadline) || performance.now() >= bound.deadline)
    throw new StoreError("DEADLINE_EXCEEDED");
}

function randomHex(bytes: number): string {
  return randomBytes(bytes).toString("hex");
}

function lockRecord(token: string): string {
  return JSON.stringify({
    schemaVersion: 1,
    token,
    pid: process.pid,
    at: new Date().toISOString(),
  });
}

async function releaseLock(
  lockPath: string,
  token: string,
  busyCode: string,
): Promise<void> {
  const buffer = await readPrivateFileOptional(lockPath, MAX_LOCK_BYTES);
  if (!buffer) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(buffer.toString("utf8"));
  } catch {
    throw new StoreError(busyCode, "Lock record is unreadable during release.");
  }
  if (parsed === null || typeof parsed !== "object")
    throw new StoreError(busyCode, "Lock record is unreadable during release.");
  if (Reflect.get(parsed, "token") !== token)
    throw new StoreError(busyCode, "Lock ownership changed during release.");
  await fsp.rm(lockPath, { force: true });
}

/**
 * A lock record that cannot name its owner is abandoned only after this long.
 * Current code never leaves such a file: locks are complete before their name
 * exists, and a draft is never read. This stays for locks written by older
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
  const buffer = await readPrivateFileOptional(filePath, MAX_LOCK_BYTES);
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
    const again = await readPrivateFileOptional(filePath, MAX_LOCK_BYTES);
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
  bound?: FileLockBound,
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
      await installPrivateFileExclusive(right, lockRecord(randomHex(16)), {
        ...(bound ? { bound } : {}),
      });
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

/**
 * Run a task while nobody else holds this lock file. The task is serialized
 * with every other process that asks for the same file, across the store and
 * the consent file.
 */
export async function withFileLock<T>(
  lockPath: string,
  busyCode: string,
  task: () => Promise<T>,
  bound?: FileLockBound,
): Promise<T> {
  const token = randomHex(16);
  const deadline = performance.now() + STORE_LOCK_TIMEOUT_MS;
  for (;;) {
    assertBound(bound);
    try {
      // A fresh lock is a private file like any other; creating it through the
      // private primitive establishes the owner/ACL on Windows so the release
      // read can verify it. The hard link makes the record complete before the
      // lock name exists, so a waiter never sees an empty lock it might take
      // for abandoned.
      await installPrivateFileExclusive(lockPath, lockRecord(token), {
        ...(bound ? { bound } : {}),
      });
      assertBound(bound);
      break;
    } catch (error) {
      const busy =
        (error as NodeJS.ErrnoException).code === "EEXIST" ||
        (error instanceof StoreError && error.code === "FILE_EXISTS");
      if (!busy) {
        await releaseLock(lockPath, token, busyCode).catch(() => undefined);
        throw error;
      }
      const deadlineRemaining = deadline - performance.now();
      const boundRemaining = bound
        ? bound.deadline - performance.now()
        : Number.POSITIVE_INFINITY;
      const remaining = Math.min(deadlineRemaining, boundRemaining);
      if (remaining <= 0) {
        if (boundRemaining <= 0) throw new StoreError("DEADLINE_EXCEEDED");
        throw new StoreError(busyCode);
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
    assertBound(bound);
    outcome = { ok: true, value: await task() };
  } catch (error) {
    outcome = { ok: false, error };
  }
  try {
    await releaseLock(lockPath, token, busyCode);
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
