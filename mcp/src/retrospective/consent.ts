import fs from "node:fs";
import fsp from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

import {
  NOFOLLOW_FLAG,
  StoreError,
  ensurePrivateRoot,
  lstatOrNull,
  verifyWindowsPrivatePath,
  writePrivateFileAtomic,
} from "./platform-private";
import { withFileLock } from "./file-lock";

/**
 * Version 6 counts prompts but no typed prompts and no question forms. Version
 * 7, released with 0.13.0, adds the counting of typed prompts. Version 8 adds
 * the counting of question forms and the choice of question text per project.
 * Versions 6 and 7 stay readable for what they say: an older record keeps the
 * parts that its text covers and leaves out the rest.
 */
export const CONSENT_TEXT_VERSION = "8";
export const MAX_TEXT_CHOICES = 200;

export const CONSENT_TEXT = `Retrospective collection runs entirely on your local machine.
Zero model calls and zero network requests are made.
All report files are stored with owner-only private permissions on disk.
Transcripts and session events are read only from the explicitly listed source roots.
Source root and unsupported-store paths are canonicalized (symlinks resolved) before consent, to refuse aliases that would make an unsupported store readable. This uses path metadata only; the check reads no transcript content.
Agent records are read only from the listed agent-record roots. Four fields of each record are kept: agent id, provider, session id and parent agent id. They are used to find which sessions belong to one run.
Outcomes recorded through this server's record_outcome tool are stored in the private store as hashed session, check and attempt references with passed or failed status. No command, message, output, label, path or raw session id is stored. The actor comes from the host session environment, not tool arguments. A recorded outcome is an agent declaration: it is not proof that a check passed, not human correction, and not independent approval. Records are read only under this consent and never sent over the network.
Reports include decisions that agents recorded through this server's record_decision tool, with a short agent-written label. Secrets are removed from labels on a best-effort basis.
Permission-request records include the requested command or title and its verdict. Command and label secret redaction is best-effort; unusual secrets can remain. Permission command text appears only in the ledger and HTML report, not in the summary or tool response.
Reports also read commit, file and line counts and the current branch name from git in the main session's working folder, which is outside the listed source roots. The branch name and the counts are stored. Commit messages, file names and file contents are not stored.
The names of the session's folder and of the folder above it are stored, not the full path.
Messages that arrive in the main session are read on this machine to find the prompts you typed, and to count go-ahead prompts, corrections and finish-check results. From this, only the counts and the last finish-check result are stored, no message text.
If you run or schedule "ags retrospective prepare --finished", AGS makes a report for every finished session in the listed source roots that changed in the last 7 days, or since the date you give. A session is finished when its file has not changed for two hours. AGS reads the first prompt of each one to leave out sessions that another agent started. These reports keep no question text.
Reports count the question forms agents show you through the host's question tool: how many you answered or cancelled, how long each stayed open, and whether the host's timer sent the answer.
Question text is off. You can turn it on for one project with: ags retrospective text-on
When it is on, the record and its HTML page get a copy of each question, its options, which option was preselected or recommended, its short field name, and your answer. The cross-session page shows the questions that came back in two or more sessions, with your answers. Chat messages and the explanations around a question are not copied.
While it counts, AGS loads whole lines of the session file and whole stored records into memory, also when question text is off. When it is off, no question or answer is taken out of them.
Secrets are removed on a best-effort basis; unusual secrets can remain.
These files are private to your user account. An agent running as you could still open them, and a backup or sync of the folder would include them.
A project is one Git clone and its worktrees. To recognise it, AGS reads the location, file number and creation time of its Git folder, and stores a hash of them with the folder's name.
To avoid keeping text from the wrong project, or from before you turned it on, AGS compares the disk number and file number of the session's folder with those of the folder where AGS was started. For a session and its sub-agents, it also checks when they started, when their worktree was created, and whether they were moved.
Text is kept from sessions that start after you turn it on, when the session's own agent prepares the report. Sessions that you choose yourself, also earlier ones, keep text only if you confirm which project they belong to.
After "text-off" reports success, AGS makes no new copies under these settings. The cross-session page shows the old text until it is built again. Stored records keep their text until you delete them, and it can appear on that page again if you turn text back on.
After a crash, unfinished copies can stay in the report folder. Deleting one record does not remove them; deleting the folder does.
Long text is shortened or left out. Text that cannot be read is left out. The report says so.
You can revoke this consent at any time by running:
  ags retrospective disable
This deletes your settings and text choices. Stored reports and the cross-session page stay until you delete them.`;

