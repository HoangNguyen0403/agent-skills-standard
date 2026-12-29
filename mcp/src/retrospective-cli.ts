#!/usr/bin/env node
/**
 * Local, human-invoked retrospective CLI.
 * Boundary rules enforced here:
 * - stdout carries only a minimal machine receipt;
 *   it never carries report text, titles, excerpts or diagnostics.
 * - Consent is interactive and typed in a terminal. It is not
 *   authentication: an agent must never supply it on your behalf.
 * - Failures print a stable code, with fixed safe diagnostics for known
 *   conditions — never a filesystem message, a stack trace or file content.
 */
import fsp from "node:fs/promises";
import { randomBytes } from "node:crypto";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { parseArgs } from "node:util";
import {
  CONSENT_TEXT,
  CONSENT_TEXT_VERSION,
  consentCovers,
  consentLinkFailed,
  MAX_TEXT_CHOICES,
  consentFilePath,
  isSameGrant,
  readConsent,
  removeConsent,
  statusNotice,
  withConsentLock,
  writeConsent,
  type ConsentRead,
  type ConsentRecord,
  type TextChoice,
} from "./retrospective/consent";
import { RetrospectiveError } from "./retrospective/errors";
import { PASEO_DATABASE_NAME } from "./retrospective/paseo-agents";
import { StoreError, whileNobodyPublishes } from "./retrospective/store";
import { runRetrospective, type RunResult } from "./retrospective/run";
import {
  MAX_CHOSEN_SESSIONS,
  askChosenSessions,
  confirmationFor,
  listChosenFiles,
} from "./retrospective/chosen-sessions";
import type { ConfirmedSessions } from "./retrospective/question-text-rule";
import {
  BUSY_NOTICE,
  CONSENT_TEXT_NOTICE,
  DISABLED_NOTICE,
  FINISHED_DEFAULT_WINDOW_MS,
  UNSUITABLE_DISK_NOTICE,
  consentLinkNotice,
  prepareFinishedSessions,
  type FinishedOutcome,
} from "./retrospective/finished";
import { SessionTracker } from "./services/SessionTracker";
import {
  ensurePrivateRoot,
  lstatOrNull,
} from "./retrospective/platform-private";
import { identifyProject } from "./retrospective/project-identity";
import {
  parseIndexQuery,
  prepareIndexPage,
} from "./retrospective/index-report";
import {
  consentCommandMessage,
  preparationRunMessage,
  sourceTooLargeMessage,
} from "./retrospective/run-messages";

const EXIT_OK = 0;
const EXIT_REFUSED = 1;
const EXIT_USAGE = 2;

/** The command plus two arguments for each allowed `--session`, with small headroom. */
const MAX_ARGV = 2 * MAX_CHOSEN_SESSIONS + 4;
const MAX_ARG_CHARS = 4_096;
const SAFE_CODE = /^[A-Z][A-Z0-9_]{0,63}$/;

export const USAGE = [
  "agent-skills-standard-mcp retrospective — local session retrospective (no model calls, no outbound requests).",
  "",
  "Usage:",
  "  agent-skills-standard-mcp retrospective enable [--store-root <absolute>] [--source-root <absolute>]... [--agent-record-root <absolute>]... [--no-agent-records]",
  "    --source-root is repeatable and replaces the default scanned roots",
  "    --agent-record-root is repeatable; without it, ~/.paseo/agents is proposed if it is",
  "    a real directory, otherwise Paseo's database ~/.paseo/paseo.db if it is a real file.",
  "    --no-agent-records opts out.",
  "    The prompt lists exactly which roots will be read, then separately",
  "    discloses any local Claude Code or Gemini transcript folder by presence",
  "    only (never read, enumerated, or consented).",
  "  agent-skills-standard-mcp retrospective disable",
  "  agent-skills-standard-mcp retrospective text-on [--project <folder>]",
  "  agent-skills-standard-mcp retrospective text-off [--project <folder> | --id <id> | --all]",
  "  agent-skills-standard-mcp retrospective index [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--folder NAME]",
  "  agent-skills-standard-mcp retrospective prepare --session <file> [--session <file>]...",
  "    Selects one to 50 native session files inside consented source roots and",
  "    publishes one record each. Relative paths are resolved against the working",
  "    folder. At a terminal, AGS can ask which project they belong to and which",
  "    of them to keep question text for; only the confirmed files keep text. A",
  "    worker session is refused, never promoted.",
  "  agent-skills-standard-mcp retrospective prepare --manifest <file>",
  "    Reads exactly the declared manifest nodes that resolve inside a consented",
  "    source root, then publishes a local summary, ledger and HTML report. A",
  "    declared actor that is missing, restricted or unavailable stays a visible",
  "    coverage gap. A manifest path outside the consented roots is refused.",
  "  agent-skills-standard-mcp retrospective prepare --finished [--since YYYY-MM-DD]",
  "    Prepares one current report for every finished session inside the consented",
  "    source roots. A session is finished when its file has not changed for two",
  "    hours. Files changed in the last 7 days are in range; --since reaches back",
  "    to an earlier start (2026-11-30 or later). Its reports keep no question",
  "    text: a person prepares such a session with --session to keep it. It",
  "    prints one JSON line of counts only and stops after 50 new reports or",
  "    10 minutes.",
  "  agent-skills-standard-mcp retrospective consent-status",
  "",
  "Invoking `ags retrospective <cmd>` runs the same commands through the CLI.",
  "This tool is for a human at a terminal. Consent flags are attestations, not",
  "authentication: an agent must never supply them on your behalf. This tool is",
  "human-facing and must not be invoked automatically from a hosted tool result.",
  "A scheduler the person sets up on their own machine may run prepare --finished;",
  "AGS never starts it.",
  "",
  "Exit codes: 0 complete or explicitly partial publication, 1 failure or refusal,",
  "2 usage error.",
].join("\n");

type Command =
  | "enable"
  | "disable"
  | "consent-status"
  | "index"
  | "prepare"
  | "text-on"
  | "text-off";

const COMMANDS: readonly Command[] = [
  "enable",
  "disable",
  "consent-status",
  "index",
  "prepare",
  "text-on",
  "text-off",
];

