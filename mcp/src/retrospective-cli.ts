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
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { parseArgs } from "node:util";
import {
  CONSENT_TEXT,
  CONSENT_TEXT_VERSION,
  consentFilePath,
  readConsent,
  removeConsent,
  writeConsent,
  type ConsentRecord,
} from "./retrospective/consent";
import { RetrospectiveError } from "./retrospective/errors";
import { DEFAULT_LIMITS } from "./retrospective/contracts";
import { StoreError, whileNobodyPublishes } from "./retrospective/store";
import { runRetrospective } from "./retrospective/run";
import {
  BUSY_NOTICE,
  CONSENT_TEXT_NOTICE,
  DISABLED_NOTICE,
  FINISHED_DEFAULT_WINDOW_MS,
  UNSUITABLE_DISK_NOTICE,
  prepareFinishedSessions,
  type FinishedOutcome,
} from "./retrospective/finished";
import { SessionTracker } from "./services/SessionTracker";
import { lstatOrNull } from "./retrospective/platform-private";
import {
  collectIndex,
  parseIndexQuery,
  renderIndexHtml,
  writeIndex,
} from "./retrospective/index-report";

const EXIT_OK = 0;
const EXIT_REFUSED = 1;
const EXIT_USAGE = 2;

const MAX_ARGV = 24;
const MAX_ARG_CHARS = 4_096;
const SAFE_CODE = /^[A-Z][A-Z0-9_]{0,63}$/;

