/**
 * Records of earlier sessions (SRS-010, AC-024, AC-025, AC-026).
 *
 * Everything here goes through `runRetrospectiveCli`, with made-up Git clones
 * and made-up session files in a temporary folder. The assertions are what a
 * person at a terminal sees: the prompt, the exit code, the JSON, and which
 * question text reached the store.
 */
import { randomUUID } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { USAGE, runRetrospectiveCli } from "../src/retrospective-cli";
import { consentFilePath, readConsent } from "../src/retrospective/consent";
import type { ConsentRecord, TextChoice } from "../src/retrospective/consent";
import { readChosenSession } from "../src/retrospective/discovery";
import type { QuestionForms } from "../src/retrospective/question-forms";
import { runRetrospective } from "../src/retrospective/run";
import type { SessionOrigin } from "../src/retrospective/session-origin";
import { listPublished, resolveArtifact } from "../src/retrospective/store";
import { SessionTracker } from "../src/services/SessionTracker";
import { paseoRecord, writePaseoDatabase } from "./helpers/paseo-database";

const execFileAsync = promisify(execFile);
const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryRoots
      .splice(0)
      .map((root) => fs.rm(root, { recursive: true, force: true })),
  );
});

type Ask =
  string | ((question: string, said: string) => string | Promise<string>);
type Session = { id: string; file: string; marker: string };
type Entry = {
  session?: number;
  state: string;
  code?: string;
  views?: { summary: string; ledger: string; html: string };
};

async function git(cwd: string, ...args: string[]): Promise<void> {
  await execFileAsync(
    "git",
    [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.invalid",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    { cwd, env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1" } },
  );
}

type Harness = {
  home: string;
  store: string;
  sessions: string;
  consentPath: string;
  alpha: string;
  beta: string;
  cli(
    args: readonly string[],
    options?: { tty?: boolean; answers?: readonly Ask[] },
  ): Promise<{
    code: number;
    stdout: string;
    stderr: string;
    said: string;
    questions: string[];
  }>;
  writeSession(
    folder: string,
    name: string,
    extra?: {
      startedMs?: number;
      moved?: boolean;
      parent?: Session;
      noFolder?: boolean;
      noTime?: boolean;
      id?: string;
      /** First row names this session; the file stays where it is. */
      namesParent?: Session;
      /** Written in this session's folder; the first row names no parent. */
      folderOf?: Session;
      /** One form per entry, each with this many bytes of comment noise. */
      forms?: { count: number; bytes: number };
    },
  ): Promise<Session>;
  clone(name: string): Promise<string>;
  worktree(from: string, name: string, branch: string): Promise<string>;
  textOn(folder: string): Promise<void>;
  forms(entry: Entry): Promise<QuestionForms>;
  storeText(): Promise<string>;
  /** Writes an allowed agent record for this session; a parent makes it a worker. */
  writeAgentRecord(
    sessionId: string,
    parentAgentId: string | null,
    name?: string,
    root?: number,
  ): Promise<void>;
};

async function createHarness(
  options: { agentRecords?: boolean | number } = {},
): Promise<Harness> {
  const agentRootCount =
    typeof options.agentRecords === "number"
      ? options.agentRecords
      : options.agentRecords === true
        ? 1
        : 0;
  const home = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "ags-chosen-")),
  );
  temporaryRoots.push(home);
  const config = path.join(home, "config");
  const store = path.join(home, "store");
  const sessions = path.join(home, "sessions");
  const agents = path.join(home, "agents");
  const agentRoots = Array.from({ length: agentRootCount }, (_, index) =>
    index === 0 ? agents : path.join(home, `agents-${index}`),
  );
  for (const dir of [config, store, sessions, agents, ...agentRoots]) {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  }

  const cli: Harness["cli"] = async (args, options = {}) => {
    let said = "";
    const questions: string[] = [];
    const answers = [...(options.answers ?? [])];
    const outcome = await runRetrospectiveCli([...args], {
      isTTY: options.tty ?? true,
      // Like the real terminal: `ask` prints nothing, so `said` holds only what
      // the command wrote. A prompt given only to `ask` is invisible here, too.
      ask: async (question: string) => {
        questions.push(question);
        const answer = answers.shift();
        if (answer === undefined) {
          throw new Error(`No answer prepared for: ${question}`);
        }
        return typeof answer === "function"
          ? await answer(question, said)
          : answer;
      },
      write: (text: string) => {
        said += text;
      },
      env: { ...process.env, XDG_CONFIG_HOME: config },
      platform: process.platform,
      home,
    });
    return { ...outcome, said, questions };
  };

  const clone = async (name: string): Promise<string> => {
    const dir = path.join(home, "code", name);
    await fs.mkdir(dir, { recursive: true });
    await git(dir, "init", "-q");
    await git(dir, "commit", "-q", "--allow-empty", "-m", "initial");
    return dir;
  };

  const alpha = await clone("alpha");
  const beta = await clone("beta");

  const worktree = async (
    from: string,
    name: string,
    branch: string,
  ): Promise<string> => {
    const dir = path.join(home, "worktrees", name);
    await fs.mkdir(path.dirname(dir), { recursive: true });
    await git(from, "worktree", "add", "-q", dir, "-b", branch);
    return dir;
  };

  const writeSession: Harness["writeSession"] = async (
    folder,
    name,
    extra = {},
  ) => {
    const id = extra.id ?? randomUUID();
    const marker = `MARKER-${name}`;
    const startedMs = extra.startedMs ?? Date.now() + 60_000;
    const at = (offset: number) => new Date(startedMs + offset).toISOString();
    const first: Record<string, unknown> = {
      type: "session",
      version: 3,
      id,
      ...(extra.noTime ? {} : { timestamp: at(0) }),
      ...(extra.noFolder ? {} : { cwd: folder }),
      ...(extra.moved
        ? { previousSessionFiles: ["/elsewhere/old.jsonl"] }
        : {}),
      ...(extra.parent === undefined && extra.namesParent === undefined
        ? {}
        : { parentSession: (extra.parent ?? extra.namesParent)!.id }),
    };
    const htmlOf = (): string => {
      const head = `<form><fieldset><legend>${marker}: which one?</legend><label><input type="radio" name="q" value="a" checked> First</label><label><input type="radio" name="q" value="b"> Second</label></fieldset></form>`;
      if (extra.forms === undefined) return head;
      return `${head}<!--${"x".repeat(extra.forms.bytes)}-->`;
    };
    const count = extra.forms?.count ?? 1;
    const rows: Array<Record<string, unknown>> = [first];
    for (let index = 0; index < count; index += 1) {
      const parentId = index === 0 ? null : `m${index * 2}`;
      rows.push(
        {
          type: "message",
          id: `m${index * 2 + 1}`,
          parentId,
          timestamp: at(index * 2 + 1),
          message: {
            role: "assistant",
            content: [
              {
                type: "toolCall",
                id: `c${index + 1}`,
                name: "ask",
                arguments: { html: htmlOf() },
              },
            ],
          },
        },
        {
          type: "message",
          id: `m${index * 2 + 2}`,
          parentId: `m${index * 2 + 1}`,
          timestamp: at(index * 2 + 2),
          message: {
            role: "toolResult",
            toolCallId: `c${index + 1}`,
            toolName: "ask",
            isError: false,
            content: [{ type: "text", text: 'User answers:\n{"q": "b"}' }],
            details: {
              answers: [
                {
                  name: "q",
                  question: `${marker}: which one?`,
                  answer: "Second",
                },
              ],
            },
          },
        },
      );
    }
    const owner = extra.parent ?? extra.folderOf;
    const dir =
      owner === undefined ? sessions : owner.file.replace(/\.jsonl$/, "");
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, `${name}.jsonl`);
    await fs.writeFile(
      file,
      `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`,
      { mode: 0o600 },
    );
    return { id, file, marker };
  };

  const harness: Harness = {
    home,
    store,
    sessions,
    consentPath: consentFilePath(
      { ...process.env, XDG_CONFIG_HOME: config },
      process.platform,
      home,
    ),
    alpha,
    beta,
    cli,
    clone,
    worktree,
    writeSession,
    async textOn(folder) {
      const outcome = await cli(["text-on", "--project", folder], {
        answers: ["yes"],
      });
      if (outcome.code !== 0) {
        throw new Error(`text-on failed: ${outcome.stderr}`);
      }
    },
    async forms(entry) {
      if (entry.views === undefined) {
        throw new Error(`The entry has no record: ${entry.state}`);
      }
      const ledger = JSON.parse(
        await fs.readFile(entry.views.ledger, "utf8"),
      ) as {
        questionForms: QuestionForms;
      };
      return ledger.questionForms;
    },
    async writeAgentRecord(sessionId, parentAgentId, name, root = 0) {
      // The record's own ID must be the file's name.
      const id = name ?? randomUUID();
      const bucket = path.join(agentRoots[root] ?? agents, "bucket");
      await fs.mkdir(bucket, { recursive: true, mode: 0o700 });
      await fs.writeFile(
        path.join(bucket, `${id}.json`),
        JSON.stringify({
          id,
          provider: "made-up",
          persistence: { sessionId },
          labels:
            parentAgentId === null
              ? {}
              : { "paseo.parent-agent-id": parentAgentId },
        }),
        { mode: 0o600 },
      );
    },
    async storeText() {
      const parts: string[] = [];
      const visit = async (dir: string): Promise<void> => {
        for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) await visit(full);
          else if (entry.isFile()) parts.push(await fs.readFile(full, "utf8"));
        }
      };
      await visit(store);
      return parts.join("\n");
    },
  };

  const enabled = await cli(
    [
      "enable",
      "--store-root",
      store,
      "--source-root",
      sessions,
      ...(agentRootCount > 0
        ? agentRoots.flatMap((root) => ["--agent-record-root", root])
        : ["--no-agent-records"]),
    ],
    { answers: ["yes"] },
  );
  if (enabled.code !== 0) {
    throw new Error(`enable failed: ${enabled.stderr}`);
  }
  return harness;
}