const OPTIONS = {
  help: { type: "boolean", short: "h" },
  "store-root": { type: "string" },
  "source-root": { type: "string", multiple: true },
  "agent-record-root": { type: "string", multiple: true },
  "no-agent-records": { type: "boolean" },
  since: { type: "string" },
  finished: { type: "boolean" },
  until: { type: "string" },
  folder: { type: "string" },
  manifest: { type: "string" },
  session: { type: "string", multiple: true },
  project: { type: "string" },
  id: { type: "string" },
  all: { type: "boolean" },
} as const;

type ValueKey = keyof typeof OPTIONS;
type Values = { [K in ValueKey]?: string | boolean | string[] };

/** A flag is accepted only by the command that documents it. */
const ALLOWED: Record<Command, readonly ValueKey[]> = {
  enable: [
    "store-root",
    "source-root",
    "agent-record-root",
    "no-agent-records",
    "help",
  ],
  disable: ["help"],
  "consent-status": ["help"],
  index: ["since", "until", "folder", "help"],
  prepare: ["manifest", "session", "finished", "since", "help"],
  "text-on": ["project", "help"],
  "text-off": ["project", "id", "all", "help"],
};

type TranscriptStoreCandidate = {
  readonly provider: string;
  readonly segments: readonly string[];
};

/** Defaults that become the consented source roots when none are overridden. */
const DEFAULT_SOURCE_ROOT_CANDIDATES: readonly TranscriptStoreCandidate[] = [
  { provider: "OMP", segments: [".omp", "agent", "sessions"] },
  { provider: "Codex", segments: [".codex", "sessions"] },
];

/**
 * Providers that keep local transcripts in a documented default location but
 * have no reader in this build. Presence is checked with one `lstat` so the
 * human knows the history exists; these folders are never enumerated, opened,
 * parsed, added to the consent record, or claimed to be running.
 * Locations are the documented defaults; a relocated store (for example a
 * custom `CLAUDE_CONFIG_DIR`) is not detected.
 */
const UNSUPPORTED_TRANSCRIPT_STORES: readonly TranscriptStoreCandidate[] = [
  { provider: "Claude Code", segments: [".claude", "projects"] },
  { provider: "Gemini", segments: [".gemini", "tmp"] },
];

class UsageError extends Error {}

class Refusal extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "Refusal";
  }
}

type Invocation = { command: Command | null; values: Values };

/**
 * A refusal every person, not only a developer, has to read: one plain line
 * that says what to do. It carries no path and no session detail, except the
 * store folder the person must move or delete.
 */
class NoticeRefusal extends Error {
  constructor(readonly notice: string) {
    super(notice);
    this.name = "NoticeRefusal";
  }
}

