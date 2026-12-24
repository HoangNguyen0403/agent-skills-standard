import { execFile } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  decideQuestionText,
  rulesForChosenSessions,
} from "../src/retrospective/question-text-rule";
import * as projectIdentity from "../src/retrospective/project-identity";
import { sessionOriginOf } from "../src/retrospective/session-origin";
import type { SessionOrigin } from "../src/retrospective/session-origin";
import type { TextChoice } from "../src/retrospective/consent";

const execFileAsync = promisify(execFile);
const signal = new AbortController().signal;
const tempDirs: string[] = [];
const origin = (
  folder: string | null,
  startedMs: number | null,
  moved = false,
): SessionOrigin => ({ folder, startedMs, moved });

async function tempRoot(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-question-rule-"));
  tempDirs.push(root);
  return root;
}

async function git(dir: string, args: string[]): Promise<void> {
  await execFileAsync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
    {
      cwd: dir,
      env: {
        ...process.env,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: os.devNull,
      },
    },
  );
}

async function repoAt(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  await git(dir, ["init", "-b", "main"]);
  await fs.writeFile(path.join(dir, "file.txt"), "x\n");
  await git(dir, ["add", "."]);
  await git(dir, ["commit", "-m", "initial"]);
}

function choice(
  projectId: string,
  text: "on" | "off",
  onSince: number | null,
): TextChoice {
  return {
    projectId,
    name: "test project",
    text,
    choiceId: "choice-1",
    onSince: onSince === null ? null : new Date(onSince).toISOString(),
    changedAt: new Date(0).toISOString(),
  };
}

async function allowedFixture(): Promise<{
  root: string;
  folder: string;
  project: NonNullable<
    Awaited<ReturnType<typeof projectIdentity.identifyProject>>
  >;
  folderIdentity: Awaited<
    ReturnType<typeof projectIdentity.readFolderIdentity>
  >;
  startedMs: number;
}> {
  const root = await tempRoot();
  const folder = path.join(root, "clone");
  await repoAt(folder);
  const project = await projectIdentity.identifyProject(folder, signal);
  const folderIdentity = await projectIdentity.readFolderIdentity(folder);
  if (project === null || folderIdentity === null)
    throw new Error("Git fixture identity unavailable");
  return {
    root,
    folder,
    project,
    folderIdentity,
    startedMs: project.createdMs + 10_000,
  };
}

afterEach(async () => {
  vi.restoreAllMocks();
  for (const dir of tempDirs)
    await fs.rm(dir, { recursive: true, force: true });
  tempDirs.length = 0;
});
beforeEach(() => vi.restoreAllMocks());

// These start real Git and Node processes, so the global 5 s default is too
// tight on shared CI runners.
vi.setConfig({ testTimeout: 30_000 });

describe("session origin", () => {
  it.each([
    ["missing previous files", {}, false],
    ["empty previous files", { previousSessionFiles: [] }, false],
    ["one previous file", { previousSessionFiles: ["old.jsonl"] }, true],
    ["text instead of a list", { previousSessionFiles: "old.jsonl" }, true],
    ["object instead of a list", { previousSessionFiles: {} }, true],
    ["null instead of a list", { previousSessionFiles: null }, true],
  ] as const)("maps moved state for %s", (_name, previous, moved) => {
    expect(
      sessionOriginOf({
        cwd: "/session",
        timestamp: "2026-10-01T10:00:00Z",
        ...previous,
      }).moved,
    ).toBe(moved);
  });

  it.each([
    ["missing folder", {}, null],
    ["empty folder", { cwd: "" }, null],
    ["non-text folder", { cwd: 4 }, null],
  ] as const)("maps %s to a null folder", (_name, fields, folder) => {
    expect(sessionOriginOf(fields).folder).toBe(folder);
  });

  it.each([
    ["missing timestamp", {}, null],
    ["unreadable timestamp", { timestamp: "not-a-time" }, null],
  ] as const)("maps %s to a null start time", (_name, fields, startedMs) => {
    expect(sessionOriginOf(fields).startedMs).toBe(startedMs);
  });
});

