import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CONSENT_TEXT_VERSION,
  consentFilePath,
  removeConsent,
  writeConsent,
  type ConsentRecord,
} from "../src/retrospective/consent";
import { DEFAULT_LIMITS } from "../src/retrospective/contracts";
import {
  CONSENT_TEXT_NOTICE,
  UNSUITABLE_DISK_NOTICE,
  prepareFinishedSessions,
  type FinishedDeps,
  type FinishedOutcome,
} from "../src/retrospective/finished";
import { runRetrospective, type RunResult } from "../src/retrospective/run";
import { sessionToken } from "../src/retrospective/store";
import { runRetrospectiveCli, type CliIo } from "../src/retrospective-cli";
import { SessionTracker } from "../src/services/SessionTracker";

/**
 * Behavioral tests for `prepare --finished`, the nightly sweep a person runs
 * from their own scheduler. Fixtures are made-up sessions in temporary
 * folders; nothing reads a real session, consent record or home folder.
 */

const HOUR = 3_600_000;

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const realTmp = await fsp.realpath(os.tmpdir());
  const dir = await fsp.mkdtemp(path.join(realTmp, prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fsp
        .rm(dir, { recursive: true, force: true })
        .catch(() => undefined);
    }
  }
});

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function sessionHeader(options: {
  id: string;
  cwd: string;
  at: string;
}): string {
  return JSON.stringify({
    type: "session",
    version: 3,
    id: options.id,
    timestamp: options.at,
    cwd: options.cwd,
  });
}

function userRow(options: { id: string; at: string; content: string }): string {
  return JSON.stringify({
    type: "message",
    id: options.id,
    timestamp: options.at,
    message: { role: "user", content: options.content },
  });
}

function assistantRow(options: { id: string; at: string }): string {
  return JSON.stringify({
    type: "message",
    id: options.id,
    timestamp: options.at,
    message: { role: "assistant", content: "work" },
  });
}

/** A prompt another agent handed over, the shape Paseo writes. */
function agentPrompt(body: string): string {
  return `${body}\n\n<paseo-message kind="agent-message" from="orchestrator" length="${body.length}"/>`;
}

/** A prompt a person typed, carried through Paseo's message envelope. */
function personPrompt(body: string): string {
  return `${body}\n\n<paseo-message kind="user-message" length="${body.length}"/>`;
}

async function writeSession(filePath: string, lines: string[]): Promise<void> {
  await fsp.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  await fsp.writeFile(filePath, `${lines.join("\n")}\n`, { mode: 0o600 });
}

async function setMtime(filePath: string, ms: number): Promise<void> {
  await fsp.utimes(filePath, new Date(ms), new Date(ms));
}

type Fixture = {
  root: string;
  storeRoot: string;
  sessions: string;
  workspace: string;
  configHome: string;
  consentPath: string;
};

async function makeFixture(prefix: string): Promise<Fixture> {
  const root = await makeTempDir(prefix);
  const storeRoot = path.join(root, "store");
  const sessions = path.join(root, "sessions");
  const workspace = path.join(root, "workspace");
  const configHome = path.join(root, "config");
  await fsp.mkdir(sessions, { recursive: true });
  await fsp.mkdir(workspace, { recursive: true });
  await fsp.mkdir(configHome, { recursive: true });
  return {
    root,
    storeRoot,
    sessions,
    workspace,
    configHome,
    consentPath: consentFilePath(
      { XDG_CONFIG_HOME: configHome },
      "linux",
      root,
    ),
  };
}

function consentRecord(
  fixture: Fixture,
  options: { grantedAt: string; agentRecordRoots?: string[] },
): ConsentRecord {
  return {
    schemaVersion: 1,
    consentTextVersion: CONSENT_TEXT_VERSION,
    grantedAt: options.grantedAt,
    storeRoot: fixture.storeRoot,
    allowedSourceRoots: [fixture.sessions],
    allowedAgentRecordRoots: options.agentRecordRoots ?? [],
    storageRiskAcknowledged: true,
  };
}

function realRunner(fixture: Fixture) {
  return (sessionPath: string, signal: AbortSignal): Promise<RunResult> =>
    runRetrospective(
      {
        tracker: new SessionTracker(),
        workspace: fixture.workspace,
        consentPath: fixture.consentPath,
        sessionPath,
      },
      signal,
    );
}

/** The store key of one session id, which is not the whole OMP file name. */
function storeKey(sessionId: string): string {
  return sessionToken({ hostId: "local", sessionId });
}

/** Writes and returns the consent the sweep and the per-session run both read. */
async function enableConsent(
  fixture: Fixture,
  options: { grantedAt: string; agentRecordRoots?: string[] },
): Promise<ConsentRecord> {
  const record = consentRecord(fixture, options);
  await writeConsent(record, fixture.consentPath);
  return record;
}

type EngineArgs = {
  fixture: Fixture;
  consent: ConsentRecord;
  sinceMs: number;
  deps?: FinishedDeps;
  clock?: () => Date;
};

async function sweep(args: EngineArgs): Promise<FinishedOutcome> {
  return await prepareFinishedSessions({
    consent: args.consent,
    consentPath: args.fixture.consentPath,
    workspace: args.fixture.workspace,
    sinceMs: args.sinceMs,
    signal: new AbortController().signal,
    deps: {
      ...args.deps,
      ...(args.clock === undefined ? {} : { clock: args.clock }),
    },
  });
}

/** The file name OMP writes: a start time, an underscore, then the session id. */
function sessionFileName(id: string): string {
  const space = new Date().toISOString().slice(0, 10);
  return `${space}T08-00-00-000Z_${id}.jsonl`;
}