const FINISHED_EARLIEST_DATE = "2026-11-30";
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** UTC midnight for a `YYYY-MM-DD` value, or null when it is not a real date. */
function utcDayStart(value: string): number | null {
  const match = DATE_ONLY.exec(value);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const parsed = new Date(ms);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

/** The start of the `--finished` range, in UTC milliseconds. */
function finishedSince(values: Values, now: Date): number {
  const raw = values.since;
  if (raw === undefined) return now.getTime() - FINISHED_DEFAULT_WINDOW_MS;
  if (typeof raw !== "string") {
    throw new UsageError("--since needs a date like 2026-12-01.");
  }
  const since = utcDayStart(raw);
  if (since === null) {
    throw new UsageError("--since needs a date like 2026-12-01.");
  }
  const earliest = utcDayStart(FINISHED_EARLIEST_DATE);
  if (earliest !== null && since < earliest) {
    throw new UsageError(
      `--since must be ${FINISHED_EARLIEST_DATE} or later: older sessions don't show who wrote a message.`,
    );
  }
  return since;
}

export type CliOutcome = { code: number; stdout: string; stderr: string };
export type CliIo = {
  isTTY: boolean;
  ask: (question: string) => Promise<string>;
  write: (text: string) => void;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  home?: string;
};

function parseInvocation(argv: readonly string[]): Invocation {
  if (argv.length > MAX_ARGV) throw new UsageError("Too many arguments.");
  for (const arg of argv) {
    if (arg.length > MAX_ARG_CHARS)
      throw new UsageError("An argument is too long.");
    if (arg.includes("\0")) throw new UsageError("An argument is not valid.");
  }
  let parsed: { values: unknown; positionals: string[] };
  try {
    parsed = parseArgs({
      args: [...argv],
      options: OPTIONS,
      allowPositionals: true,
      strict: true,
    });
  } catch {
    // The parser's own message may quote caller-supplied text, so it is dropped.
    throw new UsageError("Invalid arguments.");
  }
  const values = parsed.values as Values;
  if (values.help === true) return { command: null, values: {} };
  const [command, ...rest] = parsed.positionals;
  if (command === undefined) throw new UsageError("A command is required.");
  if (rest.length > 0) throw new UsageError("Unexpected extra arguments.");
  if (!COMMANDS.includes(command as Command))
    throw new UsageError("Unknown command.");
  const allowed = ALLOWED[command as Command];
  for (const key of Object.keys(values) as ValueKey[]) {
    if (key === "help") continue;
    if (!allowed.includes(key))
      throw new UsageError(`Option --${key} is not valid for ${command}.`);
  }
  return { command: command as Command, values };
}

function normalizeForCompare(target: string, isWin: boolean): string {
  const normalized = path.normalize(target);
  return isWin ? normalized.toLowerCase() : normalized;
}

/** True when the paths are equal or one is an ancestor of the other. */
function pathsOverlap(a: string, b: string, isWin: boolean): boolean {
  const left = normalizeForCompare(a, isWin);
  const right = normalizeForCompare(b, isWin);
  if (left === right) return true;
  const separator = isWin ? "\\" : "/";
  const withSep = (value: string) =>
    value.endsWith(separator) ? value : `${value}${separator}`;
  return left.startsWith(withSep(right)) || right.startsWith(withSep(left));
}

/**
 * `realpath` of the deepest existing ancestor, with the remaining segments
 * appended. Only `ENOENT` may be treated as a missing suffix, and only when
 * `lstat` confirms the entry itself is absent: a dangling symlink, an
 * unreadable component, a link loop, a non-directory component or any I/O
 * failure is ambiguous for the privacy check and refuses enable instead of
 * falling back to a lexical path that could hide an alias.
 */
async function canonicalOrSelf(target: string): Promise<string> {
  try {
    return await fsp.realpath(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code !== "ENOENT") {
      throw new Refusal("SOURCE_ROOT_CANONICALIZATION_FAILED");
    }
    let entryExists = true;
    try {
      await fsp.lstat(target);
    } catch (inner) {
      if ((inner as NodeJS.ErrnoException | null)?.code !== "ENOENT") {
        throw new Refusal("SOURCE_ROOT_CANONICALIZATION_FAILED");
      }
      entryExists = false;
    }
    if (entryExists) throw new Refusal("SOURCE_ROOT_CANONICALIZATION_FAILED");
    const parent = path.dirname(target);
    if (parent === target) {
      throw new Refusal("SOURCE_ROOT_CANONICALIZATION_FAILED");
    }
    const parentReal = await canonicalOrSelf(parent);
    return path.join(parentReal, path.basename(target));
  }
}

/**
 * A consented root must never make an unsupported store reachable, directly,
 * through an ancestor or descendant, or through a symlink alias. Both the
 * lexical and canonical forms are compared in both directions.
 */
async function overlapsUnsupportedStore(
  candidate: string,
  storeRoots: readonly string[],
  isWin: boolean,
): Promise<boolean> {
  const candidateReal = await canonicalOrSelf(candidate);
  for (const store of storeRoots) {
    const storeReal = await canonicalOrSelf(store);
    for (const left of [candidate, candidateReal]) {
      for (const right of [store, storeReal]) {
        if (pathsOverlap(left, right, isWin)) return true;
      }
    }
  }
  return false;
}

/**
 * Refuses to consent to a root that could make an unsupported store readable:
 * the store itself, an ancestor, a descendant, or a symlinked alias of one.
 * Applies to discovered defaults as well as explicit `--source-root` values,
 * because `discovery.ts` follows a symlinked ancestor even though it refuses a
 * symlink at the final root.
 */
async function assertRootsAvoidUnsupportedStores(
  roots: readonly string[],
  home: string,
): Promise<void> {
  const isWin = process.platform === "win32";
  const storeRoots = UNSUPPORTED_TRANSCRIPT_STORES.map((candidate) =>
    path.normalize(path.join(home, ...candidate.segments)),
  );
  for (const root of roots) {
    if (await overlapsUnsupportedStore(root, storeRoots, isWin)) {
      throw new Refusal("SOURCE_ROOT_UNSUPPORTED_STORE");
    }
  }
}

async function resolveAllowedSourceRoots(
  values: Values,
  home: string,
): Promise<string[]> {
  const rawSourceRoots = values["source-root"];
  if (rawSourceRoots === undefined) {
    const existingRoots: string[] = [];
    for (const candidate of DEFAULT_SOURCE_ROOT_CANDIDATES) {
      const root = path.normalize(path.join(home, ...candidate.segments));
      const stats = await lstatOrNull(root);
      if (stats) existingRoots.push(root);
    }
    if (existingRoots.length === 0) {
      throw new Refusal("NO_SOURCE_ROOTS");
    }
    const roots = Array.from(new Set(existingRoots));
    await assertRootsAvoidUnsupportedStores(roots, home);
    return roots;
  }

  if (!Array.isArray(rawSourceRoots) || rawSourceRoots.length === 0) {
    throw new UsageError("--source-root requires at least one path.");
  }
  for (const root of rawSourceRoots) {
    if (typeof root !== "string" || !path.isAbsolute(root)) {
      throw new UsageError(`--source-root must be an absolute path: ${root}`);
    }
    const stats = await lstatOrNull(root);
    if (!stats) {
      throw new UsageError(`Source root does not exist: ${root}`);
    }
  }
  const roots = Array.from(
    new Set(rawSourceRoots.map((r) => path.normalize(r))),
  );
  if (roots.length === 0) {
    throw new Refusal("NO_SOURCE_ROOTS");
  }
  await assertRootsAvoidUnsupportedStores(roots, home);
  return roots;
}

async function resolveAllowedAgentRecordRoots(
  values: Values,
  home: string,
  storeRoot: string,
  sourceRoots: readonly string[],
  platform: NodeJS.Platform,
): Promise<string[]> {
  const explicit = values["agent-record-root"];
  const optedOut = values["no-agent-records"] === true;
  if (optedOut && explicit !== undefined) {
    throw new UsageError(
      "--no-agent-records cannot be combined with --agent-record-root.",
    );
  }
  if (optedOut) return [];

  let candidates: string[];
  if (explicit !== undefined) {
    if (!Array.isArray(explicit) || explicit.length === 0) {
      throw new UsageError("--agent-record-root requires at least one path.");
    }
    candidates = explicit;
  } else {
    const defaultDir = path.normalize(path.join(home, ".paseo", "agents"));
    const dirStats = await lstatOrNull(defaultDir);
    if (dirStats?.isDirectory() === true && !dirStats.isSymbolicLink()) {
      candidates = [defaultDir];
    } else {
      const defaultDb = path.normalize(
        path.join(home, ".paseo", PASEO_DATABASE_NAME),
      );
      const dbStats = await lstatOrNull(defaultDb);
      candidates =
        dbStats?.isFile() === true && !dbStats.isSymbolicLink()
          ? [defaultDb]
          : [];
    }
  }

  const roots: string[] = [];
  const canonicalRoots: string[] = [];
  for (const root of candidates) {
    if (typeof root !== "string" || !path.isAbsolute(root)) {
      throw new UsageError("--agent-record-root must be an absolute path.");
    }
    const normalized = path.normalize(root);
    const stats = await lstatOrNull(normalized);
    // `lstat` says neither of the two about a link. The name decides which one.
    const fits =
      path.basename(normalized) === PASEO_DATABASE_NAME
        ? stats?.isFile()
        : stats?.isDirectory();
    if (!fits) {
      throw new UsageError(
        "Agent-record root must be a real directory or Paseo's paseo.db file.",
      );
    }
    const canonical = await canonicalOrSelf(normalized);
    if (roots.includes(canonical) || canonicalRoots.includes(canonical)) {
      throw new UsageError("Agent-record roots must be unique.");
    }
    roots.push(canonical);
    canonicalRoots.push(canonical);
  }

  const compareRoots = [
    { lexical: storeRoot, canonical: await canonicalOrSelf(storeRoot) },
    ...(await Promise.all(
      sourceRoots.map(async (root) => ({
        lexical: root,
        canonical: await canonicalOrSelf(root),
      })),
    )),
  ];
  const isWin = platform === "win32";
  for (let index = 0; index < roots.length; index += 1) {
    const root = roots[index];
    const canonical = canonicalRoots[index];
    if (root === undefined || canonical === undefined) continue;
    for (const other of compareRoots) {
      if (
        pathsOverlap(root, other.lexical, isWin) ||
        pathsOverlap(canonical, other.canonical, isWin) ||
        pathsOverlap(root, other.canonical, isWin) ||
        pathsOverlap(canonical, other.lexical, isWin)
      ) {
        throw new Refusal("AGENT_RECORD_ROOT_OVERLAP");
      }
    }
    for (let otherIndex = 0; otherIndex < index; otherIndex += 1) {
      const other = roots[otherIndex];
      const otherCanonical = canonicalRoots[otherIndex];
      if (
        other !== undefined &&
        otherCanonical !== undefined &&
        (pathsOverlap(root, other, isWin) ||
          pathsOverlap(canonical, otherCanonical, isWin) ||
          pathsOverlap(root, otherCanonical, isWin) ||
          pathsOverlap(canonical, other, isWin))
      ) {
        throw new UsageError("Agent-record roots must not overlap.");
      }
    }
  }
  await assertRootsAvoidUnsupportedStores(roots, home);
  return roots;
}

/** One `lstat` per candidate: metadata only, no enumeration and no read. */
async function directoryExists(target: string): Promise<boolean> {
  try {
    const stats = await lstatOrNull(target);
    return stats?.isDirectory() === true;
  } catch {
    // An unreadable parent is not evidence of a store, and disclosure must
    // never turn a successful enable into a failure.
    return false;
  }
}

/**
 * Lines for the non-consented disclosure section. Reaching this point means no
 * consented root overlaps a store, so presence is always worth reporting.
 */
async function describeUnsupportedStores(home: string): Promise<string[]> {
  const lines: string[] = [];
  for (const candidate of UNSUPPORTED_TRANSCRIPT_STORES) {
    const root = path.normalize(path.join(home, ...candidate.segments));
    if (!(await directoryExists(root))) continue;
    lines.push(`  - ${candidate.provider}: ${root}`);
  }
  return lines;
}

function sameConsentRead(left: ConsentRead, right: ConsentRead): boolean {
  if (left.state !== right.state) return false;
  if (left.state === "enabled" && right.state === "enabled") {
    return isSameGrant(left.record, right.record);
  }
  return (
    left.state === "disabled" &&
    right.state === "disabled" &&
    left.reason === right.reason
  );
}

async function runEnable(
  values: Values,
  io: CliIo,
): Promise<{ schemaVersion: 1; enabled: true }> {
  if (!io.isTTY) throw new Refusal("TTY_REQUIRED");
  const targetPath = consentFilePath(io.env, io.platform, io.home);
  const original = await readConsent(targetPath);

  const home = io.home ?? os.homedir();

  let storeRoot: string;
  const rawStoreRoot = values["store-root"];
  if (rawStoreRoot !== undefined) {
    if (typeof rawStoreRoot !== "string" || !path.isAbsolute(rawStoreRoot)) {
      throw new UsageError("--store-root must be an absolute path.");
    }
    storeRoot = path.normalize(rawStoreRoot);
  } else {
    storeRoot = path.normalize(path.join(home, "ags", "diagnostics"));
  }

  const allowedSourceRoots = await resolveAllowedSourceRoots(values, home);
  const allowedAgentRecordRoots = await resolveAllowedAgentRecordRoots(
    values,
    home,
    storeRoot,
    allowedSourceRoots,
    io.platform ?? process.platform,
  );
  const unsupportedStores = await describeUnsupportedStores(home);

  const promptLines = [
    CONSENT_TEXT,
    "",
    `Store root: ${storeRoot}`,
    "Allowed source roots (read after consent):",
    ...allowedSourceRoots.map((root) => `  - ${root}`),
    "Allowed agent-record roots (read after consent):",
    ...(allowedAgentRecordRoots.length > 0
      ? allowedAgentRecordRoots.flatMap((root) =>
          path.basename(root) === PASEO_DATABASE_NAME
            ? [
                `  - ${root}`,
                "    This is Paseo's database. It also holds your chats and access data. AGS",
                "    opens it read-only and asks only for the four fields named above.",
              ]
            : [`  - ${root}`],
        )
      : ["  - none"]),
  ];
  if (unsupportedStores.length > 0) {
    promptLines.push(
      "",
      "Local transcript folders detected for providers this build cannot read.",
      "Presence only: never enumerated, read, parsed, or added to the consent",
      "record, and not evidence that the provider is running:",
      ...unsupportedStores,
    );
  }
  if (
    original.state === "enabled" &&
    (original.record.textChoices?.length ?? 0) > 0
  ) {
    promptLines.push(
      "",
      "Question text will be off for every project. Your earlier choices for single projects are removed.",
    );
  }
  promptLines.push("", 'Type "yes" to enable: ');
  const promptText = promptLines.join("\n");

  io.write(promptText);
  const answer = await io.ask('Type "yes" to enable: ');
  if (answer.trim() !== "yes") {
    throw new Refusal("CONSENT_DECLINED");
  }

  const record: ConsentRecord = {
    schemaVersion: 1,
    consentTextVersion: CONSENT_TEXT_VERSION,
    grantId: randomBytes(16).toString("hex"),
    grantedAt: new Date().toISOString(),
    storeRoot,
    allowedSourceRoots,
    allowedAgentRecordRoots,
    storageRiskAcknowledged: true,
    textChoices: [],
  };

  await ensurePrivateRoot(path.dirname(targetPath));
  await withConsentLock(async () => {
    const current = await readConsent(targetPath);
    if (!sameConsentRead(original, current)) {
      throw new Refusal("CONSENT_CHANGED");
    }
    await writeConsent(record, targetPath);
  }, targetPath);
  return { schemaVersion: 1, enabled: true };
}

/** Said when the store stayed busy: one report may still appear after this answer. */
const STILL_SAVING_NOTICE =
  "Reports are off. Another AGS process was still saving a report, so that one can still appear.\n";

async function runDisable(
  io: CliIo,
): Promise<{ schemaVersion: 1; enabled: false; removed: boolean }> {
  const targetPath = consentFilePath(io.env, io.platform, io.home);
  const parent = await lstatOrNull(path.dirname(targetPath));
  if (parent === null || !parent.isDirectory()) {
    return { schemaVersion: 1, enabled: false, removed: false };
  }
  /** Deletes the consent file, and with it every text choice in it. */
  const deleteConsent = async (): Promise<boolean> => {
    const consent = await readConsent(targetPath);
    if (consent.state !== "enabled") return await removeConsent(targetPath);
    let deleted = false;
    try {
      await whileNobodyPublishes(consent.record.storeRoot, async () => {
        deleted = await removeConsent(targetPath);
      });
      return deleted;
    } catch (error) {
      // The store cannot be waited for. Deleting without the store lock still
      // ends with the consent gone; a task that already deleted it keeps
      // `deleted` true.
      deleted = deleted || (await removeConsent(targetPath));
      // A store that stays busy is a process that may be saving a report right
      // now; it can still appear after this answer. Another failure means
      // nothing can be saved there, so there is nothing to say.
      if (error instanceof StoreError && error.code === "STORE_BUSY")
        io.write(STILL_SAVING_NOTICE);
      return deleted;
    }
  };
  let removed: boolean;
  try {
    // Both locks, in the order every other command takes them: a run takes the
    // consent lock while it takes text out of the session and saves the record,
    // and a server of version 0.13.0 that is still running knows only the store
    // lock.
    removed = await withConsentLock(deleteConsent, targetPath);
  } catch (error) {
    // A settings folder on a disk without hard links, accepted by a version
    // that needed no lock there. Deleting without the consent lock is safe:
    // on such a disk no run of this version can take that lock either, so
    // none is taking text out or saving while this command works.
    if (!(error instanceof StoreError) || error.code !== "CONSENT_LINK_FAILED")
      throw error;
    removed = await deleteConsent();
  }
  return { schemaVersion: 1, enabled: false, removed };
}

async function runConsentStatus(io: CliIo): Promise<
  | {
      schemaVersion: 1;
      state: "enabled";
      storeRoot: string;
      allowedSourceRoots: string[];
      allowedAgentRecordRoots: string[];
      questionText: Array<{
        name: string;
        id: string;
        text: "on" | "off";
        since: string;
      }>;
      notice?: string;
    }
  | {
      schemaVersion: 1;
      state: "disabled";
      reason?: string;
    }
> {
  const targetPath = consentFilePath(io.env, io.platform, io.home);
  const consent = await readConsent(targetPath);
  if (consent.state === "enabled") {
    const notice = await statusNotice(consent.record);
    return {
      schemaVersion: 1,
      state: "enabled",
      storeRoot: consent.record.storeRoot,
      allowedSourceRoots: consent.record.allowedSourceRoots,
      allowedAgentRecordRoots: consent.record.allowedAgentRecordRoots ?? [],
      questionText: (consent.record.textChoices ?? []).map((choice) => ({
        name: choice.name,
        id: choice.projectId.slice(0, 12),
        text: choice.text,
        since: choice.onSince ?? choice.changedAt,
      })),
      ...(notice === null ? {} : { notice }),
    };
  }
  io.write(
    consent.reason === "version"
      ? "Reports are off: this version of AGS needs a new consent. Turn them on again with: ags retrospective enable\n"
      : "Reports are off. Turn them on with: ags retrospective enable\n",
  );
  return {
    schemaVersion: 1,
    state: "disabled",
    reason: consent.reason,
  };
}

function projectFolder(raw: string | undefined): string {
  return raw === undefined ? process.cwd() : path.resolve(process.cwd(), raw);
}

function textOnPrompt(name: string, folder: string): string {
  const visibleFolder = folder.replace(/[\p{Cc}\p{Cf}]/gu, "");
  return `Turn on question text for "${name}" (${visibleFolder})?\nReports for this project will copy your questions, options and answers into private files on this machine.\nSecret removal can miss things, and an agent running as you could open the files.\nAll worktrees of this clone are included. Other clones are not.\nSessions that have already started are not included, this one too, unless you choose and confirm them later.\nTo stop: ags retrospective text-off\nType "yes" to turn it on: `;
}

function choiceForProject(
  record: ConsentRecord,
  projectId: string,
): TextChoice | undefined {
  return record.textChoices?.find((choice) => choice.projectId === projectId);
}

async function identify(folder: string) {
  return identifyProject(folder, new AbortController().signal);
}

async function runTextOn(values: Values, io: CliIo): Promise<unknown> {
  if (!io.isTTY) throw new Refusal("TTY_REQUIRED");
  const targetPath = consentFilePath(io.env, io.platform, io.home);
  const original = await readConsent(targetPath);
  if (original.state !== "enabled") throw new Refusal("CONSENT_REQUIRED");
  // An older accepted text covers no question forms, so turning text on would
  // promise something this consent does not allow. Nothing is asked or looked
  // up before this answer.
  if (!consentCovers(original.record).questionForms)
    throw new Refusal("CONSENT_OUTDATED");

  const folder = projectFolder(
    typeof values.project === "string" ? values.project : undefined,
  );
  const project = await identify(folder);
  if (!project) throw new Refusal("PROJECT_UNKNOWN");
  const existing = choiceForProject(original.record, project.id);
  if (existing?.text === "on") {
    return {
      schemaVersion: 1,
      questionText: "on",
      changed: false,
      project: { name: existing.name, id: existing.projectId.slice(0, 12) },
      since: existing.onSince,
    };
  }
  if (
    !existing &&
    (original.record.textChoices?.length ?? 0) >= MAX_TEXT_CHOICES
  )
    throw new Refusal("TEXT_CHOICES_FULL");

  io.write(textOnPrompt(project.name, folder));
  if ((await io.ask('Type "yes" to turn it on: ')).trim() !== "yes")
    throw new Refusal("CONSENT_DECLINED");

  const afterPrompt = await identify(folder);
  if (!afterPrompt || afterPrompt.id !== project.id)
    throw new Refusal("CONSENT_CHANGED");

  let changedAt = "";
  await withConsentLock(async () => {
    const current = await readConsent(targetPath);
    if (
      current.state !== "enabled" ||
      !isSameGrant(original.record, current.record)
    ) {
      throw new Refusal("CONSENT_CHANGED");
    }
    const now = new Date().toISOString();
    changedAt = now;
    const nextChoice: TextChoice = {
      projectId: project.id,
      name: project.name,
      text: "on",
      choiceId: randomBytes(16).toString("hex"),
      onSince: now,
      changedAt: now,
    };
    const choices = [...(current.record.textChoices ?? [])];
    const index = choices.findIndex(
      (choice) => choice.projectId === project.id,
    );
    if (index === -1) choices.push(nextChoice);
    else choices[index] = nextChoice;
    await writeConsent({ ...current.record, textChoices: choices }, targetPath);
  }, targetPath);
  return {
    schemaVersion: 1,
    questionText: "on",
    changed: true,
    project: { name: project.name, id: project.id.slice(0, 12) },
    since: changedAt,
  };
}

async function runTextOff(values: Values, io: CliIo): Promise<unknown> {
  const hasProject = typeof values.project === "string";
  const hasId = typeof values.id === "string";
  const all = values.all === true;
  if (Number(hasProject) + Number(hasId) + Number(all) > 1)
    throw new UsageError("Use only one of --project, --id or --all.");
  if (hasId && !/^[0-9a-fA-F]{6,64}$/.test(values.id as string))
    throw new UsageError("--id must be 6 to 64 hexadecimal characters.");

  const targetPath = consentFilePath(io.env, io.platform, io.home);
  const parent = await lstatOrNull(path.dirname(targetPath));
  if (parent === null || !parent.isDirectory()) {
    throw new Refusal("CONSENT_REQUIRED");
  }
  const existingConsent = await readConsent(targetPath);
  if (existingConsent.state === "enabled") {
    // An older text has no text choices, so there is nothing to turn off and
    // no project to look up.
    if (!consentCovers(existingConsent.record).questionForms) {
      return {
        schemaVersion: 1,
        questionText: "off",
        changed: false,
        projects: [],
      };
    }
  }
  let projectId: string | undefined;
  if (!all && !hasId) {
    if (existingConsent.state !== "enabled")
      throw new Refusal("CONSENT_REQUIRED");
    const folder = projectFolder(
      hasProject ? (values.project as string) : undefined,
    );
    const project = await identify(folder);
    if (!project) throw new Refusal("PROJECT_UNKNOWN");
    projectId = project.id;
  }
  return await withConsentLock(async () => {
    const current = await readConsent(targetPath);
    if (current.state !== "enabled") throw new Refusal("CONSENT_REQUIRED");
    let selected: TextChoice[] = [];
    if (all) {
      selected = current.record.textChoices ?? [];
    } else if (hasId) {
      const matches = (current.record.textChoices ?? []).filter((choice) =>
        choice.projectId.startsWith((values.id as string).toLowerCase()),
      );
      if (matches.length === 0) throw new Refusal("PROJECT_UNKNOWN");
      if (matches.length > 1) throw new Refusal("PROJECT_ID_AMBIGUOUS");
      selected = matches;
    } else {
      selected = (current.record.textChoices ?? []).filter(
        (choice) => choice.projectId === projectId,
      );
    }

    const changed: TextChoice[] = [];
    const now = new Date().toISOString();
    const next = (current.record.textChoices ?? []).map((choice) => {
      if (
        !selected.some((item) => item.projectId === choice.projectId) ||
        choice.text === "off"
      ) {
        return choice;
      }
      const updated: TextChoice = {
        ...choice,
        text: "off",
        choiceId: randomBytes(16).toString("hex"),
        onSince: null,
        changedAt: now,
      };
      changed.push(updated);
      return updated;
    });
    if (changed.length > 0)
      await writeConsent({ ...current.record, textChoices: next }, targetPath);
    return {
      schemaVersion: 1,
      questionText: "off",
      changed: changed.length > 0,
      projects: changed.map((choice) => ({
        name: choice.name,
        id: choice.projectId.slice(0, 12),
      })),
    };
  }, targetPath);
}

async function runIndex(values: Values, io: CliIo): Promise<unknown> {
  const parsed = parseIndexQuery(
    {
      since: values.since,
      until: values.until,
      folder: values.folder,
    },
    new Date(),
  );
  if (!parsed.ok) {
    throw new Refusal(parsed.code);
  }

  const targetPath = consentFilePath(io.env, io.platform, io.home);
  const page = await prepareIndexPage(targetPath, parsed.query);
  if (page.state === "disabled") {
    return {
      schemaVersion: 1,
      state: "disabled",
      reason: page.reason,
    };
  }
  return {
    schemaVersion: 1,
    state: "written",
    path: page.path,
    sessions: page.result.rows.length,
    omitted: page.result.omitted,
    unreadable: page.result.unreadable,
    since: page.result.query.since,
    until: page.result.query.until,
  };
}

type PreparedRun = Extract<
  RunResult,
  { state: "prepared" | "already-prepared" }
>;

/** A several-session answer with at least one failure still prints its JSON. */
class ChosenFailure {
  constructor(readonly payload: unknown) {}
}

function preparedEntry(result: PreparedRun): Record<string, unknown> {
  return {
    state: result.state,
    evidenceMode: result.evidenceMode,
    artifactId: result.artifactId,
    coverage: result.coverage,
    fullyRead: result.fullyRead,
    sessions: result.sessions,
    counts: result.counts,
    views: {
      summary: result.viewPaths.summary,
      ledger: result.viewPaths.ledger,
      html: result.viewPaths.reportHtml,
    },
  };
}

function failureCodeOf(result: RunResult): string {
  switch (result.state) {
    case "child-session":
      return "CHILD_SESSION";
    case "unavailable-session":
      return "UNAVAILABLE_SESSION";
    case "ambiguous-session":
      return "AMBIGUOUS_SESSION";
    case "disabled":
      return "CONSENT_REQUIRED";
    case "failed":
      return result.code ?? "PREPARATION_FAILED";
    default:
      return "PREPARATION_FAILED";
  }
}

/**
 * `prepare --finished`: one bounded sweep, one JSON line of counts. Disabled
 * consent and a full store print one plain line instead, because the person
 * has to do something about either.
 */
async function runFinishedPrepare(io: CliIo, values: Values): Promise<unknown> {
  if (values.manifest !== undefined || values.session !== undefined) {
    throw new UsageError(
      "--finished cannot be combined with --manifest or --session.",
    );
  }
  const sinceMs = finishedSince(values, new Date());
  const targetPath = consentFilePath(io.env, io.platform, io.home);
  const consent = await readConsent(targetPath);
  if (consent.state !== "enabled") throw new NoticeRefusal(DISABLED_NOTICE);

  const outcome: FinishedOutcome = await prepareFinishedSessions({
    consent: consent.record,
    consentPath: targetPath,
    workspace: process.cwd(),
    sinceMs,
    platform: io.platform ?? process.platform,
  });
  if (outcome.state === "disabled") throw new NoticeRefusal(DISABLED_NOTICE);
  if (outcome.state === "needs-consent")
    throw new NoticeRefusal(CONSENT_TEXT_NOTICE);
  if (outcome.state === "busy") throw new NoticeRefusal(BUSY_NOTICE);
  if (outcome.state === "unsuitable-disk")
    throw new NoticeRefusal(UNSUITABLE_DISK_NOTICE);
  if (outcome.state === "consent-link-failed")
    throw new NoticeRefusal(consentLinkNotice(outcome.folder));
  if (outcome.state === "store-full") {
    throw new NoticeRefusal(
      `The retrospective store is full. Move or delete the folder ${outcome.storeRoot}, then run this command again.`,
    );
  }
  return {
    schemaVersion: 1,
    state: "finished",
    ...outcome.counts,
  };
}

async function runPrepare(values: Values, io: CliIo): Promise<unknown> {
  if (values.finished === true) return await runFinishedPrepare(io, values);
  if (values.since !== undefined) {
    throw new UsageError("--since works only with --finished.");
  }
  const rawManifest = values.manifest;
  const rawSessions = values.session;
  const sessionArgs: unknown[] =
    rawSessions === undefined
      ? []
      : Array.isArray(rawSessions)
        ? rawSessions
        : [rawSessions];
  const badPath =
    (rawManifest !== undefined && typeof rawManifest !== "string") ||
    (typeof rawManifest === "string" && rawManifest.length === 0) ||
    sessionArgs.some(
      (value) => typeof value !== "string" || value.length === 0,
    );
  if (badPath) {
    throw new UsageError("--manifest or --session requires a path.");
  }
  if (rawManifest !== undefined && sessionArgs.length > 0) {
    throw new UsageError("--manifest and --session are mutually exclusive.");
  }
  if (rawManifest === undefined && sessionArgs.length === 0) {
    throw new UsageError("--manifest or --session requires a path.");
  }
  if (sessionArgs.length > MAX_CHOSEN_SESSIONS) {
    throw new UsageError(
      `At most ${MAX_CHOSEN_SESSIONS} --session paths are allowed.`,
    );
  }
  const sessions = [
    ...new Set(
      (sessionArgs as string[]).map((value) =>
        path.resolve(process.cwd(), value),
      ),
    ),
  ];
  const manifest =
    typeof rawManifest === "string"
      ? path.resolve(process.cwd(), rawManifest)
      : null;

  const targetPath = consentFilePath(io.env, io.platform, io.home);
  const consent = await readConsent(targetPath);
  if (consent.state !== "enabled") throw new Refusal("CONSENT_REQUIRED");

  const files = await listChosenFiles({
    manifest,
    sessions,
    consent: consent.record,
    platform: io.platform ?? process.platform,
  });
  const answer = await askChosenSessions({
    files,
    choices: consent.record.textChoices ?? [],
    io,
    home: io.home ?? os.homedir(),
  });

  const confirmedFor = (
    numbers: ReadonlySet<number> | undefined,
  ): ConfirmedSessions | undefined => confirmationFor(files, answer, numbers);
  const run = async (request: {
    sessionPath?: string;
    manifestPath?: string;
    confirmed?: ConfirmedSessions;
  }): Promise<RunResult> => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 120_000);
    try {
      return await runRetrospective(
        {
          tracker: new SessionTracker(),
          workspace: process.cwd(),
          consentPath: targetPath,
          ...request,
        },
        controller.signal,
      );
    } finally {
      clearTimeout(timeoutId);
    }
  };

  if (manifest !== null || files.length <= 1) {
    const file = files[0];
    const confirmed =
      manifest !== null
        ? confirmedFor(undefined)
        : confirmedFor(file === undefined ? new Set() : new Set([file.number]));
    const result = await run({
      ...(manifest !== null
        ? { manifestPath: manifest }
        : { sessionPath: file?.file ?? sessions[0] ?? "" }),
      ...(confirmed === undefined ? {} : { confirmed }),
    });
    if (result.state === "prepared" || result.state === "already-prepared") {
      return { schemaVersion: 1, ...preparedEntry(result) };
    }
    throw new Refusal(failureCodeOf(result));
  }

  const entries: Array<Record<string, unknown>> = [];
  let failed = false;
  for (const file of files) {
    const confirmed = confirmedFor(new Set([file.number]));
    const result = await run({
      sessionPath: file.file,
      ...(confirmed === undefined ? {} : { confirmed }),
    });
    if (result.state === "prepared" || result.state === "already-prepared") {
      entries.push({ session: file.number, ...preparedEntry(result) });
      if (io.isTTY) {
        io.write(
          `${file.number} of ${files.length}: ${result.state === "already-prepared" ? "already prepared" : "prepared"}\n`,
        );
      }
      continue;
    }
    const code = failureCodeOf(result);
    entries.push({ session: file.number, state: "failed", code });
    failed = true;
    if (io.isTTY) {
      io.write(
        `${file.number} of ${files.length}: not prepared, ${chosenFailureText(code, targetPath)}\n`,
      );
    }
  }
  const payload = { schemaVersion: 1, sessions: entries };
  return failed ? new ChosenFailure(payload) : payload;
}

