/**
 * Records of earlier sessions: the list a person confirms at a terminal.
 *
 * Only this module decides what the prompt says and what an answer means. It
 * never reads question rows and never writes a record; it turns one answer
 * into a confirmation the run can check again.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { ConsentRecord, TextChoice } from "./consent";
import { readChosenSession, readAgentParentBySession } from "./discovery";
import { readManifestFile, resolveManifestNodes } from "./manifest-ingress";
import { identifyProject, type ProjectIdentity } from "./project-identity";
import type { ConfirmedSessions } from "./question-text-rule";
import type { SessionOrigin } from "./session-origin";

/** More would not fit an argument list a person can still read. */
export const MAX_CHOSEN_SESSIONS = 50;

const MAX_LISTED_PATH = 100;
/** Folder paths beyond this are never looked at, here or on the way up. */
const MAX_FOLDER_LENGTH = 1_024;
/** Git is asked at most this many folders at a time. */
const GIT_BATCH = 4;
const CONTROL_OR_FORMAT = /[\p{Cc}\p{Cf}]/gu;
const NOT_UNDERSTOOD =
  "This answer was not understood, so no question text is kept.";
const LAST_PROJECT_LINE =
  'Which project do the sessions belong to? Type its number, or "none": ';
const LAST_FILE_LINE =
  'Type the numbers (for example: 1 3), "all" for every session without a star, or "none": ';

export type ChosenFacts = {
  /** The absolute path as the run reads it. */
  readonly file: string;
  readonly sessionId: string;
  readonly origin: SessionOrigin;
  /** A worker or a fork; `--session` cannot prepare it on its own. */
  readonly fromOtherSession: boolean;
};

export type ChosenFile = {
  /** Position on the command line, or among the manifest's readable OMP files. */
  readonly number: number;
  readonly file: string;
  /** True for a manifest node: its line always names the session. */
  readonly named: boolean;
  /** A manifest's own claim about the node; null for `--session` and unlabelled nodes. */
  readonly label: string | null;
  /** Null when the file cannot be read as a session. */
  readonly facts: ChosenFacts | null;
};

export type ChosenAnswer = {
  readonly confirmed: ReadonlySet<number>;
  readonly choice: TextChoice | null;
};

export type ChosenIo = {
  readonly isTTY: boolean;
  ask(question: string): Promise<string>;
  write(text: string): void;
};

/**
 * Reads the first row of every chosen file, and of a manifest's readable OMP
 * files. A manifest that cannot be listed asks nothing: the run reports the
 * manifest's own reason.
 */
export async function listChosenFiles(input: {
  manifest: string | null;
  sessions: readonly string[];
  consent: ConsentRecord;
  platform: NodeJS.Platform;
}): Promise<readonly ChosenFile[]> {
  if (input.manifest !== null) {
    try {
      const manifest = await readManifestFile(
        input.manifest,
        input.consent,
        input.platform,
      );
      const preparation = await resolveManifestNodes(
        manifest,
        input.consent,
        input.platform,
      );
      const files: ChosenFile[] = [];
      for (const node of preparation.nodes) {
        if (
          node.state !== "readable" ||
          node.sourceFormat !== "omp" ||
          node.absolutePath === null ||
          node.origin === null
        ) {
          continue;
        }
        files.push({
          number: files.length + 1,
          file: node.absolutePath,
          named: true,
          label: node.label ?? null,
          facts: {
            file: node.absolutePath,
            sessionId: node.key.sessionId,
            origin: node.origin,
            // A manifest declares its own nodes: a worker's file is confirmed
            // there like any other, so this reason never marks it.
            fromOtherSession: false,
          },
        });
      }
      return files;
    } catch {
      return [];
    }
  }

  // Read once for the whole list, with the run's own limits, so the list never
  // promises what the run refuses. A manifest stays without this mark.
  const agentParents = await readAgentParentBySession(input.consent).catch(
    () => new Map<string, string | null>(),
  );
  const files: ChosenFile[] = [];
  for (const file of input.sessions) {
    const header = await readChosenSession(
      file,
      input.consent,
      input.platform,
      undefined,
      undefined,
      agentParents,
    ).catch(() => null);
    files.push({
      number: files.length + 1,
      file,
      named: false,
      label: null,
      facts: header === null ? null : { file, ...header },
    });
  }
  return files;
}