/** Writes one finished session: header, first prompt, one assistant turn. */
async function writeFinishedSession(
  fixture: Fixture,
  options: {
    id: string;
    firstPrompt?: string;
    mtimeMs: number;
    relativeDir?: string;
  },
): Promise<string> {
  const directory =
    options.relativeDir === undefined
      ? fixture.sessions
      : path.join(fixture.sessions, options.relativeDir);
  await fsp.mkdir(directory, { recursive: true, mode: 0o700 });
  const filePath = path.join(directory, sessionFileName(options.id));
  const at = iso(options.mtimeMs - HOUR);
  await writeSession(filePath, [
    sessionHeader({ id: options.id, cwd: fixture.workspace, at }),
    userRow({
      id: "prompt-1",
      at,
      content: options.firstPrompt ?? "Please review the parser",
    }),
    assistantRow({ id: "turn-1", at }),
  ]);
  await setMtime(filePath, options.mtimeMs);
  return filePath;
}

describe("finished session sweep", () => {
  it("leaves exactly one current report per eligible session and counts every reason", async () => {
    const fixture = await makeFixture("ags-finished-");
    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 6 * HOUR),
    });
    const older = Date.now() - 4 * HOUR;
    await writeFinishedSession(fixture, { id: "session-one", mtimeMs: older });
    await writeFinishedSession(fixture, {
      id: "session-two",
      mtimeMs: older + 1_000,
      relativeDir: "project-one",
    });

    const first = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { runSession: realRunner(fixture) },
    });
    expect(first).toEqual({
      state: "done",
      counts: {
        prepared: 2,
        alreadyPrepared: 0,
        skipped: { active: 0, worker: 0, tooLarge: 0, unreadable: 0 },
        left: 0,
      },
    });

    await writeFinishedSession(fixture, {
      id: "session-active",
      mtimeMs: Date.now() - 1_000,
      relativeDir: "project-one",
    });
    await writeFinishedSession(fixture, {
      id: "session-worker",
      mtimeMs: older + 2_000,
      firstPrompt: agentPrompt("Assignment: implement slice six."),
    });
    await writeFinishedSession(fixture, {
      id: "session-large",
      mtimeMs: older + 3_000,
    });
    const large = path.join(fixture.sessions, sessionFileName("session-large"));
    await fsp.truncate(large, 8_192);
    await setMtime(large, older + 3_000);
    const broken = path.join(
      fixture.sessions,
      sessionFileName("session-broken"),
    );
    await fsp.writeFile(broken, "not a session\n", { mode: 0o600 });
    await setMtime(broken, older + 4_000);

    const real = realRunner(fixture);
    const secondRun = vi.fn(
      (sessionPath: string, signal: AbortSignal): Promise<RunResult> =>
        real(sessionPath, signal),
    );
    const second = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { maxSessionBytes: 4_096, runSession: secondRun },
    });
    // A stored report the sweep found by session id is not read again: the
    // engine is never asked about the two sessions prepared above.
    expect(secondRun).not.toHaveBeenCalled();
    expect(second).toEqual({
      state: "done",
      counts: {
        prepared: 0,
        alreadyPrepared: 2,
        skipped: { active: 1, worker: 1, tooLarge: 1, unreadable: 1 },
        left: 0,
      },
    });
  });

  it("stops before listing anything under a consent older than the prompt reading", async () => {
    const fixture = await makeFixture("ags-finished-old-consent-");
    const current = consentRecord(fixture, {
      grantedAt: iso(Date.now() - 6 * HOUR),
    });
    const older: ConsentRecord = { ...current, consentTextVersion: "6" };
    await fsp.mkdir(path.dirname(fixture.consentPath), {
      recursive: true,
      mode: 0o700,
    });
    await fsp.writeFile(fixture.consentPath, JSON.stringify(older), {
      mode: 0o600,
    });
    await writeFinishedSession(fixture, {
      id: "session-one",
      mtimeMs: Date.now() - 4 * HOUR,
    });

    const access = vi.spyOn(fsp, "readdir");
    const runSession = vi.fn(realRunner(fixture));
    const result = await sweep({
      fixture,
      consent: older,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { runSession },
    });
    expect(result).toEqual({ state: "needs-consent" });
    // No folder listed, no session opened, nothing written.
    expect(access).not.toHaveBeenCalled();
    expect(runSession).not.toHaveBeenCalled();
    await expect(fsp.readdir(fixture.storeRoot)).rejects.toThrow();
  });

  it("gives a new session its report before re-checking older stored ones", async () => {
    const fixture = await makeFixture("ags-finished-missing-first-");
    const grantedAt = iso(Date.now() - 6 * HOUR);
    const consent = await enableConsent(fixture, { grantedAt });
    const older = Date.now() - 5 * HOUR;
    await writeFinishedSession(fixture, {
      id: "session-oldest",
      mtimeMs: older,
    });
    await writeFinishedSession(fixture, {
      id: "session-old",
      mtimeMs: older + 1_000,
    });
    await writeFinishedSession(fixture, {
      id: "session-new",
      mtimeMs: older + 2_000,
    });
    await writeFinishedSession(fixture, {
      id: "session-newest",
      mtimeMs: older + 3_000,
    });

    // Both old sessions store a report from before the consent, so every run
    // wants to check them again. A run limit that cannot cover everything
    // would spend all of it there, so the two without a report must come
    // first.
    const published = new Map<string, string>([
      [storeKey("session-oldest"), iso(Date.now() - 8 * HOUR)],
      [storeKey("session-old"), iso(Date.now() - 8 * HOUR)],
    ]);
    const listPrepared = async (): Promise<ReadonlyMap<string, string>> =>
      new Map(published);
    const prepared: string[] = [];
    const runSession = async (sessionPath: string): Promise<RunResult> => {
      const name = path.basename(sessionPath);
      prepared.push(name);
      for (const id of [
        "session-oldest",
        "session-old",
        "session-new",
        "session-newest",
      ]) {
        if (name.endsWith(`_${id}.jsonl`))
          published.set(storeKey(id), new Date().toISOString());
      }
      return { resultVersion: 1, state: "prepared" } as RunResult;
    };

    const left: number[] = [];
    for (let run = 0; run < 4; run += 1) {
      const outcome = await sweep({
        fixture,
        consent,
        sinceMs: Date.now() - 7 * 24 * HOUR,
        deps: { maxReports: 1, listPrepared, runSession },
      });
      if (outcome.state !== "done") throw new Error("Expected a finished run.");
      left.push(outcome.counts.left);
    }

    expect(prepared.map((name) => name.slice(name.indexOf("_") + 1))).toEqual([
      "session-new.jsonl",
      "session-newest.jsonl",
      "session-oldest.jsonl",
      "session-old.jsonl",
    ]);
    expect(left).toEqual([3, 2, 1, 0]);
  });

  it("reports a changed session before re-checking one whose report is only older than the consent", async () => {
    const fixture = await makeFixture("ags-finished-changed-first-");
    const grantedAt = iso(Date.now() - 6 * HOUR);
    const consent = await enableConsent(fixture, { grantedAt });
    const grantedMs = Date.parse(grantedAt);
    const recheckAt = Date.now() - 10 * HOUR;
    const changedAt = Date.now() - 4 * HOUR;
    await writeFinishedSession(fixture, {
      id: "session-recheck",
      mtimeMs: recheckAt,
    });
    await writeFinishedSession(fixture, {
      id: "session-changed",
      mtimeMs: changedAt,
    });
    const listPrepared = async (): Promise<ReadonlyMap<string, string>> =>
      new Map([
        // Older than the consent: it only needs a re-check, and the engine
        // will confirm that without a new report.
        [storeKey("session-recheck"), iso(grantedMs - 1_000)],
        // Newer than the consent, but made a second after the last change, so
        // it can miss a part of the session.
        [storeKey("session-changed"), iso(changedAt + 1_000)],
      ]);
    const runSession = vi.fn(realRunner(fixture));

    const result = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { maxReports: 1, listPrepared, runSession },
    });
    expect(result).toMatchObject({
      state: "done",
      counts: { prepared: 1, alreadyPrepared: 0, left: 1 },
    });
    expect(runSession.mock.calls[0]?.[0]).toBe(
      path.join(fixture.sessions, sessionFileName("session-changed")),
    );
  });

  it("treats a stored report newer than the file as prepared without running the engine", async () => {
    const fixture = await makeFixture("ags-finished-second-");
    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 6 * HOUR),
    });
    const older = Date.now() - 4 * HOUR;
    await writeFinishedSession(fixture, { id: "session-one", mtimeMs: older });
    await writeFinishedSession(fixture, {
      id: "session-two",
      mtimeMs: older + 1,
    });
    const publishedAt = iso(Date.now());
    const listPrepared = async (): Promise<ReadonlyMap<string, string>> =>
      new Map([
        [storeKey("session-one"), publishedAt],
        [storeKey("session-two"), publishedAt],
      ]);
    const runSession = vi.fn(realRunner(fixture));

    const result = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { listPrepared, runSession },
    });
    expect(result).toEqual({
      state: "done",
      counts: {
        prepared: 0,
        alreadyPrepared: 2,
        skipped: { active: 0, worker: 0, tooLarge: 0, unreadable: 0 },
        left: 0,
      },
    });
    expect(runSession).not.toHaveBeenCalled();
  });

  it("asks the engine again when the report is not at least two hours younger than the file", async () => {
    const fixture = await makeFixture("ags-finished-just-after-");
    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 6 * HOUR),
    });
    const changedAt = Date.now() - 4 * HOUR;
    const filePath = await writeFinishedSession(fixture, {
      id: "session-one",
      mtimeMs: changedAt,
    });
    // A report made right after a change can miss the part that came in while
    // it was made; being younger than the file does not make it up to date.
    const listPrepared = async (): Promise<ReadonlyMap<string, string>> =>
      new Map([[storeKey("session-one"), iso(changedAt + 1_000)]]);
    const runSession = vi.fn(realRunner(fixture));

    const result = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { listPrepared, runSession },
    });
    expect(result).toMatchObject({
      state: "done",
      counts: { prepared: 1, alreadyPrepared: 0, left: 0 },
    });
    expect(runSession).toHaveBeenCalledTimes(1);
    expect(runSession.mock.calls[0]?.[0]).toBe(filePath);
  });

  it("treats a report stored more than two hours after the change as up to date", async () => {
    const fixture = await makeFixture("ags-finished-quiet-");
    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 8 * HOUR),
    });
    const changedAt = Date.now() - 6 * HOUR;
    await writeFinishedSession(fixture, {
      id: "session-one",
      mtimeMs: changedAt,
    });
    const listPrepared = async (): Promise<ReadonlyMap<string, string>> =>
      new Map([[storeKey("session-one"), iso(changedAt + 2 * HOUR + 1_000)]]);
    const runSession = vi.fn(realRunner(fixture));

    const result = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { listPrepared, runSession },
    });
    expect(result).toMatchObject({
      state: "done",
      counts: { prepared: 0, alreadyPrepared: 1, left: 0 },
    });
    expect(runSession).not.toHaveBeenCalled();
  });

  it("asks the engine again when the stored report is older than the consent", async () => {
    const fixture = await makeFixture("ags-finished-consent-");
    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 3 * HOUR),
    });
    const filePath = await writeFinishedSession(fixture, {
      id: "session-one",
      mtimeMs: Date.now() - 4 * HOUR,
    });
    const listPrepared = async (): Promise<ReadonlyMap<string, string>> =>
      new Map([[storeKey("session-one"), iso(Date.now() - 3.5 * HOUR)]]);
    const runSession = vi.fn(async (): Promise<RunResult> => {
      return { resultVersion: 1, state: "prepared" } as RunResult;
    });

    const result = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { listPrepared, runSession },
    });
    expect(runSession).toHaveBeenCalledTimes(1);
    expect(runSession.mock.calls[0]?.[0]).toBe(filePath);
    expect(result.state === "done" && result.counts.prepared).toBe(1);
  });

  it("prepares a session again after it continued past its report", async () => {
    const fixture = await makeFixture("ags-finished-continued-");
    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 6 * HOUR),
    });
    const older = Date.now() - 4 * HOUR;
    const filePath = await writeFinishedSession(fixture, {
      id: "session-one",
      mtimeMs: older,
    });
    const first = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { runSession: realRunner(fixture) },
    });
    expect(first.state === "done" && first.counts.prepared).toBe(1);

    const at = iso(Date.now() + 30 * 60_000);
    await fsp.appendFile(
      filePath,
      `${[
        userRow({
          id: "prompt-2",
          at,
          content: "Now please add the nightly sweep",
        }),
        JSON.stringify({
          type: "message",
          id: "turn-2",
          timestamp: at,
          message: {
            role: "assistant",
            content: [
              {
                type: "toolCall",
                id: "call-2",
                name: "read",
                arguments: { path: "mcp/src/retrospective/finished.ts" },
              },
            ],
          },
        }),
        JSON.stringify({
          type: "message",
          id: "result-2",
          timestamp: at,
          message: {
            role: "toolResult",
            toolCallId: "call-2",
            toolName: "read",
            content: [{ type: "text", text: "file body" }],
          },
        }),
      ].join("\n")}\n`,
      { mode: 0o600 },
    );
    await setMtime(filePath, Date.now() + HOUR);
    const runSession = vi.fn(realRunner(fixture));
    const second = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      clock: () => new Date(Date.now() + 4 * HOUR),
      deps: { runSession },
    });
    expect(second).toEqual({
      state: "done",
      counts: {
        prepared: 1,
        alreadyPrepared: 0,
        skipped: { active: 0, worker: 0, tooLarge: 0, unreadable: 0 },
        left: 0,
      },
    });
    expect(runSession).toHaveBeenCalledTimes(1);
  });

  it("skips a session whose first prompt came from another agent", async () => {
    const fixture = await makeFixture("ags-finished-worker-");
    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 6 * HOUR),
    });
    const older = Date.now() - 4 * HOUR;
    await writeFinishedSession(fixture, {
      id: "session-worker",
      mtimeMs: older,
      firstPrompt: agentPrompt("Assignment: implement slice six."),
    });
    await writeFinishedSession(fixture, {
      id: "session-person",
      mtimeMs: older + 1,
      firstPrompt: personPrompt("Please review the parser"),
    });

    const runSession = vi.fn(async (): Promise<RunResult> => {
      return { resultVersion: 1, state: "prepared" } as RunResult;
    });
    const result = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { runSession },
    });
    expect(result).toEqual({
      state: "done",
      counts: {
        prepared: 1,
        alreadyPrepared: 0,
        skipped: { active: 0, worker: 1, tooLarge: 0, unreadable: 0 },
        left: 0,
      },
    });
    expect(runSession).toHaveBeenCalledTimes(1);
    expect(runSession.mock.calls[0]?.[0]).toBe(
      path.join(fixture.sessions, sessionFileName("session-person")),
    );
  });

  it("counts a worker recorded by the host as a worker too", async () => {
    const fixture = await makeFixture("ags-finished-record-");
    const older = Date.now() - 4 * HOUR;
    await writeFinishedSession(fixture, {
      id: "session-worker",
      mtimeMs: older,
    });
    const agentRecords = path.join(fixture.root, "agents");
    await fsp.mkdir(path.join(agentRecords, "bucket"), {
      recursive: true,
      mode: 0o700,
    });
    await fsp.writeFile(
      path.join(agentRecords, "bucket", "agent-worker.json"),
      JSON.stringify({
        id: "agent-worker",
        provider: "omp",
        persistence: { sessionId: "session-worker" },
        labels: { "paseo.parent-agent-id": "agent-parent" },
      }),
      { mode: 0o600 },
    );

    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 6 * HOUR),
      agentRecordRoots: [agentRecords],
    });
    const result = await prepareFinishedSessions({
      consent,
      consentPath: fixture.consentPath,
      workspace: fixture.workspace,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      signal: new AbortController().signal,
      deps: { runSession: realRunner(fixture) },
    });
    expect(result).toEqual({
      state: "done",
      counts: {
        prepared: 0,
        alreadyPrepared: 0,
        skipped: { active: 0, worker: 1, tooLarge: 0, unreadable: 0 },
        left: 0,
      },
    });
  });

  it("counts a session above the size limit without opening it", async () => {
    const fixture = await makeFixture("ags-finished-large-");
    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 6 * HOUR),
    });
    const older = Date.now() - 4 * HOUR;
    const filePath = await writeFinishedSession(fixture, {
      id: "session-large",
      mtimeMs: older,
    });
    const size = DEFAULT_LIMITS.sourceBytes + 1;
    await fsp.truncate(filePath, size);
    await setMtime(filePath, older);

    const runSession = vi.fn(realRunner(fixture));
    const result = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { runSession },
    });
    expect(result).toEqual({
      state: "done",
      counts: {
        prepared: 0,
        alreadyPrepared: 0,
        skipped: { active: 0, worker: 0, tooLarge: 1, unreadable: 0 },
        left: 0,
      },
    });
    expect(runSession).not.toHaveBeenCalled();
  });

  it("stops at fifty reports and finishes the rest in later runs, oldest first", async () => {
    const fixture = await makeFixture("ags-finished-limit-");
    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 6 * HOUR),
    });
    const older = Date.now() - 5 * HOUR;
    await writeFinishedSession(fixture, {
      id: "session-oldest",
      mtimeMs: older,
    });
    await writeFinishedSession(fixture, {
      id: "session-newer",
      mtimeMs: older + 1_000,
    });

    const runSession = vi.fn(async (): Promise<RunResult> => {
      return { resultVersion: 1, state: "prepared" } as RunResult;
    });
    const first = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { maxReports: 1, runSession },
    });
    expect(first).toEqual({
      state: "done",
      counts: {
        prepared: 1,
        alreadyPrepared: 0,
        skipped: { active: 0, worker: 0, tooLarge: 0, unreadable: 0 },
        left: 1,
      },
    });
    expect(runSession.mock.calls[0]?.[0]).toBe(
      path.join(fixture.sessions, sessionFileName("session-oldest")),
    );

    // The next run picks up what the limit left behind.
    const second = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { maxReports: 2, runSession },
    });
    expect(second).toEqual({
      state: "done",
      counts: {
        prepared: 2,
        alreadyPrepared: 0,
        skipped: { active: 0, worker: 0, tooLarge: 0, unreadable: 0 },
        left: 0,
      },
    });
    expect(runSession.mock.calls[1]?.[0]).toBe(
      path.join(fixture.sessions, sessionFileName("session-oldest")),
    );
    expect(runSession.mock.calls[2]?.[0]).toBe(
      path.join(fixture.sessions, sessionFileName("session-newer")),
    );
  });

  it("stops when ten minutes are spent and says how many sessions are left", async () => {
    const fixture = await makeFixture("ags-finished-time-");
    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 6 * HOUR),
    });
    const older = Date.now() - 4 * HOUR;
    await writeFinishedSession(fixture, { id: "session-one", mtimeMs: older });
    await writeFinishedSession(fixture, {
      id: "session-two",
      mtimeMs: older + 1,
    });

    const runSession = vi.fn(realRunner(fixture));
    const result = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { maxMillis: 0, runSession },
    });
    expect(result).toEqual({
      state: "done",
      counts: {
        prepared: 0,
        alreadyPrepared: 0,
        skipped: { active: 0, worker: 0, tooLarge: 0, unreadable: 0 },
        left: 2,
      },
    });
    expect(runSession).not.toHaveBeenCalled();
  });

  it("stops at a full store and names the folder instead of deleting a report", async () => {
    const fixture = await makeFixture("ags-finished-full-");
    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 6 * HOUR),
    });
    const older = Date.now() - 4 * HOUR;
    await writeFinishedSession(fixture, { id: "session-one", mtimeMs: older });
    await writeFinishedSession(fixture, {
      id: "session-two",
      mtimeMs: older + 1,
    });

    const runSession = vi.fn(async (): Promise<RunResult> => {
      return {
        resultVersion: 1,
        state: "failed",
        code: "STORE_GENERATION_LIMIT",
      };
    });
    const result = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { runSession },
    });
    expect(result).toEqual({
      state: "store-full",
      storeRoot: fixture.storeRoot,
    });
    expect(runSession).toHaveBeenCalledTimes(1);
  });

  it("stops the whole run on a busy store instead of counting every session", async () => {
    const fixture = await makeFixture("ags-finished-busy-");
    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 6 * HOUR),
    });
    const older = Date.now() - 4 * HOUR;
    await writeFinishedSession(fixture, { id: "session-one", mtimeMs: older });
    await writeFinishedSession(fixture, {
      id: "session-two",
      mtimeMs: older + 1,
    });

    const runSession = vi.fn(async (): Promise<RunResult> => {
      return {
        resultVersion: 1,
        state: "failed",
        code: "STORE_BUSY",
      } as RunResult;
    });
    const result = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { runSession },
    });
    expect(result).toEqual({ state: "busy" });
    expect(runSession).toHaveBeenCalledTimes(1);
  });

  it("counts another run's claim as an active session", async () => {
    const fixture = await makeFixture("ags-finished-run-active-");
    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 6 * HOUR),
    });
    const older = Date.now() - 4 * HOUR;
    await writeFinishedSession(fixture, { id: "session-one", mtimeMs: older });
    await writeFinishedSession(fixture, {
      id: "session-two",
      mtimeMs: older + 1,
    });
    await writeFinishedSession(fixture, {
      id: "session-three",
      mtimeMs: older + 2,
    });
    await writeFinishedSession(fixture, {
      id: "session-four",
      mtimeMs: older + 3,
    });

    // A wait that ended because the observed run stopped answering means the
    // session is being prepared, not that its file is unreadable.
    const codes = [
      "RUN_ACTIVE",
      "PREPARATION_WAIT_DEADLINE",
      "PREPARATION_WAIT_READ_LIMIT",
    ];
    const runSession = vi.fn(async (): Promise<RunResult> => {
      const code = codes.shift() ?? "INTERNAL_ERROR";
      return { resultVersion: 1, state: "failed", code } as RunResult;
    });
    const result = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { runSession },
    });
    expect(result).toEqual({
      state: "done",
      counts: {
        prepared: 0,
        alreadyPrepared: 0,
        skipped: { active: 3, worker: 0, tooLarge: 0, unreadable: 1 },
        left: 0,
      },
    });
  });

  it("stops before reading a first prompt once consent is gone", async () => {
    const fixture = await makeFixture("ags-finished-probe-consent-");
    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 6 * HOUR),
    });
    const older = Date.now() - 4 * HOUR;
    await writeFinishedSession(fixture, { id: "session-one", mtimeMs: older });
    const second = await writeFinishedSession(fixture, {
      id: "session-two",
      mtimeMs: older + 1,
    });

    const opened: string[] = [];
    const realOpen = fsp.open.bind(fsp);
    vi.spyOn(fsp, "open").mockImplementation((async (
      target: Parameters<typeof fsp.open>[0],
      flags?: Parameters<typeof fsp.open>[1],
      mode?: Parameters<typeof fsp.open>[2],
    ) => {
      opened.push(String(target));
      return await realOpen(target, flags as never, mode as never);
    }) as typeof fsp.open);

    const runSession = vi.fn(async (): Promise<RunResult> => {
      await removeConsent(fixture.consentPath);
      return { resultVersion: 1, state: "prepared" } as RunResult;
    });
    const result = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { runSession },
    });
    expect(opened).not.toContain(second);
    expect(result).toEqual({
      state: "done",
      counts: {
        prepared: 1,
        alreadyPrepared: 0,
        skipped: { active: 0, worker: 0, tooLarge: 0, unreadable: 0 },
        left: 1,
      },
    });
  });

  it("answers disabled when consent goes before the first new report", async () => {
    const fixture = await makeFixture("ags-finished-early-withdrawal-");
    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 6 * HOUR),
    });
    const older = Date.now() - 4 * HOUR;
    await writeFinishedSession(fixture, { id: "session-one", mtimeMs: older });
    await writeFinishedSession(fixture, {
      id: "session-two",
      mtimeMs: older + 1,
    });
    // One report is up to date, so the run has something to count, but
    // consent is gone before it could prepare the other one.
    const listPrepared = async (): Promise<ReadonlyMap<string, string>> => {
      await removeConsent(fixture.consentPath);
      return new Map([[storeKey("session-one"), iso(Date.now())]]);
    };
    const runSession = vi.fn(realRunner(fixture));

    const result = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { listPrepared, runSession },
    });
    expect(result).toEqual({ state: "disabled" });
    expect(runSession).not.toHaveBeenCalled();
  });

  it("leaves a session whose file changed since the listing alone", async () => {
    const fixture = await makeFixture("ags-finished-changed-");
    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 6 * HOUR),
    });
    const older = Date.now() - 4 * HOUR;
    const filePath = await writeFinishedSession(fixture, {
      id: "session-one",
      mtimeMs: older,
    });

    const runSession = vi.fn(realRunner(fixture));
    const listPrepared = async (): Promise<ReadonlyMap<string, string>> => {
      await fsp.appendFile(
        filePath,
        `${assistantRow({ id: "turn-2", at: iso(Date.now()) })}\n`,
      );
      return new Map();
    };
    const result = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { listPrepared, runSession },
    });
    expect(result).toEqual({
      state: "done",
      counts: {
        prepared: 0,
        alreadyPrepared: 0,
        skipped: { active: 1, worker: 0, tooLarge: 0, unreadable: 0 },
        left: 0,
      },
    });
    expect(runSession).not.toHaveBeenCalled();
  });

  it("finds a first prompt that ends far into the file", async () => {
    const fixture = await makeFixture("ags-finished-late-prompt-");
    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 6 * HOUR),
    });
    const older = Date.now() - 4 * HOUR;
    const filler = "x".repeat(300 * 1024);
    const filePath = path.join(
      fixture.sessions,
      sessionFileName("session-late"),
    );
    await writeSession(filePath, [
      sessionHeader({
        id: "session-late",
        cwd: fixture.workspace,
        at: iso(older),
      }),
      JSON.stringify({
        type: "message",
        id: "turn-1",
        timestamp: iso(older),
        message: { role: "assistant", content: filler },
      }),
      userRow({
        id: "prompt-1",
        at: iso(older),
        content: agentPrompt("Assignment: implement slice six."),
      }),
      assistantRow({ id: "turn-2", at: iso(older) }),
    ]);
    await setMtime(filePath, older);

    const runSession = vi.fn(realRunner(fixture));
    const result = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { runSession },
    });
    expect(result).toEqual({
      state: "done",
      counts: {
        prepared: 0,
        alreadyPrepared: 0,
        skipped: { active: 0, worker: 1, tooLarge: 0, unreadable: 0 },
        left: 0,
      },
    });
    expect(runSession).not.toHaveBeenCalled();
  });

  it("finds a first prompt in a line just below the engine's 1 MiB limit", async () => {
    const fixture = await makeFixture("ags-finished-big-prompt-");
    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 6 * HOUR),
    });
    const older = Date.now() - 4 * HOUR;
    const at = iso(older);
    const header = sessionHeader({
      id: "session-big",
      cwd: fixture.workspace,
      at,
    });
    // The line stays below the 1 MiB a single engine line may have, so the
    // prompt is readable; the header pushes it past the 1 MiB a look used to
    // read. The tag carries the padded body's length, as Paseo writes it.
    let padding = 1024 * 1024;
    let promptLine = "";
    do {
      padding -= 16;
      promptLine = userRow({
        id: "prompt-1",
        at,
        content: agentPrompt("x".repeat(padding)),
      });
    } while (Buffer.byteLength(promptLine) >= 1024 * 1024 - 16);
    expect(
      Buffer.byteLength(promptLine) + Buffer.byteLength(header) + 1,
    ).toBeGreaterThan(1024 * 1024);

    const filePath = path.join(
      fixture.sessions,
      sessionFileName("session-big"),
    );
    await writeSession(filePath, [
      header,
      promptLine,
      assistantRow({ id: "turn-1", at }),
    ]);
    await setMtime(filePath, older);

    const runSession = vi.fn(realRunner(fixture));
    const result = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { runSession },
    });
    expect(result).toEqual({
      state: "done",
      counts: {
        prepared: 0,
        alreadyPrepared: 0,
        skipped: { active: 0, worker: 1, tooLarge: 0, unreadable: 0 },
        left: 0,
      },
    });
    expect(runSession).not.toHaveBeenCalled();
  });

  it("never lists a file older than --since, so it is not counted at all", async () => {
    const fixture = await makeFixture("ags-finished-old-file-");
    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 60 * 24 * HOUR),
    });
    await writeFinishedSession(fixture, {
      id: "session-old",
      mtimeMs: Date.now() - 40 * 24 * HOUR,
    });
    const listPrepared = async (): Promise<ReadonlyMap<string, string>> =>
      new Map();
    const runSession = vi.fn(realRunner(fixture));
    const result = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { listPrepared, runSession },
    });
    expect(result).toEqual({
      state: "done",
      counts: {
        prepared: 0,
        alreadyPrepared: 0,
        skipped: { active: 0, worker: 0, tooLarge: 0, unreadable: 0 },
        left: 0,
      },
    });
    expect(runSession).not.toHaveBeenCalled();
  });

  it("writes no further report after consent is withdrawn during a run", async () => {
    const fixture = await makeFixture("ags-finished-withdrawn-");
    const consent = await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 6 * HOUR),
    });
    const older = Date.now() - 4 * HOUR;
    await writeFinishedSession(fixture, { id: "session-one", mtimeMs: older });
    await writeFinishedSession(fixture, {
      id: "session-two",
      mtimeMs: older + 1,
    });

    const real = realRunner(fixture);
    let calls = 0;
    const runSession = async (
      sessionPath: string,
      signal: AbortSignal,
    ): Promise<RunResult> => {
      calls += 1;
      const result = await real(sessionPath, signal);
      if (calls === 1) await removeConsent(fixture.consentPath);
      return result;
    };
    const result = await sweep({
      fixture,
      consent,
      sinceMs: Date.now() - 7 * 24 * HOUR,
      deps: { runSession },
    });
    expect(result).toEqual({
      state: "done",
      counts: {
        prepared: 1,
        alreadyPrepared: 0,
        skipped: { active: 0, worker: 0, tooLarge: 0, unreadable: 0 },
        left: 1,
      },
    });
    const stored = await fsp.readdir(path.join(fixture.storeRoot, "sessions"));
    expect(stored).toHaveLength(1);
  });
});

