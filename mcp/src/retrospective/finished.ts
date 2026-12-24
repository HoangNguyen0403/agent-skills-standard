import { constants } from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { DEFAULT_LIMITS } from "./contracts";
import {
  consentCovers,
  consentFilePath,
  consentLinkFailed,
  isSameEnable,
  readConsent,
  type ConsentRecord,
} from "./consent";
import { isPathInside } from "./discovery";
import { NOFOLLOW_FLAG, StoreError } from "./platform-private";
import { countPromptSignals } from "./prompt-signals";
import { runRetrospective, type RunResult } from "./run";
import { SessionTracker } from "../services/SessionTracker";
import { latestPublishedBySession, sessionToken } from "./store";

/**
 * `prepare --finished`: one bounded sweep over the consented session roots.
 *
 * It exists because `runRetrospective` costs one to two seconds per session,
 * also when nothing is new. So the sweep settles everything it can from file
 * metadata and the store index first, and only then calls the full engine:
 *
 * 1. a file that changed less than two hours ago is still active — no read;
 * 2. a file above the report byte budget can never be prepared — no read;
 * 3. a stored report newer than both the file and the consent — no read;
 * 4. the first prompt carries another agent's message tag — one bounded read.
 *
 * Nothing here starts a scheduler or writes a state file: the store already
 * knows which session has a report.
 */

const HOUR_MS = 3_600_000;

/** A session is finished when its file has not changed for two hours. */
export const FINISHED_AFTER_MS = 2 * HOUR_MS;
/** Default look-back when `--since` is not given. */
export const FINISHED_DEFAULT_WINDOW_MS = 7 * 24 * HOUR_MS;
/**
 * How far the look for the first prompt reads. The engine drops a line above
 * 1 MiB, so a first prompt it can read ends within 2 MiB unless more than 1 MiB
 * of other lines come first. The latest one seen ended at 754 KB.
 */
export const FIRST_PROMPT_BYTES = 2 * 1024 * 1024;
/** At most this many new reports per run. */
export const MAX_REPORTS_PER_RUN = 50;
/** At most this much wall clock per run. */
export const RUN_BUDGET_MS = 10 * 60_000;
/** One stuck session must not eat the whole run budget. */
export const SESSION_TIMEOUT_MS = 2 * 60_000;
/** Kernel-side refusal to follow a symlink swapped in after the listing. */
const READ_FLAGS =
  constants.O_RDONLY | NOFOLLOW_FLAG | (constants.O_NONBLOCK ?? 0);
/** The host id discovery assigns to local sessions. */
const LOCAL_HOST_ID = "local";
/** OMP names a session file `<start time>_<session id>.jsonl`. */
const OMP_FILE_NAME =
  /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z_([0-9A-Za-z-]+)\.jsonl$/;
/** Store refusals that mean "move or delete stored reports", never "retry". */
const STORE_FULL_CODES: Record<string, true> = Object.freeze({
  STORE_GENERATION_LIMIT: true,
  STORE_BYTE_LIMIT: true,
  INDEX_TOO_LARGE: true,
});
/** Another run holds this session, and this run must not open a second one. */
const ACTIVE_CODES: Record<string, true> = Object.freeze({
  RUN_ACTIVE: true,
});

export const DISABLED_NOTICE =
  "Session retrospectives are disabled. Run `ags retrospective enable` in an interactive terminal to enable them.";
export const CONSENT_TEXT_NOTICE =
  "This command reads the first prompt of each session, and your consent doesn't cover that yet. Run `ags retrospective enable` in an interactive terminal to accept the current text.";
export const BUSY_NOTICE =
  "Another process is writing to the report store. Run this command again later.";
export const UNSUITABLE_DISK_NOTICE =
  "The report store needs a local disk that supports hard links, and this one doesn't. Choose another folder with `ags retrospective enable --store-root <folder>`.";
export const consentLinkNotice = (folder: string): string =>
  consentLinkFailed(folder).message;

export type FinishedSkipReason =
  "active" | "worker" | "tooLarge" | "unreadable";