export type TextChoice = {
  projectId: string;
  name: string;
  text: "on" | "off";
  choiceId: string;
  onSince: string | null;
  changedAt: string;
};

/** Texts that a person accepted earlier and that still allow reports. */
const EARLIER_TEXT_VERSIONS = ["6", "7"] as const;

export type ConsentRecord = {
  schemaVersion: 1;
  consentTextVersion: "6" | "7" | "8";
  grantedAt: string;
  storeRoot: string;
  allowedSourceRoots: string[];
  allowedAgentRecordRoots?: string[];
  storageRiskAcknowledged: true;
  /** The accepted grant. Version 8 always holds it; earlier texts never do. */
  grantId?: string;
  /** Version 8 only. */
  textChoices?: TextChoice[];
};

export type ConsentRead =
  | { state: "enabled"; record: ConsentRecord }
  | {
      state: "disabled";
      reason: "missing" | "invalid" | "permissive" | "symlink" | "version";
    };

const ISO_8601_WITH_TIMEZONE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/;

/**
 * A consent record is a handful of JSON keys. Anything larger is not a record
 * this server wrote, and the cap bounds the bytes pulled from a descriptor
 * that a third party may be rewriting.
 */
const MAX_CONSENT_BYTES = 256 * 1024;

/**
 * `O_NOFOLLOW` refuses a symlink swapped in after the path checks (ELOOP);
 * `O_NONBLOCK` keeps a FIFO swap from blocking the open/read. All trust
 * decisions are made against the OPEN descriptor, never the path.
 */
const CONSENT_READ_FLAGS =
  fs.constants.O_RDONLY | NOFOLLOW_FLAG | (fs.constants.O_NONBLOCK ?? 0);

function isAbsolutePath(candidate: string): boolean {
  if (typeof candidate !== "string" || candidate.length === 0) return false;
  if (candidate.includes("\0")) return false;
  return path.isAbsolute(candidate);
}

const sharedConsentFields = {
  schemaVersion: z.literal(1),
  grantedAt: z
    .string()
    .regex(ISO_8601_WITH_TIMEZONE)
    .refine((val) => !Number.isNaN(Date.parse(val))),
  storeRoot: z.string().refine(isAbsolutePath),
  allowedSourceRoots: z
    .array(z.string().refine(isAbsolutePath))
    .min(1)
    .refine((roots) => new Set(roots).size === roots.length),
  allowedAgentRecordRoots: z
    .array(z.string().refine(isAbsolutePath))
    .refine((roots) => new Set(roots).size === roots.length)
    .optional(),
  storageRiskAcknowledged: z.literal(true),
} as const;

const textChoiceSchema = z
  .strictObject({
    projectId: z.string().regex(/^[0-9a-f]{64}$/),
    name: z
      .string()
      .min(1)
      .refine((value) => [...value].length <= 100)
      .refine((value) => !/[\p{Cc}\p{Cf}]/u.test(value)),
    text: z.enum(["on", "off"]),
    choiceId: z.string().regex(/^[0-9a-f]{32}$/),
    onSince: z
      .string()
      .regex(ISO_8601_WITH_TIMEZONE)
      .refine((value) => !Number.isNaN(Date.parse(value)))
      .nullable(),
    changedAt: z
      .string()
      .regex(ISO_8601_WITH_TIMEZONE)
      .refine((value) => !Number.isNaN(Date.parse(value))),
  })
  .superRefine((choice, ctx) => {
    if ((choice.text === "on") !== (choice.onSince !== null)) {
      ctx.addIssue({
        code: "custom",
        message: "onSince must match text choice.",
      });
    }
  });

/** The current text: a grant is always named, text choices may still be empty. */
export const consentRecordSchema = z.strictObject({
  ...sharedConsentFields,
  consentTextVersion: z.literal(CONSENT_TEXT_VERSION),
  grantId: z.string().regex(/^[0-9a-f]{32}$/),
  textChoices: z
    .array(textChoiceSchema)
    .max(MAX_TEXT_CHOICES)
    .refine(
      (choices) =>
        new Set(choices.map((choice) => choice.projectId)).size ===
        choices.length,
    )
    .refine(
      (choices) =>
        new Set(choices.map((choice) => choice.choiceId)).size ===
        choices.length,
    )
    .optional(),
});

/** The texts accepted before version 8: no grant identity, no text choices. */
export const earlierConsentRecordSchema = z.strictObject({
  ...sharedConsentFields,
  consentTextVersion: z.enum(EARLIER_TEXT_VERSIONS),
});