export const USAGE = [
  "agent-skills-standard-mcp retrospective — local session retrospective (no model calls, no outbound requests).",
  "",
  "Usage:",
  "  agent-skills-standard-mcp retrospective enable [--store-root <absolute>] [--source-root <absolute>]... [--agent-record-root <absolute>]... [--no-agent-records]",
  "    --source-root is repeatable and replaces the default scanned roots",
  "    --agent-record-root is repeatable; without it, ~/.paseo/agents is proposed",
  "    only when it is already a real directory. --no-agent-records opts out.",
  "    The prompt lists exactly which roots will be read, then separately",
  "    discloses any local Claude Code or Gemini transcript folder by presence",
  "    only (never read, enumerated, or consented).",
  "  agent-skills-standard-mcp retrospective disable",
  "  agent-skills-standard-mcp retrospective index [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--folder NAME]",
  "  agent-skills-standard-mcp retrospective prepare --session <absolute>",
  "    Selects one native session file inside a consented source root and follows",
  "    its evidenced descendants. A worker session is refused, never promoted.",
  "  agent-skills-standard-mcp retrospective prepare --manifest <absolute>",
  "    Reads exactly the declared manifest nodes that resolve inside a consented",
  "    source root, then publishes a local summary, ledger and HTML report. A",
  "    declared actor that is missing, restricted or unavailable stays a visible",
  "    coverage gap. A manifest path outside the consented roots is refused.",
  "  agent-skills-standard-mcp retrospective prepare --finished [--since YYYY-MM-DD]",
  "    Prepares one current report for every finished session inside the consented",
  "    source roots. A session is finished when its file has not changed for two",
  "    hours. Files changed in the last 7 days are in range; --since reaches back",
  "    to an earlier start (2026-11-30 or later). It prints one JSON line of",
  "    counts only and stops after 50 new reports or 10 minutes.",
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

type Command = "enable" | "disable" | "consent-status" | "index" | "prepare";

const COMMANDS: readonly Command[] = [
  "enable",
  "disable",
  "consent-status",
  "index",
  "prepare",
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
  session: { type: "string" },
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
    const defaultRoot = path.normalize(path.join(home, ".paseo", "agents"));
    const stats = await lstatOrNull(defaultRoot);
    candidates =
      stats?.isDirectory() === true && !stats.isSymbolicLink()
        ? [defaultRoot]
        : [];
  }

  const roots: string[] = [];
  const canonicalRoots: string[] = [];
  for (const root of candidates) {
    if (typeof root !== "string" || !path.isAbsolute(root)) {
      throw new UsageError("--agent-record-root must be an absolute path.");
    }
    const normalized = path.normalize(root);
    const stats = await lstatOrNull(normalized);
    if (!stats?.isDirectory() || stats.isSymbolicLink()) {
      throw new UsageError("Agent-record root must be a real directory.");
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

async function runEnable(
  values: Values,
  io: CliIo,
): Promise<{ schemaVersion: 1; enabled: true }> {
  if (!io.isTTY) throw new Refusal("TTY_REQUIRED");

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
      ? allowedAgentRecordRoots.map((root) => `  - ${root}`)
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
    grantedAt: new Date().toISOString(),
    storeRoot,
    allowedSourceRoots,
    allowedAgentRecordRoots,
    storageRiskAcknowledged: true,
  };

  const targetPath = consentFilePath(io.env, io.platform, io.home);
  await writeConsent(record, targetPath);
  return { schemaVersion: 1, enabled: true };
}

async function runDisable(
  io: CliIo,
): Promise<{ schemaVersion: 1; enabled: false; removed: boolean }> {
  const targetPath = consentFilePath(io.env, io.platform, io.home);
  const consent = await readConsent(targetPath);
  // The deletion happens under the store lock: a publication checks the
  // consent and saves its report under the same lock, so afterwards "no
  // consent" always means nothing more will appear.
  let removed = false;
  if (consent.state === "enabled") {
    try {
      await whileNobodyPublishes(consent.record.storeRoot, async () => {
        removed = await removeConsent(targetPath);
      });
    } catch {
      // The store cannot be waited for. Deleting without the lock still ends
      // with the consent gone, and the answer keeps saying whether it was
      // there; a task that already deleted it leaves `removed` true.
      removed = removed || (await removeConsent(targetPath));
    }
  } else {
    removed = await removeConsent(targetPath);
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
    return {
      schemaVersion: 1,
      state: "enabled",
      storeRoot: consent.record.storeRoot,
      allowedSourceRoots: consent.record.allowedSourceRoots,
      allowedAgentRecordRoots: consent.record.allowedAgentRecordRoots ?? [],
      ...(consent.record.consentTextVersion === "6"
        ? {
            notice:
              "Prompt signal counts require the new consent text; run ags retrospective enable.",
          }
        : {}),
    };
  }
  return {
    schemaVersion: 1,
    state: "disabled",
    reason: consent.reason,
  };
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
  const consent = await readConsent(targetPath);
  if (consent.state !== "enabled") {
    return {
      schemaVersion: 1,
      state: "disabled",
      reason: consent.reason,
    };
  }

  const result = await collectIndex(consent.record.storeRoot, parsed.query);
  const html = renderIndexHtml(result);
  const absolutePath = await writeIndex(consent.record.storeRoot, html);

  return {
    schemaVersion: 1,
    state: "written",
    path: absolutePath,
    sessions: result.rows.length,
    omitted: result.omitted,
    unreadable: result.unreadable,
    since: result.query.since,
    until: result.query.until,
  };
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
  const manifest = values.manifest;
  const session = values.session;
  if (manifest !== undefined && session !== undefined) {
    throw new UsageError("--manifest and --session are mutually exclusive.");
  }
  if (manifest === undefined && session === undefined) {
    throw new UsageError("--manifest or --session requires an absolute path.");
  }
  if (
    (manifest !== undefined && typeof manifest !== "string") ||
    (session !== undefined && typeof session !== "string") ||
    (typeof manifest === "string" && manifest.length === 0) ||
    (typeof session === "string" && session.length === 0)
  ) {
    throw new UsageError("--manifest or --session requires an absolute path.");
  }

  const targetPath = consentFilePath(io.env, io.platform, io.home);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 120_000);
  try {
    const result = await runRetrospective(
      {
        tracker: new SessionTracker(),
        workspace: process.cwd(),
        consentPath: targetPath,
        ...(typeof manifest === "string"
          ? { manifestPath: manifest }
          : { sessionPath: session as string }),
      },
      controller.signal,
    );
    if (result.state === "prepared" || result.state === "already-prepared") {
      return {
        schemaVersion: 1,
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
    if (result.state === "disabled") {
      throw new Refusal("CONSENT_REQUIRED");
    }
    throw new Refusal(
      "code" in result && typeof result.code === "string"
        ? result.code
        : "PREPARATION_FAILED",
    );
  } finally {
    clearTimeout(timeoutId);
  }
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
    default:
      throw new UsageError("A command is required.");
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

function refusalMessage(code: string): string | undefined {
  if (code !== "SOURCE_TOO_LARGE") return undefined;
  const mib = DEFAULT_LIMITS.sourceBytes / (1024 * 1024);
  return `Selected native session source exceeds the ${DEFAULT_LIMITS.sourceBytes.toLocaleString("en-US")}-byte (${mib} MiB) limit.`;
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
    isTTY: io?.isTTY ?? Boolean(process.stdin.isTTY && process.stdout.isTTY),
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
      code: EXIT_OK,
      stdout: `${JSON.stringify(payload)}\n`,
      stderr: "",
    };
  } catch (error) {
    if (error instanceof UsageError) return usageOutcome(error.message);
    if (error instanceof NoticeRefusal) {
      return { code: EXIT_REFUSED, stdout: "", stderr: `${error.notice}\n` };
    }
    const code = refusalCode(error);
    const message = refusalMessage(code);
    return {
      code: EXIT_REFUSED,
      stdout: "",
      stderr: `${JSON.stringify({
        schemaVersion: 1,
        error: { code, ...(message === undefined ? {} : { message }) },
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
    isTTY: Boolean(process.stdin.isTTY && process.stdout.isTTY),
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