/** What one line of a several-session answer says about a session that failed. */
function chosenFailureText(code: string, consentPath: string): string {
  if (code === "SOURCE_TOO_LARGE") return sourceTooLargeMessage();
  return preparationRunMessage(code, consentPath) ?? code;
}

async function dispatch(invocation: Invocation, io: CliIo): Promise<unknown> {
  switch (invocation.command) {
    case "enable":
      return runEnable(invocation.values, io);
    case "disable":
      return runDisable(io);
    case "consent-status":
      return runConsentStatus(io);
    case "index":
      return runIndex(invocation.values, io);
    case "prepare":
      return runPrepare(invocation.values, io);
    case "text-on":
      return runTextOn(invocation.values, io);
    case "text-off":
      return runTextOff(invocation.values, io);
    default:
      throw new UsageError("A command is required.");
  }
}

function refusalMessage(
  code: string,
  command: Command,
  io: CliIo,
): string | null {
  const consentPath = consentFilePath(io.env, io.platform, io.home);
  if (code === "CONSENT_BUSY") {
    return ["enable", "disable", "text-on", "text-off"].includes(command)
      ? consentCommandMessage(code, consentPath)
      : preparationRunMessage(code, consentPath);
  }
  if (code === "CONSENT_LINK_FAILED") {
    const notice = consentLinkFailed(path.dirname(consentPath)).message;
    return ["enable", "disable", "text-on", "text-off"].includes(command)
      ? `Nothing changed: ${notice}`
      : `Nothing was stored: ${notice}`;
  }
  if (command === "prepare" && code === "CONSENT_DECLINED") {
    return 'Nothing was prepared: the question was closed without an answer. To prepare the sessions without text, answer "none".';
  }
  if (command === "index" && code === "CONSENT_CHANGED") {
    return preparationRunMessage(
      code,
      consentFilePath(io.env, io.platform, io.home),
    );
  }
  if (command === "prepare") {
    const failure = preparationRunMessage(
      code,
      consentFilePath(io.env, io.platform, io.home),
    );
    if (failure !== null) return failure;
  }
  if (
    command !== "text-on" &&
    command !== "text-off" &&
    code !== "CONSENT_BUSY" &&
    code !== "CONSENT_CHANGED"
  ) {
    return null;
  }
  switch (code) {
    case "TTY_REQUIRED":
      return "Nothing changed. Turning on question text needs an interactive terminal.";
    case "CONSENT_REQUIRED":
      return "Nothing changed. Reports are off. Turn them on first with: ags retrospective enable";
    case "PROJECT_UNKNOWN":
      return command === "text-off"
        ? "Nothing changed. AGS does not recognise a Git clone there. You can use the ID from: ags retrospective status"
        : "Nothing changed. AGS does not recognise a Git clone there.";
    case "CONSENT_DECLINED":
      return "Nothing changed. Question text was not turned on.";
    case "CONSENT_CHANGED":
      return "Nothing changed. The settings or the folder changed in the meantime. Please run the command again.";
    case "PROJECT_ID_AMBIGUOUS":
      return "Nothing changed. This ID fits more than one project. Use the complete ID from: ags retrospective status";
    case "TEXT_CHOICES_FULL":
      return `Nothing changed. The list already has ${MAX_TEXT_CHOICES} projects. "ags retrospective enable" starts a new list.`;
    case "CONSENT_OUTDATED":
      return "Nothing changed. Question text needs the new consent text. Accept it first with: ags retrospective enable";
    default:
      return null;
  }
}

