import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { buildServer } from "../src/server";
import { SessionTracker } from "../src/services/SessionTracker";
import {
  prepareRetrospective,
  prepareRetrospectiveIndex,
} from "../src/tools/retrospective";
import type { ToolContext } from "../src/tools";
import { acquirePreparation } from "../src/retrospective/store";
import { evidenceCheckpointId } from "../src/retrospective/run";
import { readFolderIdentity } from "../src/retrospective/project-identity";
import {
  createTextProject,
  runGit,
} from "./fixtures/retrospective/text-project";

const base = {
  mode: "native" as const,
  nodes: [
    {
      key: { hostId: "local", sessionId: "session-main" },
      parent: null,
      disposition: "local-allowed",
      format: "omp",
      state: "read",
    },
  ],
  evidence: { stable: true },
  unlinked: 0,
};

type ConsentEvidence = Parameters<typeof evidenceCheckpointId>[0] & {
  grantId?: string;
  textRules?: Array<{
    text: string;
    projectId: string | null;
    choiceId: string | null;
  }>;
};

function checkpoint(extra: Partial<ConsentEvidence> = {}): string {
  return evidenceCheckpointId({ ...base, ...extra } as Parameters<
    typeof evidenceCheckpointId
  >[0]);
}

// These start real Git and Node processes, so the global 5 s default is too
// tight on shared CI runners.
vi.setConfig({ testTimeout: 30_000 });

