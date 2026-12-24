import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  withConsentLock,
  readConsent,
  writeConsent,
} from "../src/retrospective/consent";
import { readPrivateFileOptional } from "../src/retrospective/platform-private";
import { prepareIndexPage } from "../src/retrospective/index-report";
import {
  createTextProject,
  type TextProject,
} from "./fixtures/retrospective/text-project";

const projects: TextProject[] = [];

async function makeProject(): Promise<TextProject> {
  const project = await createTextProject();
  projects.push(project);
  return project;
}

afterEach(async () => {
  vi.restoreAllMocks();
  for (const project of projects.splice(0)) await project.dispose();
});

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function giveEventLoopTurns(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** The number of a process that has already ended. */
function deadPid(): number {
  const child = spawnSync(process.execPath, ["-e", ""], { encoding: "utf8" });
  if (child.pid === undefined) throw new Error("No process to name.");
  return child.pid;
}

/**
 * The run IDs of the store's index, in the order the store keeps them. The
 * pointer file and the generation it names are read as they are on disk.
 */
async function indexRunOrder(storeRoot: string): Promise<string[]> {
  const indexDir = path.join(storeRoot, "index");
  const name = (
    await fs.readFile(path.join(indexDir, "current"), "utf8")
  ).trim();
  const generation = JSON.parse(
    await fs.readFile(path.join(indexDir, "generations", name), "utf8"),
  ) as { entries: Array<{ kind: string; runId: string }> };
  return generation.entries
    .filter((entry) => entry.kind === "summary")
    .map((entry) => entry.runId);
}

function settingsLockBytes(pid: number): string {
  return JSON.stringify({
    schemaVersion: 1,
    token: "d".repeat(32),
    pid,
    at: new Date().toISOString(),
  });
}

/** Anything a lock attempt may leave next to the settings file. */
async function lockLeftovers(settingsDir: string): Promise<string[]> {
  return (await fs.readdir(settingsDir)).filter(
    (name) =>
      name.endsWith(".lock") ||
      name.endsWith(".draft") ||
      name.endsWith(".takeover"),
  );
}

// These start real Git and Node processes, so the global 5 s default is too
// tight on shared CI runners.
vi.setConfig({ testTimeout: 30_000 });

describe("retrospective consent lock and stored question text", () => {
  it.each(["text-off", "disable"] as const)(
    "%s waits for a running section and prevents text in a later record",
    async (command) => {
      const project = await makeProject();
      const marker = `LOCK-WAIT-${command}-QUESTION`;
      const session = await project.writeSession({
        forms: [{ question: marker, options: ["one", "two"], chosen: 0 }],
      });
      const entered = deferred();
      const release = deferred();
      let runPromise: ReturnType<TextProject["prepare"]> | undefined;
      try {
        const sectionRun = project.prepare(session, {
          insideSection: async () => {
            entered.resolve();
            await release.promise;
          },
        });
        runPromise = sectionRun;
        await entered.promise;
        const offPromise = project.cli(
          command === "text-off" ? ["text-off", "--all"] : ["disable"],
        );
        let offFinished = false;
        void offPromise.then(() => {
          offFinished = true;
        });
        await giveEventLoopTurns();
        await new Promise<void>((resolve) => setTimeout(resolve, 25));
        expect(offFinished).toBe(false);
        const consentWhileHeld = await readConsent(project.consentPath);
        expect(consentWhileHeld.state).toBe("enabled");
        if (consentWhileHeld.state !== "enabled")
          throw new Error("expected enabled consent");
        expect(consentWhileHeld.record.textChoices?.[0]?.text).toBe("on");

        release.resolve();
        const [firstRecord, commandResult] = await Promise.all([
          sectionRun,
          offPromise,
        ]);
        expect(firstRecord.state).toBe("prepared");
        expect(commandResult.code).toBe(0);
        if (firstRecord.state !== "prepared") return;
        const originalRecordBytes = await fs.readFile(
          firstRecord.viewPaths.ledger,
        );
        expect(
          JSON.stringify(await project.questionForms(firstRecord)),
        ).toContain(marker);

        const nextRecord = await project.prepare(session);
        if (command === "disable") {
          expect(nextRecord.state).toBe("disabled");
        } else {
          expect(nextRecord.state).toBe("prepared");
          if (nextRecord.state === "prepared") {
            expect(
              JSON.stringify(await project.questionForms(nextRecord)),
            ).not.toContain(marker);
          }
        }
        expect(await fs.readFile(firstRecord.viewPaths.ledger)).toEqual(
          originalRecordBytes,
        );
      } finally {
        release.resolve();
        if (runPromise) await runPromise.catch(() => undefined);
      }
    },
  );

  it("rejects a run when text-off finishes in beforePublish", async () => {
    const project = await makeProject();
    const marker = "TEXT-OFF-BEFORE-PUBLISH-MARKER";
    const session = await project.writeSession({
      forms: [{ question: marker, options: ["yes", "no"], chosen: 0 }],
    });
    const result = await project.prepare(session, {
      beforePublish: async () => {
        const off = await project.cli(["text-off", "--project", project.clone]);
        expect(off.code).toBe(0);
      },
    });
    expect(result).toMatchObject({ state: "failed", code: "CONSENT_CHANGED" });
    expect(await project.filesHolding(marker)).toEqual([]);
  });

  it("fails closed on a pre-existing lock for preparation, index and text-off", async () => {
    const project = await makeProject();
    const marker = "STALE-CONSENT-LOCK-MARKER";
    const lockPath = `${project.consentPath}.lock`;
    // A lock of a process that is still running: it names this one, so the
    // sweep has to wait for it instead of taking it over.
    const lockBytes = JSON.stringify({
      schemaVersion: 1,
      token: "c".repeat(32),
      pid: process.pid,
      at: new Date().toISOString(),
    });
    const session = await project.writeSession({
      forms: [{ question: marker, options: ["yes", "no"], chosen: 0 }],
    });
    const query = { since: today(), until: today(), folder: null };
    await fs.mkdir(project.storeRoot, { recursive: true, mode: 0o700 });
    const initialIndex = await prepareIndexPage(project.consentPath, query);
    expect(initialIndex.state).toBe("written");
    if (initialIndex.state !== "written") return;
    const oldPageBytes = await fs.readFile(initialIndex.path);
    await fs.writeFile(lockPath, lockBytes, { mode: 0o600 });

    let now = 0;
    const clock = vi
      .spyOn(performance, "now")
      .mockImplementation(() => (now += 6_000));
    try {
      const run = await project.prepare(session);
      expect(run).toMatchObject({ state: "failed", code: "CONSENT_BUSY" });
      expect(await project.filesHolding(marker)).toEqual([]);

      await expect(
        prepareIndexPage(project.consentPath, query),
      ).rejects.toMatchObject({
        code: "CONSENT_BUSY",
      });
      expect(await fs.readFile(initialIndex.path)).toEqual(oldPageBytes);

      const beforeOff = await fs.readFile(project.consentPath);
      const off = await project.cli(["text-off", "--project", project.clone]);
      expect(off.code).not.toBe(0);
      expect(JSON.parse(off.stderr).error.code).toBe("CONSENT_BUSY");
      expect(await fs.readFile(project.consentPath)).toEqual(beforeOff);
      expect(await fs.readFile(lockPath, "utf8")).toBe(lockBytes);
    } finally {
      clock.mockRestore();
    }
  });

  it("rechecks consent after the section when the consent file is moved", async () => {
    const project = await makeProject();
    const marker = "SECTION-MOVED-CONSENT-MARKER";
    const session = await project.writeSession({
      forms: [{ question: marker, options: ["yes", "no"], chosen: 0 }],
    });
    const movedPath = `${project.consentPath}.moved`;
    const result = await project.prepare(session, {
      insideSection: async () => {
        await fs.rename(project.consentPath, movedPath);
      },
    });
    expect(result).toMatchObject({ state: "disabled" });
    expect(await project.filesHolding(marker)).toEqual([]);
  });

  it("rejects a replacement settings folder with another grant after the section", async () => {
    const project = await makeProject();
    const marker = "SECTION-REPLACED-CONSENT-MARKER";
    const before = await readConsent(project.consentPath);
    if (before.state !== "enabled") throw new Error("expected enabled consent");
    const session = await project.writeSession({
      forms: [{ question: marker, options: ["yes", "no"], chosen: 0 }],
    });
    const settingsDirectory = path.dirname(project.consentPath);
    const parkedDirectory = `${settingsDirectory}.moved`;
    const result = await project.prepare(session, {
      insideSection: async () => {
        await fs.rename(settingsDirectory, parkedDirectory);
        await fs.mkdir(settingsDirectory, { mode: 0o700 });
        await writeConsent(
          { ...before.record, grantId: "b".repeat(32), textChoices: [] },
          project.consentPath,
        );
      },
    });
    expect(result).toMatchObject({ state: "failed", code: "CONSENT_CHANGED" });
    expect(await project.filesHolding(marker)).toEqual([]);
  });

  it("disable waits when the settings file is moved during the section", async () => {
    const project = await makeProject();
    const entered = deferred();
    const release = deferred();
    const movedPath = `${project.consentPath}.moved`;
    const session = await project.writeSession({
      forms: [
        {
          question: "DISABLE-WAITS-WITH-MISSING-SETTINGS",
          options: ["yes"],
          chosen: 0,
        },
      ],
    });
    const runPromise = project.prepare(session, {
      insideSection: async () => {
        await fs.rename(project.consentPath, movedPath);
        entered.resolve();
        await release.promise;
      },
    });
    try {
      await entered.promise;
      let finished = false;
      const disablePromise = project.cli(["disable"]).then((result) => {
        finished = true;
        return result;
      });
      await giveEventLoopTurns();
      expect(finished).toBe(false);
      release.resolve();
      const [result, disable] = await Promise.all([runPromise, disablePromise]);
      expect(result.state).toBe("disabled");
      expect(disable.code).toBe(0);
      expect(JSON.parse(disable.stdout)).toEqual({
        schemaVersion: 1,
        enabled: false,
        removed: false,
      });
    } finally {
      release.resolve();
      await runPromise.catch(() => undefined);
    }
  });

  it("rechecks consent after waiting for the section lock", async () => {
    const project = await makeProject();
    const marker = "LOCK-WAIT-CONSENT-CHANGE-MARKER";
    const session = await project.writeSession({
      forms: [{ question: marker, options: ["yes"], chosen: 0 }],
    });
    const held = deferred();
    const change = deferred();
    let lockPromise: Promise<void> | undefined;
    let insideSectionCalled = false;
    const resultPromise = project.prepare(session, {
      beforePublish: async () => {
        lockPromise = withConsentLock(async () => {
          held.resolve();
          await change.promise;
          const current = await readConsent(project.consentPath);
          if (current.state !== "enabled")
            throw new Error("expected enabled consent");
          await writeConsent(
            { ...current.record, grantId: "c".repeat(32) },
            project.consentPath,
          );
        }, project.consentPath);
        await held.promise;
      },
      insideSection: async () => {
        insideSectionCalled = true;
      },
    });
    try {
      await giveEventLoopTurns();
      change.resolve();
      const result = await resultPromise;
      await lockPromise;
      expect(result).toMatchObject({
        state: "failed",
        code: "CONSENT_CHANGED",
      });
      expect(insideSectionCalled).toBe(false);
      expect(await project.filesHolding(marker)).toEqual([]);
    } finally {
      change.resolve();
      await lockPromise?.catch(() => undefined);
    }
  });

  it("checks the settings again when it joins a record that already exists", async () => {
    const project = await makeProject();
    const first = await project.writeSession({
      forms: [
        { question: "LOCK-JOIN-FIRST-MARKER", options: ["yes"], chosen: 0 },
      ],
    });
    const second = await project.writeSession({
      forms: [
        { question: "LOCK-JOIN-SECOND-MARKER", options: ["yes"], chosen: 0 },
      ],
    });
    expect((await project.prepare(first)).state).toBe("prepared");
    expect((await project.prepare(second)).state).toBe("prepared");
    // The first session's run is no longer at the end, so a join that moved it
    // there would show.
    const before = await indexRunOrder(project.storeRoot);
    expect(before).toHaveLength(2);

    let insideSectionRuns = 0;
    const again = await project.prepare(first, {
      insideSection: async () => {
        insideSectionRuns += 1;
        // A person replaces the settings file by hand, without the lock. The
        // record for this session already exists, so prepareV2 would hand it
        // back without looking at the settings again.
        const current = await readConsent(project.consentPath);
        if (current.state !== "enabled")
          throw new Error("expected enabled consent");
        await writeConsent(
          { ...current.record, grantId: "e".repeat(32) },
          project.consentPath,
        );
      },
    });
    expect(insideSectionRuns).toBe(1);
    expect(again).toMatchObject({ state: "failed", code: "CONSENT_CHANGED" });
    expect(await indexRunOrder(project.storeRoot)).toEqual(before);
  });

  it.skipIf(process.platform === "win32")(
    "does not block reading a named-pipe private file",
    async () => {
      const project = await makeProject();
      const lockPath = `${project.consentPath}.lock`;
      const created = spawnSync("mkfifo", [lockPath]);
      expect(created.status).toBe(0);
      const started = performance.now();
      await expect(
        readPrivateFileOptional(lockPath, 4_096),
      ).rejects.toBeInstanceOf(Error);
      expect(performance.now() - started).toBeLessThan(1_000);
    },
  );

  it("uses the consent lock after the configured store folder changes", async () => {
    const project = await makeProject();
    const newStoreRoot = path.join(project.home, "new-store");
    const marker = "NEW-STORE-LOCK-MARKER";
    const entered = deferred();
    const release = deferred();
    let runPromise: ReturnType<TextProject["prepare"]> | undefined;
    try {
      const enabled = await project.cli([
        "enable",
        "--store-root",
        newStoreRoot,
        "--source-root",
        project.sessionsRoot,
        "--no-agent-records",
      ]);
      expect(enabled.code).toBe(0);
      const on = await project.cli(["text-on", "--project", project.clone]);
      expect(on.code).toBe(0);
      const session = await project.writeSession({
        forms: [{ question: marker, options: ["yes", "no"], chosen: 0 }],
      });
      const sectionRun = project.prepare(session, {
        insideSection: async () => {
          entered.resolve();
          await release.promise;
        },
      });
      runPromise = sectionRun;
      await entered.promise;
      const offPromise = project.cli(["text-off", "--all"]);
      let offFinished = false;
      void offPromise.then(() => {
        offFinished = true;
      });
      await giveEventLoopTurns();
      await new Promise<void>((resolve) => setTimeout(resolve, 25));
      expect(offFinished).toBe(false);
      release.resolve();
      const [run, off] = await Promise.all([sectionRun, offPromise]);
      expect(run.state).toBe("prepared");
      expect(off.code).toBe(0);
    } finally {
      release.resolve();
      if (runPromise) await runPromise.catch(() => undefined);
    }
  });

  it.each(["insideSection", "tamperLedger"] as const)(
    "%s failures publish nothing, release the lock, and allow text-off",
    async (failurePoint) => {
      const project = await makeProject();
      const marker = `FAILED-SECTION-${failurePoint}-MARKER`;
      const lockPath = `${project.consentPath}.lock`;
      const session = await project.writeSession({
        forms: [{ question: marker, options: ["yes", "no"], chosen: 0 }],
      });
      const result = await project.prepare(session, {
        ...(failurePoint === "insideSection"
          ? {
              insideSection: async () => {
                throw new Error("synthetic section failure");
              },
            }
          : { tamperLedger: (ledger) => ({ ...ledger, claims: [] }) }),
      });
      expect(result.state).toBe("failed");
      if (failurePoint === "tamperLedger")
        expect(result).toMatchObject({
          state: "failed",
          code: "LEDGER_INVALID",
        });
      expect.soft(await project.filesHolding(marker)).toEqual([]);
      const lockExists = await fs
        .access(lockPath)
        .then(() => true)
        .catch(() => false);
      expect.soft(lockExists).toBe(false);
      let now = 0;
      const clock = vi
        .spyOn(performance, "now")
        .mockImplementation(() => (now += 6_000));
      try {
        expect(
          (await project.cli(["text-off", "--project", project.clone])).code,
        ).toBe(0);
      } finally {
        clock.mockRestore();
      }
    },
  );

  it("index waits for the same consent lock and writes after release", async () => {
    const project = await makeProject();
    const entered = deferred();
    const release = deferred();
    let lockPromise: Promise<void> | undefined;
    try {
      const query = { since: today(), until: today(), folder: null };
      await fs.mkdir(project.storeRoot, { recursive: true, mode: 0o700 });
      lockPromise = withConsentLock(async () => {
        entered.resolve();
        await release.promise;
      }, project.consentPath);
      await entered.promise;
      const indexPromise = prepareIndexPage(project.consentPath, query);
      let indexFinished = false;
      void indexPromise.then(() => {
        indexFinished = true;
      });
      await giveEventLoopTurns();
      expect(indexFinished).toBe(false);
      release.resolve();
      const index = await indexPromise;
      await lockPromise;
      expect(index.state).toBe("written");
    } finally {
      release.resolve();
      if (lockPromise) await lockPromise.catch(() => undefined);
    }
  });

  it("uses the choice after the locked section, not the one from before", async () => {
    const project = await makeProject();
    const marker = "LOCKED-TEXT-OFF-QUESTION";
    const session = (startedMs: number) =>
      project.writeSession({
        startedMs,
        forms: [{ question: marker, options: ["one", "two"], chosen: 0 }],
      });
    // Two sessions with the same question: the page shows it while text is on.
    const first = await session(Date.now() + 60_000);
    const second = await session(Date.now() + 120_000);
    await project.prepare(first);
    await project.prepare(second);
    const entered = deferred();
    const turnedOff = deferred();
    const release = deferred();
    let lockPromise: Promise<void> | undefined;
    try {
      const query = { since: today(), until: today(), folder: null };
      await fs.mkdir(project.storeRoot, { recursive: true, mode: 0o700 });
      lockPromise = withConsentLock(async () => {
        entered.resolve();
        // The section turns question text off for the project before it ends.
        await turnedOff.promise;
        const consent = await readConsent(project.consentPath);
        if (consent.state !== "enabled")
          throw new Error("expected enabled consent");
        await writeConsent(
          {
            ...consent.record,
            textChoices: consent.record.textChoices
              ?.filter((choice) => choice.text === "on")
              .map((choice) => ({
                ...choice,
                text: "off" as const,
                onSince: null,
                changedAt: new Date().toISOString(),
              })),
          },
          project.consentPath,
        );
        await release.promise;
      }, project.consentPath);
      await entered.promise;
      // The page starts while the lock is held and text is still on.
      const indexPromise = prepareIndexPage(project.consentPath, query);
      let indexFinished = false;
      void indexPromise.then(() => {
        indexFinished = true;
      });
      await giveEventLoopTurns();
      expect(indexFinished).toBe(false);
      turnedOff.resolve();
      await giveEventLoopTurns();
      release.resolve();
      const index = await indexPromise;
      await lockPromise;
      expect(index.state).toBe("written");
      if (index.state !== "written") return;
      const html = await fs.readFile(index.path, "utf8");
      // The page uses the choice it saw inside the lock, which is off.
      expect(html).not.toContain(marker);
      expect(html).toContain("This page shows no question or answer text.");
    } finally {
      turnedOff.resolve();
      release.resolve();
      if (lockPromise) await lockPromise.catch(() => undefined);
    }
  });

  it("removes the settings lock of a process that has ended for text-off, a preparation and the page", async () => {
    const project = await makeProject();
    const marker = "DEAD-LOCK-QUESTION-MARKER";
    const lockPath = `${project.consentPath}.lock`;
    const settingsDir = path.dirname(project.consentPath);
    const session = await project.writeSession({
      forms: [{ question: marker, options: ["yes", "no"], chosen: 0 }],
    });
    const pid = deadPid();
    const writeDeadLock = async (): Promise<void> => {
      await fs.writeFile(lockPath, settingsLockBytes(pid), { mode: 0o600 });
    };
    expect(await lockLeftovers(settingsDir)).toEqual([]);

    await writeDeadLock();
    const off = await project.cli(["text-off", "--all"]);
    expect(off.code).toBe(0);
    expect(await lockLeftovers(settingsDir)).toEqual([]);

    await writeDeadLock();
    const run = await project.prepare(session);
    expect(run.state).toBe("prepared");
    expect(await lockLeftovers(settingsDir)).toEqual([]);

    await writeDeadLock();
    const page = await prepareIndexPage(project.consentPath, {
      since: today(),
      until: today(),
      folder: null,
    });
    expect(page.state).toBe("written");
    expect(await lockLeftovers(settingsDir)).toEqual([]);
    expect(await lockLeftovers(path.join(project.storeRoot, "locks"))).toEqual(
      [],
    );
  });

  it("never lets two callers inside after the settings lock of a process that has ended", async () => {
    const project = await makeProject();
    await fs.writeFile(
      `${project.consentPath}.lock`,
      settingsLockBytes(deadPid()),
      { mode: 0o600 },
    );
    let inside = 0;
    let peak = 0;
    let runs = 0;
    const task = async (): Promise<void> => {
      inside += 1;
      peak = Math.max(peak, inside);
      await delay(50);
      runs += 1;
      inside -= 1;
    };
    await Promise.all(
      Array.from({ length: 2 }, () =>
        withConsentLock(task, project.consentPath),
      ),
    );
    expect(runs).toBe(2);
    expect(peak).toBe(1);
    expect(await lockLeftovers(path.dirname(project.consentPath))).toEqual([]);
  });

  it("serializes two concurrent preparations of the same session into one record", async () => {
    const project = await makeProject();
    const marker = "CONCURRENT-SAME-SESSION-MARKER";
    const session = await project.writeSession({
      forms: [{ question: marker, options: ["yes", "no"], chosen: 0 }],
    });
    const results = await Promise.all([
      project.prepare(session),
      project.prepare(session),
    ]);
    expect(results.map((result) => result.state).sort()).toEqual([
      "already-prepared",
      "prepared",
    ]);
    const recordFiles = (await project.filesHolding(marker)).filter(
      (file) => path.basename(file) === "ledger.json",
    );
    expect(recordFiles).toHaveLength(1);
  });
});