export type FinishedCounts = {
  /** New reports published by this run. */
  prepared: number;
  /** Sessions whose stored report is still current. */
  alreadyPrepared: number;
  skipped: Record<FinishedSkipReason, number>;
  /**
   * Sessions for the next run: those this run did not reach, and those it put
   * off because a choice changed while it worked.
   */
  left: number;
};

export type FinishedOutcome =
  | { state: "disabled" }
  | { state: "needs-consent" }
  | { state: "busy" }
  | { state: "unsuitable-disk" }
  | { state: "consent-link-failed"; folder: string }
  | { state: "store-full"; storeRoot: string }
  | { state: "done"; counts: FinishedCounts };

export type FinishedDeps = {
  /** Runs one session; defaults to the real engine. Replaced in tests only. */
  runSession?: (sessionPath: string, signal: AbortSignal) => Promise<RunResult>;
  clock?: () => Date;
  maxReports?: number;
  maxMillis?: number;
  /** A larger file is counted as tooLarge without being opened. */
  maxSessionBytes?: number;
  finishedAfterMs?: number;
  probeBytes?: number;
  /** One session that runs longer than this is counted as unreadable. */
  sessionTimeoutMs?: number;
  listPrepared?: (storeRoot: string) => Promise<ReadonlyMap<string, string>>;
};

export type FinishedRequest = {
  consent: ConsentRecord;
  consentPath?: string;
  workspace: string;
  /** UTC milliseconds the range starts at. */
  sinceMs: number;
  signal?: AbortSignal;
  platform?: NodeJS.Platform;
  deps?: FinishedDeps;
};

type SessionFile = {
  filePath: string;
  size: number;
  mtimeMs: number;
};

/**
 * "worker" is decisive; "unreadable" means no native session header was found;
 * "changed" means the file moved on after the listing and the session is active.
 */
type FirstPromptProbe = "ok" | "worker" | "unreadable" | "changed";

/**
 * The session id inside a file name. OMP puts its start time in front of the
 * id, so the id is what follows the last underscore; a name from another host
 * is its own id.
 */
function sessionIdFromFileName(name: string): string {
  const omp = OMP_FILE_NAME.exec(name);
  if (omp?.[1] !== undefined) return omp[1];
  return name.endsWith(".jsonl") ? name.slice(0, -".jsonl".length) : name;
}

function emptyCounts(): FinishedCounts {
  return {
    prepared: 0,
    alreadyPrepared: 0,
    skipped: { active: 0, worker: 0, tooLarge: 0, unreadable: 0 },
    left: 0,
  };
}

/**
 * The text of a message the way `prompt-signals` reads it: one string, or the
 * text parts of a content array. Only used to ask whether a message carries a
 * `paseo-message` tag at all; the tag rules themselves stay in `prompt-signals`.
 */
function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const texts: string[] = [];
  for (const part of content) {
    if (typeof part !== "object" || part === null) continue;
    if (!("type" in part) || part.type !== "text") continue;
    if (!("text" in part) || typeof part.text !== "string") continue;
    texts.push(part.text);
  }
  return texts.join("");
}

/**
 * A session started by another agent carries that agent's message as its first
 * prompt. `countPromptSignals` already knows every accepted `paseo-message`
 * kind, so a tagged prompt with no prompt a person typed means "not this
 * person's session". Everything else — tagged user prompts, untagged prompts,
 * system notices, unmeasurable content — is left to the full engine.
 */
function isAnotherAgentsPrompt(content: unknown): boolean {
  if (!messageText(content).includes("<paseo-message")) return false;
  const counts = countPromptSignals([{ content }]);
  return counts.state === "measured" && counts.typedPrompts === 0;
}

/**
 * Reads at most `maxBytes` from one file and decides whether it can be settled
 * without the full engine. A file without a native session header in that
 * window is not something a report can be built from.
 */