/** What the accepted text allows. Only the parser and `writeConsent` compare versions. */
export function consentCovers(
  record: Pick<ConsentRecord, "consentTextVersion">,
): { promptSignals: boolean; questionForms: boolean } {
  return {
    promptSignals: record.consentTextVersion !== "6",
    questionForms: record.consentTextVersion === "8",
  };
}

/** The same enable: everything is equal except the text choices. */
export function isSameEnable(
  left: ConsentRecord,
  right: ConsentRecord,
): boolean {
  return isDeepStrictEqual(
    { ...left, textChoices: undefined },
    { ...right, textChoices: undefined },
  );
}

export function consentNotice(
  record: Pick<ConsentRecord, "consentTextVersion">,
): string | null {
  if (record.consentTextVersion === "8") return null;
  if (record.consentTextVersion === "7")
    return "Question forms need the new consent text; run ags retrospective enable.";
  return "Prompt counts, finish checks and question forms need the new consent text; run ags retrospective enable.";
}

const MISSING_AGENT_RECORDS_NOTICE =
  "AGS no longer finds one of the allowed places for Paseo's agent records, so reports can miss the sessions of helpers. Run ags retrospective enable to allow the new place.";

export async function statusNotice(
  record: Pick<ConsentRecord, "consentTextVersion" | "allowedAgentRecordRoots">,
): Promise<string | null> {
  const looks = await Promise.allSettled(
    (record.allowedAgentRecordRoots ?? []).map((root) => fsp.lstat(root)),
  );
  // Only a place that does not exist counts; `status` never fails over a place.
  const gone = looks.some(
    (look) => look.status === "rejected" && look.reason?.code === "ENOENT",
  );
  const notices = [
    consentNotice(record),
    gone ? MISSING_AGENT_RECORDS_NOTICE : null,
  ].filter((notice) => notice !== null);
  return notices.join(" ") || null;
}

export function consentFilePath(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = os.homedir(),
): string {
  if (platform === "win32") {
    const appData = env.APPDATA;
    const baseDir =
      appData && path.win32.isAbsolute(appData)
        ? appData
        : path.win32.join(home, "AppData", "Roaming");
    return path.win32.join(
      baseDir,
      "agent-skills-standard",
      "retrospective-consent.json",
    );
  }
  const xdg = env.XDG_CONFIG_HOME;
  const baseDir =
    xdg && path.posix.isAbsolute(xdg) ? xdg : path.posix.join(home, ".config");
  return path.posix.join(
    baseDir,
    "agent-skills-standard",
    "retrospective-consent.json",
  );
}

function parseConsentText(raw: string): ConsentRead {
  if (raw.trim().length === 0) {
    return { state: "disabled", reason: "invalid" };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { state: "disabled", reason: "invalid" };
  }
  if (
    parsed === null ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    Reflect.get(parsed, "schemaVersion") !== 1
  ) {
    return { state: "disabled", reason: "invalid" };
  }
  const version = Reflect.get(parsed, "consentTextVersion");
  if (typeof version !== "string") {
    return { state: "disabled", reason: "invalid" };
  }
  // An unknown version fails closed before any field is looked at, so a record
  // of a text nobody accepted can never be read as one that was.
  const schema =
    version === CONSENT_TEXT_VERSION
      ? consentRecordSchema
      : (EARLIER_TEXT_VERSIONS as readonly string[]).includes(version)
        ? earlierConsentRecordSchema
        : null;
  if (!schema) {
    return { state: "disabled", reason: "version" };
  }
  const parsedResult = schema.safeParse(parsed);
  if (!parsedResult.success) {
    return { state: "disabled", reason: "invalid" };
  }
  return { state: "enabled", record: parsedResult.data };
}

function openFailure(error: unknown): ConsentRead {
  const code = (error as NodeJS.ErrnoException | null | undefined)?.code;
  if (code === "ELOOP") return { state: "disabled", reason: "symlink" };
  if (code === "ENOENT") return { state: "disabled", reason: "missing" };
  return { state: "disabled", reason: "invalid" };
}

/**
 * Read and validate a consent record through a single open descriptor, so the
 * regular-file, ownership, mode, size, and content checks all describe the
 * exact bytes returned. A path swapped between the checks and the read fails
 * closed instead of substituting content.
 */