function entriesOf(outcome: { stdout: string }): Entry[] {
  const payload = JSON.parse(outcome.stdout) as Record<string, unknown>;
  return Array.isArray(payload.sessions)
    ? (payload.sessions as Entry[])
    : [payload as unknown as Entry];
}

/** The one list line of a single chosen session, as printed. */
async function listOne(h: Harness, session: Session): Promise<string> {
  const outcome = await h.cli(sessionsArgs(session), { answers: ["none"] });
  return (
    outcome.said.split("\n").find((line) => /^ {2}[ *] 1 {2}/.test(line)) ??
    "no line"
  );
}

/** Every file under this folder with its content, so "nothing was written" can be checked. */
async function filesUnder(folder: string): Promise<Record<string, string>> {
  const seen: Record<string, string> = {};
  const walk = async (dir: string): Promise<void> => {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries.sort((left, right) =>
      left.name.localeCompare(right.name),
    )) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
        continue;
      }
      seen[path.relative(folder, full)] = await fs.readFile(full, "utf8");
    }
  };
  await walk(folder);
  return seen;
}

/** The answer that picks the project line naming `name`. */
function pickProject(name: string): Ask {
  return (_question, said) => {
    const lines = [...said.matchAll(/^\s*(\d+)\s+(\S+)\s+\(/gm)];
    const index = lines.findIndex((match) => match[2] === name);
    if (index === -1) throw new Error(`No project line for ${name}`);
    return String(index + 1);
  };
}

function sessionsArgs(...sessions: Session[]): string[] {
  return ["prepare", ...sessions.flatMap((s) => ["--session", s.file])];
}

async function recordOf(h: Harness): Promise<ConsentRecord> {
  const read = await readConsent(h.consentPath);
  if (read.state !== "enabled") throw new Error("Reports are not enabled");
  return read.record;
}

function onChoiceOf(record: ConsentRecord): TextChoice {
  const on = (record.textChoices ?? []).find((choice) => choice.text === "on");
  if (on === undefined) throw new Error("No project has text on");
  return on;
}

/** The confirmation entry for one file, as the run reads it now. */
async function factsOf(
  file: string,
  record: ConsentRecord,
): Promise<{ file: string; sessionId: string; origin: SessionOrigin }> {
  const facts = await readChosenSession(file, record, process.platform);
  if (facts === null) throw new Error(`Cannot read: ${file}`);
  return { file, sessionId: facts.sessionId, origin: facts.origin };
}

/** The last lines of the two questions, as a person saw them in the terminal. */
const PROJECT_LAST_LINE =
  'Which project do the sessions belong to? Type its number, or "none": ';
const FILE_LAST_LINE =
  'Type the numbers (for example: 1 3), "all" for every session without a star, or "none": ';

type TerminalStep = { readonly waitFor: string; readonly answer?: string };
type TerminalRun = {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
};

/** How long a child may run before the test gives up, its printed text in hand. */
const TERMINAL_LIMIT_MS = 20_000;

async function waitUntil(
  check: () => boolean,
  what: string,
  seen: () => string,
): Promise<void> {
  const deadline = Date.now() + TERMINAL_LIMIT_MS;
  while (!check()) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${what}; saw:\n${seen()}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/**
 * Drives the real command in a child process with pipes: the start script makes
 * `process.stdin`/`stdout` look like a terminal, so `runRetrospectiveCliFromProcess`
 * uses the real `ask` — the one that prints nothing — and the real prompts must
 * be what the command wrote before each answer.
 */
async function inRealTerminal(
  h: Harness,
  args: readonly string[],
  steps: readonly TerminalStep[],
  extraEnv: NodeJS.ProcessEnv = {},
  options: { stderrIsTerminal?: boolean } = {},
): Promise<TerminalRun> {
  const entry = path.join(process.cwd(), "src", "retrospective-cli.ts");
  const script = path.join(h.home, `start-${randomUUID()}.mts`);
  await fs.writeFile(
    script,
    [
      "process.stdin.isTTY = true;",
      "process.stdout.isTTY = true;",
      // The questions go to stderr; a real terminal has all three.
      ...(options.stderrIsTerminal === false
        ? []
        : ["process.stderr.isTTY = true;"]),
      `const { runRetrospectiveCliFromProcess } = await import(${JSON.stringify(entry)});`,
      `process.exitCode = await runRetrospectiveCliFromProcess(${JSON.stringify([...args])});`,
      "",
    ].join("\n"),
    { mode: 0o600 },
  );
  const child = spawn(
    path.resolve(process.cwd(), "..", "node_modules", ".bin", "tsx"),
    [script],
    {
      cwd: h.home,
      env: {
        PATH: process.env.PATH ?? "",
        HOME: h.home,
        XDG_CONFIG_HOME: path.join(h.home, "config"),
        TMPDIR: os.tmpdir(),
        LANG: "en_US.UTF-8",
        TSX_DISABLE_CACHE: "1",
        ...extraEnv,
      },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  let printed = "";
  let answered = "";
  let finished: Promise<number | null>;
  try {
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      printed += chunk;
    });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      answered += chunk;
    });
    finished = new Promise((resolve) =>
      child.on("close", (code) => resolve(code)),
    );
    for (const step of steps) {
      await waitUntil(
        () => printed.includes(step.waitFor),
        JSON.stringify(step.waitFor),
        () => printed,
      );
      if (step.answer === undefined) child.stdin.end();
      else child.stdin.write(`${step.answer}\n`);
    }
    const code = await Promise.race([
      finished,
      new Promise<"late">((resolve) =>
        setTimeout(() => resolve("late"), TERMINAL_LIMIT_MS),
      ),
    ]);
    if (code === "late") {
      throw new Error(
        `The command did not finish in ${TERMINAL_LIMIT_MS} ms; saw:\n${printed}`,
      );
    }
    return { code, stdout: answered, stderr: printed };
  } finally {
    child.kill();
  }
}

function manifestOf(
  nodes: ReadonlyArray<{
    hostId: string;
    session: Session;
    parent: string | null;
  }>,
): Record<string, unknown> {
  const main = nodes[0]!;
  return {
    schemaVersion: 1,
    provenance: "user-supplied",
    main: { hostId: main.hostId, sessionId: main.session.id },
    checkpointId: `manifest-${main.session.id}`,
    cutoff: new Date(Date.now() + 180_000).toISOString(),
    nodes: nodes.map((node) => ({
      key: { hostId: node.hostId, sessionId: node.session.id },
      parent:
        node.parent === null
          ? null
          : { hostId: node.hostId, sessionId: node.parent },
      disposition: "local-allowed",
      source: { format: "omp", absolutePath: node.session.file },
    })),
  };
}

// These start real Git and Node processes, so the global 5 s default is too
// tight on shared CI runners.
vi.setConfig({ testTimeout: 30_000 });

