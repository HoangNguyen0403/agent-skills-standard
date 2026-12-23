import { randomBytes } from "node:crypto";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import fsp from "node:fs/promises";
import {
  StoreError,
  readPrivateFileOptional,
  writePrivateFileExclusive,
} from "./platform-private";

export const STORE_LOCK_TIMEOUT_MS = 5_000;
const LOCK_RETRY_MS = 10;
const MAX_LOCK_BYTES = 4_096;

export type FileLockBound = {
  readonly deadline: number;
  readonly signal: AbortSignal;
};

function assertBound(bound?: FileLockBound): void {
  if (!bound) return;
  if (bound.signal.aborted) throw new StoreError("ABORTED");
  if (!Number.isFinite(bound.deadline) || performance.now() >= bound.deadline)
    throw new StoreError("DEADLINE_EXCEEDED");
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

export async function withFileLock<T>(
  lockPath: string,
  busyCode: string,
  task: () => Promise<T>,
  bound?: FileLockBound,
): Promise<T> {
  const token = randomBytes(16).toString("hex");
  const deadline = performance.now() + STORE_LOCK_TIMEOUT_MS;
  for (;;) {
    assertBound(bound);
    try {
      // A fresh lock is a private file like any other; creating it through the
      // private primitive establishes the owner/ACL on Windows so the release
      // read can verify it. Directly opening it left the default token owner.
      await writePrivateFileExclusive(
        lockPath,
        JSON.stringify({
          schemaVersion: 1,
          token,
          pid: process.pid,
          at: new Date().toISOString(),
        }),
        bound ? { bound } : {},
      );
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