async function readConsentDescriptor(target: string): Promise<ConsentRead> {
  let handle: FileHandle | undefined;
  try {
    try {
      handle = await fsp.open(target, CONSENT_READ_FLAGS);
    } catch (error) {
      return openFailure(error);
    }
    const stats = await handle.stat({ bigint: true });
    if (stats.isSymbolicLink() || !stats.isFile()) {
      return { state: "disabled", reason: "invalid" };
    }
    if (process.platform === "win32") {
      try {
        await verifyWindowsPrivatePath(target);
      } catch {
        return { state: "disabled", reason: "permissive" };
      }
    } else {
      if ((stats.mode & 0o077n) !== 0n) {
        return { state: "disabled", reason: "permissive" };
      }
      const uid =
        typeof process.getuid === "function" ? process.getuid() : null;
      if (uid !== null && stats.uid !== BigInt(uid)) {
        return { state: "disabled", reason: "permissive" };
      }
    }
    if (stats.size === 0n || stats.size > BigInt(MAX_CONSENT_BYTES)) {
      return { state: "disabled", reason: "invalid" };
    }
    const buffer = Buffer.alloc(Number(stats.size));
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(
        buffer,
        offset,
        buffer.length - offset,
        offset,
      );
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    return parseConsentText(buffer.subarray(0, offset).toString("utf8"));
  } catch {
    return { state: "disabled", reason: "invalid" };
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

export async function readConsent(filePath?: string): Promise<ConsentRead> {
  const target = filePath ?? consentFilePath();
  try {
    const parentStats = await lstatOrNull(path.dirname(target));
    if (parentStats?.isSymbolicLink()) {
      return { state: "disabled", reason: "symlink" };
    }
    // Path-level absence/symlink checks first so the reason codes stay stable on
    // every platform (Windows cannot refuse a symlink at open time).
    const fileStats = await lstatOrNull(target);
    if (fileStats === null) {
      return { state: "disabled", reason: "missing" };
    }
    if (fileStats.isSymbolicLink()) {
      return { state: "disabled", reason: "symlink" };
    }
    return await readConsentDescriptor(target);
  } catch {
    return { state: "disabled", reason: "invalid" };
  }
}

export async function writeConsent(
  record: ConsentRecord,
  filePath?: string,
): Promise<void> {
  // Only the current text is ever written: an older text is something a
  // person accepted once, not something this code may hand out.
  const parsedResult = consentRecordSchema.safeParse(record);
  if (!parsedResult.success) {
    throw new StoreError("INVALID_CONSENT", "Invalid consent record.");
  }
  const target = filePath ?? consentFilePath();
  const dir = path.dirname(target);
  await ensurePrivateRoot(dir);
  const serialized = JSON.stringify(record, null, 2) + "\n";
  if (Buffer.byteLength(serialized, "utf8") > MAX_CONSENT_BYTES) {
    throw new StoreError(
      "INVALID_CONSENT",
      "Consent record exceeds the size limit.",
    );
  }
  await writePrivateFileAtomic(target, serialized);
}

export function isSameGrant(
  left: ConsentRecord,
  right: ConsentRecord,
): boolean {
  return isDeepStrictEqual(left, right);
}

export function consentLockPath(filePath?: string): string {
  return `${filePath ?? consentFilePath()}.lock`;
}

/**
 * The settings folder needs a disk where a lock file is complete before its
 * name exists, which hard links give and a copy cannot. The same rule as the
 * report store, under its own code so the messages can say which folder is
 * meant.
 */
export function consentLinkFailed(folder: string): StoreError {
  return new StoreError(
    "CONSENT_LINK_FAILED",
    `The folder with the AGS settings needs a local disk that supports hard links, and this one doesn't: ${folder}.`,
  );
}

export async function withConsentLock<T>(
  task: () => Promise<T>,
  filePath?: string,
): Promise<T> {
  let taskStarted = false;
  try {
    return await withFileLock(
      consentLockPath(filePath),
      "CONSENT_BUSY",
      async () => {
        taskStarted = true;
        return task();
      },
    );
  } catch (error) {
    if (taskStarted) throw error;
    if (error instanceof StoreError && error.code === "STORE_LINK_FAILED")
      throw consentLinkFailed(path.dirname(filePath ?? consentFilePath()));
    throw new StoreError("CONSENT_BUSY");
  }
}
export async function removeConsent(filePath?: string): Promise<boolean> {
  const target = filePath ?? consentFilePath();
  const stats = await lstatOrNull(target);
  if (!stats) return false;
  if (stats.isDirectory() && !stats.isSymbolicLink()) {
    throw new StoreError("UNSAFE_PATH", "Refusing to unlink a directory.");
  }
  await fsp.rm(target, { force: true });
  return true;
}
