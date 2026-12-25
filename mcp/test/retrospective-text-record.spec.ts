import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as QuestionTextRule from "../src/retrospective/question-text-rule";
import {
  createTextProject,
  runGit,
  type TextProject,
} from "./fixtures/retrospective/text-project";
import {
  identifyProject,
  readFolderIdentity,
} from "../src/retrospective/project-identity";
import type { ConsentRecord } from "../src/retrospective/consent";
import type { RunDeps, RunResult } from "../src/retrospective/run";
import type { QuestionForms } from "../src/retrospective/question-forms";

const originMutation = vi.hoisted(() => ({
  beforeDecision: undefined as (() => Promise<void>) | undefined,
}));

vi.mock("../src/retrospective/question-text-rule", async (importOriginal) => {
  const actual = await importOriginal<typeof QuestionTextRule>();
  return {
    ...actual,
    decideQuestionText: async (
      ...args: Parameters<typeof actual.decideQuestionText>
    ) => {
      const mutate = originMutation.beforeDecision;
      originMutation.beforeDecision = undefined;
      await mutate?.();
      return actual.decideQuestionText(...args);
    },
  };
});

type Prepared = Extract<RunResult, { state: "prepared" | "already-prepared" }>;
type Ledger = { questionForms?: QuestionForms };
type CliViews = { views: { ledger: string; summary: string; html: string } };

const projects: TextProject[] = [];

afterEach(async () => {
  originMutation.beforeDecision = undefined;
  await Promise.all(projects.splice(0).map((project) => project.dispose()));
});

async function project(textOn = true): Promise<TextProject> {
  const value = await createTextProject({ textOn });
  projects.push(value);
  return value;
}

async function prepare(
  project: TextProject,
  session: { id: string; file: string },
  deps: Partial<RunDeps> = {},
): Promise<{
  result: Prepared;
  forms: QuestionForms;
}> {
  const result = await project.prepare(session, deps);
  if (result.state !== "prepared" && result.state !== "already-prepared") {
    throw new Error(
      `Expected a prepared record; got ${JSON.stringify(result)}`,
    );
  }
  return { result, forms: await project.questionForms(result) };
}

function expectReason(
  forms: QuestionForms,
  node: number,
  reason: string,
): void {
  expect(
    forms.items.filter((item) => item.node === node).map((item) => item.text),
  ).toEqual([reason]);
}

function expectQuestion(
  forms: QuestionForms,
  marker: string,
  node: number,
): void {
  const matches = forms.items.filter(
    (item) =>
      item.node === node &&
      item.questions?.some((question) => question.question.includes(marker)),
  );
  expect(matches).toHaveLength(1);
}

function expectNoQuestionText(forms: QuestionForms, marker: string): void {
  expect(
    JSON.stringify(forms.items.flatMap((item) => item.questions ?? [])),
  ).not.toContain(marker);
}

async function expectNotStored(
  project: TextProject,
  marker: string,
): Promise<void> {
  expect(await project.filesHolding(marker)).toEqual([]);
}

async function filesHoldingAt(root: string, marker: string): Promise<string[]> {
  const matches: string[] = [];
  const visit = async (folder: string): Promise<void> => {
    let entries;
    try {
      entries = await fs.readdir(folder, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    for (const entry of entries) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) await visit(file);
      else if (entry.isFile() && (await fs.readFile(file)).includes(marker))
        matches.push(file);
    }
  };
  await visit(root);
  return matches.sort();
}

async function expectNoRunLeak(
  project: TextProject,
  result: Prepared,
  marker: string,
): Promise<void> {
  expect(JSON.stringify(result)).not.toContain(marker);
  const outputs = await Promise.all([
    fs.readFile(result.viewPaths.summary, "utf8"),
    fs.readFile(result.viewPaths.ledger, "utf8"),
    fs.readFile(result.viewPaths.reportHtml, "utf8"),
  ]);
  expect(outputs.join("\n")).not.toContain(marker);
  await expectNotStored(project, marker);
}

async function settings(project: TextProject): Promise<ConsentRecord> {
  return JSON.parse(
    await fs.readFile(project.consentPath, "utf8"),
  ) as ConsentRecord;
}

async function currentChoice(project: TextProject, projectId: string) {
  const choice = (await settings(project)).textChoices?.find(
    (entry) => entry.projectId === projectId,
  );
  if (choice === undefined)
    throw new Error(`No text choice for project ${projectId}`);
  return choice;
}

async function newWorktree(
  project: TextProject,
  name: string,
): Promise<string> {
  const folder = path.join(project.home, name);
  await runGit(project.clone, ["worktree", "add", "--detach", folder, "HEAD"]);
  return folder;
}

async function standaloneConsent(
  project: TextProject,
  storeRoot: string,
): Promise<string> {
  const record = await settings(project);
  const consentPath = path.join(project.home, "fork-only-consent.json");
  await fs.writeFile(
    consentPath,
    `${JSON.stringify({ ...record, storeRoot }, null, 2)}\n`,
    {
      mode: 0o600,
    },
  );
  return consentPath;
}

async function readCliForms(
  project: TextProject,
  args: string[],
): Promise<QuestionForms> {
  const outcome = await project.cli(args, "");
  expect(outcome.code).toBe(0);
  const payload = JSON.parse(outcome.stdout) as CliViews;
  const ledger = JSON.parse(
    await fs.readFile(payload.views.ledger, "utf8"),
  ) as Ledger;
  if (ledger.questionForms === undefined)
    throw new Error("Prepared ledger has no questionForms");
  return ledger.questionForms;
}