function refusalCode(error: unknown): string {
  const code =
    error instanceof Refusal ||
    error instanceof StoreError ||
    error instanceof RetrospectiveError
      ? error.code
      : null;
  return code !== null && SAFE_CODE.test(code) ? code : "FAILED";
}

/**
 * Questions are written to stderr, so every stream must be a terminal: with
 * `2>/dev/null` the question is invisible and an answer would still count.
 */
function streamsAreTerminals(streams: {
  readonly stdin: { readonly isTTY?: boolean };
  readonly stdout: { readonly isTTY?: boolean };
  readonly stderr: { readonly isTTY?: boolean };
}): boolean {
  return Boolean(
    streams.stdin.isTTY && streams.stdout.isTTY && streams.stderr.isTTY,
  );
}

function usageOutcome(message?: string): CliOutcome {
  const prefix = message === undefined ? "" : `${message}\n\n`;
  return { code: EXIT_USAGE, stdout: "", stderr: `${prefix}${USAGE}\n` };
}

/**
 * Pure-ish entry: returns the intended streams and exit code instead of
 * writing them, so a parent process can assert exact output.
 */
export async function runRetrospectiveCli(
  argv: readonly string[] = process.argv.slice(2),
  io?: CliIo,
): Promise<CliOutcome> {
  const effectiveIo: CliIo = {
    isTTY: io?.isTTY ?? streamsAreTerminals(process),
    ask: io?.ask ?? (async () => ""),
    write: io?.write ?? (() => {}),
    env: io?.env ?? process.env,
    platform: io?.platform ?? process.platform,
    home: io?.home ?? os.homedir(),
  };
  let invocation: Invocation;
  try {
    invocation = parseInvocation(argv);
  } catch (error) {
    return usageOutcome(
      error instanceof UsageError ? error.message : "Invalid arguments.",
    );
  }
  if (invocation.command === null)
    return { code: EXIT_OK, stdout: `${USAGE}\n`, stderr: "" };
  try {
    const payload = await dispatch(invocation, effectiveIo);
    return {
      code: payload instanceof ChosenFailure ? EXIT_REFUSED : EXIT_OK,
      stdout: `${JSON.stringify(
        payload instanceof ChosenFailure ? payload.payload : payload,
      )}\n`,
      stderr: "",
    };
  } catch (error) {
    if (error instanceof UsageError) return usageOutcome(error.message);
    if (error instanceof NoticeRefusal) {
      return { code: EXIT_REFUSED, stdout: "", stderr: `${error.notice}\n` };
    }
    const code = refusalCode(error);
    const detail =
      code === "SOURCE_TOO_LARGE" ? sourceTooLargeMessage() : undefined;
    const message = refusalMessage(code, invocation.command, effectiveIo);
    if (message !== null) effectiveIo.write(`${message}\n`);
    return {
      code: EXIT_REFUSED,
      stdout: "",
      stderr: `${JSON.stringify({
        schemaVersion: 1,
        error: { code, ...(detail === undefined ? {} : { message: detail }) },
      })}\n`,
    };
  }
}

export function isRetrospectiveInvocation(argv: readonly string[]): boolean {
  return argv[2] === "retrospective";
}

export async function runRetrospectiveCliFromProcess(
  argv: readonly string[] = process.argv.slice(3),
): Promise<number> {
  const rl = readline.createInterface({
    input: process.stdin,
  });
  const io: CliIo = {
    isTTY: streamsAreTerminals(process),
    ask: (question: string) =>
      new Promise<string>((resolve, reject) => {
        let answered = false;
        rl.question(question, (answer) => {
          answered = true;
          resolve(answer);
        });
        rl.once("close", () => {
          if (!answered) {
            reject(new Refusal("CONSENT_DECLINED"));
          }
        });
      }),
    write: (text: string) => {
      process.stderr.write(text);
    },
    env: process.env,
    platform: process.platform,
    home: os.homedir(),
  };
  try {
    const outcome = await runRetrospectiveCli(argv, io);
    if (outcome.stdout !== "") process.stdout.write(outcome.stdout);
    if (outcome.stderr !== "") process.stderr.write(outcome.stderr);
    process.exitCode = outcome.code;
    return outcome.code;
  } finally {
    rl.close();
  }
}