describe("prepare --finished through the CLI", () => {
  function cliIo(fixture: Fixture): CliIo {
    return {
      isTTY: false,
      ask: async () => "",
      write: () => {},
      env: { XDG_CONFIG_HOME: fixture.configHome },
      platform: "linux",
      home: fixture.root,
    };
  }

  function counts(overrides: Record<string, unknown> = {}) {
    return {
      schemaVersion: 1,
      state: "finished",
      prepared: 0,
      alreadyPrepared: 0,
      skipped: { active: 0, worker: 0, tooLarge: 0, unreadable: 0 },
      left: 0,
      ...overrides,
    };
  }

  it("prints one line of counts only and prepares nothing the second time", async () => {
    const fixture = await makeFixture("ags-finished-cli-");
    await enableConsent(fixture, { grantedAt: iso(Date.now() - 6 * HOUR) });
    await writeFinishedSession(fixture, {
      id: "session-one",
      mtimeMs: Date.now() - 4 * HOUR,
    });

    const first = await runRetrospectiveCli(
      ["prepare", "--finished"],
      cliIo(fixture),
    );
    expect(first.code).toBe(0);
    expect(first.stderr).toBe("");
    expect(first.stdout.trimEnd().split("\n")).toHaveLength(1);
    expect(JSON.parse(first.stdout)).toEqual(counts({ prepared: 1 }));

    const second = await runRetrospectiveCli(
      ["prepare", "--finished"],
      cliIo(fixture),
    );
    expect(second.code).toBe(0);
    expect(JSON.parse(second.stdout)).toEqual(counts({ alreadyPrepared: 1 }));
  });

  it("says how to enable retrospectives and reads nothing when they are disabled", async () => {
    const fixture = await makeFixture("ags-finished-disabled-");
    const sessionFile = await writeFinishedSession(fixture, {
      id: "session-one",
      mtimeMs: Date.now() - 4 * HOUR,
    });
    const access = vi.spyOn(fsp, "readdir");

    const result = await runRetrospectiveCli(
      ["prepare", "--finished"],
      cliIo(fixture),
    );
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr.trimEnd().split("\n")).toHaveLength(1);
    expect(result.stderr).toContain("ags retrospective enable");
    expect(result.stderr).not.toContain(fixture.sessions);
    expect(result.stderr).not.toContain(sessionFile);
    expect(access).not.toHaveBeenCalled();
  });

  it("asks for the current consent text in one line and exits 1 under an older one", async () => {
    const fixture = await makeFixture("ags-finished-cli-consent-");
    const current = consentRecord(fixture, {
      grantedAt: iso(Date.now() - 6 * HOUR),
    });
    await fsp.mkdir(path.dirname(fixture.consentPath), {
      recursive: true,
      mode: 0o700,
    });
    await fsp.writeFile(
      fixture.consentPath,
      JSON.stringify({ ...current, consentTextVersion: "6" }),
      { mode: 0o600 },
    );
    const sessionFile = await writeFinishedSession(fixture, {
      id: "session-one",
      mtimeMs: Date.now() - 4 * HOUR,
    });
    const access = vi.spyOn(fsp, "readdir");

    const result = await runRetrospectiveCli(
      ["prepare", "--finished"],
      cliIo(fixture),
    );
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr.trimEnd().split("\n")).toHaveLength(1);
    expect(result.stderr.trimEnd()).toBe(CONSENT_TEXT_NOTICE);
    expect(result.stderr).not.toContain(fixture.sessions);
    expect(result.stderr).not.toContain(sessionFile);
    expect(access).not.toHaveBeenCalled();
  });

  it("says in one line that another process is writing and exits 1", async () => {
    const fixture = await makeFixture("ags-finished-busy-cli-");
    await enableConsent(fixture, { grantedAt: iso(Date.now() - 6 * HOUR) });
    await writeFinishedSession(fixture, {
      id: "session-one",
      mtimeMs: Date.now() - 4 * HOUR,
    });
    const locks = path.join(fixture.storeRoot, "locks");
    await fsp.mkdir(locks, { recursive: true, mode: 0o700 });
    await fsp.writeFile(
      path.join(locks, "root-mutation.lock"),
      JSON.stringify({
        schemaVersion: 1,
        token: "live-owner",
        pid: process.pid,
        at: new Date().toISOString(),
      }),
      { mode: 0o600 },
    );

    const result = await runRetrospectiveCli(
      ["prepare", "--finished"],
      cliIo(fixture),
    );
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr.trimEnd().split("\n")).toHaveLength(1);
    expect(result.stderr).toContain(
      "Another process is writing to the report store",
    );
  }, 30_000);

  it("says in one line that the disk is unsuitable and exits 1", async () => {
    const fixture = await makeFixture("ags-finished-no-links-");
    await enableConsent(fixture, { grantedAt: iso(Date.now() - 6 * HOUR) });
    for (const id of ["session-one", "session-two"])
      await writeFinishedSession(fixture, {
        id,
        mtimeMs: Date.now() - 4 * HOUR,
      });
    const link = vi.spyOn(fsp, "link").mockImplementation(async () => {
      throw Object.assign(new Error("not supported"), { code: "ENOTSUP" });
    });

    const result = await runRetrospectiveCli(
      ["prepare", "--finished"],
      cliIo(fixture),
    );
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr.trimEnd()).toBe(UNSUITABLE_DISK_NOTICE);
    // The first session showed it; the second one would only repeat it.
    expect(link).toHaveBeenCalledTimes(1);
  });

  it("refuses a --since date before sessions record who wrote a message", async () => {
    const fixture = await makeFixture("ags-finished-since-");
    await enableConsent(fixture, { grantedAt: iso(Date.now() - 6 * HOUR) });

    const result = await runRetrospectiveCli(
      ["prepare", "--finished", "--since", "2026-11-29"],
      cliIo(fixture),
    );
    expect(result.code).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("2026-11-30");
    expect(result.stderr).toContain("who wrote a message");
    expect(result.stderr).toContain("Usage:");
  });

  it("reaches back to --since and counts a session above the size limit", async () => {
    const fixture = await makeFixture("ags-finished-reach-");
    await enableConsent(fixture, {
      grantedAt: iso(Date.now() - 30 * 24 * HOUR),
    });
    const old = Date.now() - 20 * 24 * HOUR;
    const large = path.join(fixture.sessions, sessionFileName("session-large"));
    await writeFinishedSession(fixture, { id: "session-large", mtimeMs: old });
    await fsp.truncate(large, DEFAULT_LIMITS.sourceBytes + 1);
    await setMtime(large, old);

    const result = await runRetrospectiveCli(
      ["prepare", "--finished", "--since", "2026-11-30"],
      cliIo(fixture),
    );
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual(
      counts({
        skipped: { active: 0, worker: 0, tooLarge: 1, unreadable: 0 },
      }),
    );
  });

  it("refuses --finished together with --session or --manifest", async () => {
    const fixture = await makeFixture("ags-finished-mixed-");
    const together = await runRetrospectiveCli(
      ["prepare", "--finished", "--session", "/tmp/session.jsonl"],
      cliIo(fixture),
    );
    expect(together.code).toBe(2);
    const manifest = await runRetrospectiveCli(
      ["prepare", "--finished", "--manifest", "/tmp/manifest.json"],
      cliIo(fixture),
    );
    expect(manifest.code).toBe(2);
  });
});