function manifestFor(session: {
  id: string;
  file: string;
}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    provenance: "user-supplied",
    main: { hostId: "local", sessionId: session.id },
    checkpointId: `text-record-${session.id}`,
    cutoff: new Date(Date.now() + 180_000).toISOString(),
    nodes: [
      {
        key: { hostId: "local", sessionId: session.id },
        parent: null,
        disposition: "local-allowed",
        source: { format: "omp", absolutePath: session.file },
      },
    ],
  };
}

// These start real Git and Node processes, so the global 5 s default is too
// tight on shared CI runners.
vi.setConfig({ testTimeout: 30_000 });

describe("question text in a complete retrospective run", () => {
  it("keeps same-clone helper text at its own question when form times alternate", async () => {
    const fixture = await project();
    const worktree = await newWorktree(fixture, "helper-worktree");
    const base = Date.now() + 60_000;
    const main = await fixture.writeSession({
      startedMs: base,
      forms: [
        { question: "same-clone-main-first", options: ["main-a"] },
        { question: "same-clone-main-second", options: ["main-b"] },
      ],
    });
    const helper = await fixture.writeSession({
      folder: worktree,
      startedMs: base + 500,
      parentId: main.id,
      forms: [
        { question: "same-clone-helper-first", options: ["helper-a"] },
        { question: "same-clone-helper-second", options: ["helper-b"] },
      ],
    });

    const { forms } = await prepare(fixture, main);
    expect(forms.items.map((item) => item.node)).toEqual([0, 1, 0, 1]);
    for (const marker of ["same-clone-main-first", "same-clone-main-second"]) {
      expectQuestion(forms, marker, 0);
    }
    for (const marker of [
      "same-clone-helper-first",
      "same-clone-helper-second",
    ]) {
      expectQuestion(forms, marker, 1);
    }
    expect(forms.items.map((item) => item.text)).toEqual([
      "included",
      "included",
      "included",
      "included",
    ]);
    expect(forms.counts.total).toBe(4);
    await expect(fs.access(helper.file)).resolves.toBeUndefined();
  });

  it("keeps a grown session out of its own earlier reports", async () => {
    const fixture = await project();
    const session = await fixture.writeSession({
      startedMs: Date.now() - 600_000,
      forms: [
        { question: "Deploy the database today?", options: ["yes", "no"] },
      ],
    });
    const first = await prepare(fixture, session);
    expect(first.result.state).toBe("prepared");
    // The session grows: one more message, and a second record of the same session.
    const grown = await fs.readFile(session.file, "utf8");
    const at = new Date().toISOString();
    await fs.writeFile(
      session.file,
      grown +
        [
          {
            type: "message",
            id: `grown-call-${session.id}`,
            timestamp: at,
            message: {
              role: "assistant",
              content: [
                {
                  type: "toolCall",
                  id: `grown-tool-${session.id}`,
                  name: "bash",
                  arguments: { command: "true" },
                },
              ],
            },
          },
          {
            type: "message",
            id: `grown-result-${session.id}`,
            timestamp: at,
            message: {
              role: "toolResult",
              toolCallId: `grown-tool-${session.id}`,
              toolName: "bash",
              isError: false,
              content: [{ type: "text", text: "" }],
            },
          },
        ]
          .map((row) => JSON.stringify(row) + "\n")
          .join(""),
    );
    const second = await prepare(fixture, session);
    expect(second.result.state).toBe("prepared");
    expect(second.result.viewPaths.reportHtml).not.toBe(
      first.result.viewPaths.reportHtml,
    );
    // Its own earlier record is the session itself, so it names no earlier report.
    const report = await fs.readFile(
      second.result.viewPaths.reportHtml,
      "utf8",
    );
    expect(report).not.toContain(
      "Compared with earlier reports for this folder",
    );

    // A different session does name it: the section is there when it belongs.
    const other = await fixture.writeSession({
      forms: [
        { question: "Rotate the vault keys now?", options: ["yes", "no"] },
      ],
    });
    const third = await prepare(fixture, other);
    const thirdReport = await fs.readFile(
      third.result.viewPaths.reportHtml,
      "utf8",
    );
    expect(thirdReport).toContain(
      "Compared with earlier reports for this folder",
    );
  });

  it("does not charge an ineligible clone against the same-clone helper budget", async () => {
    const fixture = await project();
    const otherClone = path.join(fixture.home, "other-clone");
    await runGit(fixture.clone, ["clone", fixture.clone, otherClone]);
    const sameCloneWorktree = await newWorktree(fixture, "same-clone-helper");
    const base = Date.now() + 60_000;
    const main = await fixture.writeSession({
      startedMs: base,
      forms: [{ question: "eligible-main-marker", options: ["yes"] }],
    });
    const refusedMarker = "REFUSED-HELPER-MUST-NOT-USE-BUDGET";
    // Sixty-five serialized rows leave less than one allowed row in the budget.
    const refusedForms = Array.from({ length: 66 }, () => ({
      question: `${refusedMarker}${"x".repeat(64_280 - refusedMarker.length)}`,
      options: ["large"],
    }));
    const refused = await fixture.writeSession({
      folder: otherClone,
      startedMs: base + 2_000,
      parentId: main.id,
      forms: refusedForms,
    });
    refused.file = path.join(fixture.sessionsRoot, `00-${refused.id}.jsonl`);
    await fs.rename(
      path.join(fixture.sessionsRoot, `${refused.id}.jsonl`),
      refused.file,
    );
    const allowedMarker = "LATER-SAME-CLONE-HELPER-IS-KEPT";
    const allowed = await fixture.writeSession({
      folder: sameCloneWorktree,
      startedMs: base + 4_000,
      parentId: main.id,
      forms: [{ question: allowedMarker, options: ["yes"] }],
    });
    allowed.file = path.join(fixture.sessionsRoot, `01-${allowed.id}.jsonl`);
    await fs.rename(
      path.join(fixture.sessionsRoot, `${allowed.id}.jsonl`),
      allowed.file,
    );

    const { forms } = await prepare(fixture, main);
    const allowedItems = forms.items.filter((item) =>
      item.questions?.some((question) =>
        question.question.includes(allowedMarker),
      ),
    );
    expect(allowedItems).toHaveLength(1);
    expect(allowedItems[0]?.node).toBe(2);
    expect(allowedItems[0]?.text).toBe("included");
    expectNoQuestionText(forms, refusedMarker);
    expect(forms.counts.total).toBe(refusedForms.length + 2);
    await expect(fs.access(refused.file)).resolves.toBeUndefined();
    await expect(fs.access(allowed.file)).resolves.toBeUndefined();
    await expectNotStored(fixture, refusedMarker);
  });

  it.each([
    { mainOn: true, helperOn: true, mainReason: "included" },
    { mainOn: true, helperOn: false, mainReason: "included" },
    { mainOn: false, helperOn: true, mainReason: "text-off" },
    { mainOn: false, helperOn: false, mainReason: "text-off" },
  ])(
    "AC-012 keeps only main-project text for choices $mainOn/$helperOn",
    async ({ mainOn, helperOn, mainReason }) => {
      const mainProject = await project();
      const otherProject = await project();
      const mainIdentity = await identifyProject(
        mainProject.clone,
        new AbortController().signal,
      );
      const otherIdentity = await identifyProject(
        otherProject.clone,
        new AbortController().signal,
      );
      if (mainIdentity === null || otherIdentity === null)
        throw new Error("Expected two Git projects");
      if (!mainOn) {
        const off = await mainProject.cli([
          "text-off",
          "--project",
          mainProject.clone,
        ]);
        expect(off.code).toBe(0);
      }
      if (!helperOn) {
        const on = await mainProject.cli([
          "text-on",
          "--project",
          otherProject.clone,
        ]);
        expect(on.code).toBe(0);
        const off = await mainProject.cli([
          "text-off",
          "--project",
          otherProject.clone,
        ]);
        expect(off.code).toBe(0);
      } else {
        const on = await mainProject.cli([
          "text-on",
          "--project",
          otherProject.clone,
        ]);
        expect(on.code).toBe(0);
      }
      const main = await mainProject.writeSession({
        startedMs: Date.now() + 60_000,
        forms: [{ question: "mix-main-marker", options: ["main-choice"] }],
      });
      const helper = await mainProject.writeSession({
        folder: otherProject.clone,
        startedMs: Date.now() + 60_000,
        parentId: main.id,
        forms: [{ question: "mix-helper-marker", options: ["helper-choice"] }],
      });

      const { forms } = await prepare(mainProject, main);
      expectReason(forms, 0, mainReason);
      expectReason(
        forms,
        1,
        mainReason === "included" ? "another-project" : mainReason,
      );
      if (mainOn) expectQuestion(forms, "mix-main-marker", 0);
      else expectNoQuestionText(forms, "mix-main-marker");
      expectNoQuestionText(forms, "mix-helper-marker");
      await expectNotStored(mainProject, "mix-helper-marker");
      if (!mainOn) await expectNotStored(mainProject, "mix-main-marker");
      await expect(fs.access(helper.file)).resolves.toBeUndefined();
    },
  );

  it("AC-044 gives each main session and helper its own first failing rule", async () => {
    const cases = [
      { role: "main", reason: "started-earlier" },
      { role: "main", reason: "moved" },
      { role: "main", reason: "folder-changed" },
      { role: "helper", reason: "started-earlier" },
      { role: "helper", reason: "moved" },
      { role: "helper", reason: "folder-changed" },
    ] as const;

    for (const scenario of cases) {
      const fixture = await project();
      try {
        const identity = await identifyProject(
          fixture.clone,
          new AbortController().signal,
        );
        if (identity === null) throw new Error("Expected project identity");
        const choice = await currentChoice(fixture, identity.id);
        const onSince = Date.parse(choice.onSince ?? "");
        if (!Number.isFinite(onSince))
          throw new Error("Text-on choice has no onSince");
        const future = Date.now() + 60_000;

        if (scenario.role === "main") {
          if (scenario.reason === "started-earlier") {
            const main = await fixture.writeSession({
              startedMs:
                identity.createdMs +
                Math.floor((onSince - identity.createdMs) / 2),
              forms: [
                { question: "main-started-earlier-marker", options: ["x"] },
              ],
            });
            const { forms } = await prepare(fixture, main);
            expectReason(forms, 0, "started-earlier");
            await expectNotStored(fixture, "main-started-earlier-marker");
          } else if (scenario.reason === "moved") {
            const main = await fixture.writeSession({
              startedMs: future,
              previousSessionFiles: [
                path.join(fixture.sessionsRoot, "previous.jsonl"),
              ],
              forms: [{ question: "main-moved-marker", options: ["x"] }],
            });
            const { forms } = await prepare(fixture, main);
            expectReason(forms, 0, "moved");
            await expectNotStored(fixture, "main-moved-marker");
          } else {
            const worktree = await newWorktree(fixture, "changed-main-folder");
            const worktreeIdentity = await identifyProject(
              worktree,
              new AbortController().signal,
            );
            if (worktreeIdentity === null)
              throw new Error("Expected worktree identity");
            const main = await fixture.writeSession({
              folder: worktree,
              startedMs: Math.max(worktreeIdentity.createdMs + 1, onSince + 1),
              forms: [
                { question: "main-folder-changed-marker", options: ["x"] },
              ],
            });
            const { forms } = await prepare(fixture, main);
            expectReason(forms, 0, "folder-changed");
            await expectNotStored(fixture, "main-folder-changed-marker");
          }
          continue;
        }

        const main = await fixture.writeSession({
          startedMs: future,
          forms: [
            { question: `allowed-main-for-${scenario.reason}`, options: ["x"] },
          ],
        });
        let helperStartedMs = future;
        let helperFolder = fixture.clone;
        let previousSessionFiles: string[] | undefined;
        if (scenario.reason === "started-earlier") {
          helperStartedMs =
            identity.createdMs + Math.floor((onSince - identity.createdMs) / 2);
        }
        if (scenario.reason === "moved")
          previousSessionFiles = [
            path.join(fixture.sessionsRoot, "old-helper.jsonl"),
          ];
        if (scenario.reason === "folder-changed") {
          helperFolder = await newWorktree(fixture, "changed-helper-folder");
          const helperIdentity = await identifyProject(
            helperFolder,
            new AbortController().signal,
          );
          if (helperIdentity === null)
            throw new Error("Expected helper worktree identity");
          helperStartedMs = helperIdentity.createdMs - 1;
          expect(helperStartedMs).toBeGreaterThan(onSince);
        }
        const helper = await fixture.writeSession({
          folder: helperFolder,
          startedMs: helperStartedMs,
          parentId: main.id,
          ...(previousSessionFiles === undefined
            ? {}
            : { previousSessionFiles }),
          forms: [
            { question: `helper-${scenario.reason}-marker`, options: ["y"] },
          ],
        });
        const { forms } = await prepare(fixture, main);
        expectReason(forms, 0, "included");
        expectQuestion(forms, `allowed-main-for-${scenario.reason}`, 0);
        expectReason(forms, 1, scenario.reason);
        await expectNotStored(fixture, `helper-${scenario.reason}-marker`);
        await expect(fs.access(helper.file)).resolves.toBeUndefined();
      } finally {
        await fixture.dispose();
      }
    }
  });

  it("AC-046 skips copied fork rows in the tree and when that fork is prepared alone", async () => {
    const fixture = await project();
    const main = await fixture.writeSession({
      startedMs: Date.now() + 60_000,
      forms: [{ question: "fork-copied-marker", options: ["original answer"] }],
    });
    const sourceRows = (await fs.readFile(main.file, "utf8"))
      .trimEnd()
      .split("\n")
      .slice(1)
      .map((row) => JSON.parse(row) as Record<string, unknown>);
    const fork = await fixture.writeSession({
      startedMs: Date.now() + 120_000,
      parentId: main.id,
      copiedRows: sourceRows,
      forms: [{ question: "fork-new-marker", options: ["new answer"] }],
    });

    const { forms: treeForms } = await prepare(fixture, main);
    expect(treeForms.counts.total).toBe(2);
    expectQuestion(treeForms, "fork-copied-marker", 0);
    expectQuestion(treeForms, "fork-new-marker", 1);
    expect(
      treeForms.items
        .filter((item) => item.node === 0)
        .map((item) => item.text),
    ).toEqual(["included"]);
    expect(
      treeForms.items
        .filter((item) => item.node === 1)
        .map((item) => item.text),
    ).toEqual(["included"]);
    expect(await fixture.filesHolding("fork-copied-marker")).not.toEqual([]);

    const forkFirstRow = JSON.parse(
      (await fs.readFile(fork.file, "utf8")).split("\n", 1)[0] ?? "{}",
    ) as Record<string, unknown>;
    delete forkFirstRow.parentSession;
    const remaining = (await fs.readFile(fork.file, "utf8"))
      .trimEnd()
      .split("\n")
      .slice(1);
    await fs.writeFile(
      fork.file,
      [JSON.stringify(forkFirstRow), ...remaining].join("\n") + "\n",
      { mode: 0o600 },
    );
    const forkOnlyStore = path.join(fixture.home, "fork-only-store");
    const forkOnlyConsent = await standaloneConsent(fixture, forkOnlyStore);
    const forkOnly = await prepare(fixture, fork, {
      consentPath: forkOnlyConsent,
      startFolder: await readFolderIdentity(fixture.clone),
    });
    expect(forkOnly.forms.counts.total).toBe(1);
    expectQuestion(forkOnly.forms, "fork-new-marker", 0);
    expectNoQuestionText(forkOnly.forms, "fork-copied-marker");
    expect(await filesHoldingAt(forkOnlyStore, "fork-copied-marker")).toEqual(
      [],
    );
  });

  it("AC-015/SRS-007 writes a fresh immutable record for every text-choice state", async () => {
    const fixture = await project();
    const off = await fixture.cli(["text-off", "--project", fixture.clone]);
    expect(off.code).toBe(0);
    const identity = await identifyProject(
      fixture.clone,
      new AbortController().signal,
    );
    if (identity === null) throw new Error("Expected project identity");
    const session = await fixture.writeSession({
      startedMs: Math.max(Date.now(), identity.createdMs + 1),
      forms: [{ question: "choice-sequence-marker", options: ["keep"] }],
    });
    const stages: Array<{
      change: () => Promise<void>;
      reason: string;
    }> = [
      { change: async () => undefined, reason: "text-off" },
      {
        change: async () => {
          const result = await fixture.cli([
            "text-on",
            "--project",
            fixture.clone,
          ]);
          expect(result.code).toBe(0);
        },
        reason: "started-earlier",
      },
      {
        change: async () => {
          const result = await fixture.cli([
            "text-off",
            "--project",
            fixture.clone,
          ]);
          expect(result.code).toBe(0);
        },
        reason: "text-off",
      },
      {
        change: async () => {
          const result = await fixture.cli([
            "text-on",
            "--project",
            fixture.clone,
          ]);
          expect(result.code).toBe(0);
        },
        reason: "started-earlier",
      },
      {
        change: async () => {
          const result = await fixture.cli([
            "enable",
            "--store-root",
            fixture.storeRoot,
            "--source-root",
            fixture.sessionsRoot,
            "--no-agent-records",
          ]);
          expect(result.code).toBe(0);
        },
        reason: "text-off",
      },
      {
        change: async () => {
          const result = await fixture.cli([
            "text-on",
            "--project",
            fixture.clone,
          ]);
          expect(result.code).toBe(0);
        },
        reason: "started-earlier",
      },
    ];
    const saved = new Map<string, Buffer>();
    const artifactIds: string[] = [];
    let last: Prepared | undefined;
    for (const stage of stages) {
      await stage.change();
      const result = await fixture.prepare(session);
      if (result.state !== "prepared")
        throw new Error(`Expected a new record, got ${result.state}`);
      const forms = await fixture.questionForms(result);
      expectReason(forms, 0, stage.reason);
      expect(result.artifactId).not.toBe(artifactIds.at(-1));
      artifactIds.push(result.artifactId);
      for (const prior of saved.keys()) {
        expect(await fs.readFile(prior)).toEqual(saved.get(prior));
      }
      for (const file of [
        result.viewPaths.summary,
        result.viewPaths.ledger,
        result.viewPaths.reportHtml,
      ]) {
        saved.set(file, await fs.readFile(file));
      }
      last = result;
    }
    expect(new Set(artifactIds).size).toBe(stages.length);
    for (const [file, bytes] of saved)
      expect(await fs.readFile(file)).toEqual(bytes);
    if (last === undefined) throw new Error("No final record");
    const unchanged = await fixture.prepare(session);
    expect(unchanged.state).toBe("already-prepared");
    if (unchanged.state !== "already-prepared") return;
    expect(unchanged.artifactId).toBe(last.artifactId);
    expect(unchanged.viewPaths.ledger).toBe(last.viewPaths.ledger);
  });

  it("rejects a mid-run change to another project's choice, then reuses the main evidence checkpoint", async () => {
    const fixture = await project();
    const other = path.join(fixture.home, "other-project");
    await fs.mkdir(other);
    await runGit(other, ["init", "-b", "main"]);
    await fs.writeFile(path.join(other, "README.md"), "other project\n");
    await runGit(other, ["add", "README.md"]);
    await runGit(other, [
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "-m",
      "initial",
    ]);
    const enabled = await fixture.cli(["text-on", "--project", other]);
    expect(enabled.code).toBe(0);
    const session = await fixture.writeSession({
      startedMs: Date.now() + 60_000,
      forms: [{ question: "other-choice-marker", options: ["main choice"] }],
    });
    const first = await prepare(fixture, session);
    expectReason(first.forms, 0, "included");
    expectQuestion(first.forms, "other-choice-marker", 0);

    const heldBefore = await fixture.filesHolding("other-choice-marker");
    const changed = await fixture.prepare(session, {
      beforePublish: async () => {
        const disabled = await fixture.cli(["text-off", "--project", other]);
        if (disabled.code !== 0) throw new Error(disabled.stderr);
      },
    });
    expect(changed).toMatchObject({ state: "failed", code: "CONSENT_CHANGED" });
    const after = await fixture.prepare(session);
    expect(after.state).toBe("already-prepared");
    if (after.state !== "already-prepared") return;
    expect(after.artifactId).toBe(first.result.artifactId);
    expect(await fixture.filesHolding("other-choice-marker")).toEqual(
      heldBefore,
    );
  });

  it("uses counts only for explicit --session and manifest sources even when text is on", async () => {
    const fixture = await project();
    const session = await fixture.writeSession({
      startedMs: Date.now() + 60_000,
      forms: [
        { question: "explicit-session-marker", options: ["private option"] },
      ],
    });
    const explicit = await readCliForms(fixture, [
      "prepare",
      "--session",
      session.file,
    ]);
    expect(explicit.counts.total).toBe(1);
    expectReason(explicit, 0, "project-unknown");
    expectNoQuestionText(explicit, "explicit-session-marker");
    await expectNotStored(fixture, "explicit-session-marker");

    const manifestPath = path.join(fixture.sessionsRoot, "manifest.json");
    await fs.writeFile(manifestPath, JSON.stringify(manifestFor(session)), {
      mode: 0o600,
    });
    const manifestResult = await fixture.prepare(session, { manifestPath });
    expect(manifestResult.state).toBe("prepared");
    if (manifestResult.state !== "prepared") return;
    const manifestForms = await fixture.questionForms(manifestResult);
    expect(manifestForms.counts.total).toBe(1);
    expectReason(manifestForms, 0, "project-unknown");
    expectNoQuestionText(manifestForms, "explicit-session-marker");
    await expectNotStored(fixture, "explicit-session-marker");
  });

  it("AC-040 retains the project identity and builds the index after its worktree is deleted", async () => {
    const fixture = await project();
    const worktree = await newWorktree(fixture, "deleted-record-worktree");
    const projectIdentity = await identifyProject(
      worktree,
      new AbortController().signal,
    );
    if (projectIdentity === null) throw new Error("Expected worktree identity");
    const session = await fixture.writeSession({
      folder: worktree,
      startedMs: Math.max(projectIdentity.createdMs + 1, Date.now() + 60_000),
      forms: [{ question: "deleted-worktree-marker", options: ["retained"] }],
    });
    const prepared = await prepare(fixture, session, {
      startFolder: await readFolderIdentity(worktree),
    });
    expectQuestion(prepared.forms, "deleted-worktree-marker", 0);
    expect(prepared.forms.project).toEqual({
      id: projectIdentity.id,
      name: projectIdentity.name,
    });
    await runGit(fixture.clone, ["worktree", "remove", "--force", worktree]);
    const index = await fixture.cli(["index"]);
    expect(index.code).toBe(0);
    const indexHtml = await fs.readFile(
      path.join(fixture.storeRoot, "index.html"),
      "utf8",
    );
    expect(indexHtml).toContain("1 answered");
  });

  it.each([
    "same-length folder",
    "changed start time",
    "user row before fork session header",
    "null line before session header",
  ] as const)(
    "returns SOURCE_CHANGED when the first row changes during question-text decision: %s",
    async (mutation) => {
      const fixture = await project();
      const startedMs = Date.now() + 60_000;
      const marker = "MUTATED-ORIGIN-MUST-NOT-BE-STORED";
      const copiedRows =
        mutation === "user row before fork session header"
          ? [
              {
                type: "message",
                id: "copied-question-call",
                timestamp: new Date(startedMs - 20_000).toISOString(),
                message: {
                  role: "assistant",
                  content: [
                    {
                      type: "toolCall",
                      id: "copied-question",
                      name: "ask",
                      arguments: {
                        html: `<fieldset><legend>${marker}</legend></fieldset>`,
                      },
                    },
                  ],
                },
              },
              {
                type: "message",
                timestamp: new Date(startedMs - 19_000).toISOString(),
                message: {
                  role: "toolResult",
                  toolCallId: "copied-question",
                  toolName: "ask",
                  isError: false,
                  content: marker,
                  details: {},
                },
              },
            ]
          : [];
      const forkMain =
        mutation === "user row before fork session header"
          ? await fixture.writeSession({
              startedMs: startedMs - 30_000,
              forms: [],
            })
          : null;
      const session = await fixture.writeSession({
        startedMs,
        parentId: forkMain?.id,
        copiedRows,
        forms:
          mutation === "null line before session header"
            ? [{ question: marker, options: ["not stored"] }]
            : [],
      });
      originMutation.beforeDecision = async () => {
        const original = await fs.readFile(session.file, "utf8");
        const lines = original.trimEnd().split("\n");
        const header = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
        if (mutation === "same-length folder") {
          const folder = header.cwd;
          if (typeof folder !== "string")
            throw new Error("Expected session folder");
          const replacement = `${folder.slice(0, -1)}x`;
          if (replacement.length !== folder.length) {
            throw new Error("Mutation must preserve folder length");
          }
          header.cwd = replacement;
          lines[0] = JSON.stringify(header);
        } else if (mutation === "changed start time") {
          header.timestamp = new Date(startedMs + 1).toISOString();
          lines[0] = JSON.stringify(header);
        } else if (mutation === "user row before fork session header") {
          lines.unshift(
            JSON.stringify({
              type: "message",
              timestamp: new Date(startedMs - 30_000).toISOString(),
              message: {
                role: "user",
                content: "Inserted before session header",
              },
            }),
          );
        } else {
          lines.unshift("null");
        }
        await fs.writeFile(session.file, `${lines.join("\n")}\n`, {
          mode: 0o600,
        });
      };

      const result = await fixture.prepare(forkMain ?? session);
      expect(result).toMatchObject({
        resultVersion: 1,
        state: "failed",
        code: "SOURCE_CHANGED",
      });
      await expectNotStored(fixture, marker);
    },
  );

  it("returns a session row with question-form counts on the cross-session page after worktree deletion", async () => {
    const fixture = await project();
    const worktree = await newWorktree(fixture, "deleted-counts-worktree");
    const projectIdentity = await identifyProject(
      worktree,
      new AbortController().signal,
    );
    if (projectIdentity === null) throw new Error("Expected worktree identity");
    const session = await fixture.writeSession({
      folder: worktree,
      startedMs: Math.max(projectIdentity.createdMs + 1, Date.now() + 60_000),
      forms: [{ question: "deleted-counts-marker", options: ["retained"] }],
    });
    const prepared = await prepare(fixture, session, {
      startFolder: await readFolderIdentity(worktree),
    });
    expectQuestion(prepared.forms, "deleted-counts-marker", 0);
    await runGit(fixture.clone, ["worktree", "remove", "--force", worktree]);
    const index = await fixture.cli(["index"]);
    expect(index.code).toBe(0);
    const indexHtml = await fs.readFile(
      path.join(fixture.storeRoot, "index.html"),
      "utf8",
    );
    expect(indexHtml).toContain("1 answered");
    expect(indexHtml).toContain("Question forms");
  });

  it("marks an unreadable form and an over-budget form between two readable forms", async () => {
    const fixture = await project();
    const session = await fixture.writeSession({
      startedMs: Date.now() + 60_000,
      forms: [
        { question: "padding-one", options: ["yes"], cancelled: true },
        { question: "padding-two", options: ["yes"], cancelled: true },
        { question: "padding-three", options: ["yes"], cancelled: true },
        { question: "padding-four", options: ["yes"], cancelled: true },
        { question: "readable-before-limit", options: ["yes"] },
        { question: "unreadable-argument-marker", options: ["bad"] },
        {
          question: `too-long-form-marker${"x".repeat(700 * 1024)}`,
          options: ["large"],
        },
        { question: "readable-after-limit", options: ["yes"] },
      ],
    });
    const lines = (await fs.readFile(session.file, "utf8"))
      .trimEnd()
      .split("\n");
    const unreadableLine = 2 * 5 + 1;
    const unreadableRow = JSON.parse(lines[unreadableLine] ?? "{}") as {
      message?: { content?: Array<Record<string, unknown>> };
    };
    const unreadableCall = unreadableRow.message?.content?.[0];
    if (unreadableCall === undefined)
      throw new Error("Missing unreadable form call");
    unreadableCall.arguments = {
      invalidFormMarker: "unreadable-argument-marker",
    };
    lines[unreadableLine] = JSON.stringify(unreadableRow);

    for (const resultLine of [2, 4, 6, 8]) {
      const row = JSON.parse(lines[resultLine] ?? "{}") as {
        message?: { content?: Array<{ text?: unknown }> };
      };
      const text = row.message?.content?.[0]?.text;
      if (typeof text !== "string")
        throw new Error("Missing padding result text");
      const firstContent = row.message?.content?.[0];
      if (firstContent === undefined)
        throw new Error("Missing first result content");
      firstContent.text = `${text}${" ".repeat(900_000)}`;
      lines[resultLine] = JSON.stringify(row);
    }

    const tooLongLine = 2 * 6 + 1;
    const tooLongRow = JSON.parse(lines[tooLongLine] ?? "{}") as {
      message?: { content?: Array<Record<string, unknown>> };
    };
    const tooLongCall = tooLongRow.message?.content?.[0];
    if (tooLongCall === undefined)
      throw new Error("Missing over-budget form call");
    tooLongCall.arguments = {
      html: `<form><fieldset><legend>${`too-long-form-marker${"x".repeat(700 * 1024)}`}</legend></fieldset></form>`,
    };
    lines[tooLongLine] = JSON.stringify(tooLongRow);
    await fs.writeFile(session.file, `${lines.join("\n")}\n`, { mode: 0o600 });

    const { forms } = await prepare(fixture, session);
    expect(forms.counts.total).toBe(8);
    expect(forms.items.map((item) => item.text)).toEqual([
      "included",
      "included",
      "included",
      "included",
      "included",
      "unreadable",
      "limit",
      "included",
    ]);
    expectQuestion(forms, "readable-before-limit", 0);
    expectQuestion(forms, "readable-after-limit", 0);
    expectNoQuestionText(forms, "unreadable-argument-marker");
    expectNoQuestionText(forms, "too-long-form-marker");
    await expectNotStored(fixture, "unreadable-argument-marker");
    await expectNotStored(fixture, "too-long-form-marker");
  });

  it("stores no question, option, or answer marker when text is off", async () => {
    const fixture = await project();
    const off = await fixture.cli(["text-off", "--project", fixture.clone]);
    expect(off.code).toBe(0);
    const marker = "text-off-question-option-answer-marker";
    const session = await fixture.writeSession({
      startedMs: Date.now() + 60_000,
      forms: [
        {
          question: `${marker}-question`,
          options: [`${marker}-option`],
          typed: `${marker}-answer`,
        },
      ],
    });
    const result = await fixture.prepare(session);
    if (result.state !== "prepared")
      throw new Error(`Expected prepared, got ${result.state}`);
    const forms = await fixture.questionForms(result);
    expectReason(forms, 0, "text-off");
    expectNoQuestionText(forms, marker);
    await expectNoRunLeak(fixture, result, marker);
  });

  it("keeps whether the timer sent an answer when text is off, and no text", async () => {
    const fixture = await project();
    const off = await fixture.cli(["text-off", "--project", fixture.clone]);
    expect(off.code).toBe(0);
    const marker = "timer-sent-marker";
    const session = await fixture.writeSession({
      startedMs: Date.now() + 60_000,
      forms: [
        {
          question: `${marker}-question`,
          options: [`${marker}-option`],
          typed: `${marker}-answer`,
          timedOut: true,
        },
      ],
    });
    const result = await fixture.prepare(session);
    if (result.state !== "prepared")
      throw new Error(`Expected prepared, got ${result.state}`);
    const forms = await fixture.questionForms(result);
    expectReason(forms, 0, "text-off");
    expect(forms.items[0]?.sentByTimer).toBe(true);
    expectNoQuestionText(forms, marker);
    await expectNoRunLeak(fixture, result, marker);
  });

  it("AC-027 shows three attempts on the record page and stores no new ledger field", async () => {
    const fixture = await project();
    const retry = {
      question: "retry-marker-question",
      options: ["retry-marker-option"],
    };
    const session = await fixture.writeSession({
      startedMs: Date.now() + 60_000,
      forms: [
        { ...retry, cancelled: true },
        { ...retry, cancelled: true },
        retry,
      ],
    });
    const prepared = await prepare(fixture, session);
    const html = await fs.readFile(
      prepared.result.viewPaths.reportHtml,
      "utf8",
    );
    expect(html).toContain("3 attempts");
    expect(html).toContain("Cancelled before in");

    const ledger = JSON.parse(
      await fs.readFile(prepared.result.viewPaths.ledger, "utf8"),
    ) as {
      questionForms?: { items: Array<Record<string, unknown>> };
    };
    const forms = ledger.questionForms;
    if (forms === undefined)
      throw new Error("Prepared ledger has no questionForms");
    expect(Object.keys(forms).sort()).toEqual([
      "counts",
      "items",
      "itemsOmitted",
      "project",
      "sessionsNotMeasured",
      "state",
    ]);
    expect(
      [...new Set(forms.items.flatMap((item) => Object.keys(item)))].sort(),
    ).toEqual(["at", "node", "openSeconds", "questions", "status", "text"]);
    expect(
      [
        ...new Set(
          forms.items.flatMap((item) =>
            (
              (item.questions as Array<Record<string, unknown>> | undefined) ??
              []
            ).flatMap((question) => Object.keys(question)),
          ),
        ),
      ].sort(),
    ).toEqual(["key", "options", "question", "shortened", "typed"]);
  });

  it("AC-028 and AC-030 keep forms without a legend as three separate questions", async () => {
    const fixture = await project();
    const id = randomUUID();
    const startedMs = Date.now() + 60_000;
    const rows: Record<string, unknown>[] = [
      {
        type: "session",
        version: 3,
        id,
        timestamp: new Date(startedMs).toISOString(),
        cwd: fixture.clone,
      },
    ];
    const formHtml = (question: string, options: string[]): string =>
      `<form><p>${question}</p><fieldset>${options
        .map(
          (option) =>
            `<label><input type="radio" name="choice" value="${option}"> ${option}</label>`,
        )
        .join("")}</fieldset></form>`;
    const forms = [
      {
        markup: formHtml("Which database?", ["Postgres", "SQLite"]),
        answer: null,
      },
      {
        markup: formHtml("Delete the old branch?", ["Yes", "No"]),
        answer: "Yes",
      },
      {
        markup: formHtml("Publish the package?", ["Yes", "No"]),
        answer: "Yes",
      },
    ];
    forms.forEach((form, index) => {
      const callId = `ask-${id}-${index}`;
      rows.push({
        type: "message",
        id: `msg-${callId}`,
        timestamp: new Date(startedMs + index * 2_000 + 1_000).toISOString(),
        message: {
          role: "assistant",
          content: [
            {
              type: "toolCall",
              id: callId,
              name: "ask",
              arguments: { html: form.markup },
            },
          ],
        },
      });
      rows.push({
        type: "message",
        id: `res-${callId}`,
        timestamp: new Date(startedMs + index * 2_000 + 1_100).toISOString(),
        message: {
          role: "toolResult",
          toolCallId: callId,
          toolName: "ask",
          isError: form.answer === null,
          details: {},
          content: [
            {
              type: "text",
              text:
                form.answer === null
                  ? "User cancelled the question."
                  : `User answers:\n${JSON.stringify({ choice: form.answer })}`,
            },
          ],
        },
      });
    });
    const file = path.join(fixture.sessionsRoot, `${id}.jsonl`);
    await fs.writeFile(
      file,
      rows.map((row) => `${JSON.stringify(row)}\n`).join(""),
      { mode: 0o600 },
    );
    const prepared = await prepare(fixture, { id, file });
    const report = await fs.readFile(
      prepared.result.viewPaths.reportHtml,
      "utf8",
    );
    const start = report.indexOf("<h3>Question forms</h3>");
    const end = report.indexOf("<h3>Decision records</h3>", start);
    const section = report.slice(start, end < 0 ? undefined : end);
    expect(section).toContain("3 questions in the forms with text.");
    expect(section).not.toContain("attempts");
    expect(section).not.toContain("asked again");
    expect(section).not.toContain("Similar questions");
  });

  it("keeps text off when reports are on but the project has no text choice", async () => {
    const fixture = await project(false);
    const session = await fixture.writeSession({
      startedMs: Date.now() + 60_000,
      forms: [
        {
          question: "no-choice-marker-question",
          options: ["no-choice-marker-option"],
          typed: "no-choice-marker-answer",
        },
      ],
    });
    const result = await fixture.prepare(session);
    if (result.state !== "prepared")
      throw new Error(`Expected prepared, got ${result.state}`);
    const forms = await fixture.questionForms(result);
    expectReason(forms, 0, "text-off");
    await expectNoRunLeak(fixture, result, "no-choice-marker");
  });

  it("records the settings project ID and shows its prefix in consent status", async () => {
    const fixture = await project();
    const identity = await identifyProject(
      fixture.clone,
      new AbortController().signal,
    );
    if (identity === null) throw new Error("Expected project identity");
    const choice = await currentChoice(fixture, identity.id);
    const session = await fixture.writeSession({
      startedMs: Date.now() + 60_000,
      forms: [{ question: "recorded-choice-marker", options: ["chosen"] }],
    });
    const prepared = await prepare(fixture, session);
    expectReason(prepared.forms, 0, "included");
    expectQuestion(prepared.forms, "recorded-choice-marker", 0);
    expect(prepared.forms.project).toEqual({
      id: choice.projectId,
      name: choice.name,
    });
    const status = await fixture.cli(["consent-status"]);
    expect(status.code).toBe(0);
    const statusPayload = JSON.parse(status.stdout) as {
      questionText?: Array<{ id: string; name: string; text: string }>;
    };
    expect(statusPayload.questionText).toContainEqual(
      expect.objectContaining({
        id: choice.projectId.slice(0, 12),
        name: choice.name,
        text: "on",
      }),
    );
  });
});