async function probeFirstPrompt(
  filePath: string,
  maxBytes: number,
  expected: { mtimeMs: number; size: number },
  signal: AbortSignal | undefined,
): Promise<FirstPromptProbe> {
  let handle: fsp.FileHandle;
  try {
    handle = await fsp.open(filePath, READ_FLAGS);
  } catch {
    return "unreadable";
  }
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) return "unreadable";
    if (
      Number(stats.mtimeMs) !== expected.mtimeMs ||
      Number(stats.size) !== expected.size
    ) {
      return "changed";
    }
    const buffer = Buffer.alloc(Math.min(Number(stats.size), maxBytes));
    let offset = 0;
    while (offset < buffer.length) {
      signal?.throwIfAborted();
      const { bytesRead } = await handle.read(
        buffer,
        offset,
        buffer.length - offset,
        offset,
      );
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    return classifyFirstPrompt(buffer.subarray(0, offset));
  } catch {
    return "unreadable";
  } finally {
    await handle.close().catch(() => undefined);
  }
}

function classifyFirstPrompt(buffer: Buffer): FirstPromptProbe {
  const lines = buffer.toString("utf8").split("\n");
  let headerSeen = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line === undefined || line.trim() === "") continue;
    let row: unknown;
    try {
      row = JSON.parse(line);
    } catch {
      // A cut line at the window edge is not evidence; a broken line before
      // the header means this is not a session file this engine can read.
      if (index === lines.length - 1) break;
      return headerSeen ? "ok" : "unreadable";
    }
    if (typeof row !== "object" || row === null || !("type" in row)) continue;
    if (!headerSeen) {
      if (row.type === "title") continue;
      if (
        row.type === "session" &&
        "id" in row &&
        typeof row.id === "string" &&
        row.id.length > 0
      ) {
        headerSeen = true;
        continue;
      }
      return "unreadable";
    }
    if (row.type !== "message" || !("message" in row)) continue;
    const message = row.message;
    if (typeof message !== "object" || message === null) continue;
    if (!("role" in message) || message.role !== "user") continue;
    if (!("content" in message)) continue;
    return isAnotherAgentsPrompt(message.content) ? "worker" : "ok";
  }
  return headerSeen ? "ok" : "unreadable";
}

/**
 * The OMP session files directly inside each consented root and its project
 * folders. Metadata only: nothing is opened, and a symlink is never followed.
 */
async function listSessionFiles(
  roots: readonly string[],
  sinceMs: number,
  isWin: boolean,
  signal: AbortSignal | undefined,
): Promise<SessionFile[]> {
  const seen = new Set<string>();
  const files: SessionFile[] = [];

  const consider = async (
    directory: string,
    root: string,
    name: string,
  ): Promise<void> => {
    if (!name.endsWith(".jsonl")) return;
    const filePath = path.resolve(path.join(directory, name));
    if (seen.has(filePath)) return;
    if (!isPathInside(filePath, root, isWin)) return;
    const stats = await fsp.lstat(filePath).catch(() => null);
    if (!stats?.isFile()) return;
    // Older than the range: left out here, so no later step reads it.
    if (Number(stats.mtimeMs) < sinceMs) return;
    seen.add(filePath);
    files.push({
      filePath,
      size: Number(stats.size),
      mtimeMs: Number(stats.mtimeMs),
    });
  };

  for (const root of roots) {
    signal?.throwIfAborted();
    const entries = await fsp
      .readdir(root, { withFileTypes: true })
      .catch(() => null);
    if (entries === null) continue;
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      if (entry.isFile()) {
        await consider(root, root, entry.name);
        continue;
      }
      if (!entry.isDirectory()) continue;
      const projectFolder = path.join(root, entry.name);
      const inner = await fsp
        .readdir(projectFolder, { withFileTypes: true })
        .catch(() => null);
      if (inner === null) continue;
      for (const child of inner) {
        if (child.isSymbolicLink() || !child.isFile()) continue;
        await consider(projectFolder, root, child.name);
      }
    }
  }
  return files;
}

function outcomeOf(counts: FinishedCounts): FinishedOutcome {
  return { state: "done", counts };
}

/**
 * Consent is gone, or was withdrawn during the run. Nothing more is read; the
 * sessions not reached stay for a run under a valid consent.
 */