describe("records of earlier sessions", () => {
  it("asks nothing and keeps counts only when no project has text on", async () => {
    const h = await createHarness();
    const session = await h.writeSession(h.alpha, "plain");
    const outcome = await h.cli(sessionsArgs(session));
    expect(outcome.code).toBe(0);
    expect(outcome.questions).toEqual([]);
    const forms = await h.forms(entriesOf(outcome)[0]!);
    expect(forms.items[0]?.text).toBe("project-unknown");
    expect(await h.storeText()).not.toContain(session.marker);
  });

  it("AC-026 asks nothing without a terminal", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const session = await h.writeSession(h.alpha, "plain");
    const outcome = await h.cli(sessionsArgs(session), { tty: false });
    expect(outcome.code).toBe(0);
    expect(outcome.questions).toEqual([]);
    const forms = await h.forms(entriesOf(outcome)[0]!);
    expect(forms.items[0]?.text).toBe("project-unknown");
    expect(forms.project ?? null).toBeNull();
    expect(await h.storeText()).not.toContain(session.marker);
  });

  it("AC-026 keeps counts only for `none` and for every unclear answer", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const session = await h.writeSession(h.alpha, "plain");
    const none = await h.cli(sessionsArgs(session), { answers: ["none"] });
    expect(none.code).toBe(0);
    expect((await h.forms(entriesOf(none)[0]!)).items[0]?.text).toBe(
      "project-unknown",
    );
    expect(none.said).not.toContain("not understood");
    for (const answer of [
      "",
      "yes",
      "2",
      "1,9",
      "0",
      "1-",
      "alpha",
      "ALL of them",
      "1 1x",
    ]) {
      const outcome = await h.cli(sessionsArgs(session), {
        answers: [answer],
      });
      expect(outcome.code, answer).toBe(0);
      expect(outcome.said, answer).toContain(
        "This answer was not understood, so no question text is kept.",
      );
      const forms = await h.forms(entriesOf(outcome)[0]!);
      expect(forms.items[0]?.text, answer).toBe("project-unknown");
      expect(await h.storeText(), answer).not.toContain(session.marker);
    }
  });

  it("AC-026 ignores a project name in a manifest label", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const session = await h.writeSession(h.alpha, "plain");
    const manifest = path.join(h.sessions, "labelled.json");
    await fs.writeFile(
      manifest,
      JSON.stringify({
        schemaVersion: 1,
        provenance: "user-supplied",
        main: { hostId: "local", sessionId: session.id },
        checkpointId: `labelled-${session.id}`,
        cutoff: new Date(Date.now() + 180_000).toISOString(),
        nodes: [
          {
            key: { hostId: "local", sessionId: session.id },
            parent: null,
            disposition: "local-allowed",
            label: "alpha",
            source: { format: "omp", absolutePath: session.file },
          },
        ],
      }),
      { mode: 0o600 },
    );
    const outcome = await h.cli(["prepare", "--manifest", manifest], {
      tty: false,
    });
    expect(outcome.code).toBe(0);
    const forms = await h.forms(entriesOf(outcome)[0]!);
    expect(forms.items[0]?.text).toBe("project-unknown");
    expect(await h.storeText()).not.toContain(session.marker);
  });

  it("AC-024 keeps a confirmed session's text under its project, and its helper gets counts only", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const main = await h.writeSession(h.alpha, "plain");
    await h.writeSession(h.alpha, "helper", { parent: main });
    const outcome = await h.cli(sessionsArgs(main), { answers: ["1"] });
    expect(outcome.code).toBe(0);
    expect(outcome.questions).toHaveLength(1);
    const forms = await h.forms(entriesOf(outcome)[0]!);
    expect(forms.project?.name).toBe("alpha");
    expect(forms.items.find((item) => item.node === 0)?.text).toBe("included");
    expect(forms.items.find((item) => item.node === 1)?.text).toBe(
      "project-unknown",
    );
    expect(outcome.said).toContain("alpha");
    expect(outcome.said).toMatch(/\d{4}-\d\d-\d\d \d\d:\d\d/);
    expect(outcome.said).not.toContain(main.marker);
    expect(outcome.stdout).not.toContain(main.marker);
    expect(outcome.stderr).not.toContain(main.marker);

    const again = await h.cli(sessionsArgs(main), { answers: ["1"] });
    expect(entriesOf(again)[0]?.state).toBe("already-prepared");
  });

  it("AC-024 keeps text when the folder is gone, and the project comes from the answer", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const worktree = await h.worktree(h.alpha, "alpha-gone", "gone");
    const session = await h.writeSession(worktree, "gone-folder");
    await git(h.alpha, "worktree", "remove", "--force", worktree);
    const outcome = await h.cli(sessionsArgs(session), { answers: ["all"] });
    expect(outcome.code).toBe(0);
    const forms = await h.forms(entriesOf(outcome)[0]!);
    expect(forms.items[0]?.text).toBe("included");
    expect(forms.project?.name).toBe("alpha");
    expect(outcome.said).toContain("the folder is gone");
  });

  it("AC-025 asks once for several files and keeps text only for the unmarked ones", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const plain = await h.writeSession(h.alpha, "plain");
    const gone = await h.worktree(h.alpha, "alpha-gone", "gone");
    const goneFolder = await h.writeSession(gone, "gone-folder");
    const other = await h.writeSession(h.beta, "other-clone");
    const before = await h.writeSession(h.alpha, "older-than-clone", {
      startedMs: Date.now() - 86_400_000,
    });
    const moved = await h.writeSession(h.alpha, "moved", { moved: true });
    const outside = await h.writeSession(h.home, "outside-git");
    const subfolder = path.join(h.beta, "packages", "part");
    await fs.mkdir(subfolder, { recursive: true });
    const lostPart = await h.writeSession(subfolder, "lost-part");
    await git(h.alpha, "worktree", "remove", "--force", gone);
    await fs.rm(path.join(h.beta, "packages"), { recursive: true });

    const all = [plain, goneFolder, other, before, moved, outside, lostPart];
    const outcome = await h.cli(sessionsArgs(...all), { answers: ["all"] });
    expect(outcome.code).toBe(0);
    expect(outcome.questions).toHaveLength(1);
    const entries = entriesOf(outcome);
    expect(entries).toHaveLength(7);
    const forms = await Promise.all(entries.map((entry) => h.forms(entry)));
    expect(forms.map((f) => f.items[0]?.text)).toEqual([
      "included",
      "included",
      "project-unknown",
      "project-unknown",
      "project-unknown",
      "project-unknown",
      "project-unknown",
    ]);
    const stored = await h.storeText();
    for (const name of [
      "other-clone",
      "older-than-clone",
      "moved",
      "outside-git",
      "lost-part",
    ]) {
      expect(stored, name).not.toContain(`MARKER-${name}`);
    }
    expect(outcome.said).toContain("alpha-gone");
    expect(outcome.said).toMatch(/earlier folder/i);
    const reasonLines = outcome.said
      .split("\n")
      .filter((line) => /^ {2}[ *] \d {2}/.test(line));
    for (const [reason, starred] of [
      ["earlier folder", true],
      ["was made after this session started", true],
      ["belongs to another project: beta", true],
      ["in no Git clone", true],
    ] as const) {
      const line = reasonLines.find((candidate) => candidate.includes(reason));
      expect(line, reason).toBeDefined();
      expect(line, reason).toMatch(starred ? /^ {2}\* / : /^ {4}/);
    }
    expect(outcome.said).toContain(
      "its folder belongs to another project: beta",
    );
    expect(outcome.said).toContain(
      "its folder was made after this session started",
    );
    expect(outcome.said).toContain("its folder is in no Git clone");

    const named = await h.cli(sessionsArgs(...all), { answers: ["1, 5"] });
    const namedForms = await Promise.all(
      entriesOf(named).map((entry) => h.forms(entry)),
    );
    expect(namedForms.map((f) => f.items[0]?.text)).toEqual([
      "included",
      "project-unknown",
      "project-unknown",
      "project-unknown",
      "included",
      "project-unknown",
      "project-unknown",
    ]);
  });

  it("leaves out of `all` a deleted subfolder of another clone and keeps a deleted worktree of the chosen clone", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const kept = await h.writeSession(h.alpha, "kept");
    const worktree = await h.worktree(h.alpha, "deleted-worktree", "deleted");
    const deletedWorktree = await h.writeSession(worktree, "deleted-worktree");
    await git(h.alpha, "worktree", "remove", "--force", worktree);
    const nested = path.join(h.beta, "docs", "part");
    await fs.mkdir(nested, { recursive: true });
    const deletedSubfolder = await h.writeSession(nested, "deleted-subfolder");
    await fs.rm(path.join(h.beta, "docs"), { recursive: true });

    const outcome = await h.cli(
      sessionsArgs(kept, deletedWorktree, deletedSubfolder),
      { answers: ["all"] },
    );
    expect(outcome.code).toBe(0);
    const forms = await Promise.all(
      entriesOf(outcome).map((entry) => h.forms(entry)),
    );
    expect(forms.map((f) => f.items[0]?.text)).toEqual([
      "included",
      "included",
      "project-unknown",
    ]);
    expect(outcome.said).toContain("the folder is gone");
    expect(outcome.said).toContain(
      "its folder belongs to another project: beta",
    );
  });

  it("tells two folders with the same name apart", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const first = await h.worktree(h.alpha, "one/same", "same-one");
    const second = await h.worktree(h.alpha, "two/same", "same-two");
    const a = await h.writeSession(first, "same-one", { moved: true });
    const b = await h.writeSession(second, "same-two", { moved: true });
    await git(h.alpha, "worktree", "remove", "--force", first);
    await git(h.alpha, "worktree", "remove", "--force", second);
    const outcome = await h.cli(sessionsArgs(a, b), { answers: ["none"] });
    expect(outcome.code).toBe(0);
    expect(outcome.said).toContain("~/worktrees/one/same");
    expect(outcome.said).toContain("~/worktrees/two/same");
  });

  it("marks a session whose first row names no start time or folder", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const noTime = await h.writeSession(h.alpha, "no-time", { noTime: true });
    const noFolder = await h.writeSession(h.alpha, "no-folder", {
      noFolder: true,
    });
    const kept = await h.writeSession(h.alpha, "kept");
    const outcome = await h.cli(sessionsArgs(noTime, noFolder, kept), {
      answers: ["all"],
    });
    expect(outcome.code).toBe(0);
    const texts = await Promise.all(
      entriesOf(outcome).map(async (entry) =>
        entry.views === undefined
          ? `failed:${entry.code ?? "?"}`
          : (await h.forms(entry)).items[0]?.text,
      ),
    );
    expect(texts[2]).toBe("included");
    expect(texts[0]).not.toBe("included");
    expect(texts[1]).not.toBe("included");
    expect(outcome.said).toContain("its start time is unknown");
    expect(outcome.said).toContain("its folder is unknown");
    const marks = outcome.said
      .split("\n")
      .filter((line) => /^ {2}[ *] \d {2}/.test(line));
    expect(marks[0]).toMatch(/^ {2}\* 1 /);
    expect(marks[1]).toMatch(/^ {2}\* 2 /);
    expect(marks[2]).toMatch(/^ {4}3 /);
  });

  it("AC-025 lets one failing file go on to the others and names each reason", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const main = await h.writeSession(h.alpha, "plain");
    const helper = await h.writeSession(h.alpha, "helper", { parent: main });
    const broken = path.join(h.sessions, "broken.jsonl");
    await fs.writeFile(broken, "no json\n", { mode: 0o600 });
    const missing = path.join(h.sessions, "missing.jsonl");
    const outcome = await h.cli(
      [
        ...sessionsArgs(helper, main),
        "--session",
        broken,
        "--session",
        missing,
      ],
      { answers: ["all"] },
    );
    expect(outcome.code).toBe(1);
    const entries = entriesOf(outcome);
    expect(entries.map((entry) => Boolean(entry.views))).toEqual([
      false,
      true,
      false,
      false,
    ]);
    expect(entries.map((entry) => entry.session)).toEqual([1, 2, 3, 4]);
    expect(entries[0]?.code).toBe("CHILD_SESSION");
    expect(entries[2]?.code).toBe("UNAVAILABLE_SESSION");
    expect(entries[3]?.code).toBe("UNAVAILABLE_SESSION");
    expect(outcome.said).toContain("cannot be read");
    expect(outcome.said).toContain("1 of 4: not prepared");
    expect(outcome.said).toContain("2 of 4: prepared");
  });

  it("refuses with SOURCE_CHANGED when the first row changes after the answer", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    for (const name of ["folder", "ID", "start time"]) {
      const session = await h.writeSession(h.alpha, `swap-${name}`);
      const original = await fs.readFile(session.file, "utf8");
      const changed =
        name === "folder"
          ? original.replace(JSON.stringify(h.alpha), JSON.stringify(h.beta))
          : name === "ID"
            ? original.replace(session.id, randomUUID())
            : original.replace(
                /"timestamp":"[^"]+"/,
                '"timestamp":"2000-01-01T00:00:00.000Z"',
              );
      expect(changed, name).not.toBe(original);
      const outcome = await h.cli(sessionsArgs(session), {
        answers: [
          async () => {
            await fs.writeFile(session.file, changed);
            return "1";
          },
        ],
      });
      expect(outcome.code, name).not.toBe(0);
      expect(outcome.said, name).toContain(
        "The file changed while AGS was working. Please try again.",
      );
      expect(await h.storeText(), name).not.toContain(session.marker);
      await fs.writeFile(session.file, original);
      const restored = await h.cli(sessionsArgs(session), { answers: ["1"] });
      expect(restored.code, name).toBe(0);
      const forms = await h.forms(entriesOf(restored)[0]!);
      expect(forms.items[0]?.text, name).toBe("included");
    }
  });

  it("keeps no text when text is turned off while the question is open", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const session = await h.writeSession(h.alpha, "late");
    let off = { code: -1, stdout: "", stderr: "" };
    const outcome = await h.cli(sessionsArgs(session), {
      answers: [
        async () => {
          off = await h.cli(["text-off", "--project", h.alpha]);
          return "1";
        },
      ],
    });
    expect(off.code).toBe(0);
    expect(outcome.code).not.toBe(0);
    expect(await h.storeText()).not.toContain(session.marker);
  });

  it("asks which project first when two projects have text on", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    await h.textOn(h.beta);
    const plain = await h.writeSession(h.alpha, "plain");
    const other = await h.writeSession(h.beta, "other-clone");
    const outcome = await h.cli(sessionsArgs(plain, other), {
      answers: [pickProject("beta"), "all"],
    });
    expect(outcome.code).toBe(0);
    expect(outcome.questions).toHaveLength(2);
    expect(outcome.said).toContain("Question text is on for these projects:");
    expect(outcome.said).toMatch(
      /1 of the chosen sessions? (?:was|were) in it/,
    );
    const forms = await Promise.all(
      entriesOf(outcome).map((entry) => h.forms(entry)),
    );
    expect(forms[0]?.items[0]?.text).toBe("project-unknown");
    expect(forms[1]?.items[0]?.text).toBe("included");
    expect(forms[1]?.project?.name).toBe("beta");
  });

  it("AC-025 keeps a manifest's text only from its confirmed files", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const main = await h.writeSession(h.alpha, "plain");
    const helper = await h.writeSession(h.alpha, "helper", { parent: main });
    const moved = await h.writeSession(h.alpha, "moved", { moved: true });
    const manifest = path.join(h.sessions, "manifest.json");
    const node = (session: Session, parent: Session | null) => ({
      key: { hostId: "local", sessionId: session.id },
      parent:
        parent === null ? null : { hostId: "local", sessionId: parent.id },
      disposition: "local-allowed",
      source: { format: "omp", absolutePath: session.file },
    });
    await fs.writeFile(
      manifest,
      JSON.stringify({
        schemaVersion: 1,
        provenance: "user-supplied",
        main: { hostId: "local", sessionId: main.id },
        checkpointId: `manifest-${main.id}`,
        cutoff: new Date(Date.now() + 180_000).toISOString(),
        nodes: [node(main, null), node(helper, main), node(moved, main)],
      }),
      { mode: 0o600 },
    );
    const outcome = await h.cli(["prepare", "--manifest", manifest], {
      answers: ["1 2"],
    });
    expect(outcome.code).toBe(0);
    const entries = entriesOf(outcome);
    expect(entries).toHaveLength(1);
    const forms = await h.forms(entries[0]!);
    const stored = JSON.stringify(forms.items);
    expect(stored).toContain(main.marker);
    expect(stored).toContain(helper.marker);
    expect(stored).not.toContain(moved.marker);
    expect(forms.project?.name).toBe("alpha");
    const plainForms = forms.items.find((item) => item.node === 0)?.text;
    expect(plainForms).toBe("included");
    expect(forms.items.find((item) => item.node === 2)?.text).toBe(
      "project-unknown",
    );
  });

  it("allows only the confirmed file when two manifest files hold the same session", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const id = randomUUID();
    const startedMs = Date.now() + 60_000;
    const first = await h.writeSession(h.alpha, "same-first", {
      id,
      startedMs,
    });
    const copy = await h.writeSession(h.alpha, "same-copy", { id, startedMs });
    const manifest = path.join(h.sessions, "same.json");
    await fs.writeFile(
      manifest,
      JSON.stringify({
        schemaVersion: 1,
        provenance: "user-supplied",
        main: { hostId: "one", sessionId: id },
        checkpointId: `same-${id}`,
        cutoff: new Date(Date.now() + 180_000).toISOString(),
        nodes: [
          {
            key: { hostId: "one", sessionId: id },
            parent: null,
            disposition: "local-allowed",
            source: { format: "omp", absolutePath: first.file },
          },
          {
            key: { hostId: "two", sessionId: id },
            parent: { hostId: "one", sessionId: id },
            disposition: "local-allowed",
            source: { format: "omp", absolutePath: copy.file },
          },
        ],
      }),
      { mode: 0o600 },
    );
    const outcome = await h.cli(["prepare", "--manifest", manifest], {
      answers: ["1"],
    });
    expect(outcome.code).toBe(0);
    const forms = await h.forms(entriesOf(outcome)[0]!);
    expect(forms.items.find((item) => item.node === 0)?.text).toBe("included");
    expect(forms.items.find((item) => item.node === 1)?.text).toBe(
      "project-unknown",
    );
    const stored = JSON.stringify(forms.items);
    expect(stored).toContain(first.marker);
    expect(stored).not.toContain(copy.marker);
  });

  it("writes no progress line without a terminal", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const first = await h.writeSession(h.alpha, "first");
    const second = await h.writeSession(h.alpha, "second");
    const outcome = await h.cli(sessionsArgs(first, second), { tty: false });
    expect(outcome.code).toBe(0);
    expect(outcome.said).toBe("");
    expect(entriesOf(outcome)).toHaveLength(2);
  });

  it("says already prepared when the answer prepares nothing new", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const first = await h.writeSession(h.alpha, "first");
    const second = await h.writeSession(h.alpha, "second");
    const prepared = await h.cli(sessionsArgs(first, second), {
      answers: ["all"],
    });
    expect(prepared.code).toBe(0);
    expect(prepared.said).toContain("1 of 2: prepared");
    const again = await h.cli(sessionsArgs(first, second), {
      answers: ["all"],
    });
    expect(again.code).toBe(0);
    expect(again.said).toContain("1 of 2: already prepared");
    expect(again.said).toContain("2 of 2: already prepared");
    expect(again.said).not.toContain("1 of 2: prepared");
  });

  it("names the right lock file when the settings are busy", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const first = await h.writeSession(h.alpha, "first");
    const second = await h.writeSession(h.alpha, "second");
    const targetPath = consentFilePath(
      { ...process.env, XDG_CONFIG_HOME: path.join(h.home, "config") },
      process.platform,
      h.home,
    );
    await fs.writeFile(
      `${targetPath}.lock`,
      JSON.stringify({
        schemaVersion: 1,
        token: "held",
        pid: 1,
        at: new Date().toISOString(),
      }),
      { mode: 0o600 },
    );
    let now = 0;
    const clock = vi
      .spyOn(performance, "now")
      .mockImplementation(() => (now += 6_000));
    try {
      const outcome = await h.cli(sessionsArgs(first, second), {
        answers: ["all"],
      });
      expect(outcome.code).toBe(1);
      expect(entriesOf(outcome).map((entry) => entry.code)).toEqual([
        "CONSENT_BUSY",
        "CONSENT_BUSY",
      ]);
      expect(outcome.said).toContain(`${targetPath}.lock`);
      expect(outcome.said).toContain("1 of 2: not prepared");
    } finally {
      clock.mockRestore();
    }
  });

  it("counts the same file once when it is given twice", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const session = await h.writeSession(h.alpha, "plain");
    const outcome = await h.cli(
      ["prepare", "--session", session.file, "--session", session.file],
      { answers: ["1"] },
    );
    expect(outcome.code).toBe(0);
    const payload = JSON.parse(outcome.stdout) as Entry;
    expect(payload.session).toBeUndefined();
    expect(payload.views).toBeDefined();
    expect(
      outcome.said.match(/\n\s+\*?\s*1\s+20\d\d-\d\d-\d\d/g) ?? [],
    ).toHaveLength(1);
  });

  it("puts no control character and no question text in the prompt", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const evilFolder = `${h.home}/x\u001b[2J\u001b]0;evil\u0007\nType yes`;
    await fs.mkdir(evilFolder, { recursive: true });
    const session = await h.writeSession(evilFolder, "evil-name");
    const outcome = await h.cli(sessionsArgs(session), { answers: ["none"] });
    expect(outcome.code).toBe(0);
    const hasControl = [...outcome.said].some((char) => {
      const code = char.codePointAt(0) ?? 0;
      return (
        code <= 8 || (code >= 11 && code <= 31) || (code >= 127 && code <= 159)
      );
    });
    expect(hasControl).toBe(false);
    expect(outcome.said).not.toMatch(/^Type yes/m);
    expect(outcome.said).not.toContain(session.marker);
  });

  it("keeps no text for a helper whose file a person also confirmed", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const main = await h.writeSession(h.alpha, "plain");
    const helper = await h.writeSession(h.alpha, "helper", { parent: main });
    const record = await recordOf(h);
    const choice = onChoiceOf(record);
    const result = await runRetrospective(
      {
        tracker: new SessionTracker(),
        workspace: process.cwd(),
        consentPath: h.consentPath,
        sessionPath: main.file,
        confirmed: {
          choiceId: choice.choiceId,
          sessions: [
            await factsOf(main.file, record),
            await factsOf(helper.file, record),
          ],
        },
      },
      new AbortController().signal,
    );
    expect(result.state).toBe("prepared");
    if (result.state !== "prepared") return;
    const forms = await h.forms({
      state: result.state,
      views: {
        summary: result.viewPaths.summary,
        ledger: result.viewPaths.ledger,
        html: result.viewPaths.reportHtml,
      },
    });
    expect(forms.items.find((item) => item.node === 0)?.text).toBe("included");
    expect(forms.items.find((item) => item.node === 1)?.text).toBe(
      "project-unknown",
    );
    expect(await h.storeText()).not.toContain(helper.marker);
    expect(await h.storeText()).toContain(main.marker);
  });

  it("shares one question-row budget across a manifest's confirmed files", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const first = await h.writeSession(h.alpha, "large", {
      forms: { count: 70, bytes: 63_000 },
    });
    const second = await h.writeSession(h.alpha, "after", {
      parent: first,
      forms: { count: 1, bytes: 63_000 },
    });
    const manifest = path.join(h.sessions, "budget.json");
    await fs.writeFile(
      manifest,
      JSON.stringify(
        manifestOf([
          { hostId: "local", session: first, parent: null },
          { hostId: "local", session: second, parent: first.id },
        ]),
      ),
      { mode: 0o600 },
    );
    const outcome = await h.cli(["prepare", "--manifest", manifest], {
      answers: ["all"],
    });
    expect(outcome.code).toBe(0);
    const forms = await h.forms(entriesOf(outcome)[0]!);
    const firstItems = forms.items.filter((item) => item.node === 0);
    const secondItems = forms.items.filter((item) => item.node === 1);
    expect(firstItems[0]?.text).toBe("included");
    expect(secondItems).toHaveLength(1);
    expect(secondItems[0]?.text).toBe("limit");
  });

  it("asks nothing when none of the named files can be read", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const broken = path.join(h.sessions, "broken.jsonl");
    await fs.writeFile(broken, "no json\n", { mode: 0o600 });
    const missing = path.join(h.sessions, "missing.jsonl");
    const outcome = await h.cli([
      "prepare",
      "--session",
      broken,
      "--session",
      missing,
    ]);
    expect(outcome.code).toBe(1);
    expect(outcome.questions).toEqual([]);
    expect(outcome.said).not.toContain("Which of them belong");
    expect(entriesOf(outcome).map((entry) => entry.code)).toEqual([
      "UNAVAILABLE_SESSION",
      "UNAVAILABLE_SESSION",
    ]);
  });

  it("shows a long folder as its end after an ellipsis", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const deep = path.join(h.home, "deep", "a".repeat(95), "the-tail-end");
    await fs.mkdir(deep, { recursive: true });
    const session = await h.writeSession(deep, "long-folder");
    const outcome = await h.cli(sessionsArgs(session), { answers: ["none"] });
    expect(outcome.code).toBe(0);
    const line = outcome.said
      .split("\n")
      .find((text) => text.includes("the-tail-end"));
    expect(line).toBeDefined();
    expect(line).toContain("…/");
    expect(line).not.toContain("a".repeat(95));
  });

  it("resolves relative --session and --manifest paths against the working folder", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const session = await h.writeSession(h.alpha, "plain");
    const relative = path.relative(process.cwd(), session.file);
    expect(path.isAbsolute(relative)).toBe(false);
    const byPath = await h.cli(["prepare", "--session", relative], {
      answers: ["1"],
    });
    expect(byPath.code).toBe(0);
    expect(entriesOf(byPath)[0]?.state).toBe("prepared");
    expect(await h.storeText()).toContain(session.marker);

    const other = await h.writeSession(h.alpha, "other");
    const manifest = path.join(h.sessions, "relative.json");
    await fs.writeFile(
      manifest,
      JSON.stringify(
        manifestOf([{ hostId: "local", session: other, parent: null }]),
      ),
      { mode: 0o600 },
    );
    const byManifest = await h.cli(
      ["prepare", "--manifest", path.relative(process.cwd(), manifest)],
      { answers: ["1"] },
    );
    expect(byManifest.code).toBe(0);
    expect(entriesOf(byManifest)[0]?.state).toBe("prepared");
    expect(await h.storeText()).toContain(other.marker);
  });

  it("rejects 51 --session paths without reading anything", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const args = ["prepare"];
    for (let index = 0; index < 51; index += 1) {
      args.push("--session", path.join(h.sessions, `fake-${index}.jsonl`));
    }
    const outcome = await h.cli(args, { answers: ["1"] });
    expect(outcome.code).toBe(2);
    expect(outcome.stderr).toContain("At most 50 --session paths are allowed.");
    expect(outcome.questions).toEqual([]);
    expect(outcome.said).toBe("");
    expect(await h.storeText()).toBe("");
  });

  it("shows a file outside the allowed folders as unreadable, next to a readable one", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const inside = await h.writeSession(h.alpha, "plain");
    // A real session file, written outside every allowed folder.
    const outsideFile = path.join(h.home, "outside.jsonl");
    const outsideText = (await fs.readFile(inside.file, "utf8"))
      .replaceAll(inside.marker, "MARKER-outside")
      .replaceAll(inside.id, randomUUID());
    await fs.writeFile(outsideFile, outsideText, { mode: 0o600 });
    const outcome = await h.cli(
      ["prepare", "--session", outsideFile, "--session", inside.file],
      { answers: ["2"] },
    );
    expect(outcome.code).toBe(1);
    expect(outcome.said).toContain("* 1  cannot be read");
    const entries = entriesOf(outcome);
    expect(entries[0]?.code).toBe("UNAVAILABLE_SESSION");
    expect(entries[1]?.state).toBe("prepared");
    const stored = await h.storeText();
    expect(stored).not.toContain("MARKER-outside");
    expect(stored).toContain(inside.marker);
  });

  it("stars a fork and a worker's file, and `all` takes only the normal one", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const normal = await h.writeSession(h.alpha, "normal");
    const fork = await h.writeSession(h.alpha, "fork", { namesParent: normal });
    const worker = await h.writeSession(h.alpha, "worker", {
      folderOf: normal,
    });
    const stray = await h.writeSession(h.beta, "stray", {
      namesParent: normal,
    });
    const outcome = await h.cli(sessionsArgs(fork, worker, stray, normal), {
      answers: ["all"],
    });
    expect(outcome.code).toBe(1);
    const note =
      "came from another session (a worker or a fork); it cannot be prepared on its own";
    const lines = outcome.said.split("\n");
    for (const number of [1, 2, 3]) {
      const line = lines.find((text) =>
        new RegExp(`^\\s*\\*\\s+${number}\\s`).test(text),
      );
      expect(line, String(number)).toContain(note);
    }
    const strayLine = lines.find((text) => /^\s*\*\s+3\s/.test(text));
    expect(strayLine).not.toContain("belongs to another project");
    expect(lines.find((text) => /^\s+4\s/.test(text))?.includes(note)).toBe(
      false,
    );
    expect(outcome.said.split(note)).toHaveLength(4);
    expect(
      entriesOf(outcome).map((entry) => entry.code ?? entry.state),
    ).toEqual(["CHILD_SESSION", "CHILD_SESSION", "CHILD_SESSION", "prepared"]);
    const forms = await h.forms(entriesOf(outcome)[3]!);
    expect(forms.items[0]?.text).toBe("included");
    expect(forms.project?.name).toBe("alpha");
    const stored = await h.storeText();
    expect(stored).toContain(normal.marker);
    expect(stored).not.toContain(fork.marker);
    expect(stored).not.toContain(worker.marker);
    expect(stored).not.toContain(stray.marker);
  });

  it("asks nothing when every readable file came from another session", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const normal = await h.writeSession(h.alpha, "normal");
    const fork = await h.writeSession(h.alpha, "fork", { namesParent: normal });
    const worker = await h.writeSession(h.alpha, "worker", {
      folderOf: normal,
    });
    const outcome = await h.cli(sessionsArgs(fork, worker));
    expect(outcome.code).toBe(1);
    expect(outcome.questions).toEqual([]);
    expect(outcome.said).not.toContain("Which of them belong");
    expect(entriesOf(outcome).map((entry) => entry.code)).toEqual([
      "CHILD_SESSION",
      "CHILD_SESSION",
    ]);
    expect(await h.storeText()).toBe("");
  });

  it("shows the whole question in a real terminal before the answer", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const session = await h.writeSession(h.alpha, "real");
    const run = await inRealTerminal(h, sessionsArgs(session), [
      { waitFor: FILE_LAST_LINE, answer: "1" },
    ]);
    expect(run.code).toBe(0);
    for (const sentence of [
      'Question text is on for "alpha"',
      "You chose 1 session:",
      'Which of them belong to "alpha"?',
      "copied into private files on this machine",
      "Secret removal can miss things.",
      '"all" for every session without a star',
      '"none"',
    ]) {
      expect(run.stderr.split(sentence), sentence).toHaveLength(2);
    }
    expect(await h.storeText()).toContain(session.marker);
  });

  it("asks both questions in a real terminal, one after the other", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    await h.textOn(h.beta);
    const a = await h.writeSession(h.alpha, "a");
    const b = await h.writeSession(h.beta, "b");
    const run = await inRealTerminal(h, sessionsArgs(a, b), [
      { waitFor: PROJECT_LAST_LINE, answer: "2" },
      { waitFor: FILE_LAST_LINE, answer: "2" },
    ]);
    expect(run.code).toBe(0);
    expect(run.stderr.split(PROJECT_LAST_LINE)).toHaveLength(2);
    expect(run.stderr.split(FILE_LAST_LINE)).toHaveLength(2);
    const stored = await h.storeText();
    expect(stored).toContain(b.marker);
    expect(stored).not.toContain(a.marker);
  });

  it("stops with a plain sentence when the question is closed without an answer", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const session = await h.writeSession(h.alpha, "closed");
    const run = await inRealTerminal(h, sessionsArgs(session), [
      { waitFor: FILE_LAST_LINE },
    ]);
    expect(run.code).toBe(1);
    expect(run.stderr).toContain(
      'Nothing was prepared: the question was closed without an answer. To prepare the sessions without text, answer "none".',
    );
    expect(await h.storeText()).toBe("");
  });

  it("shows the start time on the person's own clock", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const session = await h.writeSession(h.alpha, "clock", {
      startedMs: Date.parse("2026-12-22T18:05:30.000Z"),
    });
    const run = await inRealTerminal(
      h,
      sessionsArgs(session),
      [{ waitFor: FILE_LAST_LINE, answer: "none" }],
      { TZ: "Asia/Tokyo" },
    );
    expect(run.code).toBe(0);
    expect(run.stderr).toContain("2026-12-23 03:05");
    expect(run.stderr).not.toContain("2026-12-22 18:05");
  });

  it("gives a folder that cannot be named a star and looks at nothing", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const cases: Array<[string, string]> = [
      ["tilde", "~/code/alpha"],
      ["long", `/${"d/".repeat(1_500)}end`],
      ["nul", `/tmp/with\u0000nul`],
    ];
    const sessions = [];
    for (const [name, folder] of cases) {
      sessions.push(await h.writeSession(folder, name));
    }
    const outcome = await h.cli(
      ["prepare", ...sessions.flatMap((s) => ["--session", s.file])],
      { answers: ["all"] },
    );
    const lines = outcome.said
      .split("\n")
      .filter((line) => /^ {2}[ *] \d {2}/.test(line));
    expect(lines).toHaveLength(3);
    for (const [index, line] of lines.entries()) {
      expect(line, cases[index]?.[0]).toMatch(/^ {2}\* \d {2}/);
      expect(line).toContain("its folder is unknown");
      expect(line).not.toContain("gone");
    }
  });

  it.skipIf(process.getuid?.() === 0)(
    "marks a folder that cannot be read as such, and not as gone",
    async () => {
      const h = await createHarness();
      await h.textOn(h.alpha);
      const locked = path.join(h.home, "locked");
      await fs.mkdir(path.join(locked, "inner"), { recursive: true });
      const file = path.join(h.home, "plain-file");
      await fs.writeFile(file, "not a folder");
      const dangling = path.join(h.home, "dangling");
      await fs.symlink(path.join(h.home, "nowhere"), dangling);
      const sessions: Session[] = [];
      try {
        sessions.push(
          await h.writeSession(path.join(locked, "inner"), "locked"),
        );
        sessions.push(await h.writeSession(file, "file-in-place"));
        sessions.push(await h.writeSession(dangling, "dangling"));
        await fs.chmod(locked, 0);
        const outcome = await h.cli(
          ["prepare", ...sessions.flatMap((s) => ["--session", s.file])],
          { answers: ["all"] },
        );
        const lines = outcome.said
          .split("\n")
          .filter((line) => /^ {2}[ *] \d {2}/.test(line));
        expect(lines).toHaveLength(3);
        for (const line of lines) {
          expect(line).toMatch(/^ {2}\* /);
          expect(line).toContain("its folder cannot be read");
          expect(line).not.toContain("gone");
        }
      } finally {
        await fs.chmod(locked, 0o700).catch(() => undefined);
      }
    },
  );

  it("keeps the text of a deleted folder inside an older clone", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const sub = path.join(h.alpha, "gone-sub");
    await fs.mkdir(sub);
    const session = await h.writeSession(sub, "older-clone");
    await fs.rm(sub, { recursive: true });
    const line = await listOne(h, session);
    expect(line).toMatch(/^ {4}1 /);
    expect(line).toContain("the folder is gone");
  });

  it("stars a deleted folder of a clone that was made after the session", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const late = await h.worktree(h.alpha, "late-worktree", "late");
    const session = await h.writeSession(
      path.join(late, "sub"),
      "newer-clone",
      {
        startedMs: Date.now() - 3_600_000,
      },
    );
    const line = await listOne(h, session);
    expect(line).toMatch(/^ {2}\* 1 /);
    expect(line).toContain(
      "the folder is gone, and the clone around it was made after this session started",
    );
  });

  it("stars a deleted folder of another project", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const session = await h.writeSession(
      path.join(h.beta, "sub"),
      "other-clone",
    );
    const line = await listOne(h, session);
    expect(line).toMatch(/^ {2}\* 1 /);
    expect(line).toContain("its folder belongs to another project: beta");
  });

  it("stars a deleted folder inside a Git folder whose project AGS cannot name", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const bare = path.join(h.home, "bare.git");
    await git(h.home, "init", "-q", "--bare", bare);
    const bareSession = await h.writeSession(
      path.join(bare, "main"),
      "bare-main",
    );
    const separate = path.join(h.home, "separate");
    const separateGit = path.join(h.home, "separate-git");
    await git(
      h.home,
      "init",
      "-q",
      "--separate-git-dir",
      separateGit,
      separate,
    );
    const separateSession = await h.writeSession(
      path.join(separate, "src"),
      "separate-src",
    );
    for (const [session, name] of [
      [bareSession, "bare"],
      [separateSession, "separate"],
    ] as const) {
      const line = await listOne(h, session);
      expect(line, name).toMatch(/^ {2}\* 1 /);
      expect(line, name).toContain(
        "the folder is gone, and AGS cannot tell which project was around it",
      );
    }
  });

  it("gives a deleted folder in no Git folder no star", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const plain = path.join(h.home, "no-git");
    await fs.mkdir(plain);
    const session = await h.writeSession(path.join(plain, "sub"), "no-git");
    const line = await listOne(h, session);
    expect(line).toMatch(/^ {4}1 /);
    expect(line).toContain("the folder is gone");
  });

  // A damaged repository still counts as one: Git says "not a git repository"
  // for each of these, and dropping the star would keep another project's text.
  const damagedRepositories: ReadonlyArray<{
    readonly name: string;
    readonly skip?: boolean;
    readonly setup: (
      h: Harness,
    ) => Promise<{ folder: string; done?: () => Promise<void> }>;
  }> = [
    {
      name: "a worktree whose clone was deleted",
      setup: async (h) => {
        const clone = await h.clone("worktree-source");
        const worktree = await h.worktree(clone, "wt", "wt-branch");
        await fs.rm(clone, { recursive: true, force: true });
        return { folder: path.join(worktree, "pkg") };
      },
    },
    {
      name: "a separate Git folder that was deleted",
      setup: async (h) => {
        const dir = path.join(h.home, "code", "separate");
        const gitDir = path.join(h.home, "code", "separate-git");
        await fs.mkdir(dir, { recursive: true });
        await git(dir, "init", "-q", "--separate-git-dir", gitDir);
        await git(dir, "commit", "-q", "--allow-empty", "-m", "initial");
        await fs.rm(gitDir, { recursive: true, force: true });
        return { folder: path.join(dir, "pkg") };
      },
    },
    {
      name: "a clone whose .git has no HEAD",
      setup: async (h) => {
        const clone = await h.clone("no-head");
        await fs.rm(path.join(clone, ".git", "HEAD"));
        return { folder: path.join(clone, "pkg") };
      },
    },
    {
      name: "a clone whose .git cannot be read",
      skip: process.getuid?.() === 0 || process.platform === "win32",
      setup: async (h) => {
        const clone = await h.clone("mode-zero");
        const gitDir = path.join(clone, ".git");
        await fs.chmod(gitDir, 0o000);
        return {
          folder: path.join(clone, "pkg"),
          done: async () => fs.chmod(gitDir, 0o700),
        };
      },
    },
    {
      name: "a bare repository without HEAD",
      setup: async (h) => {
        const bare = path.join(h.home, "code", "bare-no-head.git");
        await git(h.home, "init", "-q", "--bare", bare);
        await fs.rm(path.join(bare, "HEAD"));
        return { folder: path.join(bare, "pkg") };
      },
    },
    {
      name: "a bare repository without refs",
      setup: async (h) => {
        const bare = path.join(h.home, "code", "bare-no-refs.git");
        await git(h.home, "init", "-q", "--bare", bare);
        await fs.rm(path.join(bare, "refs"), { recursive: true });
        return { folder: path.join(bare, "pkg") };
      },
    },
    {
      name: "a link to a folder of a clone whose .git has no HEAD",
      setup: async (h) => {
        const clone = await h.clone("linked");
        await fs.mkdir(path.join(clone, "sub"));
        await fs.rm(path.join(clone, ".git", "HEAD"));
        const link = path.join(h.home, "link");
        await fs.symlink(path.join(clone, "sub"), link);
        return { folder: path.join(link, "pkg") };
      },
    },
  ];

  for (const row of damagedRepositories) {
    it.skipIf(row.skip === true)(
      `counts a damaged repository as one: ${row.name}`,
      async () => {
        const h = await createHarness();
        await h.textOn(h.alpha);
        const prepared = await row.setup(h);
        try {
          const session = await h.writeSession(prepared.folder, "damaged", {
            startedMs: Date.now() - 3_600_000,
          });
          const outcome = await h.cli(sessionsArgs(session), {
            answers: ["all"],
          });
          const line = outcome.said
            .split("\n")
            .find((text) => /^ {2}[ *] 1 {2}/.test(text));
          expect(line).toMatch(/^ {2}\* 1 /);
          expect(line).toContain(
            "the folder is gone, and AGS cannot tell which project was around it",
          );
          expect(await h.storeText()).not.toContain(session.marker);
        } finally {
          await prepared.done?.();
        }
      },
    );
  }

  it("asks nothing more when the project answer is `none`", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    await h.textOn(h.beta);
    const a = await h.writeSession(h.alpha, "a");
    const b = await h.writeSession(h.beta, "b");
    const outcome = await h.cli(sessionsArgs(a, b), { answers: ["none"] });
    expect(outcome.code).toBe(0);
    expect(outcome.questions).toEqual([PROJECT_LAST_LINE]);
    expect(outcome.said).not.toContain("This answer was not understood");
    expect(outcome.said).not.toContain("Which of them belong");
    const stored = await h.storeText();
    expect(stored).not.toContain(a.marker);
    expect(stored).not.toContain(b.marker);
    expect(stored).toContain('"questionForms"');
    expect(entriesOf(outcome).map((entry) => entry.state)).toEqual([
      "prepared",
      "prepared",
    ]);
  });

  it("stars a session when either of its two agent records names a parent", async () => {
    const h = await createHarness({ agentRecords: 2 });
    await h.textOn(h.alpha);
    const plainFirst = await h.writeSession(h.alpha, "no-parent-first");
    const parentFirst = await h.writeSession(h.alpha, "parent-first");
    // Roots are read in order, so one session's plain record is read first and
    // the other's last.
    await h.writeAgentRecord(plainFirst.id, null, undefined, 0);
    await h.writeAgentRecord(plainFirst.id, "parent-agent-0001", undefined, 1);
    await h.writeAgentRecord(parentFirst.id, "parent-agent-0002", undefined, 0);
    await h.writeAgentRecord(parentFirst.id, null, undefined, 1);
    const normal = await h.writeSession(h.alpha, "normal");
    const outcome = await h.cli(sessionsArgs(plainFirst, parentFirst, normal), {
      answers: ["all"],
    });
    const lines = outcome.said
      .split("\n")
      .filter((line) => /^ {2}[ *] \d {2}/.test(line));
    expect(lines).toHaveLength(3);
    for (const [index, line] of lines.slice(0, 2).entries()) {
      expect(line, String(index)).toMatch(/^ {2}\* [12] /);
      expect(line, String(index)).toContain(
        "came from another session (a worker or a fork); it cannot be prepared on its own",
      );
    }
    expect(lines[2]).toMatch(/^ {4}3 /);
    // Two records that disagree are refused by the run, as the star says they
    // cannot be prepared on their own.
    expect(
      entriesOf(outcome).map((entry) => entry.code ?? entry.state),
    ).toEqual(["AMBIGUOUS_SESSION", "AMBIGUOUS_SESSION", "prepared"]);
    const stored = await h.storeText();
    expect(stored).not.toContain(plainFirst.marker);
    expect(stored).not.toContain(parentFirst.marker);
    expect(stored).toContain(normal.marker);
  });

  it("writes no store list when the joined record is the last one", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const a = await h.writeSession(h.alpha, "join-a");
    const b = await h.writeSession(h.alpha, "join-b");
    const firstA = await h.cli(sessionsArgs(a), { answers: ["1"] });
    const other = await h.cli(sessionsArgs(b), { answers: ["1"] });
    expect(entriesOf(firstA)[0]?.state).toBe("prepared");
    expect(entriesOf(other)[0]?.state).toBe("prepared");

    // A join moves the joined record to the end unless it is there already.
    const before = await filesUnder(path.join(h.store, "index"));
    const again = await h.cli(sessionsArgs(b), { answers: ["1"] });
    expect(entriesOf(again)[0]?.state).toBe("already-prepared");
    expect(await filesUnder(path.join(h.store, "index"))).toEqual(before);
  });

  it("rejects an empty path for --session and for --manifest", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    for (const args of [
      ["prepare", "--session", ""],
      ["prepare", "--manifest", ""],
    ]) {
      const outcome = await h.cli(args);
      expect(outcome.code, args.join(" ")).toBe(2);
      expect(outcome.questions, args.join(" ")).toEqual([]);
    }
    expect(await h.storeText()).toBe("");
  });

  it("counts a refused .git entry as there", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const plain = path.join(h.home, "no-git");
    await fs.mkdir(plain);
    const session = await h.writeSession(path.join(plain, "sub"), "denied-git");
    const real = fs.lstat.bind(fs);
    const spy = vi.spyOn(fs, "lstat").mockImplementation(((
      target: unknown,
      ...rest: unknown[]
    ) => {
      if (String(target).endsWith("/.git")) {
        return Promise.reject(
          Object.assign(new Error("denied"), { code: "EACCES" }),
        );
      }
      return (real as (...args: unknown[]) => Promise<unknown>)(
        target,
        ...rest,
      );
    }) as typeof fs.lstat);
    try {
      const outcome = await h.cli(sessionsArgs(session), { answers: ["all"] });
      const line = outcome.said
        .split("\n")
        .find((text) => /^ {2}[ *] 1 {2}/.test(text));
      expect(line).toMatch(/^ {2}\* 1 /);
      expect(line).toContain(
        "the folder is gone, and AGS cannot tell which project was around it",
      );
      expect(await h.storeText()).not.toContain(session.marker);
    } finally {
      spy.mockRestore();
    }
  });

  it("names every manifest line, and quotes the manifest's label", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const plain = await h.writeSession(h.alpha, "plain");
    const labelled = await h.writeSession(h.alpha, "labelled", {
      startedMs: Date.now() + 900_000,
    });
    const manifest = path.join(h.sessions, "names.json");
    await fs.writeFile(
      manifest,
      JSON.stringify({
        ...manifestOf([
          { hostId: "local", session: plain, parent: null },
          { hostId: "local", session: labelled, parent: plain.id },
        ]),
        nodes: [
          {
            key: { hostId: "local", sessionId: plain.id },
            parent: null,
            disposition: "local-allowed",
            source: { format: "omp", absolutePath: plain.file },
          },
          {
            key: { hostId: "local", sessionId: labelled.id },
            parent: { hostId: "local", sessionId: plain.id },
            disposition: "local-allowed",
            label: "worker 2",
            source: { format: "omp", absolutePath: labelled.file },
          },
        ],
      }),
      { mode: 0o600 },
    );
    const outcome = await h.cli(["prepare", "--manifest", manifest], {
      answers: ["1 2"],
    });
    expect(outcome.code).toBe(0);
    const lines = outcome.said
      .split("\n")
      .filter((line) => /^ {2}[ *] \d {2}/.test(line));
    expect(lines[0]).toContain(`session ${plain.id}`);
    expect(lines[0]).not.toContain(', "');
    expect(lines[1]).toContain(`session ${labelled.id}`);
    expect(lines[1]).toContain('"worker 2"');
  });

  it("names each session only when two list lines would look the same", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const minute = Math.floor(Date.now() / 60_000) * 60_000;
    const same1 = await h.writeSession(h.alpha, "same-1", {
      startedMs: minute + 1_000,
    });
    const same2 = await h.writeSession(h.alpha, "same-2", {
      startedMs: minute + 2_000,
    });
    const other = await h.writeSession(h.alpha, "other-minute", {
      startedMs: minute - 120_000,
    });
    const outcome = await h.cli(sessionsArgs(same1, same2, other), {
      answers: ["none"],
    });
    const lines = outcome.said
      .split("\n")
      .filter((line) => /^ {2}[ *] \d {2}/.test(line));
    expect(lines[0]).toContain(`session ${same1.id}`);
    expect(lines[1]).toContain(`session ${same2.id}`);
    expect(lines[2]).not.toContain(other.id);
  });

  it("shows a long folder name that ends with a slash as its end", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const deep = path.join(h.home, "n".repeat(120));
    await fs.mkdir(deep);
    const session = await h.writeSession(`${deep}/`, "long-name");
    const line = await listOne(h, session);
    expect(line).toMatch(/n{40}/);
    expect(line).not.toMatch(/n\/ {2}/);
  });

  it("stars a session whose allowed agent record names a parent agent", async () => {
    const h = await createHarness({ agentRecords: true });
    await h.textOn(h.alpha);
    const normal = await h.writeSession(h.alpha, "normal");
    const sub = await h.writeSession(h.alpha, "sub-agent");
    await h.writeAgentRecord(sub.id, "parent-agent-0001");
    await h.writeAgentRecord(normal.id, null);
    const outcome = await h.cli(sessionsArgs(sub, normal), {
      answers: ["all"],
    });
    expect(outcome.code).toBe(1);
    const lines = outcome.said
      .split("\n")
      .filter((line) => /^ {2}[ *] \d {2}/.test(line));
    expect(lines[0]).toMatch(/^ {2}\* 1 /);
    expect(lines[0]).toContain(
      "came from another session (a worker or a fork); it cannot be prepared on its own",
    );
    expect(lines[1]).toMatch(/^ {4}2 /);
    const entries = entriesOf(outcome);
    expect(entries[0]?.code).toBe("CHILD_SESSION");
    expect(entries[1]?.state).toBe("prepared");
    const stored = await h.storeText();
    expect(stored).not.toContain(sub.marker);
    expect(stored).toContain(normal.marker);
  });

  it("stars a session that Paseo's database names as a helper", async () => {
    const h = await createHarness();
    const normal = await h.writeSession(h.alpha, "normal");
    const sub = await h.writeSession(h.alpha, "sub-agent");
    const database = path.join(h.home, "paseo.db");
    writePaseoDatabase(database, [
      [
        "agent-sub-0001",
        paseoRecord("agent-sub-0001", sub.id, "agent-up-0001"),
      ],
      ["agent-normal-1", paseoRecord("agent-normal-1", normal.id)],
    ]);
    const enabled = await h.cli(
      [
        "enable",
        "--store-root",
        h.store,
        "--source-root",
        h.sessions,
        "--agent-record-root",
        database,
      ],
      { answers: ["yes"] },
    );
    expect(enabled.code).toBe(0);
    await h.textOn(h.alpha);

    const outcome = await h.cli(sessionsArgs(sub, normal), {
      answers: ["all"],
    });

    const lines = outcome.said
      .split("\n")
      .filter((line) => /^ {2}[ *] \d {2}/.test(line));
    expect(lines[0]).toMatch(/^ {2}\* 1 /);
    expect(lines[1]).toMatch(/^ {4}2 /);
    expect(entriesOf(outcome)[0]?.code).toBe("CHILD_SESSION");
  });

  it("shows the record saved last, so the last answer decides what the pages show", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const session = await h.writeSession(h.alpha, "order");
    const first = await h.cli(sessionsArgs(session), { answers: ["1"] });
    const none = await h.cli(sessionsArgs(session), { answers: ["none"] });
    const again = await h.cli(sessionsArgs(session), { answers: ["1"] });
    expect(entriesOf(first)[0]?.state).toBe("prepared");
    expect(entriesOf(none)[0]?.state).toBe("prepared");
    expect(entriesOf(again)[0]?.state).toBe("already-prepared");
    const firstHtml = JSON.parse(first.stdout).views.html as string;
    const noneHtml = JSON.parse(none.stdout).views.html as string;
    const index = await h.cli(["index"]);
    expect(index.code).toBe(0);
    const indexHtml = await fs.readFile(JSON.parse(index.stdout).path, "utf8");
    const href = (target: string): string =>
      path
        .relative(h.store, target)
        .split(path.sep)
        .map((part) => encodeURIComponent(part))
        .join("/");
    expect(indexHtml).toContain(`href="${href(firstHtml)}"`);
    expect(indexHtml).not.toContain(`href="${href(noneHtml)}"`);

    const generations = async (): Promise<number> =>
      (await fs.readdir(path.join(h.store, "index", "generations"))).length;
    const before = await generations();
    const repeat = await h.cli(sessionsArgs(session), { answers: ["1"] });
    expect(entriesOf(repeat)[0]?.state).toBe("already-prepared");
    expect(await generations()).toBe(before);
  });

  it("keeps the order of other sessions while moving the joined one to the end", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const first = await h.writeSession(h.alpha, "first");
    const second = await h.writeSession(h.alpha, "second");
    const a = await h.cli(sessionsArgs(first), { answers: ["1"] });
    const b = await h.cli(sessionsArgs(second), { answers: ["1"] });
    const later = await h.cli(sessionsArgs(first), { answers: ["none"] });
    const join = await h.cli(sessionsArgs(first), { answers: ["1"] });
    expect(entriesOf(join)[0]?.state).toBe("already-prepared");
    const page = await listPublished(h.store, { limit: 100 });
    const published = await Promise.all(
      page.entries
        .filter((entry) => entry.kind === "html")
        .map((entry) => resolveArtifact(h.store, entry.artifactId)),
    );
    const htmlPaths = published.map((artifact) => artifact.absolutePath);
    const position = (outcome: { stdout: string }): number =>
      htmlPaths.indexOf(JSON.parse(outcome.stdout).views.html as string);
    for (const [name, outcome] of [
      ["first", a],
      ["other session", b],
      ["later own", later],
    ] as const) {
      expect(position(outcome), name).toBeGreaterThan(-1);
    }
    // The other session keeps its place; the joined older record goes last.
    expect(position(b)).toBeLessThan(position(later));
    expect(position(later)).toBeLessThan(position(a));
  });

  it("moves a joined record to the end even when the later one came from another host", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const session = await h.writeSession(h.alpha, "elsewhere");
    // The own record of this session keeps no text.
    const own = await h.cli(sessionsArgs(session), { answers: ["none"] });
    expect(entriesOf(own)[0]?.state).toBe("prepared");
    // The same session, prepared here with a manifest that names another host,
    // confirms its project and keeps the text. Same session file, same end.
    const manifest = path.join(h.sessions, "elsewhere.json");
    await fs.writeFile(
      manifest,
      JSON.stringify(
        manifestOf([{ hostId: "my-laptop", session, parent: null }]),
      ),
      { mode: 0o600 },
    );
    const names = await h.cli(["prepare", "--manifest", manifest], {
      answers: ["1"],
    });
    expect(names.code).toBe(0);
    const confirmed = await h.forms(entriesOf(names)[0]!);
    expect(confirmed.items[0]?.text).toBe("included");
    // Another session asks the same question, so the page shows a group.
    const other = await h.writeSession(h.alpha, "elsewhere-too");
    await h.cli(sessionsArgs(other), { answers: ["1"] });
    // The own record again: it joins, and the last preparation is the own one.
    const again = await h.cli(sessionsArgs(session), { answers: ["none"] });
    expect(entriesOf(again)[0]?.state).toBe("already-prepared");
    // The page uses the record saved last, which holds no text.
    const index = await h.cli(["index"]);
    expect(index.code).toBe(0);
    const html = await fs.readFile(JSON.parse(index.stdout).path, "utf8");
    // That record names no project, so its session gives no text and asks
    // nothing in common with the other one.
    expect(html).toContain("Left out: 1 (project unknown)");
    expect(html).toContain("No question came back in two or more sessions.");
  });

  it("counts the chosen sessions of each project", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    await h.textOn(h.beta);
    const one = await h.writeSession(h.alpha, "one");
    const twoA = await h.writeSession(h.beta, "two-a");
    const twoB = await h.writeSession(h.beta, "two-b");
    const outcome = await h.cli(sessionsArgs(one, twoA, twoB), {
      answers: [pickProject("alpha"), "none"],
    });
    expect(outcome.said).toContain("1 of the chosen sessions was in it");
    expect(outcome.said).toContain("2 of the chosen sessions were in it");
    const alphaLine = outcome.said
      .split("\n")
      .find((line) => /\(and\)|alpha \(/.test(line));
    expect(alphaLine).toContain("1 of the chosen sessions was in it");
  });

  it("keeps no text when the answer to the project question is not understood", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    await h.textOn(h.beta);
    const a = await h.writeSession(h.alpha, "a");
    const outcome = await h.cli(sessionsArgs(a), { answers: ["9"] });
    expect(outcome.code).toBe(0);
    expect(outcome.said).toContain(
      "This answer was not understood, so no question text is kept.",
    );
    expect(outcome.questions).toEqual([PROJECT_LAST_LINE]);
    expect(outcome.said).not.toContain("Which of them belong");
    expect(outcome.said).toContain("Question text is on for these projects:");
    expect(await h.storeText()).not.toContain(a.marker);
  });

  it("does not offer a project whose text is off", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    await h.textOn(h.beta);
    const off = await h.cli(["text-off", "--project", h.beta]);
    expect(off.code).toBe(0);
    const a = await h.writeSession(h.alpha, "a");
    const outcome = await h.cli(sessionsArgs(a), { answers: ["none"] });
    expect(outcome.said).not.toContain(
      "Question text is on for these projects:",
    );
    expect(outcome.questions).toHaveLength(1);
    const betaLine = outcome.said
      .split("\n")
      .some((line) => /^\s+\d+\s+beta \(/.test(line));
    expect(betaLine).toBe(false);
  });

  it("describes both path forms as files, not absolute paths", () => {
    expect(USAGE).toContain("prepare --session <file>");
    expect(USAGE).toContain("prepare --manifest <file>");
    expect(USAGE).not.toContain("prepare --session <absolute>");
    expect(USAGE).not.toContain("prepare --manifest <absolute>");
  });

  it("asks nothing when the question would be invisible on stderr", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const session = await h.writeSession(h.alpha, "hidden");
    const run = await inRealTerminal(
      h,
      sessionsArgs(session),
      [],
      {},
      { stderrIsTerminal: false },
    );
    expect(run.code).toBe(0);
    expect(run.stderr).toBe("");
    expect(entriesOf(run)[0]?.state).toBe("prepared");
    const stored = await h.storeText();
    expect(stored).not.toContain(session.marker);
    expect(stored).toContain('"questionForms"');
  });

  it("refuses text-on when the question would be invisible on stderr", async () => {
    const h = await createHarness();
    const run = await inRealTerminal(
      h,
      ["text-on", "--project", h.alpha],
      [],
      {},
      { stderrIsTerminal: false },
    );
    expect(run.code).toBe(1);
    expect(
      JSON.parse(
        run.stderr.split("\n").find((line) => line.startsWith("{")) ?? "{}",
      ).error.code,
    ).toBe("TTY_REQUIRED");
  });

  it("states the equal-line rule for two files without a start time", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const one = await h.writeSession(h.alpha, "no-time-1", { noTime: true });
    const two = await h.writeSession(h.alpha, "no-time-2", { noTime: true });
    const outcome = await h.cli(sessionsArgs(one, two), { answers: ["none"] });
    const lines = outcome.said
      .split("\n")
      .filter((line) => /^ {2}[ *] \d {2}/.test(line));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("unknown");
    expect(lines[0]).toContain(`session ${one.id}`);
    expect(lines[1]).toContain(`session ${two.id}`);
  });

  it("gives a manifest's worker file no star, and confirms it like any other", async () => {
    const h = await createHarness();
    await h.textOn(h.alpha);
    const normal = await h.writeSession(h.alpha, "normal");
    const worker = await h.writeSession(h.alpha, "worker", {
      folderOf: normal,
    });
    const manifest = path.join(h.sessions, "worker.json");
    await fs.writeFile(
      manifest,
      JSON.stringify(
        manifestOf([
          { hostId: "local", session: normal, parent: null },
          { hostId: "local", session: worker, parent: normal.id },
        ]),
      ),
      { mode: 0o600 },
    );
    const outcome = await h.cli(["prepare", "--manifest", manifest], {
      answers: ["1 2"],
    });
    expect(outcome.code).toBe(0);
    expect(outcome.said).not.toContain("came from another session");
    expect(outcome.said).not.toMatch(/^\s*\*\s+\d+\s/gm);
    const forms = await h.forms(entriesOf(outcome)[0]!);
    expect(forms.items.map((item) => item.text)).toEqual([
      "included",
      "included",
    ]);
    const stored = await h.storeText();
    expect(stored).toContain(normal.marker);
    expect(stored).toContain(worker.marker);
  });
});