describe("question text eligibility", () => {
  it("main: refuses unknown folder", async () => {
    const result = await decideQuestionText(
      { sessions: [origin(null, null)], choices: [], startFolder: null },
      signal,
    );
    expect(result).toEqual([{ text: "project-unknown", choice: null }]);
  });
  it("throws ABORTED when project identification finishes after cancellation", async () => {
    const fixture = await allowedFixture();
    const controller = new AbortController();
    vi.spyOn(projectIdentity, "identifyProject").mockImplementation(
      async () => {
        controller.abort();
        return null;
      },
    );

    await expect(
      decideQuestionText(
        {
          sessions: [origin(fixture.folder, fixture.startedMs)],
          choices: [],
          startFolder: fixture.folderIdentity,
        },
        controller.signal,
      ),
    ).rejects.toMatchObject({ code: "ABORTED" });
  });

  it("main: refuses text-off", async () => {
    const fixture = await allowedFixture();
    const result = await decideQuestionText(
      {
        sessions: [origin(fixture.folder, fixture.startedMs)],
        choices: [choice(fixture.project.id, "off", null)],
        startFolder: fixture.folderIdentity,
      },
      signal,
    );
    expect(result[0]).toMatchObject({
      text: "text-off",
      choice: { projectId: fixture.project.id },
    });
  });

  it("main: refuses moved session", async () => {
    const fixture = await allowedFixture();
    const result = await decideQuestionText(
      {
        sessions: [origin(fixture.folder, fixture.startedMs, true)],
        choices: [choice(fixture.project.id, "on", fixture.startedMs - 1)],
        startFolder: fixture.folderIdentity,
      },
      signal,
    );
    expect(result[0]?.text).toBe("moved");
  });

  it("main: refuses a changed start folder", async () => {
    const fixture = await allowedFixture();
    const other = path.join(fixture.root, "other");
    await repoAt(other);
    const result = await decideQuestionText(
      {
        sessions: [origin(fixture.folder, fixture.startedMs)],
        choices: [choice(fixture.project.id, "on", fixture.startedMs - 1)],
        startFolder: await projectIdentity.readFolderIdentity(other),
      },
      signal,
    );
    expect(result[0]?.text).toBe("folder-changed");
  });

  it("main: refuses a session started before the text choice", async () => {
    const fixture = await allowedFixture();
    const result = await decideQuestionText(
      {
        sessions: [origin(fixture.folder, fixture.startedMs)],
        choices: [choice(fixture.project.id, "on", fixture.startedMs)],
        startFolder: fixture.folderIdentity,
      },
      signal,
    );
    expect(result[0]?.text).toBe("started-earlier");
  });

  it("helper: refuses unknown folder", async () => {
    const fixture = await allowedFixture();
    const result = await decideQuestionText(
      {
        sessions: [
          origin(fixture.folder, fixture.startedMs),
          origin(null, null),
        ],
        choices: [choice(fixture.project.id, "on", fixture.startedMs - 1)],
        startFolder: fixture.folderIdentity,
      },
      signal,
    );
    expect(result[1]).toEqual({ text: "project-unknown", choice: null });
  });

  it("helper: refuses a moved session", async () => {
    const fixture = await allowedFixture();
    const helper = path.join(fixture.folder, "helper");
    await fs.mkdir(helper);
    const result = await decideQuestionText(
      {
        sessions: [
          origin(fixture.folder, fixture.startedMs),
          origin(helper, fixture.startedMs, true),
        ],
        choices: [choice(fixture.project.id, "on", fixture.startedMs - 1)],
        startFolder: fixture.folderIdentity,
      },
      signal,
    );
    expect(result[1]?.text).toBe("moved");
  });

  it("helper: refuses a session created at the project creation boundary", async () => {
    const fixture = await allowedFixture();
    const helper = path.join(fixture.folder, "helper");
    await fs.mkdir(helper);
    const result = await decideQuestionText(
      {
        sessions: [
          origin(fixture.folder, fixture.startedMs),
          origin(helper, fixture.project.createdMs),
        ],
        choices: [
          choice(fixture.project.id, "on", fixture.project.createdMs - 1),
        ],
        startFolder: fixture.folderIdentity,
      },
      signal,
    );
    expect(result[1]?.text).toBe("folder-changed");
  });

  it("helper: refuses a session started before the text choice", async () => {
    const fixture = await allowedFixture();
    const helper = path.join(fixture.folder, "helper");
    await fs.mkdir(helper);
    const result = await decideQuestionText(
      {
        sessions: [
          origin(fixture.folder, fixture.startedMs),
          origin(helper, fixture.startedMs),
        ],
        choices: [choice(fixture.project.id, "on", fixture.startedMs)],
        startFolder: fixture.folderIdentity,
      },
      signal,
    );
    expect(result[1]?.text).toBe("started-earlier");
  });

  it("helper: refuses another clone", async () => {
    const fixture = await allowedFixture();
    const other = path.join(fixture.root, "other-clone");
    await repoAt(other);
    const otherProject = await projectIdentity.identifyProject(other, signal);
    if (!otherProject)
      throw new Error("second Git fixture identity unavailable");
    const result = await decideQuestionText(
      {
        sessions: [
          origin(fixture.folder, fixture.startedMs),
          origin(other, fixture.startedMs),
        ],
        choices: [
          choice(fixture.project.id, "on", fixture.startedMs - 1),
          choice(otherProject.id, "on", fixture.startedMs - 1),
        ],
        startFolder: fixture.folderIdentity,
      },
      signal,
    );
    expect(result[1]).toMatchObject({
      text: "another-project",
      choice: { projectId: otherProject.id },
    });
  });

  it.each([
    [
      "text-off before moved with another folder",
      "off",
      true,
      "different",
      -1,
      "text-off",
    ],
    [
      "moved before started-earlier with another folder",
      "on",
      true,
      "different",
      0,
      "moved",
    ],
    [
      "folder-changed before started-earlier",
      "on",
      false,
      "different",
      0,
      "folder-changed",
    ],
    ["text-off with no start folder", "off", false, "null", -1, "text-off"],
  ] as const)(
    "uses rule priority: %s",
    async (_name, text, moved, folder, onSinceOffset, expected) => {
      const fixture = await allowedFixture();
      const different = path.join(fixture.root, "different");
      await repoAt(different);
      const result = await decideQuestionText(
        {
          sessions: [origin(fixture.folder, fixture.startedMs, moved)],
          choices: [
            choice(fixture.project.id, text, fixture.startedMs + onSinceOffset),
          ],
          startFolder:
            folder === "different"
              ? await projectIdentity.readFolderIdentity(different)
              : folder === "null"
                ? null
                : fixture.folderIdentity,
        },
        signal,
      );
      expect(result[0]?.text).toBe(expected);
    },
  );

  it("returns folder-changed when an old worktree replaces the original session folder", async () => {
    const root = await tempRoot();
    const clone = path.join(root, "clone");
    await repoAt(clone);
    const oldWorktree = path.join(root, "old-worktree");
    const sessionFolder = path.join(root, "session-worktree");
    await git(clone, ["worktree", "add", "-b", "old", oldWorktree]);
    await git(clone, ["worktree", "add", "-b", "session", sessionFolder]);
    const project = await projectIdentity.identifyProject(
      sessionFolder,
      signal,
    );
    const folderIdentity =
      await projectIdentity.readFolderIdentity(sessionFolder);
    if (!project || !folderIdentity)
      throw new Error("Git fixture identity unavailable");
    const startedMs = Date.now() + 10_000;
    await git(clone, ["worktree", "remove", "--force", sessionFolder]);
    await git(clone, ["worktree", "move", oldWorktree, sessionFolder]);
    const result = await decideQuestionText(
      {
        sessions: [origin(sessionFolder, startedMs)],
        choices: [choice(project.id, "on", startedMs - 1)],
        startFolder: folderIdentity,
      },
      signal,
    );
    expect(result[0]?.text).toBe("folder-changed");
  });

  it("propagates a main refusal to helpers without choices or Git checks", async () => {
    const fixture = await allowedFixture();
    const identify = vi.spyOn(projectIdentity, "identifyProject");
    const result = await decideQuestionText(
      {
        sessions: [
          origin(fixture.folder, fixture.startedMs),
          origin(path.join(fixture.root, "helper"), fixture.startedMs),
        ],
        choices: [choice(fixture.project.id, "off", null)],
        startFolder: fixture.folderIdentity,
      },
      signal,
    );
    expect(
      result.map(({ text, choice: selected }) => [text, selected]),
    ).toEqual([
      ["text-off", expect.objectContaining({ projectId: fixture.project.id })],
      ["text-off", null],
    ]);
    expect(identify).toHaveBeenCalledTimes(1);
  });

  it("identifies ten helpers in one folder once", async () => {
    const fixture = await allowedFixture();
    const helper = path.join(fixture.folder, "helper");
    await fs.mkdir(helper);
    const identify = vi.spyOn(projectIdentity, "identifyProject");
    const sessions = [
      origin(fixture.folder, fixture.startedMs),
      ...Array.from({ length: 10 }, () => origin(helper, fixture.startedMs)),
    ];
    const result = await decideQuestionText(
      {
        sessions,
        choices: [choice(fixture.project.id, "on", fixture.startedMs - 1)],
        startFolder: fixture.folderIdentity,
      },
      signal,
    );
    expect(result.every((rule) => rule.text === "allowed")).toBe(true);
    expect(identify).toHaveBeenCalledTimes(2);
  });

  it("limits mocked helper Git checks to four concurrent folders", async () => {
    const fixture = await allowedFixture();
    let active = 0;
    let maximum = 0;
    const identify = vi
      .spyOn(projectIdentity, "identifyProject")
      .mockImplementation(async () => {
        active += 1;
        maximum = Math.max(maximum, active);
        await delay(5);
        active -= 1;
        return fixture.project;
      });
    const sessions = [
      origin(fixture.folder, fixture.startedMs),
      ...Array.from({ length: 6 }, (_, index) =>
        origin(path.join(fixture.root, `helper-${index}`), fixture.startedMs),
      ),
    ];
    const result = await decideQuestionText(
      {
        sessions,
        choices: [choice(fixture.project.id, "on", fixture.startedMs - 1)],
        startFolder: fixture.folderIdentity,
      },
      signal,
    );
    expect(result.every((rule) => rule.text === "allowed")).toBe(true);
    expect(maximum).toBe(4);
    expect(identify).toHaveBeenCalledTimes(7);
  });

  describe("chosen sessions (a person's confirmation)", () => {
    const facts = (
      file: string,
      sessionId: string,
      folder: string | null,
      startedMs: number | null,
      moved = false,
    ) => ({ file, sessionId, origin: origin(folder, startedMs, moved) });
    const onChoice = {
      ...choice("project-1", "on", 1_000),
      choiceId: "choice-shown",
    };
    const one = facts("/tmp/one.jsonl", "session-1", "/tmp/alpha", 2_000);

    it("leaves every session at project-unknown when nothing was confirmed", () => {
      const sessions = [
        one,
        facts("/tmp/two.jsonl", "session-2", "/tmp/beta", 2_000, true),
      ];
      expect(rulesForChosenSessions(sessions, undefined, [onChoice])).toEqual([
        { text: "project-unknown", choice: null },
        { text: "project-unknown", choice: null },
      ]);
      expect(
        rulesForChosenSessions(
          sessions,
          { choiceId: "choice-shown", sessions: [] },
          [onChoice],
        ),
      ).toEqual([
        { text: "project-unknown", choice: null },
        { text: "project-unknown", choice: null },
      ]);
    });

    it("allows a confirmed file with the same session ID and origin, under that choice", () => {
      expect(
        rulesForChosenSessions(
          [one],
          { choiceId: "choice-shown", sessions: [one] },
          [onChoice],
        ),
      ).toEqual([{ text: "allowed", choice: onChoice }]);
    });

    it("refuses with CONSENT_CHANGED when that choice is no longer on", () => {
      const confirmed = { choiceId: "choice-shown", sessions: [one] };
      for (const choices of [
        [{ ...onChoice, text: "off" as const }],
        [{ ...onChoice, choiceId: "choice-later" }],
        [],
      ]) {
        expect(() => rulesForChosenSessions([one], confirmed, choices)).toThrow(
          expect.objectContaining({ code: "CONSENT_CHANGED" }),
        );
      }
    });

    it("refuses with SOURCE_CHANGED when a confirmed file's first row changed", () => {
      const confirmed = { choiceId: "choice-shown", sessions: [one] };
      for (const now of [
        facts("/tmp/one.jsonl", "session-1", "/tmp/other", 2_000),
        facts("/tmp/one.jsonl", "session-1", "/tmp/alpha", 3_000),
        facts("/tmp/one.jsonl", "session-1", "/tmp/alpha", 2_000, true),
        facts("/tmp/one.jsonl", "session-other", "/tmp/alpha", 2_000),
        { file: "/tmp/one.jsonl", sessionId: "session-1", origin: null },
      ]) {
        expect(() =>
          rulesForChosenSessions([now], confirmed, [onChoice]),
        ).toThrow(expect.objectContaining({ code: "SOURCE_CHANGED" }));
      }
    });

    it("refuses with SOURCE_CHANGED when the confirmed file is not in the run", () => {
      expect(() =>
        rulesForChosenSessions(
          [facts("/tmp/later.jsonl", "session-1", "/tmp/alpha", 2_000)],
          { choiceId: "choice-shown", sessions: [one] },
          [onChoice],
        ),
      ).toThrow(expect.objectContaining({ code: "SOURCE_CHANGED" }));
    });

    it("allows only the confirmed file when two files hold the same session ID", () => {
      const copy = facts("/tmp/copy.jsonl", "session-1", "/tmp/alpha", 2_000);
      expect(
        rulesForChosenSessions(
          [one, copy],
          { choiceId: "choice-shown", sessions: [one] },
          [onChoice],
        ),
      ).toEqual([
        { text: "allowed", choice: onChoice },
        { text: "project-unknown", choice: null },
      ]);
    });

    it("gives project-unknown to files the person did not confirm, whatever their age, folder or session ID", () => {
      const sessions = [
        one,
        facts("/tmp/old.jsonl", "session-old", "/tmp/alpha", 1),
        facts("/tmp/moved.jsonl", "session-moved", "/tmp/alpha", 2_000, true),
        facts("/tmp/gone.jsonl", "session-gone", null, 2_000),
        facts("/tmp/nofolder.jsonl", "session-nofolder", "/tmp/alpha", null),
      ];
      expect(
        rulesForChosenSessions(
          sessions,
          { choiceId: "choice-shown", sessions: [one] },
          [onChoice],
        ),
      ).toEqual([
        { text: "allowed", choice: onChoice },
        { text: "project-unknown", choice: null },
        { text: "project-unknown", choice: null },
        { text: "project-unknown", choice: null },
        { text: "project-unknown", choice: null },
      ]);
    });
  });
});