function stoppedByConsent(
  counts: FinishedCounts,
  remaining: number,
): FinishedOutcome {
  // Sessions settled from the listing do not count here: this run has done
  // nothing new yet, so the answer is the same one a disabled consent gives.
  if (counts.prepared === 0) return { state: "disabled" };
  counts.left = remaining;
  return outcomeOf(counts);
}

/**
 * Re-reads the accepted choices. A withdrawn consent or a changed grant stops
 * the sweep; a changed text choice does not, because it changes no count here.
 */
async function choicesStillHold(
  consentPath: string,
  original: ConsentRecord,
): Promise<boolean> {
  const current = await readConsent(consentPath);
  return current.state === "enabled" && isSameEnable(original, current.record);
}

/**
 * Runs one session under its own deadline and under the sweep's signal, so a
 * single stuck session becomes one counted failure instead of a hung run.
 */
async function runWithDeadline(
  run: (sessionPath: string, signal: AbortSignal) => Promise<RunResult>,
  sessionPath: string,
  signal: AbortSignal,
  timeoutMs: number,
): Promise<RunResult> {
  const controller = new AbortController();
  const forward = (): void => controller.abort();
  signal.addEventListener("abort", forward, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await run(sessionPath, controller.signal);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", forward);
  }
}

export async function prepareFinishedSessions(
  request: FinishedRequest,
): Promise<FinishedOutcome> {
  // Reading a first prompt is only covered by a text that covers prompt
  // signals. An older record allows the engine but not this sweep, so nothing
  // is listed or opened until the person accepts the text again.
  if (!consentCovers(request.consent).promptSignals)
    return { state: "needs-consent" };
  const deps = request.deps ?? {};
  const clock = deps.clock ?? (() => new Date());
  const startedAt = clock().getTime();
  const maxReports = deps.maxReports ?? MAX_REPORTS_PER_RUN;
  const maxMillis = deps.maxMillis ?? RUN_BUDGET_MS;
  const maxSessionBytes = deps.maxSessionBytes ?? DEFAULT_LIMITS.sourceBytes;
  const finishedAfterMs = deps.finishedAfterMs ?? FINISHED_AFTER_MS;
  const probeBytes = deps.probeBytes ?? FIRST_PROMPT_BYTES;
  const sessionTimeoutMs = deps.sessionTimeoutMs ?? SESSION_TIMEOUT_MS;
  const consentPath = request.consentPath;
  const workspace = request.workspace;

  const runSession =
    deps.runSession ??
    ((sessionPath: string, signal: AbortSignal): Promise<RunResult> =>
      runRetrospective(
        {
          tracker: new SessionTracker(),
          workspace,
          ...(consentPath === undefined ? {} : { consentPath }),
          sessionPath,
          onlyNewEvidence: true,
        },
        signal,
      ));

  const inRange = (
    await listSessionFiles(
      request.consent.allowedSourceRoots,
      request.sinceMs,
      (request.platform ?? process.platform) === "win32",
      request.signal,
    )
  ).sort((left, right) => {
    if (left.mtimeMs !== right.mtimeMs) return left.mtimeMs - right.mtimeMs;
    return left.filePath.localeCompare(right.filePath);
  });
  const prepared =
    deps.listPrepared === undefined
      ? await latestPublishedBySession(request.consent.storeRoot)
      : await deps.listPrepared(request.consent.storeRoot);
  const grantedAtMs = Date.parse(request.consent.grantedAt);
  const counts = emptyCounts();
  const signal = request.signal ?? new AbortController().signal;
  const settingsFolder = path.dirname(consentPath ?? consentFilePath());
  /** Sessions put off because a choice changed while this run worked. */
  let putOff = 0;
  let reports = 0;

  // First pass: settle what the listing and the store already show, without
  // opening anything. The rest waits in one of three lists.
  const missing: SessionFile[] = [];
  const changed: SessionFile[] = [];
  const recheck: SessionFile[] = [];
  for (const file of inRange) {
    if (clock().getTime() - file.mtimeMs < finishedAfterMs) {
      counts.skipped.active += 1;
      continue;
    }
    if (file.size > maxSessionBytes) {
      counts.skipped.tooLarge += 1;
      continue;
    }
    const storedAt = prepared.get(
      sessionToken({
        hostId: LOCAL_HOST_ID,
        sessionId: sessionIdFromFileName(path.basename(file.filePath)),
      }),
    );
    if (storedAt === undefined) {
      missing.push(file);
      continue;
    }
    const storedMs = Date.parse(storedAt);
    // Making a report takes up to two minutes. If the session goes on in that
    // time, the report misses the new part and is still younger than the file.
    // So only a report that is `finishedAfterMs` younger surely covers the
    // whole file. One made by this command always is, because the session was
    // quiet that long before.
    const coversFile = storedMs > file.mtimeMs + finishedAfterMs;
    if (!coversFile) changed.push(file);
    else if (storedMs <= grantedAtMs) recheck.push(file);
    else counts.alreadyPrepared += 1;
  }

  // Sessions without a report go first, then the ones that went on after
  // their report, and only then the ones whose report is merely older than
  // the consent: re-checking hundreds of those must not block a report that
  // is actually missing a part. Each list is oldest first. A session that only
  // needs a re-check is confirmed by the engine as `already-prepared` without
  // a new report and is looked at again next run; that is fine, because it
  // leaves the 7-day range within a week.
  const work = [...missing, ...changed, ...recheck];

  for (let index = 0; index < work.length; index += 1) {
    const file = work[index];
    if (file === undefined) break;
    if (reports >= maxReports || clock().getTime() - startedAt >= maxMillis) {
      counts.left = work.length - index + putOff;
      return outcomeOf(counts);
    }
    signal.throwIfAborted();
    if (
      consentPath !== undefined &&
      !(await choicesStillHold(consentPath, request.consent))
    ) {
      return stoppedByConsent(counts, work.length - index + putOff);
    }
    const probe = await probeFirstPrompt(
      file.filePath,
      probeBytes,
      file,
      signal,
    );
    if (probe === "changed") {
      counts.skipped.active += 1;
      continue;
    }
    if (probe === "unreadable") {
      counts.skipped.unreadable += 1;
      continue;
    }
    if (probe === "worker") {
      counts.skipped.worker += 1;
      continue;
    }

    let result: RunResult;
    try {
      result = await runWithDeadline(
        runSession,
        file.filePath,
        signal,
        sessionTimeoutMs,
      );
    } catch (error) {
      signal.throwIfAborted();
      result = {
        resultVersion: 1,
        state: "failed",
        code: error instanceof StoreError ? error.code : "INTERNAL_ERROR",
      };
    }
    if (result.state === "prepared") {
      reports += 1;
      counts.prepared += 1;
    } else if (result.state === "already-prepared") {
      counts.alreadyPrepared += 1;
    } else if (result.state === "child-session") {
      counts.skipped.worker += 1;
    } else if (result.state === "disabled") {
      return stoppedByConsent(counts, work.length - index + putOff);
    } else {
      const code = (result.state === "failed" && result.code) || "";
      if (code === "CONSENT_CHANGED") {
        // A choice changed while this session was being prepared, so nothing
        // was saved for it: it waits for the next run, and the ones after it
        // can still be saved.
        putOff += 1;
        continue;
      }
      // These concern the whole store or the settings, so every further
      // session would only fail in the same way.
      if (code === "STORE_BUSY" || code === "CONSENT_BUSY")
        return { state: "busy" };
      if (code === "STORE_LINK_FAILED") return { state: "unsuitable-disk" };
      if (code === "CONSENT_LINK_FAILED")
        return { state: "consent-link-failed", folder: settingsFolder };
      if (Object.hasOwn(STORE_FULL_CODES, code))
        return { state: "store-full", storeRoot: request.consent.storeRoot };
      if (Object.hasOwn(ACTIVE_CODES, code)) counts.skipped.active += 1;
      else counts.skipped.unreadable += 1;
    }
  }
  counts.left = putOff;
  return outcomeOf(counts);
}
