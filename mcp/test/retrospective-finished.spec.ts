import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CONSENT_TEXT_VERSION,
  consentFilePath,
  readConsent,
  removeConsent,
  writeConsent,
  type ConsentRecord,
} from "../src/retrospective/consent";
import { DEFAULT_LIMITS } from "../src/retrospective/contracts";
import {
  CONSENT_TEXT_NOTICE,
  UNSUITABLE_DISK_NOTICE,
  consentLinkNotice,
  prepareFinishedSessions,
  type FinishedDeps,
  type FinishedOutcome,
} from "../src/retrospective/finished";
import { runRetrospective, type RunResult } from "../src/retrospective/run";
import {
  latestPublishedBySession,
  listPublishedLedgers,
  sessionToken,
} from "../src/retrospective/store";
import { runRetrospectiveCli, type CliIo } from "../src/retrospective-cli";
import { SessionTracker } from "../src/services/SessionTracker";
import {
  createTextProject,
  type TextProject,
} from "./fixtures/retrospective/text-project";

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
    grantId: "a".repeat(32),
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

/** The same record as a person accepted it under an earlier text. */
function earlierConsent(
  record: ConsentRecord,
  version: "6" | "7",
): ConsentRecord {
  const earlier = { ...record, consentTextVersion: version };
  delete earlier.grantId;
  return earlier;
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
    const older: ConsentRecord = earlierConsent(current, "6");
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

    // Only a claim on this session means another run is preparing it. The two
    // codes of the removed wait are no longer produced, so they stay unknown
    // and count as unreadable like any other failure.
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
        skipped: { active: 1, worker: 0, tooLarge: 0, unreadable: 3 },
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
    let promptLine: string;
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
      JSON.stringify(earlierConsent(current, "6")),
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
  });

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
    // The settings lock is made the same way, so it is the first one that
    // meets the disk. The notice names the folder a person has to move.
    expect(result.stderr.trimEnd()).toBe(
      consentLinkNotice(path.dirname(fixture.consentPath)),
    );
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