/** Folder text without trailing slashes, computed from the end so a long run of them stays cheap. */
function withoutTrailingSlashes(text: string): string {
  let end = text.length;
  while (end > 1 && text[end - 1] === "/") end -= 1;
  return text.slice(0, end);
}

/** The shown folder: home shortened, control characters gone, no trailing slashes, the end kept when long. */
function displayFolder(folder: string, home: string): string {
  const clean = folder.replace(CONTROL_OR_FORMAT, "");
  const cleanHome = withoutTrailingSlashes(home.replace(CONTROL_OR_FORMAT, ""));
  const shown =
    cleanHome.length > 0 &&
    (clean === cleanHome || clean.startsWith(`${cleanHome}/`))
      ? `~${clean.slice(cleanHome.length)}`
      : clean;
  const trimmed = withoutTrailingSlashes(shown);
  const short = trimmed === "" ? "/" : trimmed;
  if ([...short].length <= MAX_LISTED_PATH) return short;
  const tail = short.slice(-(MAX_LISTED_PATH - 1));
  const boundary = tail.indexOf("/");
  return `…${boundary === -1 ? tail : tail.slice(boundary)}`;
}

/** The shown start: the person's own clock, to the minute. */
function displayTime(startedMs: number): string {
  const at = new Date(startedMs);
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

function isSafeFolder(folder: string): boolean {
  return (
    path.isAbsolute(folder) &&
    folder.length <= MAX_FOLDER_LENGTH &&
    !folder.includes("\0")
  );
}

type Lookup =
  | { readonly kind: "unknown" }
  | { readonly kind: "unreadable" }
  | { readonly kind: "present" }
  | {
      readonly kind: "gone";
      readonly parent: string;
    };

/** Whether a path can be looked at, and whether it is still a folder when it exists. */
async function look(
  target: string,
): Promise<"present" | "absent" | "unreadable"> {
  let linkStats;
  try {
    linkStats = await fs.lstat(target);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === "ENOENT" || code === "ENOTDIR" ? "absent" : "unreadable";
  }
  try {
    const stats = await fs.stat(target);
    if (stats.isDirectory()) return "present";
    return "unreadable";
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT" && code !== "ENOTDIR") return "unreadable";
    // A link whose target does not exist cannot be looked at.
    return linkStats.isSymbolicLink() ? "unreadable" : "absent";
  }
}

/**
 * Whether the session's folder is still there, and when not, the nearest
 * parent that is. Only a path that is absolute, short enough and free of NUL
 * is looked at, so a made-up value cannot slow the list down.
 */
async function lookupFolder(folder: string): Promise<Lookup> {
  if (!isSafeFolder(folder)) return { kind: "unknown" };
  let current = path.resolve(folder);
  for (;;) {
    const found = await look(current);
    if (found === "unreadable") return { kind: "unreadable" };
    if (found === "present") {
      return current === path.resolve(folder)
        ? { kind: "present" }
        : { kind: "gone", parent: current };
    }
    const parent = path.dirname(current);
    if (parent === current || !isSafeFolder(parent)) return { kind: "unknown" };
    current = parent;
  }
}

type Site = {
  readonly lookup: Lookup;
  /** The project of the folder, or of its nearest existing parent. */
  readonly project: ProjectIdentity | null;
  /** Only when no project was found: whether any Git folder is around it. */
  readonly inGitFolder: boolean;
};

/**
 * Whether the entry is there: found, or refused with an error other than "no
 * such entry", which counts as there because a star must never be dropped on
 * doubt.
 */
async function mayExist(target: string): Promise<boolean> {
  try {
    await fs.lstat(target);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code !== "ENOENT" && code !== "ENOTDIR";
  }
}

/**
 * Whether any Git folder is around this one, also a damaged one. Git is not
 * asked: it says "not a git repository" for a damaged one, and a working one
 * always has these entries.
 */
async function isInGitFolder(folder: string): Promise<boolean> {
  // A folder can be reached through a link; the `.git` entry is only on the
  // real way up.
  let real: string;
  try {
    real = await fs.realpath(folder);
  } catch {
    return true;
  }
  let dir = real;
  for (;;) {
    // A damaged bare repository still holds at least two of HEAD, objects and
    // refs: backup and sync programs drop an empty `refs`, and HEAD can be
    // missing.
    const bareParts = await Promise.all(
      ["HEAD", "objects", "refs"].map((part) => mayExist(path.join(dir, part))),
    );
    if (
      (await mayExist(path.join(dir, ".git"))) ||
      bareParts.filter(Boolean).length >= 2
    ) {
      return true;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return false;
}

async function sitesFor(
  files: readonly ChosenFile[],
): Promise<Map<number, Site>> {
  const lookups = new Map<number, Lookup>();
  const folders = new Map<string, number[]>();
  for (const file of files) {
    const folder = file.facts?.origin.folder ?? null;
    if (folder === null) continue;
    const lookup = await lookupFolder(folder);
    lookups.set(file.number, lookup);
    const target =
      lookup.kind === "present"
        ? path.resolve(folder)
        : lookup.kind === "gone"
          ? lookup.parent
          : null;
    if (target === null) continue;
    folders.set(target, [...(folders.get(target) ?? []), file.number]);
  }

  const targets = [...folders.keys()];
  const projects = new Map<string, ProjectIdentity | null>();
  for (let offset = 0; offset < targets.length; offset += GIT_BATCH) {
    const batch = targets.slice(offset, offset + GIT_BATCH);
    const found = await Promise.all(
      batch.map((folder) =>
        identifyProject(folder, new AbortController().signal),
      ),
    );
    batch.forEach((folder, index) =>
      projects.set(folder, found[index] ?? null),
    );
  }

  const withoutProject = targets.filter(
    (folder) => (projects.get(folder) ?? null) === null,
  );
  // A plain walk of the file system starts no process, so no groups here.
  const gitFolders = new Map<string, boolean>();
  await Promise.all(
    withoutProject.map(async (folder) => {
      gitFolders.set(folder, await isInGitFolder(folder));
    }),
  );

  const sites = new Map<number, Site>();
  for (const [number, lookup] of lookups) {
    const folder = files.find((file) => file.number === number)?.facts?.origin
      .folder;
    const target =
      lookup.kind === "present"
        ? path.resolve(folder ?? "")
        : lookup.kind === "gone"
          ? lookup.parent
          : null;
    sites.set(number, {
      lookup,
      project: target === null ? null : (projects.get(target) ?? null),
      inGitFolder: target === null ? false : (gitFolders.get(target) ?? false),
    });
  }
  return sites;
}

type Placement = { readonly starred: boolean; readonly note: string | null };

function placementOf(
  file: ChosenFile,
  site: Site | undefined,
  choice: TextChoice,
): Placement {
  if (file.facts === null) return { starred: true, note: "cannot be read" };
  if (file.facts.fromOtherSession) {
    return {
      starred: true,
      note: "came from another session (a worker or a fork); it cannot be prepared on its own",
    };
  }
  const origin = file.facts.origin;
  if (origin.folder === null) {
    return { starred: true, note: "its folder is unknown" };
  }
  if (origin.startedMs === null) {
    return { starred: true, note: "its start time is unknown" };
  }
  if (origin.moved) {
    return {
      starred: true,
      note: "moved here from another folder; questions asked in the earlier folder are included",
    };
  }
  if (site === undefined || site.lookup.kind === "unknown") {
    return { starred: true, note: "its folder is unknown" };
  }
  if (site.lookup.kind === "unreadable") {
    return { starred: true, note: "its folder cannot be read" };
  }
  if (site.lookup.kind === "present") {
    if (site.project === null) {
      return { starred: true, note: "its folder is in no Git clone" };
    }
    if (site.project.id !== choice.projectId) {
      return {
        starred: true,
        note: `its folder belongs to another project: ${site.project.name}`,
      };
    }
    if (!(origin.startedMs > site.project.createdMs)) {
      return {
        starred: true,
        note: "its folder was made after this session started",
      };
    }
    return { starred: false, note: null };
  }
  // The folder is gone: the nearest parent decides, and only a clear answer
  // lets the star drop.
  if (site.project !== null && site.project.id === choice.projectId) {
    return origin.startedMs > site.project.createdMs
      ? { starred: false, note: "the folder is gone" }
      : {
          starred: true,
          note: "the folder is gone, and the clone around it was made after this session started",
        };
  }
  if (site.project !== null) {
    return {
      starred: true,
      note: `its folder belongs to another project: ${site.project.name}`,
    };
  }
  if (site.inGitFolder) {
    return {
      starred: true,
      note: "the folder is gone, and AGS cannot tell which project was around it",
    };
  }
  return { starred: false, note: "the folder is gone" };
}

/**
 * Asks which project, if more than one has text on, then which files belong to
 * it. The whole prompt is written before the short last line is asked for, as
 * `enable` and `text-on` do: the real terminal shows only what is written.
 */
async function askWhichProject(
  io: ChosenIo,
  on: readonly TextChoice[],
  counts: ReadonlyMap<string, number>,
): Promise<TextChoice | null> {
  const lines = ["Question text is on for these projects:"];
  on.forEach((choice, index) => {
    const inIt = counts.get(choice.projectId) ?? 0;
    lines.push(
      `  ${index + 1}  ${choice.name.replace(CONTROL_OR_FORMAT, "")} (${choice.projectId.slice(0, 12)}): ${inIt} of the chosen sessions ${inIt === 1 ? "was" : "were"} in it`,
    );
  });
  lines.push("", LAST_PROJECT_LINE);
  io.write(`${lines.join("\n")}`);
  const answer = (await io.ask(LAST_PROJECT_LINE)).trim().toLowerCase();
  if (answer === "none") return null;
  if (/^\d+$/.test(answer)) {
    const index = Number(answer);
    const picked = on[index - 1];
    if (picked !== undefined) return picked;
  }
  io.write(`${NOT_UNDERSTOOD}\n`);
  return null;
}

function parseFileAnswer(
  answer: string,
  files: readonly ChosenFile[],
  starred: ReadonlySet<number>,
): ReadonlySet<number> | null {
  const text = answer.trim().toLowerCase();
  if (text === "none") return new Set<number>();
  if (text === "all") {
    return new Set(
      files
        .filter((file) => !starred.has(file.number))
        .map((file) => file.number),
    );
  }
  const tokens = text.split(/[\s,]+/).filter((token) => token.length > 0);
  if (tokens.length === 0) return null;
  const picked = new Set<number>();
  for (const token of tokens) {
    if (!/^\d+$/.test(token)) return null;
    const number = Number(token);
    if (number < 1 || number > files.length) return null;
    picked.add(number);
  }
  return picked;
}

/** A list line: the mark, the number, and then either the details or the one reason it is unusable. */
type Line = {
  readonly mark: string;
  readonly number: number;
  /** `start  folder`, or the single word that takes their place. */
  readonly detail: string;
  /** The shown start, `unknown` included; null only when the file cannot be read. */
  readonly when: string | null;
  /** The shown folder, for the same-line rule; null when the file cannot be read. */
  readonly where: string | null;
  /** The session's own name: always for a manifest, only when needed for `--session`. */
  session: string | null;
  readonly note: string | null;
};

function sessionColumn(file: ChosenFile): string {
  const id = file.facts?.sessionId.replace(CONTROL_OR_FORMAT, "") ?? "";
  const label =
    file.label === null ? null : file.label.replace(CONTROL_OR_FORMAT, "");
  return label === null || label.length === 0
    ? `session ${id}`
    : `session ${id}, "${label}"`;
}

function lineText(line: Line): string {
  const who = line.session === null ? "" : `   ${line.session}`;
  const note = line.note === null ? "" : `   ${line.note}`;
  return `${line.mark}${line.number}  ${line.detail}${who}${note}`;
}

/**
 * Asks which project, if more than one has text on, then which files belong to
 * it. Without a terminal, without text on, or without a readable file, nothing
 * is asked and nothing is confirmed.
 */
export async function askChosenSessions(input: {
  files: readonly ChosenFile[];
  choices: readonly TextChoice[];
  io: ChosenIo;
  home: string;
}): Promise<ChosenAnswer> {
  const nothing: ChosenAnswer = { confirmed: new Set<number>(), choice: null };
  const on = input.choices.filter((choice) => choice.text === "on");
  const readable = input.files.filter((file) => file.facts !== null);
  const preparable = readable.filter(
    (file) => file.facts?.fromOtherSession !== true,
  );
  if (!input.io.isTTY || on.length === 0 || preparable.length === 0) {
    return nothing;
  }

  const sites = await sitesFor(readable);
  let choice: TextChoice | null = on[0] ?? null;
  if (on.length > 1) {
    const counts = new Map<string, number>();
    for (const site of sites.values()) {
      if (site.project === null) continue;
      counts.set(site.project.id, (counts.get(site.project.id) ?? 0) + 1);
    }
    choice = await askWhichProject(input.io, on, counts);
  }
  if (choice === null) return nothing;

  const placements = new Map<number, Placement>();
  for (const file of input.files) {
    placements.set(
      file.number,
      placementOf(file, sites.get(file.number), choice),
    );
  }
  const starred = new Set(
    [...placements]
      .filter(([, placed]) => placed.starred)
      .map(([number]) => number),
  );

  const lines: Line[] = input.files.map((file) => {
    const placed = placements.get(file.number);
    const mark = placed?.starred === true ? "  * " : "    ";
    if (file.facts === null) {
      return {
        mark,
        number: file.number,
        detail: "cannot be read",
        when: null,
        where: null,
        session: null,
        note: null,
      };
    }
    const origin = file.facts.origin;
    const shown =
      origin.startedMs === null ? null : displayTime(origin.startedMs);
    const where =
      origin.folder === null
        ? "unknown folder"
        : displayFolder(origin.folder, input.home);
    return {
      mark,
      number: file.number,
      detail: `${shown ?? "unknown"}  ${where}`,
      when: shown ?? "unknown",
      where,
      session: file.named ? sessionColumn(file) : null,
      note: placed?.note ?? null,
    };
  });

  // A manifest always names its nodes. Otherwise lines that would look the same
  // (same shown start, `unknown` included, and same shown folder) name their
  // session instead. Only a file that cannot be read has no name to show.
  const seen = new Map<string, number[]>();
  for (const line of lines) {
    if (line.when === null || line.where === null) continue;
    const key = `${line.when}\u0000${line.where}`;
    seen.set(key, [...(seen.get(key) ?? []), line.number]);
  }
  const numbered = input.files.map((file, index): Line => {
    const line = lines[index] as Line;
    if (line.session !== null || line.when === null || line.where === null)
      return line;
    const key = `${line.when}\u0000${line.where}`;
    return (seen.get(key)?.length ?? 0) > 1
      ? { ...line, session: sessionColumn(file) }
      : line;
  });

  const name = choice.name.replace(CONTROL_OR_FORMAT, "");
  const count = input.files.length;
  const heading = `Question text is on for "${name}" (${choice.projectId.slice(0, 12)}). You chose ${count} ${count === 1 ? "session" : "sessions"}:`;
  const warning = `Which of them belong to "${name}"? Their questions, options and your answers are then copied into private files on this machine. Secret removal can miss things.`;
  const body = [
    heading,
    ...numbered.map((line) => lineText(line)),
    "",
    warning,
    LAST_FILE_LINE,
  ].join("\n");
  input.io.write(body);
  const answer = await input.io.ask(LAST_FILE_LINE);
  const confirmed = parseFileAnswer(answer, input.files, starred);
  if (confirmed === null) {
    input.io.write(`${NOT_UNDERSTOOD}\n`);
    return { confirmed: new Set<number>(), choice: null };
  }
  return { confirmed, choice };
}

/**
 * The confirmation one run holds, from the files a person confirmed. `only`
 * narrows it to one file, for a run that reads one.
 */
export function confirmationFor(
  files: readonly ChosenFile[],
  answer: ChosenAnswer,
  only?: ReadonlySet<number>,
): ConfirmedSessions | undefined {
  if (answer.choice === null) return undefined;
  const sessions: ChosenFacts[] = [];
  for (const file of files) {
    if (!answer.confirmed.has(file.number) || file.facts === null) continue;
    if (only !== undefined && !only.has(file.number)) continue;
    sessions.push(file.facts);
  }
  if (sessions.length === 0) return undefined;
  return { choiceId: answer.choice.choiceId, sessions };
}
