import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  runRetrospectiveCli,
  type CliOutcome,
} from "../../../src/retrospective-cli";
import { readFolderIdentity } from "../../../src/retrospective/project-identity";
import {
  runRetrospective,
  type RunDeps,
  type RunResult,
} from "../../../src/retrospective/run";
import { SessionTracker } from "../../../src/services/SessionTracker";
import type { QuestionForms } from "../../../src/retrospective/question-forms";

const execFileAsync = promisify(execFile);

type TextForm = {
  question: string;
  options: string[];
  preselected?: number;
  chosen?: number;
  typed?: string;
  cancelled?: boolean;
  timedOut?: boolean;
};

export type TextProject = {
  home: string;
  consentPath: string;
  storeRoot: string;
  sessionsRoot: string;
  clone: string;
  cli(
    args: string[],
    answer?: string,
  ): Promise<CliOutcome & { written: string }>;
  writeSession(options: {
    folder?: string;
    startedMs?: number;
    parentId?: string;
    previousSessionFiles?: string[];
    copiedRows?: Array<Record<string, unknown>>;
    forms: TextForm[];
  }): Promise<{ id: string; file: string }>;
  prepare(
    session: { id: string; file: string },
    deps?: Partial<RunDeps>,
  ): Promise<RunResult>;
  questionForms(result: RunResult): Promise<QuestionForms>;
  filesHolding(text: string): Promise<string[]>;
  dispose(): Promise<void>;
};

export async function runGit(dir: string, args: string[]): Promise<void> {
  await execFileAsync("git", ["-C", dir, ...args], {
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1" },
  });
}

function line(value: unknown): string {
  return `${JSON.stringify(value)}\n`;
}

async function listFiles(root: string): Promise<string[]> {
  const found: string[] = [];
  const visit = async (dir: string): Promise<void> => {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await visit(full);
      else if (entry.isFile()) found.push(full);
    }
  };
  await visit(root);
  return found;
}

export async function createTextProject(
  options: { textOn?: boolean } = {},
): Promise<TextProject> {
  const home = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "ags-text-project-")),
  );
  await fs.chmod(home, 0o700);
  const clone = path.join(home, "project");
  const storeRoot = path.join(home, "store");
  const sessionsRoot = path.join(home, "sessions");
  const consentPath = path.join(
    home,
    "config",
    "agent-skills-standard",
    "retrospective-consent.json",
  );
  await fs.mkdir(clone);
  await fs.mkdir(sessionsRoot);
  await fs.mkdir(path.dirname(consentPath), { recursive: true, mode: 0o700 });
  await runGit(clone, ["init", "-b", "main"]);
  await fs.writeFile(path.join(clone, "README.md"), "made-up project\n");
  await runGit(clone, ["add", "README.md"]);
  await runGit(clone, [
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.invalid",
    "commit",
    "-m",
    "initial",
  ]);

  const cli = async (
    args: string[],
    answer = "yes",
  ): Promise<CliOutcome & { written: string }> => {
    let written = "";
    const outcome = await runRetrospectiveCli(args, {
      isTTY: true,
      ask: async () => answer,
      write: (text) => {
        written += text;
      },
      env: { ...process.env, XDG_CONFIG_HOME: path.join(home, "config") },
      platform: process.platform,
      home,
    });
    return { ...outcome, written };
  };

  const enabled = await cli([
    "enable",
    "--store-root",
    storeRoot,
    "--source-root",
    sessionsRoot,
    "--no-agent-records",
  ]);
  if (enabled.code !== 0)
    throw new Error(`Could not enable consent: ${enabled.stderr}`);
  if (options.textOn !== false) {
    const textOn = await cli(["text-on", "--project", clone]);
    if (textOn.code !== 0)
      throw new Error(`Could not enable question text: ${textOn.stderr}`);
  }

  const startFolder = await readFolderIdentity(clone);
  const project: TextProject = {
    home,
    consentPath,
    storeRoot,
    sessionsRoot,
    clone,
    cli,
    async writeSession(sessionOptions) {
      const id = randomUUID();
      const startedMs = sessionOptions.startedMs ?? Date.now() + 60_000;
      const first: Record<string, unknown> = {
        type: "session",
        version: 3,
        id,
        timestamp: new Date(startedMs).toISOString(),
        cwd: sessionOptions.folder ?? clone,
        ...(sessionOptions.parentId === undefined
          ? {}
          : { parentSession: sessionOptions.parentId }),
        ...(sessionOptions.previousSessionFiles === undefined
          ? {}
          : { previousSessionFiles: sessionOptions.previousSessionFiles }),
      };
      const rows: Record<string, unknown>[] = [
        first,
        ...(sessionOptions.copiedRows ?? []),
      ];
      for (const [index, form] of sessionOptions.forms.entries()) {
        const callId = `ask-${id}-${index}`;
        const timestamp = new Date(
          startedMs + index * 2_000 + 1_000,
        ).toISOString();
        const checked = form.preselected ?? 0;
        const html = `<form><fieldset><legend>${form.question}</legend>${form.options
          .map(
            (option, optionIndex) =>
              `<label><input type="radio" name="choice" value="option-${optionIndex}"${optionIndex === checked ? " checked" : ""}> ${option}</label>`,
          )
          .join(
            "",
          )}</fieldset>${form.typed === undefined ? "" : `<label>Answer <input type="text" name="typed" value="${form.typed}"></label>`}</form>`;
        rows.push({
          type: "message",
          id: `msg-${callId}`,
          timestamp,
          message: {
            role: "assistant",
            content: [
              {
                type: "toolCall",
                id: callId,
                name: "ask",
                arguments: { html },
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
            isError: form.cancelled ?? false,
            details:
              form.timedOut === true
                ? {
                    answers: [
                      {
                        key: "choice",
                        value: `option-${form.chosen ?? checked}`,
                      },
                    ],
                    timedOut: true,
                  }
                : {},
            content: [
              {
                type: "text",
                text: `User answers:\n${JSON.stringify({
                  choice: `option-${form.chosen ?? checked}`,
                  ...(form.typed === undefined ? {} : { typed: form.typed }),
                })}`,
              },
            ],
          },
        });
      }
      const file = path.join(sessionsRoot, `${id}.jsonl`);
      await fs.writeFile(file, rows.map(line).join(""), { mode: 0o600 });
      return { id, file };
    },
    async prepare(session, deps = {}) {
      const defaults: RunDeps = {
        tracker: new SessionTracker(),
        workspace: clone,
        consentPath,
        hostEnv: { PI_SESSION_FILE: session.file, PI_SESSION_ID: session.id },
        startFolder,
      };
      return await runRetrospective(
        { ...defaults, ...deps },
        new AbortController().signal,
      );
    },
    async questionForms(result) {
      if (result.state !== "prepared" && result.state !== "already-prepared") {
        throw new Error(`Run did not prepare: ${result.state}`);
      }
      const ledger = JSON.parse(
        await fs.readFile(result.viewPaths.ledger, "utf8"),
      ) as { questionForms: QuestionForms };
      return ledger.questionForms;
    },
    async filesHolding(text) {
      const files = await listFiles(storeRoot);
      const matches: string[] = [];
      for (const file of files) {
        if ((await fs.readFile(file)).includes(text))
          matches.push(path.relative(storeRoot, file));
      }
      return matches.sort();
    },
    async dispose() {
      await fs.rm(home, { recursive: true, force: true });
    },
  };
  return project;
}