describe("the nightly command leaves a record with text alone", () => {
  /** Every stored file with its bytes, so "nothing was written" is comparable. */
  async function snapshotStore(root: string): Promise<Array<[string, string]>> {
    const out: Array<[string, string]> = [];
    const walk = async (dir: string): Promise<void> => {
      for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) await walk(full);
        else
          out.push([
            path.relative(root, full),
            await fsp.readFile(full, "hex"),
          ]);
      }
    };
    await walk(root);
    return out.sort(([left], [right]) => left.localeCompare(right));
  }

  /** The session file must be quiet long enough for the sweep to accept it. */
  async function ageSession(file: string, hours = 4): Promise<void> {
    const old = new Date(Date.now() - hours * 3_600_000);
    await fsp.utimes(file, old, old);
  }

  async function currentConsent(project: TextProject): Promise<ConsentRecord> {
    const consent = await readConsent(project.consentPath);
    if (consent.state !== "enabled")
      throw new Error("Expected enabled consent.");
    return consent.record;
  }

  async function sweep(
    project: TextProject,
    deps: {
      runSession?: (
        sessionPath: string,
        signal: AbortSignal,
      ) => Promise<RunResult>;
      listPrepared?: () => Promise<ReadonlyMap<string, string>>;
      maxReports?: number;
    } = {},
  ) {
    return await prepareFinishedSessions({
      consent: await currentConsent(project),
      consentPath: project.consentPath,
      workspace: project.clone,
      sinceMs: Date.now() - 7 * 24 * 3_600_000,
      signal: new AbortController().signal,
      // Unless a test says otherwise, the listing shortcut would settle these
      // sessions from the store's times alone; the engine's own check is what
      // the text tests need to see.
      deps: {
        listPrepared: deps.listPrepared ?? (async () => new Map()),
        ...(deps.runSession === undefined
          ? {}
          : { runSession: deps.runSession }),
        ...(deps.maxReports === undefined
          ? {}
          : { maxReports: deps.maxReports }),
      },
    });
  }

  /** Builds the cross-session page for the last two days and returns its HTML. */
  async function buildIndex(project: TextProject): Promise<string> {
    const day = (offset: number): string =>
      new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    const outcome = await project.cli([
      "index",
      "--since",
      day(-2),
      "--until",
      day(1),
    ]);
    if (outcome.code !== 0) throw new Error(outcome.stderr);
    const written = JSON.parse(outcome.stdout) as { path: string };
    return await fsp.readFile(written.path, "utf8");
  }

  /** One session prepared through the engine a person starts, text and all. */
  async function prepared(
    project: TextProject,
    question: string,
  ): Promise<{ id: string; file: string }> {
    const session = await project.writeSession({
      forms: [{ question, options: ["one", "two"], chosen: 0 }],
    });
    const result = await project.prepare(session);
    expect(result.state).toBe("prepared");
    return session;
  }

  it("keeps the text of a session's own record and writes nothing", async () => {
    const project = await createTextProject();
    try {
      // The page shows a question only when it came back in two sessions.
      const marker = "FINISHED-KEEPS-OWN-TEXT-MARKER";
      const first = await prepared(project, marker);
      const second = await prepared(project, marker);
      expect(await buildIndex(project)).toContain(marker);
      await ageSession(first.file);
      await ageSession(second.file);
      const before = await snapshotStore(project.storeRoot);

      const result = await sweep(project);
      expect(result).toMatchObject({
        state: "done",
        counts: { prepared: 0, alreadyPrepared: 2, left: 0 },
      });
      expect(await snapshotStore(project.storeRoot)).toEqual(before);
      // The page holds the text as well; the records are the two files each of
      // the two sessions got.
      expect(
        (await project.filesHolding(marker)).filter(
          (file) =>
            file.endsWith("ledger.json") || file.endsWith("report.html"),
        ),
      ).toHaveLength(4);
      expect(await buildIndex(project)).toContain(marker);
    } finally {
      await project.dispose();
    }
  });

  /** Adds one answered question after the session's own start, then ages the file. */
  async function continued(file: string, question: string): Promise<void> {
    // Its rows must be newer than the session's own start, or AGS reads them as
    // copies from another session.
    const continuedAt = Date.now() + 3_600_000;
    await fsp.appendFile(
      file,
      [
        JSON.stringify({
          type: "message",
          id: "continued-call",
          timestamp: new Date(continuedAt).toISOString(),
          message: {
            role: "assistant",
            content: [
              {
                type: "toolCall",
                id: "continued-ask",
                name: "ask",
                arguments: {
                  html: `<form><fieldset><legend>${question}</legend><label><input type="radio" name="choice" value="option-0" checked> one</label><label><input type="radio" name="choice" value="option-1"> two</label></fieldset></form>`,
                },
              },
            ],
          },
        }),
        JSON.stringify({
          type: "message",
          id: "continued-result",
          timestamp: new Date(continuedAt + 1_000).toISOString(),
          message: {
            role: "toolResult",
            toolCallId: "continued-ask",
            toolName: "ask",
            isError: false,
            details: {},
            content: [
              {
                type: "text",
                text: `User answers:\n${JSON.stringify({ choice: "option-0" })}`,
              },
            ],
          },
        }),
        "",
      ].join("\n"),
    );
    await ageSession(file);
  }

  it("keeps the questions of the last report somebody made, and names the sessions with newer ones", async () => {
    const project = await createTextProject();
    try {
      const keptMarker = "FINISHED-KEPT-QUESTION-MARKER";
      const lateMarker = "FINISHED-LATE-QUESTION-MARKER";
      const first = await prepared(project, keptMarker);
      const second = await prepared(project, keptMarker);
      expect(await buildIndex(project)).toContain(keptMarker);
      // Both sessions went on after their own record: one more question each.
      for (const session of [first, second]) {
        await continued(session.file, lateMarker);
      }

      const swept = await sweep(project);
      expect(swept).toMatchObject({
        state: "done",
        counts: { prepared: 2, left: 0 },
      });
      // The new record keeps no text at all: nobody was asked.
      expect(await project.filesHolding(lateMarker)).toEqual([]);
      for (const session of [first, second]) {
        const stored = await project.prepare(session, {
          onlyNewEvidence: true,
        });
        expect(stored.state).toBe("already-prepared");
        const forms = await project.questionForms(stored);
        expect(forms.state).toBe("measured");
        expect(forms.items.map((item) => item.text)).toEqual([
          "nobody-asked",
          "nobody-asked",
        ]);
      }

      // The page keeps the questions of the last report a person made and says
      // that newer ones can be missing.
      const page = await buildIndex(project);
      expect(page).toContain(keptMarker);
      expect(page).not.toContain(lateMarker);
      expect(page).toContain(
        'For 2 sessions, newer questions can be missing: "prepare --finished" made their last report, and it keeps no question text. To add them, prepare these sessions with: ags retrospective prepare --session &lt;file&gt;',
      );

      // A person prepares both again: the new questions are there, the
      // sentence is gone.
      for (const session of [first, second]) {
        const again = await project.prepare(session);
        expect(again.state).toBe("prepared");
      }
      const withText = await buildIndex(project);
      expect(withText).toContain(lateMarker);
      expect(withText).not.toContain("newer questions can be missing");

      // The next night changes nothing.
      for (const session of [first, second]) await ageSession(session.file);
      const before = await snapshotStore(project.storeRoot);
      const after = await sweep(project);
      expect(after).toMatchObject({
        state: "done",
        counts: { prepared: 0, alreadyPrepared: 2, left: 0 },
      });
      expect(await snapshotStore(project.storeRoot)).toEqual(before);
    } finally {
      await project.dispose();
    }
  });

  it("marks every file of a nightly report as nobody asked, a helper's too", async () => {
    const project = await createTextProject();
    try {
      const main = await project.writeSession({
        forms: [{ question: "FINISHED-MAIN-MARKER", options: ["one"] }],
      });
      await project.writeSession({
        parentId: main.id,
        forms: [{ question: "FINISHED-HELPER-MARKER", options: ["one"] }],
      });
      await ageSession(main.file);

      const swept = await sweep(project);
      expect(swept).toMatchObject({ state: "done", counts: { prepared: 1 } });
      const stored = await project.prepare(main, { onlyNewEvidence: true });
      expect(stored.state).toBe("already-prepared");
      const forms = await project.questionForms(stored);
      expect(forms.items.map((item) => item.node)).toEqual([0, 1]);
      expect(forms.items.map((item) => item.text)).toEqual([
        "nobody-asked",
        "nobody-asked",
      ]);
    } finally {
      await project.dispose();
    }
  });

  it("saves nothing when its own record was made under another text rule", async () => {
    const project = await createTextProject();
    try {
      const marker = "FINISHED-TEXT-OFF-QUESTION-MARKER";
      const session = await project.writeSession({
        forms: [{ question: marker, options: ["one", "two"], chosen: 0 }],
      });
      const own = await project.prepare(session);
      expect(own.state).toBe("prepared");
      const off = await project.cli(["text-off", "--all"]);
      expect(off.code).toBe(0);
      await ageSession(session.file);
      const before = await snapshotStore(project.storeRoot);

      const result = await sweep(project);
      expect(result).toMatchObject({
        state: "done",
        counts: { prepared: 0, alreadyPrepared: 1, left: 0 },
      });
      expect(await snapshotStore(project.storeRoot)).toEqual(before);
      expect(await project.filesHolding(marker)).toHaveLength(2);
    } finally {
      await project.dispose();
    }
  });

  it("counts a version-7 record again once the person accepts version 8", async () => {
    const project = await createTextProject();
    try {
      const session = await project.writeSession({
        forms: [
          { question: "FINISHED-OLD-TEXT-MARKER", options: ["one"], chosen: 0 },
        ],
      });
      await ageSession(session.file);
      const current = await readConsent(project.consentPath);
      if (current.state !== "enabled")
        throw new Error("Expected enabled consent.");

      const seven = { ...current.record, consentTextVersion: "7" as const };
      delete seven.grantId;
      delete seven.textChoices;
      await fsp.writeFile(project.consentPath, JSON.stringify(seven), {
        mode: 0o600,
      });
      expect(await sweep(project)).toMatchObject({
        state: "done",
        counts: { prepared: 1 },
      });
      const underSeven = await project.prepare(session, {
        onlyNewEvidence: true,
      });
      expect(underSeven.state).toBe("already-prepared");
      expect(await project.questionForms(underSeven)).toMatchObject({
        state: "not-measured",
        reason: "needs-consent",
      });

      // The person accepts version 8: the next night makes exactly one new
      // report, and it counts the question forms.
      await writeConsent(current.record, project.consentPath);
      await ageSession(session.file);
      expect(await sweep(project)).toMatchObject({
        state: "done",
        counts: { prepared: 1 },
      });
      const counted = await project.prepare(session, {
        onlyNewEvidence: true,
      });
      expect(counted.state).toBe("already-prepared");
      const forms = await project.questionForms(counted);
      expect(forms.state).toBe("measured");
      expect(forms.counts.total).toBe(1);

      // The night after that changes nothing.
      await ageSession(session.file);
      const before = await snapshotStore(project.storeRoot);
      expect(await sweep(project)).toMatchObject({
        state: "done",
        counts: { prepared: 0, alreadyPrepared: 1, left: 0 },
      });
      expect(await snapshotStore(project.storeRoot)).toEqual(before);
    } finally {
      await project.dispose();
    }
  });

  it("asks for the text under version 6", async () => {
    const project = await createTextProject();
    try {
      const session = await project.writeSession({
        forms: [
          { question: "FINISHED-OLD-TEXT-MARKER", options: ["one"], chosen: 0 },
        ],
      });
      await ageSession(session.file);
      const current = await readConsent(project.consentPath);
      if (current.state !== "enabled")
        throw new Error("Expected enabled consent.");
      const six = { ...current.record, consentTextVersion: "6" as const };
      delete six.grantId;
      delete six.textChoices;
      await fsp.writeFile(project.consentPath, JSON.stringify(six), {
        mode: 0o600,
      });
      expect(await sweep(project)).toEqual({ state: "needs-consent" });
    } finally {
      await project.dispose();
    }
  });

  it("prepares both sessions in one run when the choice changes between them", async () => {
    const project = await createTextProject();
    try {
      const first = await project.writeSession({
        forms: [
          {
            question: "FINISHED-CHOICE-FIRST-MARKER",
            options: ["one"],
            chosen: 0,
          },
        ],
      });
      const second = await project.writeSession({
        forms: [
          {
            question: "FINISHED-CHOICE-SECOND-MARKER",
            options: ["one"],
            chosen: 0,
          },
        ],
      });
      await ageSession(first.file, 5);
      await ageSession(second.file, 4);
      const record = await currentConsent(project);
      let runs = 0;

      const result = await sweep(project, {
        runSession: async (sessionPath) => {
          const outcome = await project.prepare(
            { id: path.basename(sessionPath, ".jsonl"), file: sessionPath },
            { onlyNewEvidence: true },
          );
          runs += 1;
          if (runs === 1) {
            // The person turns question text off after the first session is
            // saved and before the second starts. The nightly command asks
            // nobody, so the second session still gets its report.
            await writeConsent(
              { ...record, textChoices: [] },
              project.consentPath,
            );
          }
          return outcome;
        },
        listPrepared: async () => new Map(),
      });
      expect(result).toMatchObject({
        state: "done",
        counts: { prepared: 2, left: 0 },
      });
      const stored = await latestPublishedBySession(project.storeRoot);
      expect(
        stored.has(sessionToken({ hostId: "local", sessionId: first.id })),
      ).toBe(true);
      expect(
        stored.has(sessionToken({ hostId: "local", sessionId: second.id })),
      ).toBe(true);
      // The second session ran after the change and still keeps no text: the
      // nightly command asks nobody, whatever the choice says.
      const secondReport = await project.prepare(second, {
        onlyNewEvidence: true,
      });
      expect(secondReport.state).toBe("already-prepared");
      expect(
        (await project.questionForms(secondReport)).items.map(
          (item) => item.text,
        ),
      ).toEqual(["nobody-asked"]);
    } finally {
      await project.dispose();
    }
  });

  it("puts one session off when a choice changes while it is prepared, and still saves the next", async () => {
    const project = await createTextProject();
    try {
      const first = await project.writeSession({
        forms: [
          {
            question: "FINISHED-MIDWAY-FIRST-MARKER",
            options: ["one"],
            chosen: 0,
          },
        ],
      });
      const second = await project.writeSession({
        forms: [
          {
            question: "FINISHED-MIDWAY-SECOND-MARKER",
            options: ["one"],
            chosen: 0,
          },
        ],
      });
      await ageSession(first.file, 5);
      await ageSession(second.file, 4);
      const record = await currentConsent(project);
      let changed = false;

      const result = await sweep(project, {
        runSession: async (sessionPath) => {
          const changing = sessionPath === first.file && !changed;
          if (changing) changed = true;
          return await project.prepare(
            { id: path.basename(sessionPath, ".jsonl"), file: sessionPath },
            {
              onlyNewEvidence: true,
              ...(changing
                ? {
                    beforePublish: async () => {
                      // A person turns the text off while this session is
                      // being prepared.
                      await writeConsent(
                        { ...record, textChoices: [] },
                        project.consentPath,
                      );
                    },
                  }
                : {}),
            },
          );
        },
        listPrepared: async () => new Map(),
      });
      expect(result).toMatchObject({
        state: "done",
        counts: { prepared: 1, left: 1 },
      });
      const afterChange = await latestPublishedBySession(project.storeRoot);
      expect(
        afterChange.has(
          sessionToken({ hostId: "local", sessionId: second.id }),
        ),
      ).toBe(true);
      expect(
        afterChange.has(sessionToken({ hostId: "local", sessionId: first.id })),
      ).toBe(false);

      // The next run has a choice that holds still, and prepares the one left.
      const next = await sweep(project, {
        runSession: async (sessionPath) =>
          await project.prepare(
            { id: path.basename(sessionPath, ".jsonl"), file: sessionPath },
            { onlyNewEvidence: true },
          ),
        listPrepared: async () => new Map(),
      });
      expect(next).toMatchObject({
        state: "done",
        counts: { prepared: 1, left: 0 },
      });
      const afterNext = await latestPublishedBySession(project.storeRoot);
      expect(
        afterNext.has(sessionToken({ hostId: "local", sessionId: first.id })),
      ).toBe(true);
    } finally {
      await project.dispose();
    }
  });

  it("keeps the newest record of a session whose evidence changed and changed back", async () => {
    const project = await createTextProject();
    try {
      const main = await project.writeSession({
        forms: [{ question: "NIGHT-MAIN-MARKER", options: ["one"], chosen: 0 }],
      });
      const helper = await project.writeSession({
        parentId: main.id,
        forms: [
          { question: "NIGHT-HELPER-MARKER", options: ["one"], chosen: 0 },
        ],
      });
      await ageSession(main.file);
      await ageSession(helper.file);
      // The evidence counts what the folders hold, times included: the helper
      // has to come back exactly as it was for two nights to look alike.
      const helperTimes = await fsp.stat(helper.file);
      const away = path.join(project.home, "helper-away.jsonl");

      /** A fresh acceptance puts the session in the recheck list: the engine decides. */
      const regrant = async (): Promise<void> => {
        const record = await currentConsent(project);
        await writeConsent(
          { ...record, grantedAt: new Date().toISOString() },
          project.consentPath,
        );
      };
      /** The form count of the newest stored record. */
      const newestForms = async (): Promise<number> => {
        const ledgers = await listPublishedLedgers(project.storeRoot);
        const newest = ledgers.at(-1);
        if (newest === undefined) throw new Error("No stored record.");
        const file = (await newest.resolve()).absolutePath;
        const ledger = JSON.parse(await fsp.readFile(file, "utf8")) as {
          questionForms: { counts: { total: number } };
        };
        return ledger.questionForms.counts.total;
      };
      const night = async () => await sweep(project);

      await regrant();
      expect(await night()).toMatchObject({
        state: "done",
        counts: { prepared: 1, skipped: { worker: 1 } },
      });
      expect(await newestForms()).toBe(2);

      // The helper's file leaves the listed roots: the same session now shows
      // one form, so its evidence differs and a new record is made.
      await fsp.rename(helper.file, away);
      await regrant();
      expect(await night()).toMatchObject({
        state: "done",
        counts: { prepared: 1 },
      });
      expect(await newestForms()).toBe(1);

      // The file is back: the evidence is the one of two nights ago. The newest
      // record is the one with one form, so it does not speak for this run; the
      // engine goes on and hands back the older two-form record, which the store
      // moves to the end.
      await fsp.rename(away, helper.file);
      await fsp.utimes(helper.file, helperTimes.atime, helperTimes.mtime);
      await regrant();
      expect(await night()).toMatchObject({
        state: "done",
        counts: { prepared: 0, alreadyPrepared: 1 },
      });
      expect(await newestForms()).toBe(2);

      // Nothing changed since: the newest record is now the answer, so nothing
      // is written at all.
      await regrant();
      const before = await snapshotStore(project.storeRoot);
      expect(await night()).toMatchObject({
        state: "done",
        counts: { prepared: 0, alreadyPrepared: 1, left: 0 },
      });
      expect(await snapshotStore(project.storeRoot)).toEqual(before);
      expect(await newestForms()).toBe(2);
    } finally {
      await project.dispose();
    }
  });

  it("counts the session put off and the session the limit did not reach", async () => {
    const project = await createTextProject();
    try {
      const mark = (question: string) =>
        project.writeSession({
          forms: [{ question, options: ["one"], chosen: 0 }],
        });
      const first = await mark("FINISHED-LIMIT-FIRST-MARKER");
      const second = await mark("FINISHED-LIMIT-SECOND-MARKER");
      const third = await mark("FINISHED-LIMIT-THIRD-MARKER");
      await ageSession(first.file, 6);
      await ageSession(second.file, 5);
      await ageSession(third.file, 4);
      const record = await currentConsent(project);
      const handed: string[] = [];

      const outcomeOf = async (sessionPath: string) => {
        handed.push(path.basename(sessionPath, ".jsonl"));
        return await project.prepare(
          { id: path.basename(sessionPath, ".jsonl"), file: sessionPath },
          {
            onlyNewEvidence: true,
            ...(sessionPath === first.file
              ? {
                  beforePublish: async () => {
                    // A person turns the text off while the first session is
                    // being prepared, so that one is put off and nothing is
                    // saved for it.
                    await writeConsent(
                      { ...record, textChoices: [] },
                      project.consentPath,
                    );
                  },
                }
              : {}),
          },
        );
      };

      const result = await sweep(project, {
        // One report only: the third session is never reached.
        maxReports: 1,
        runSession: outcomeOf,
        listPrepared: async () => new Map(),
      });
      expect(result).toMatchObject({
        state: "done",
        counts: { prepared: 1, left: 2 },
      });
      expect(handed).toEqual([first.id, second.id]);
      const stored = await latestPublishedBySession(project.storeRoot);
      const has = (id: string): boolean =>
        stored.has(sessionToken({ hostId: "local", sessionId: id }));
      expect(has(second.id)).toBe(true);
      expect(has(first.id)).toBe(false);
      expect(has(third.id)).toBe(false);
    } finally {
      await project.dispose();
    }
  });

  it("stops in one run when reports are turned off after the first session", async () => {
    const project = await createTextProject();
    try {
      const first = await project.writeSession({
        forms: [
          {
            question: "FINISHED-DISABLE-FIRST-MARKER",
            options: ["one"],
            chosen: 0,
          },
        ],
      });
      const second = await project.writeSession({
        forms: [
          {
            question: "FINISHED-DISABLE-SECOND-MARKER",
            options: ["one"],
            chosen: 0,
          },
        ],
      });
      await ageSession(first.file, 5);
      await ageSession(second.file, 4);
      let runs = 0;

      const result = await sweep(project, {
        runSession: async (sessionPath) => {
          const outcome = await project.prepare(
            { id: path.basename(sessionPath, ".jsonl"), file: sessionPath },
            { onlyNewEvidence: true },
          );
          runs += 1;
          if (runs === 1) {
            // Reports are turned off after the first session was saved.
            const off = await project.cli(["disable"]);
            expect(off.code).toBe(0);
          }
          return outcome;
        },
        listPrepared: async () => new Map(),
      });
      expect(result).toMatchObject({
        state: "done",
        counts: { prepared: 1, left: 1 },
      });
      const stored = await latestPublishedBySession(project.storeRoot);
      expect(
        stored.has(sessionToken({ hostId: "local", sessionId: first.id })),
      ).toBe(true);
      expect(
        stored.has(sessionToken({ hostId: "local", sessionId: second.id })),
      ).toBe(false);
      expect(
        await project.filesHolding("FINISHED-DISABLE-SECOND-MARKER"),
      ).toEqual([]);
    } finally {
      await project.dispose();
    }
  });

  it("names the store when only the store's disk cannot hold a lock", async () => {
    const project = await createTextProject();
    try {
      const session = await project.writeSession({
        forms: [{ question: "FINISHED-STORE-DISK-MARKER", options: ["one"] }],
      });
      await ageSession(session.file);
      const realLink = fsp.link.bind(fsp);
      const link = vi
        .spyOn(fsp, "link")
        .mockImplementation(async (existing, target) => {
          const inStore = [String(existing), String(target)].some((name) =>
            name.startsWith(project.storeRoot),
          );
          if (inStore)
            throw Object.assign(new Error("not supported"), {
              code: "ENOTSUP",
            });
          await realLink(existing, target);
        });

      const result = await project.cli(["prepare", "--finished"]);
      expect(result.code).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr.trimEnd()).toBe(UNSUITABLE_DISK_NOTICE);
      expect(link).toHaveBeenCalled();
    } finally {
      await project.dispose();
    }
  });

  it("answers busy while another process holds the settings lock", async () => {
    const project = await createTextProject();
    try {
      const session = await project.writeSession({
        forms: [
          {
            question: "FINISHED-BUSY-LOCK-MARKER",
            options: ["one"],
            chosen: 0,
          },
        ],
      });
      await ageSession(session.file);
      await fsp.writeFile(
        `${project.consentPath}.lock`,
        JSON.stringify({
          schemaVersion: 1,
          token: "e".repeat(32),
          pid: process.pid,
          at: new Date().toISOString(),
        }),
        { mode: 0o600 },
      );
      expect(await sweep(project)).toEqual({ state: "busy" });
    } finally {
      await project.dispose();
    }
  });
});