describe("question-text consent evidence", () => {
  it("changes when the consent grant changes", () => {
    expect(checkpoint({ grantId: "grant-a" })).not.toBe(
      checkpoint({ grantId: "grant-b" }),
    );
  });

  it.each([
    ["included", "text-off"],
    ["included", "started-earlier"],
    ["included", "project-unknown"],
    ["included", "another-project"],
    ["included", "folder-changed"],
    ["included", "moved"],
  ])("distinguishes a session text rule change: %s -> %s", (before, after) => {
    expect(
      checkpoint({
        grantId: "grant-a",
        textRules: [
          { text: before, projectId: "project-a", choiceId: "choice-a" },
        ],
      }),
    ).not.toBe(
      checkpoint({
        grantId: "grant-a",
        textRules: [
          { text: after, projectId: "project-a", choiceId: "choice-a" },
        ],
      }),
    );
  });

  it("distinguishes a project choice even when the refusal reason is unchanged", () => {
    expect(
      checkpoint({
        grantId: "grant-a",
        textRules: [
          {
            text: "started-earlier",
            projectId: "project-a",
            choiceId: "choice-a",
          },
        ],
      }),
    ).not.toBe(
      checkpoint({
        grantId: "grant-a",
        textRules: [
          {
            text: "started-earlier",
            projectId: "project-a",
            choiceId: "choice-b",
          },
        ],
      }),
    );
  });

  it("distinguishes project identity even when no text is allowed", () => {
    expect(
      checkpoint({
        grantId: "grant-a",
        textRules: [
          { text: "another-project", projectId: "project-a", choiceId: null },
        ],
      }),
    ).not.toBe(
      checkpoint({
        grantId: "grant-a",
        textRules: [
          { text: "another-project", projectId: "project-b", choiceId: null },
        ],
      }),
    );
  });

  it("distinguishes each session rule in ordered multi-session evidence", () => {
    expect(
      checkpoint({
        grantId: "grant-a",
        textRules: [
          { text: "included", projectId: "project-a", choiceId: "choice-a" },
          { text: "another-project", projectId: "project-b", choiceId: null },
        ],
      }),
    ).not.toBe(
      checkpoint({
        grantId: "grant-a",
        textRules: [
          { text: "another-project", projectId: "project-b", choiceId: null },
          { text: "included", projectId: "project-a", choiceId: "choice-a" },
        ],
      }),
    );
  });

  it("keeps identical evidence stable and distinguishes a changed choice", () => {
    const input: Partial<ConsentEvidence> = {
      grantId: "grant-a",
      textRules: [
        { text: "included", projectId: "project-a", choiceId: "choice-a" },
      ],
    };
    expect(checkpoint(input)).toBe(checkpoint(input));
    expect(
      checkpoint({
        grantId: "grant-a",
        textRules: [
          { text: "text-off", projectId: "project-a", choiceId: "choice-a" },
        ],
      }),
    ).not.toBe(
      checkpoint({
        grantId: "grant-a",
        textRules: [
          { text: "text-off", projectId: "project-a", choiceId: "choice-b" },
        ],
      }),
    );
  });
});
describe("question text storage and consent", () => {
  it("stores question, selected option and own answer only in the ledger and HTML", async () => {
    const project = await createTextProject();
    const marker = "MADE-UP-QUESTION-MARKER";
    const optionMarker = "MADE-UP-OPTION-MARKER";
    const answerMarker = "MADE-UP-ANSWER-MARKER";
    try {
      const session = await project.writeSession({
        forms: [
          {
            question: marker,
            options: ["Option one", optionMarker],
            chosen: 1,
            typed: answerMarker,
          },
        ],
      });
      const result = await project.prepare(session);
      expect(result.state).toBe("prepared");
      if (result.state !== "prepared") return;
      const stored = JSON.stringify(await project.questionForms(result));
      const markers = [marker, optionMarker, answerMarker];
      for (const value of markers) expect(stored).toContain(value);

      const held = await project.filesHolding(marker);
      expect(held).toHaveLength(2);
      expect(held.map((item) => path.basename(item)).sort()).toEqual([
        "ledger.json",
        "report.html",
      ]);
      for (const name of held) {
        const content = await fs.readFile(
          path.join(project.storeRoot, name),
          "utf8",
        );
        const stat = await fs.stat(path.join(project.storeRoot, name));
        expect(stat.mode & 0o777).toBe(0o600);
        for (const value of markers) expect(content).toContain(value);
      }
      const summary = await fs.readFile(result.viewPaths.summary, "utf8");
      const resultText = JSON.stringify(result);
      for (const value of markers) {
        expect(summary).not.toContain(value);
        expect(resultText).not.toContain(value);
      }

      const context = {
        projectRoot: project.clone,
        tracker: new SessionTracker(),
        consentPath: project.consentPath,
        hostEnv: { PI_SESSION_FILE: session.file, PI_SESSION_ID: session.id },
        startFolder: await readFolderIdentity(project.clone),
        transport: "stdio",
      } as unknown as ToolContext;
      const tool = await prepareRetrospective(context);
      const toolText = JSON.stringify(tool);
      const command = await project.cli(["prepare", "--session", session.file]);
      expect(command.code).toBe(0);
      for (const value of markers) {
        expect(toolText).not.toContain(value);
        expect(command.stdout + command.stderr + command.written).not.toContain(
          value,
        );
      }
    } finally {
      await project.dispose();
    }
  });

  it.each([
    ["afterSnapshot", "text-off", "failed"],
    ["beforePublish", "text-off", "failed"],
    ["afterSnapshot", "another-project", "failed"],
    ["beforePublish", "another-project", "failed"],
    ["afterSnapshot", "off-and-on", "failed"],
    ["beforePublish", "off-and-on", "failed"],
    ["afterSnapshot", "disable", "disabled"],
    ["beforePublish", "disable", "disabled"],
  ] as const)(
    "does not publish after %s consent change: %s",
    async (hook, change, expectedState) => {
      const project = await createTextProject();
      const marker = `NO-STORE-${hook}-${change}`;
      try {
        const session = await project.writeSession({
          forms: [{ question: marker, options: ["yes", "no"], chosen: 0 }],
        });
        let changed = false;
        const applyChange = async (): Promise<void> => {
          if (changed) return;
          changed = true;
          if (change === "another-project") {
            const other = path.join(project.home, "other-project");
            await runGit(project.home, ["clone", project.clone, other]);
            const outcome = await project.cli(["text-on", "--project", other]);
            expect(outcome.code).toBe(0);
          } else if (change === "off-and-on") {
            expect(
              (await project.cli(["text-off", "--project", project.clone]))
                .code,
            ).toBe(0);
            expect(
              (await project.cli(["text-on", "--project", project.clone])).code,
            ).toBe(0);
          } else if (change === "text-off") {
            expect(
              (await project.cli(["text-off", "--project", project.clone]))
                .code,
            ).toBe(0);
          } else {
            expect((await project.cli([change])).code).toBe(0);
          }
        };
        const result = await project.prepare(session, {
          ...(hook === "afterSnapshot"
            ? { afterSnapshot: applyChange }
            : { beforePublish: applyChange }),
        });
        expect(result.state).toBe(expectedState);
        if (expectedState === "failed" && result.state === "failed") {
          expect(result.code).toBe("CONSENT_CHANGED");
        }
        expect(await project.filesHolding(marker)).toEqual([]);
      } finally {
        await project.dispose();
      }
    },
  );

  it("rejects a source whose first-row folder or start time changed after snapshot", async () => {
    for (const field of ["folder", "timestamp"] as const) {
      const project = await createTextProject();
      const marker = `SOURCE-CHANGE-${field}`;
      try {
        const session = await project.writeSession({
          forms: [{ question: marker, options: ["one"], chosen: 0 }],
        });
        const original = await fs.readFile(session.file, "utf8");
        const rows = original.split("\n");
        const first = JSON.parse(rows[0]) as Record<string, unknown>;
        if (field === "folder") {
          const folder = String(first.cwd);
          first.cwd = `${folder.slice(0, -1)}${folder.endsWith("x") ? "y" : "x"}`;
        } else {
          first.timestamp = new Date(
            Date.parse(String(first.timestamp)) + 10_000,
          ).toISOString();
        }
        rows[0] = JSON.stringify(first);
        const changed = rows.join("\n");
        expect(Buffer.byteLength(changed)).toBe(Buffer.byteLength(original));
        const result = await project.prepare(session, {
          afterSnapshot: async () => fs.writeFile(session.file, changed),
        });
        expect(result.state).toBe("failed");
        if (result.state === "failed")
          expect(result.code).toBe("SOURCE_CHANGED");
        expect(await project.filesHolding(marker)).toEqual([]);
      } finally {
        await project.dispose();
      }
    }
  });

  it("passes the captured start-folder identity from buildServer through the tool", async () => {
    const runTool = async (
      mode: "own" | "other" | "missing",
    ): Promise<string> => {
      const project = await createTextProject();
      try {
        const session = await project.writeSession({
          forms: [
            { question: "START-FOLDER-MARKER", options: ["yes"], chosen: 0 },
          ],
        });
        let startFolder: Awaited<ReturnType<typeof readFolderIdentity>> | null;
        if (mode === "own") {
          startFolder = await readFolderIdentity(project.clone);
        } else if (mode === "other") {
          const other = path.join(project.home, "not-start-folder");
          await fs.mkdir(other);
          startFolder = await readFolderIdentity(other);
        } else {
          startFolder = null;
        }

        const server = await buildServer(
          {
            projectRoot: project.clone,
            skillsDir: null,
            setup: { kind: "ready" },
          },
          {
            transport: "stdio",
            consentPath: project.consentPath,
            hostEnv: {
              PI_SESSION_FILE: session.file,
              PI_SESSION_ID: session.id,
            },
            ...(mode === "missing" ? {} : { startFolder }),
          },
        );
        interface RegisteredPrepareTool {
          handler(args: Record<string, unknown>): Promise<{
            content: Array<{ text: string }>;
            isError?: boolean;
          }>;
        }
        const tool = (
          server as unknown as {
            _registeredTools: Record<string, RegisteredPrepareTool>;
          }
        )._registeredTools.prepare_retrospective;
        const response = await tool.handler({});
        expect(response.isError).toBeUndefined();
        const ledgerPath =
          response.content[0]?.text.match(/- Ledger: (.+)/)?.[1];
        if (!ledgerPath)
          throw new Error("Tool did not return its ledger path.");
        const ledger = JSON.parse(await fs.readFile(ledgerPath, "utf8")) as {
          questionForms: { items: Array<{ text?: string }> };
        };
        return JSON.stringify(ledger.questionForms);
      } finally {
        await project.dispose();
      }
    };

    const own = await runTool("own");
    expect(own).toContain("included");
    expect(own).toContain("START-FOLDER-MARKER");
    expect(await runTool("other")).toContain("folder-changed");
    expect(await runTool("missing")).toContain("folder-changed");
  });

  it("returns RUN_ACTIVE immediately for the same unfinished evidence and releases the consent lock", async () => {
    const project = await createTextProject();
    try {
      const session = await project.writeSession({
        forms: [
          { question: "UNFINISHED-CLAIM-MARKER", options: ["one"], chosen: 0 },
        ],
      });
      const first = await project.prepare(session);
      expect(first.state).toBe("prepared");
      if (first.state !== "prepared") return;
      const runId = first.artifactId.replace(/\.summary$/, "");
      let checkpointId: string | undefined;
      for (const relative of await project.filesHolding("checkpointId")) {
        const raw = await fs.readFile(
          path.join(project.storeRoot, relative),
          "utf8",
        );
        const parsed = JSON.parse(raw) as {
          entries?: Array<{ runId?: string; checkpointId?: string }>;
        };
        checkpointId = parsed.entries?.find(
          (entry) => entry.runId === runId,
        )?.checkpointId;
        if (checkpointId) break;
      }
      if (!checkpointId) throw new Error("Published run checkpoint not found.");
      await fs.rm(project.storeRoot, { recursive: true, force: true });
      const access = await acquirePreparation(
        project.storeRoot,
        { hostId: "local", sessionId: session.id },
        checkpointId,
        { layout: "v2" },
      );
      expect(access.role).toBe("owner");
      const started = performance.now();
      const active = await project.prepare(session);
      expect(performance.now() - started).toBeLessThan(1_000);
      expect(active).toMatchObject({ state: "failed", code: "RUN_ACTIVE" });
      const off = await project.cli(["text-off", "--project", project.clone]);
      expect(off.code).toBe(0);
    } finally {
      await project.dispose();
    }
  });

  it("returns prompt lock guidance for CLI and both tools without a real wait", async () => {
    const project = await createTextProject();
    const session = await project.writeSession({
      forms: [{ question: "LOCK-MARKER", options: ["one"], chosen: 0 }],
    });
    const lockPath = `${project.consentPath}.lock`;
    const lock = JSON.stringify({
      token: "held",
      at: new Date().toISOString(),
    });
    await fs.writeFile(lockPath, lock, { mode: 0o600 });
    let now = 0;
    const clock = vi
      .spyOn(performance, "now")
      .mockImplementation(() => (now += 6_000));
    const expected = `Nothing was stored: another AGS process is using the retrospective settings. Please try again. If this stays so after all AGS processes have stopped, the user can delete this file: ${lockPath}`;
    try {
      const command = await project.cli(["prepare", "--session", session.file]);
      expect(command.written).toContain(expected);
      const context = {
        projectRoot: project.clone,
        tracker: new SessionTracker(),
        consentPath: project.consentPath,
        hostEnv: { PI_SESSION_FILE: session.file, PI_SESSION_ID: session.id },
        startFolder: await readFolderIdentity(project.clone),
        transport: "stdio",
      } as unknown as ToolContext;
      const tool = await prepareRetrospective(context);
      expect(tool.content[0]?.text).toBe(expected);
      const index = await prepareRetrospectiveIndex(context);
      expect(index.content[0]?.text).toBe(expected);

      const textOff = await project.cli([
        "text-off",
        "--project",
        project.clone,
      ]);
      expect(textOff.written).toContain(
        `Nothing changed: another AGS process is using the retrospective settings. Please try again. If this stays so after all AGS processes have stopped, the user can delete this file: ${lockPath}`,
      );
      expect(await fs.readFile(lockPath, "utf8")).toBe(lock);
    } finally {
      clock.mockRestore();
      await project.dispose();
    }
  });
});
