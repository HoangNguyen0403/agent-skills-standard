import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  isRetrospectiveInvocation,
  runRetrospectiveCli,
  runRetrospectiveCliFromProcess,
  USAGE,
  type CliIo,
} from "../src/retrospective-cli";
import {
  CONSENT_TEXT,
  CONSENT_TEXT_VERSION,
  consentFilePath,
  readConsent,
  writeConsent,
} from "../src/retrospective/consent";
import { identifyProject } from "../src/retrospective/project-identity";
import {
  createTextProject,
  type TextProject,
} from "./fixtures/retrospective/text-project";
import {
  whileNobodyPublishes,
  withSessionLock,
} from "../src/retrospective/store";
/**
 * Behavioral tests for the packaged retrospective CLI.
 *
 * Every assertion is about what a person at a terminal observes: exit code,
 * stdout JSON and stderr. Nothing reads the CLI's source text.
 * The binary must be built first:
 *   pnpm --filter agent-skills-standard-mcp build
 */

const CLI_PATH = fileURLToPath(new URL("../dist/index.js", import.meta.url));

const PACKAGE_ROOT = fileURLToPath(new URL("..", import.meta.url));

/**
 * Build the packaged CLI for every suite run so no change to a build input,
 * including copied resources or package configuration, can reuse stale output.
 */
async function ensureBuiltCli(): Promise<void> {
  const build = spawnSync("pnpm", ["run", "build"], {
    cwd: PACKAGE_ROOT,
    encoding: "utf8",
    timeout: 300_000,
    maxBuffer: 8 * 1024 * 1024,
    shell: process.platform === "win32",
  });
  if (build.error) throw build.error;
  if (build.status !== 0)
    throw new Error(
      `The packaged CLI could not be built (exit ${String(build.status)}):\n${(
        build.stderr ?? ""
      ).slice(-2_000)}`,
    );
  const rebuilt = await fs.stat(CLI_PATH).catch(() => null);
  if (rebuilt === null)
    throw new Error(`The build did not produce the CLI at ${CLI_PATH}.`);
}

const temporaryRoots: string[] = [];

type CliRun = { status: number | null; stdout: string; stderr: string };

function runCliAsync(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): Promise<CliRun> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [CLI_PATH, "retrospective", ...args],
      {
        timeout: 60_000,
        env,
      },
    );
    const stdout: string[] = [];
    const stderr: string[] = [];
    child.stdout
      .setEncoding("utf8")
      .on("data", (chunk: string) => stdout.push(chunk));
    child.stderr
      .setEncoding("utf8")
      .on("data", (chunk: string) => stderr.push(chunk));
    child.on("error", reject);
    child.on("close", (status) =>
      resolve({ status, stdout: stdout.join(""), stderr: stderr.join("") }),
    );
  });
}

async function startBuiltServer(
  cwd: string,
  home: string,
  session: { id: string; file: string },
  stderrChunks: string[],
): Promise<{ client: Client; stderrEnded: Promise<void> }> {
  const config = path.join(home, "config");
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [CLI_PATH],
    cwd,
    stderr: "pipe",
    env: {
      ...process.env,
      HOME: home,
      XDG_CONFIG_HOME: config,
      APPDATA: config,
      MCP_TRANSPORT: "stdio",
      PI_SESSION_FILE: session.file,
      PI_SESSION_ID: session.id,
    },
  });
  const stderr = transport.stderr;
  if (!stderr) throw new Error("Built server stderr was not piped.");
  const stderrEnded = new Promise<void>((resolve) =>
    stderr.once("end", resolve),
  );
  stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderrChunks.push(chunk);
  });
  const client = new Client(
    { name: "retrospective-built-server-test", version: "1.0.0" },
    { capabilities: {} },
  );
  await client.connect(transport);
  return { client, stderrEnded };
}

async function appendTrackedCall(
  file: string,
  tool: string,
  callId: string,
  before: number,
  after: number,
): Promise<void> {
  await fs.appendFile(
    file,
    [
      JSON.stringify({
        type: "message",
        id: `msg-${callId}`,
        timestamp: new Date(before - 50).toISOString(),
        message: {
          role: "assistant",
          content: [
            { type: "toolCall", id: callId, name: tool, arguments: {} },
          ],
        },
      }),
      JSON.stringify({
        type: "message",
        id: `res-${callId}`,
        timestamp: new Date(after + 50).toISOString(),
        message: {
          role: "toolResult",
          toolCallId: callId,
          toolName: tool,
          content: [{ type: "text", text: "ok" }],
        },
      }),
      "",
    ].join("\n"),
  );
}

async function bindServerSession(
  client: Client,
  session: { file: string },
): Promise<void> {
  const before = Date.now();
  await client.callTool({ name: "list_categories", arguments: {} });
  const after = Date.now();
  await appendTrackedCall(
    session.file,
    "list_categories",
    "bind-categories",
    before,
    after,
  );
}

function responseText(result: {
  content?: Array<{ type: string; text?: string }>;
}): string {
  return (result.content ?? [])
    .filter((block) => block.type === "text")
    .map((block) => block.text ?? "")
    .join("\n");
}

function runCli(args: readonly string[]): CliRun {
  const result = spawnSync(
    process.execPath,
    [CLI_PATH, "retrospective", ...args],
    {
      encoding: "utf8",
      timeout: 60_000,
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env },
    },
  );
  if (result.error) throw result.error;
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

async function temporaryDirectory(mode?: number): Promise<string> {
  const base = await fs.realpath(os.tmpdir());
  const directory = await fs.mkdtemp(path.join(base, "ags-retro-cli-"));
  temporaryRoots.push(directory);
  if (mode !== undefined) await fs.chmod(directory, mode);
  return directory;
}

function makeBuiltEnv(project: TextProject): NodeJS.ProcessEnv {
  const config = path.join(project.home, "config");
  return {
    ...process.env,
    HOME: project.home,
    XDG_CONFIG_HOME: config,
    APPDATA: config,
  };
}

beforeAll(async () => {
  await ensureBuiltCli();
}, 300_000);

afterAll(async () => {
  await Promise.all(
    temporaryRoots.map((directory) =>
      fs.rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("retrospective CLI usage errors", () => {
  it("exits 2 with usage on stdout-free stderr when no command is given", () => {
    const run = runCli([]);
    expect(run.status).toBe(2);
    expect(run.stdout).toBe("");
    expect(run.stderr).toContain("Usage:");
  });

  it("exits 2 for an unknown command and prints no stdout", () => {
    const run = runCli(["publish"]);
    expect(run.status).toBe(2);
    expect(run.stdout).toBe("");
    expect(run.stderr).toContain("Unknown command.");
  });
  it("fails removed commands as unknown commands with exit code 2", () => {
    const expectedStderr = `Unknown command.\n\n${USAGE}\n`;
    for (const command of ["status", "paths", "delete"]) {
      const run = runCli([command]);
      expect(run.status).toBe(2);
      expect(run.stdout).toBe("");
      expect(run.stderr).toBe(expectedStderr);
    }
  });

  it("exits 2 for an unknown option", () => {
    const run = runCli(["disable", "--nope"]);
    expect(run.status).toBe(2);
    expect(run.stdout).toBe("");
  });

  it("requires exactly one of --manifest or --session for prepare", () => {
    expect(runCli(["prepare"]).status).toBe(2);
    expect(
      runCli(["prepare", "--manifest", "/a", "--session", "/b"]).status,
    ).toBe(2);
  });

  it("exits 2 for a flag that belongs to another command", () => {
    const run = runCli(["disable", "--store-root", "/tmp/x"]);
    expect(run.status).toBe(2);
    expect(run.stdout).toBe("");
  });

  it("prints usage to stdout and exits 0 for --help", () => {
    const run = runCli(["--help"]);
    expect(run.status).toBe(0);
    expect(run.stderr).toBe("");
    expect(run.stdout).toContain("agent-skills-standard-mcp retrospective");
    expect(run.stdout).toContain("must not be invoked automatically");
  });
});

describe("isRetrospectiveInvocation", () => {
  it("recognizes retrospective subcommand at argv[2]", () => {
    expect(
      isRetrospectiveInvocation([
        "node",
        "index.js",
        "retrospective",
        "enable",
      ]),
    ).toBe(true);
    expect(isRetrospectiveInvocation(["node", "index.js"])).toBe(false);
    expect(isRetrospectiveInvocation(["node", "index.js", "--foo"])).toBe(
      false,
    );
    expect(
      isRetrospectiveInvocation(["node", "index.js", "retrospectives"]),
    ).toBe(false);
  });
});

describe("runRetrospectiveCliFromProcess dispatch", () => {
  it("consent-status returns disabled JSON with exit code 0", async () => {
    const tempHome = await temporaryDirectory();
    const tempConfig = path.join(tempHome, "config");
    await fs.mkdir(tempConfig, { recursive: true });
    const originalHome = process.env.HOME;
    const originalXdg = process.env.XDG_CONFIG_HOME;
    const stdoutChunks: string[] = [];
    const originalStdoutWrite = process.stdout.write;
    process.env.HOME = tempHome;
    process.env.XDG_CONFIG_HOME = tempConfig;
    process.stdout.write = ((chunk: string | Uint8Array) => {
      stdoutChunks.push(String(chunk));
      return true;
    }) as typeof process.stdout.write;
    try {
      const code = await runRetrospectiveCliFromProcess(["consent-status"]);
      expect(code).toBe(0);
      const output = JSON.parse(stdoutChunks.join("").trim());
      expect(output).toEqual({
        schemaVersion: 1,
        state: "disabled",
        reason: "missing",
      });
    } finally {
      process.stdout.write = originalStdoutWrite;
      if (originalHome !== undefined) process.env.HOME = originalHome;
      else delete process.env.HOME;
      if (originalXdg !== undefined) process.env.XDG_CONFIG_HOME = originalXdg;
      else delete process.env.XDG_CONFIG_HOME;
    }
  });
});

describe("retrospective CLI consent commands", () => {
  type TestHarness = {
    tempHome: string;
    tempConfig: string;
    storeDir: string;
    sourceDir: string;
    targetConsentPath: string;
    createIo: (overrides?: Partial<CliIo>) => {
      io: CliIo;
      getWritten: () => string;
    };
  };

  async function setupHarness(): Promise<TestHarness> {
    const tempHome = await temporaryDirectory();
    const tempConfig = path.join(tempHome, "custom-config");
    await fs.mkdir(tempConfig, { recursive: true });
    const storeDir = path.join(tempHome, "store");
    await fs.mkdir(storeDir, { recursive: true, mode: 0o700 });
    const sourceDir = path.join(tempHome, "sessions");
    await fs.mkdir(sourceDir, { recursive: true });
    const targetConsentPath = consentFilePath(
      { XDG_CONFIG_HOME: tempConfig },
      process.platform,
      tempHome,
    );

    const createIo = (overrides?: Partial<CliIo>) => {
      let written = "";
      const io: CliIo = {
        isTTY: true,
        ask: async () => "yes",
        write: (text: string) => {
          written += text;
        },
        env: { XDG_CONFIG_HOME: tempConfig },
        platform: process.platform,
        home: tempHome,
        ...overrides,
      };
      return { io, getWritten: () => written };
    };

    return {
      tempHome,
      tempConfig,
      storeDir,
      sourceDir,
      targetConsentPath,
      createIo,
    };
  }

  it("enable with isTTY: false -> code 1, TTY_REQUIRED, and no file exists afterwards", async () => {
    const { storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    const { io } = createIo({ isTTY: false });
    const outcome = await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      io,
    );
    expect(outcome.code).toBe(1);
    expect(JSON.parse(outcome.stderr)).toEqual({
      schemaVersion: 1,
      error: { code: "TTY_REQUIRED" },
    });
    expect(outcome.stdout).toBe("");
    const exists = await fs
      .access(targetConsentPath)
      .then(() => true)
      .catch(() => false);
    expect(exists).toBe(false);
  });

  it("enable with TTY and ask returning yes -> code 0, file exists, consent-status reports enabled", async () => {
    const { storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    const { io } = createIo({ isTTY: true, ask: async () => "yes" });
    const outcome = await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      io,
    );
    expect(outcome.code).toBe(0);
    expect(outcome.stdout).toBe('{"schemaVersion":1,"enabled":true}\n');
    expect(outcome.stderr).toBe("");
    const exists = await fs
      .access(targetConsentPath)
      .then(() => true)
      .catch(() => false);
    expect(exists).toBe(true);

    const statusOutcome = await runRetrospectiveCli(["consent-status"], io);
    expect(statusOutcome.code).toBe(0);
    expect(JSON.parse(statusOutcome.stdout)).toEqual({
      schemaVersion: 1,
      state: "enabled",
      storeRoot: storeDir,
      allowedSourceRoots: [sourceDir],
      allowedAgentRecordRoots: [],
      questionText: [],
    });
  });

  it("tells an accepted version 6 or 7 what is newer, and says nothing under version 8", async () => {
    const { storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    const { io } = createIo({ isTTY: true, ask: async () => "yes" });
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      io,
    );

    const current = await readConsent(targetConsentPath);
    if (current.state !== "enabled")
      throw new Error("expected enabled consent");
    const statusOf = async (version: "6" | "7" | "8"): Promise<unknown> => {
      if (version === "8") {
        await writeConsent(current.record, targetConsentPath);
      } else {
        const earlier = { ...current.record, consentTextVersion: version };
        delete earlier.grantId;
        delete earlier.textChoices;
        await fs.writeFile(targetConsentPath, JSON.stringify(earlier), {
          mode: 0o600,
        });
      }
      const outcome = await runRetrospectiveCli(
        ["consent-status"],
        createIo().io,
      );
      expect(outcome.code).toBe(0);
      return JSON.parse(outcome.stdout);
    };

    expect(await statusOf("6")).toMatchObject({
      state: "enabled",
      notice:
        "Prompt counts, finish checks and question forms need the new consent text; run ags retrospective enable.",
    });
    expect(await statusOf("7")).toMatchObject({
      state: "enabled",
      notice:
        "Question forms need the new consent text; run ags retrospective enable.",
    });
    const current8 = (await statusOf("8")) as Record<string, unknown>;
    expect(current8.state).toBe("enabled");
    expect("notice" in current8).toBe(false);
  });

  it("refuses --since with --session and stores nothing", async () => {
    const { storeDir, sourceDir, createIo } = await setupHarness();
    const { io } = createIo({ isTTY: true, ask: async () => "yes" });
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      io,
    );

    const outcome = await runRetrospectiveCli(
      [
        "prepare",
        "--since",
        "2026-12-01",
        "--session",
        path.join(sourceDir, "no-such-session.jsonl"),
      ],
      createIo().io,
    );
    expect(outcome.code).toBe(2);
    expect(outcome.stderr).toContain("--since works only with --finished.");
    const stored = await fs
      .readdir(storeDir, { recursive: true })
      .catch(() => [] as string[]);
    expect(stored.some((file) => file.endsWith("report.html"))).toBe(false);
    expect(stored.some((file) => file.endsWith("summary.md"))).toBe(false);
  });

  it("names every enable with its own grant, because the grant is evidence", async () => {
    const { storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    const { io } = createIo({ isTTY: true, ask: async () => "yes" });
    const grantOf = async (): Promise<string> => {
      const consent = await readConsent(targetConsentPath);
      if (consent.state !== "enabled")
        throw new Error("expected enabled consent");
      return consent.record.grantId;
    };

    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      io,
    );
    const first = await grantOf();
    // The same answers a second time: a new grant, not the same one.
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      io,
    );
    const second = await grantOf();

    for (const grant of [first, second])
      expect(grant).toMatch(/^[0-9a-f]{32}$/);
    expect(second).not.toBe(first);
  });

  it("consents to repeatable agent-record roots and reports them in status", async () => {
    const { tempHome, storeDir, sourceDir, createIo } = await setupHarness();
    const firstRoot = path.join(tempHome, "agents-one");
    const secondRoot = path.join(tempHome, "agents-two");
    await fs.mkdir(firstRoot);
    await fs.mkdir(secondRoot);
    const { io, getWritten } = createIo();

    const enabled = await runRetrospectiveCli(
      [
        "enable",
        "--store-root",
        storeDir,
        "--source-root",
        sourceDir,
        "--agent-record-root",
        firstRoot,
        "--agent-record-root",
        secondRoot,
      ],
      io,
    );
    const status = await runRetrospectiveCli(["consent-status"], io);

    expect(enabled.code).toBe(0);
    expect(getWritten()).toContain(
      "Allowed agent-record roots (read after consent):",
    );
    expect(JSON.parse(status.stdout).allowedAgentRecordRoots).toEqual([
      firstRoot,
      secondRoot,
    ]);
  });

  it("--no-agent-records stores an empty list and rejects a combined root flag", async () => {
    const { tempHome, storeDir, sourceDir, createIo } = await setupHarness();
    const agentRoot = path.join(tempHome, "agents");
    await fs.mkdir(agentRoot);
    const { io } = createIo();

    const enabled = await runRetrospectiveCli(
      [
        "enable",
        "--store-root",
        storeDir,
        "--source-root",
        sourceDir,
        "--no-agent-records",
      ],
      io,
    );
    const rejected = await runRetrospectiveCli(
      [
        "enable",
        "--store-root",
        storeDir,
        "--source-root",
        sourceDir,
        "--agent-record-root",
        agentRoot,
        "--no-agent-records",
      ],
      io,
    );

    expect(enabled.code).toBe(0);
    expect(rejected.code).toBe(2);
    expect(
      JSON.parse((await runRetrospectiveCli(["consent-status"], io)).stdout)
        .allowedAgentRecordRoots,
    ).toEqual([]);
  });

  it("proposes the Paseo default only when it is a real directory", async () => {
    const { tempHome, storeDir, sourceDir, createIo } = await setupHarness();
    const agentRoot = path.join(tempHome, ".paseo", "agents");
    await fs.mkdir(agentRoot, { recursive: true });
    const { io } = createIo();

    const enabled = await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      io,
    );
    const status = await runRetrospectiveCli(["consent-status"], io);

    expect(enabled.code).toBe(0);
    expect(JSON.parse(status.stdout).allowedAgentRecordRoots).toEqual([
      agentRoot,
    ]);
  });

  it.each([
    ["the folder", ["folder"], ".paseo/agents"],
    ["only the database", ["database"], ".paseo/paseo.db"],
    ["both, and the folder wins", ["folder", "database"], ".paseo/agents"],
    ["neither", [], null],
    ["a link named paseo.db", ["link"], null],
    ["a folder named paseo.db", ["named-folder"], null],
  ] as const)("proposes for %s", async (_, present, proposed) => {
    const { tempHome, storeDir, sourceDir, createIo } = await setupHarness();
    const paseo = path.join(tempHome, ".paseo");
    await fs.mkdir(paseo);
    for (const item of present) {
      if (item === "folder") await fs.mkdir(path.join(paseo, "agents"));
      if (item === "database") {
        await fs.writeFile(path.join(paseo, "paseo.db"), "");
      }
      if (item === "named-folder") {
        await fs.mkdir(path.join(paseo, "paseo.db"));
      }
      if (item === "link") {
        await fs.writeFile(path.join(paseo, "real.db"), "");
        await fs.symlink(
          path.join(paseo, "real.db"),
          path.join(paseo, "paseo.db"),
        );
      }
    }
    const { io, getWritten } = createIo();

    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      io,
    );
    const status = await runRetrospectiveCli(["consent-status"], io);

    expect(getWritten().includes("This is Paseo's database")).toBe(
      proposed === ".paseo/paseo.db",
    );
    expect(JSON.parse(status.stdout).allowedAgentRecordRoots).toEqual(
      proposed === null ? [] : [path.join(tempHome, proposed)],
    );
  });

  it.each(["no", "yes"])(
    "AC-061 names what the database holds and does not open it, answer %s",
    async (answer) => {
      const { tempHome, storeDir, sourceDir, createIo } = await setupHarness();
      const database = path.join(tempHome, "paseo.db");
      await fs.writeFile(database, "no database");
      const load = vi.spyOn(process, "getBuiltinModule");
      const { io, getWritten } = createIo({ ask: async () => answer });

      const outcome = await runRetrospectiveCli(
        [
          "enable",
          "--store-root",
          storeDir,
          "--source-root",
          sourceDir,
          "--agent-record-root",
          database,
        ],
        io,
      );

      expect(outcome.code).toBe(answer === "yes" ? 0 : 1);
      expect(getWritten()).toContain(
        [
          `  - ${database}`,
          "    This is Paseo's database. It also holds your chats and access data. AGS",
          "    opens it read-only and asks only for the four fields named above.",
        ].join("\n"),
      );
      expect(load).not.toHaveBeenCalledWith("node:sqlite");
      load.mockRestore();
    },
  );

  it.each(["other.db", "link/paseo.db", "folder/paseo.db"])(
    "refuses %s as an agent-record root",
    async (name) => {
      const { tempHome, storeDir, sourceDir, createIo } = await setupHarness();
      await fs.writeFile(path.join(tempHome, "other.db"), "");
      await fs.mkdir(path.join(tempHome, "link"));
      await fs.mkdir(path.join(tempHome, "folder", "paseo.db"), {
        recursive: true,
      });
      await fs.symlink(
        path.join(tempHome, "other.db"),
        path.join(tempHome, "link", "paseo.db"),
      );

      const outcome = await runRetrospectiveCli(
        [
          "enable",
          "--store-root",
          storeDir,
          "--source-root",
          sourceDir,
          "--agent-record-root",
          path.join(tempHome, name),
        ],
        createIo().io,
      );

      expect(outcome.code).toBe(2);
      expect(outcome.stderr).toContain(
        "Agent-record root must be a real directory or Paseo's paseo.db file.",
      );
    },
  );

  it("ask returning no / empty / YES please -> CONSENT_DECLINED, no file", async () => {
    for (const answer of ["no", "", "YES please"]) {
      const { storeDir, sourceDir, targetConsentPath, createIo } =
        await setupHarness();
      const { io } = createIo({ isTTY: true, ask: async () => answer });
      const outcome = await runRetrospectiveCli(
        ["enable", "--store-root", storeDir, "--source-root", sourceDir],
        io,
      );
      expect(outcome.code).toBe(1);
      expect(JSON.parse(outcome.stderr)).toEqual({
        schemaVersion: 1,
        error: { code: "CONSENT_DECLINED" },
      });
      const exists = await fs
        .access(targetConsentPath)
        .then(() => true)
        .catch(() => false);
      expect(exists).toBe(false);
    }
  });

  it("--source-root that does not exist -> code 2, no file", async () => {
    const { tempHome, storeDir, targetConsentPath, createIo } =
      await setupHarness();
    const nonExistent = path.join(tempHome, "does-not-exist");
    const { io } = createIo({ isTTY: true, ask: async () => "yes" });
    const outcome = await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", nonExistent],
      io,
    );
    expect(outcome.code).toBe(2);
    expect(outcome.stderr).toContain("Usage:");
    const exists = await fs
      .access(targetConsentPath)
      .then(() => true)
      .catch(() => false);
    expect(exists).toBe(false);
  });

  it("repeated --source-root replaces the defaults", async () => {
    const { tempHome, storeDir, createIo } = await setupHarness();
    const defaultOmp = path.join(tempHome, ".omp", "agent", "sessions");
    await fs.mkdir(defaultOmp, { recursive: true });
    const src1 = path.join(tempHome, "src1");
    const src2 = path.join(tempHome, "src2");
    await fs.mkdir(src1, { recursive: true });
    await fs.mkdir(src2, { recursive: true });

    const { io } = createIo({ isTTY: true, ask: async () => "yes" });
    const outcome = await runRetrospectiveCli(
      [
        "enable",
        "--store-root",
        storeDir,
        "--source-root",
        src1,
        "--source-root",
        src2,
      ],
      io,
    );
    expect(outcome.code).toBe(0);

    const statusOutcome = await runRetrospectiveCli(["consent-status"], io);
    expect(JSON.parse(statusOutcome.stdout)).toEqual({
      schemaVersion: 1,
      state: "enabled",
      storeRoot: storeDir,
      allowedSourceRoots: [src1, src2],
      allowedAgentRecordRoots: [],
      questionText: [],
    });
  });

  it("default roots that exist are proposed when no --source-root given", async () => {
    const { tempHome, storeDir, createIo } = await setupHarness();
    const defaultOmp = path.join(tempHome, ".omp", "agent", "sessions");
    const defaultCodex = path.join(tempHome, ".codex", "sessions");
    await fs.mkdir(defaultOmp, { recursive: true });
    await fs.mkdir(defaultCodex, { recursive: true });

    const { io } = createIo({ isTTY: true, ask: async () => "yes" });
    const outcome = await runRetrospectiveCli(
      ["enable", "--store-root", storeDir],
      io,
    );
    expect(outcome.code).toBe(0);

    const statusOutcome = await runRetrospectiveCli(["consent-status"], io);
    expect(JSON.parse(statusOutcome.stdout)).toEqual({
      schemaVersion: 1,
      state: "enabled",
      storeRoot: storeDir,
      allowedSourceRoots: [defaultOmp, defaultCodex],
      allowedAgentRecordRoots: [],
      questionText: [],
    });
  });

  it("unsupported provider stores are disclosed by presence but never consented", async () => {
    const { tempHome, storeDir, createIo } = await setupHarness();
    const defaultOmp = path.join(tempHome, ".omp", "agent", "sessions");
    await fs.mkdir(defaultOmp, { recursive: true });
    const claudeStore = path.join(tempHome, ".claude", "projects");
    const geminiStore = path.join(tempHome, ".gemini", "tmp");
    await fs.mkdir(claudeStore, { recursive: true });
    await fs.mkdir(geminiStore, { recursive: true });

    const { io, getWritten } = createIo({
      isTTY: true,
      ask: async () => "yes",
    });
    const outcome = await runRetrospectiveCli(
      ["enable", "--store-root", storeDir],
      io,
    );
    expect(outcome.code).toBe(0);

    const written = getWritten();
    expect(written).toContain("providers this build cannot read");
    expect(written).toContain("Presence only");
    expect(written).toContain(`Claude Code: ${claudeStore}`);
    expect(written).toContain(`Gemini: ${geminiStore}`);
    expect(written).toContain("not evidence that the provider is running");

    const statusOutcome = await runRetrospectiveCli(["consent-status"], io);
    expect(JSON.parse(statusOutcome.stdout)).toEqual({
      schemaVersion: 1,
      state: "enabled",
      storeRoot: storeDir,
      allowedSourceRoots: [defaultOmp],
      allowedAgentRecordRoots: [],
      questionText: [],
    });
  });

  it("discloses an unsupported store without enumerating it", async () => {
    const { tempHome, storeDir, createIo } = await setupHarness();
    await fs.mkdir(path.join(tempHome, ".omp", "agent", "sessions"), {
      recursive: true,
    });
    const claudeStore = path.join(tempHome, ".claude", "projects");
    await fs.mkdir(claudeStore, { recursive: true });
    await fs.writeFile(path.join(claudeStore, "transcript.jsonl"), "{}\n");
    // Execute-only: the entry itself is stat-able, its contents are not listable.
    await fs.chmod(claudeStore, 0o100);
    try {
      const { io, getWritten } = createIo({
        isTTY: true,
        ask: async () => "yes",
      });
      const outcome = await runRetrospectiveCli(
        ["enable", "--store-root", storeDir],
        io,
      );
      expect(outcome.code).toBe(0);
      expect(getWritten()).toContain(`Claude Code: ${claudeStore}`);
    } finally {
      await fs.chmod(claudeStore, 0o700);
    }
  });

  it("refuses custom roots that overlap an unsupported provider store", async () => {
    const cases: Array<{ name: string; root: (home: string) => string }> = [
      {
        name: "the Claude store itself",
        root: (home) => path.join(home, ".claude", "projects"),
      },
      {
        name: "a Claude store ancestor",
        root: (home) => path.join(home, ".claude"),
      },
      { name: "the home directory", root: (home) => home },
      {
        name: "a Claude store descendant",
        root: (home) => path.join(home, ".claude", "projects", "nested"),
      },
      {
        name: "the Gemini store itself",
        root: (home) => path.join(home, ".gemini", "tmp"),
      },
    ];

    for (const testCase of cases) {
      const { tempHome, storeDir, targetConsentPath, createIo } =
        await setupHarness();
      await fs.mkdir(path.join(tempHome, ".claude", "projects", "nested"), {
        recursive: true,
      });
      await fs.mkdir(path.join(tempHome, ".gemini", "tmp"), {
        recursive: true,
      });
      const { io, getWritten } = createIo({
        isTTY: true,
        ask: async () => "yes",
      });
      const outcome = await runRetrospectiveCli(
        [
          "enable",
          "--store-root",
          storeDir,
          "--source-root",
          testCase.root(tempHome),
        ],
        io,
      );
      expect(outcome.code, testCase.name).toBe(1);
      expect(JSON.parse(outcome.stderr), testCase.name).toEqual({
        schemaVersion: 1,
        error: { code: "SOURCE_ROOT_UNSUPPORTED_STORE" },
      });
      expect(outcome.stdout, testCase.name).toBe("");
      expect(getWritten(), testCase.name).toBe("");
      const exists = await fs
        .access(targetConsentPath)
        .then(() => true)
        .catch(() => false);
      expect(exists, testCase.name).toBe(false);
    }
  });

  it("refuses an ancestor root even when no unsupported store exists yet", async () => {
    const { tempHome, storeDir, targetConsentPath, createIo } =
      await setupHarness();
    const { io, getWritten } = createIo({
      isTTY: true,
      ask: async () => "yes",
    });
    const outcome = await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", tempHome],
      io,
    );
    expect(outcome.code).toBe(1);
    expect(JSON.parse(outcome.stderr)).toEqual({
      schemaVersion: 1,
      error: { code: "SOURCE_ROOT_UNSUPPORTED_STORE" },
    });
    expect(getWritten()).toBe("");
    const exists = await fs
      .access(targetConsentPath)
      .then(() => true)
      .catch(() => false);
    expect(exists).toBe(false);
  });

  it.skipIf(process.platform === "win32")(
    "refuses a symlink alias that resolves onto an unsupported store",
    async () => {
      const { tempHome, storeDir, targetConsentPath, createIo } =
        await setupHarness();
      await fs.mkdir(path.join(tempHome, ".claude", "projects"), {
        recursive: true,
      });
      const alias = path.join(tempHome, "claude-alias");
      await fs.symlink(path.join(tempHome, ".claude"), alias);

      const { io, getWritten } = createIo({
        isTTY: true,
        ask: async () => "yes",
      });
      const outcome = await runRetrospectiveCli(
        ["enable", "--store-root", storeDir, "--source-root", alias],
        io,
      );
      expect(outcome.code).toBe(1);
      expect(JSON.parse(outcome.stderr)).toEqual({
        schemaVersion: 1,
        error: { code: "SOURCE_ROOT_UNSUPPORTED_STORE" },
      });
      expect(getWritten()).toBe("");
      const exists = await fs
        .access(targetConsentPath)
        .then(() => true)
        .catch(() => false);
      expect(exists).toBe(false);
    },
  );

  it.skipIf(process.platform === "win32")(
    "refuses a default OMP root reached through a symlinked parent into an unsupported store",
    async () => {
      const { tempHome, storeDir, targetConsentPath, createIo } =
        await setupHarness();
      const realOmp = path.join(tempHome, ".claude", "projects", "omp-store");
      await fs.mkdir(path.join(realOmp, "agent", "sessions"), {
        recursive: true,
      });
      await fs.symlink(realOmp, path.join(tempHome, ".omp"));

      const { io, getWritten } = createIo({
        isTTY: true,
        ask: async () => "yes",
      });
      const outcome = await runRetrospectiveCli(
        ["enable", "--store-root", storeDir],
        io,
      );
      expect(outcome.code).toBe(1);
      expect(JSON.parse(outcome.stderr)).toEqual({
        schemaVersion: 1,
        error: { code: "SOURCE_ROOT_UNSUPPORTED_STORE" },
      });
      expect(outcome.stdout).toBe("");
      expect(getWritten()).toBe("");
      const exists = await fs
        .access(targetConsentPath)
        .then(() => true)
        .catch(() => false);
      expect(exists).toBe(false);
    },
  );

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "refuses an external root when the store parent cannot be resolved",
    async () => {
      const { tempHome, storeDir, targetConsentPath, createIo } =
        await setupHarness();
      const external = path.join(tempHome, "external-sessions");
      await fs.mkdir(external, { recursive: true });
      const claudeParent = path.join(tempHome, ".claude");
      await fs.mkdir(claudeParent, { recursive: true });
      await fs.symlink(external, path.join(claudeParent, "projects"));
      await fs.chmod(claudeParent, 0o000);
      try {
        const { io, getWritten } = createIo({
          isTTY: true,
          ask: async () => "yes",
        });
        const outcome = await runRetrospectiveCli(
          ["enable", "--store-root", storeDir, "--source-root", external],
          io,
        );
        expect(outcome.code).toBe(1);
        expect(JSON.parse(outcome.stderr)).toEqual({
          schemaVersion: 1,
          error: { code: "SOURCE_ROOT_CANONICALIZATION_FAILED" },
        });
        expect(outcome.stdout).toBe("");
        expect(getWritten()).toBe("");
        const exists = await fs
          .access(targetConsentPath)
          .then(() => true)
          .catch(() => false);
        expect(exists).toBe(false);
      } finally {
        await fs.chmod(claudeParent, 0o700);
      }
    },
  );

  it.skipIf(process.platform === "win32")(
    "refuses when a store path is an unresolvable symlink",
    async () => {
      const { tempHome, storeDir, targetConsentPath, createIo } =
        await setupHarness();
      await fs.mkdir(path.join(tempHome, ".omp", "agent", "sessions"), {
        recursive: true,
      });
      await fs.mkdir(path.join(tempHome, ".claude"), { recursive: true });
      await fs.symlink(
        path.join(tempHome, "missing-target"),
        path.join(tempHome, ".claude", "projects"),
      );
      const { io, getWritten } = createIo({
        isTTY: true,
        ask: async () => "yes",
      });
      const outcome = await runRetrospectiveCli(
        ["enable", "--store-root", storeDir],
        io,
      );
      expect(outcome.code).toBe(1);
      expect(JSON.parse(outcome.stderr)).toEqual({
        schemaVersion: 1,
        error: { code: "SOURCE_ROOT_CANONICALIZATION_FAILED" },
      });
      expect(getWritten()).toBe("");
      const exists = await fs
        .access(targetConsentPath)
        .then(() => true)
        .catch(() => false);
      expect(exists).toBe(false);
    },
  );

  it("custom --source-root replaces defaults but still discloses unsupported stores", async () => {
    const { tempHome, storeDir, sourceDir, createIo } = await setupHarness();
    const defaultOmp = path.join(tempHome, ".omp", "agent", "sessions");
    await fs.mkdir(defaultOmp, { recursive: true });
    const geminiStore = path.join(tempHome, ".gemini", "tmp");
    await fs.mkdir(geminiStore, { recursive: true });

    const { io, getWritten } = createIo({
      isTTY: true,
      ask: async () => "yes",
    });
    const outcome = await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      io,
    );
    expect(outcome.code).toBe(0);

    const written = getWritten();
    expect(written).toContain("Allowed source roots (read after consent):");
    expect(written).toContain(sourceDir);
    expect(written).not.toContain(defaultOmp);
    expect(written).toContain(`Gemini: ${geminiStore}`);

    const statusOutcome = await runRetrospectiveCli(["consent-status"], io);
    expect(JSON.parse(statusOutcome.stdout)).toEqual({
      schemaVersion: 1,
      state: "enabled",
      storeRoot: storeDir,
      allowedSourceRoots: [sourceDir],
      allowedAgentRecordRoots: [],
      questionText: [],
    });
  });

  it("omits the unsupported-store section when no such folders exist", async () => {
    const { storeDir, sourceDir, createIo } = await setupHarness();
    const { io, getWritten } = createIo({
      isTTY: true,
      ask: async () => "yes",
    });
    const outcome = await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      io,
    );
    expect(outcome.code).toBe(0);
    const written = getWritten();
    expect(written).not.toContain("Claude Code");
    expect(written).not.toContain("providers this build cannot read");
  });

  it("an existing version 4 consent record is disabled until it is granted again", async () => {
    const { storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    await fs.mkdir(path.dirname(targetConsentPath), {
      recursive: true,
      mode: 0o700,
    });
    const staleRecord = {
      schemaVersion: 1,
      consentTextVersion: "4",
      grantedAt: "2026-11-01T12:00:00.000Z",
      storeRoot: storeDir,
      allowedSourceRoots: [sourceDir],
      storageRiskAcknowledged: true,
    };
    await fs.writeFile(targetConsentPath, JSON.stringify(staleRecord), {
      mode: 0o600,
    });
    if (process.platform !== "win32") {
      await fs.chmod(targetConsentPath, 0o600);
    }

    const { io, getWritten } = createIo({
      isTTY: true,
      ask: async () => "yes",
    });
    const before = await runRetrospectiveCli(["consent-status"], io);
    expect(JSON.parse(before.stdout)).toEqual({
      schemaVersion: 1,
      state: "disabled",
      reason: "version",
    });
    expect(getWritten()).toBe(
      "Reports are off: this version of AGS needs a new consent. Turn them on again with: ags retrospective enable\n",
    );

    const enable = await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      io,
    );
    expect(enable.code).toBe(0);

    const after = await runRetrospectiveCli(["consent-status"], io);
    expect(JSON.parse(after.stdout)).toEqual({
      schemaVersion: 1,
      state: "enabled",
      storeRoot: storeDir,
      allowedSourceRoots: [sourceDir],
      allowedAgentRecordRoots: [],
      questionText: [],
    });
  });

  it("disable removes and is idempotent; works with isTTY: false", async () => {
    const { storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    const { io: enableIo } = createIo({ isTTY: true, ask: async () => "yes" });
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      enableIo,
    );
    expect(
      await fs
        .access(targetConsentPath)
        .then(() => true)
        .catch(() => false),
    ).toBe(true);

    const { io: disableIo } = createIo({ isTTY: false });
    const disable1 = await runRetrospectiveCli(["disable"], disableIo);
    expect(disable1.code).toBe(0);
    expect(JSON.parse(disable1.stdout)).toEqual({
      schemaVersion: 1,
      enabled: false,
      removed: true,
    });
    expect(
      await fs
        .access(targetConsentPath)
        .then(() => true)
        .catch(() => false),
    ).toBe(false);

    const disable2 = await runRetrospectiveCli(["disable"], disableIo);
    expect(disable2.code).toBe(0);
    expect(JSON.parse(disable2.stdout)).toEqual({
      schemaVersion: 1,
      enabled: false,
      removed: false,
    });
  });

  it("disable without a settings file does not wait on or alter a lock", async () => {
    const { targetConsentPath, createIo } = await setupHarness();
    await fs.mkdir(path.dirname(targetConsentPath), {
      recursive: true,
      mode: 0o700,
    });
    const lockPath = `${targetConsentPath}.lock`;
    const lockBytes = JSON.stringify({
      token: "stale",
      at: new Date(Date.now() - 86_400_000).toISOString(),
    });
    await fs.writeFile(lockPath, lockBytes, { mode: 0o600 });
    let currentTime = 0;
    const now = vi
      .spyOn(performance, "now")
      .mockImplementation(() => (currentTime += 6_000));
    try {
      const { io } = createIo({ isTTY: false });
      const outcome = await runRetrospectiveCli(["disable"], io);
      expect(outcome.code).toBe(1);
      expect(JSON.parse(outcome.stderr).error.code).toBe("CONSENT_BUSY");
      expect(outcome.stdout).toBe("");
      expect(await fs.readFile(lockPath, "utf8")).toBe(lockBytes);
    } finally {
      now.mockRestore();
    }
  });

  it("disable deletes the consent only once no report is being written", async () => {
    const { storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    const { io: enableIo } = createIo({ isTTY: true, ask: async () => "yes" });
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      enableIo,
    );
    const locks = path.join(storeDir, "locks");
    await fs.mkdir(locks, { recursive: true, mode: 0o700 });
    const lockPath = path.join(locks, "root-mutation.lock");
    await fs.writeFile(
      lockPath,
      JSON.stringify({
        schemaVersion: 1,
        token: "a".repeat(32),
        pid: process.pid,
        at: new Date().toISOString(),
      }),
      { mode: 0o600 },
    );

    const { io } = createIo({ isTTY: false });
    const disabling = runRetrospectiveCli(["disable"], io);
    const consentGone = async (): Promise<boolean> =>
      await fs
        .access(targetConsentPath)
        .then(() => false)
        .catch(() => true);
    const timeout = Promise.withResolvers<string>();
    setTimeout(() => timeout.resolve("waiting"), 500);
    const early = await Promise.race([
      disabling.then(() => "answered"),
      timeout.promise,
    ]);
    expect(early).toBe("waiting");
    // The consent stays while the lock is held, so a second disable cannot
    // answer before the report in progress has finished.
    expect(await consentGone()).toBe(false);

    await fs.rm(lockPath, { force: true });
    const outcome = await disabling;
    expect(outcome.code).toBe(0);
    expect(JSON.parse(outcome.stdout)).toEqual({
      schemaVersion: 1,
      enabled: false,
      removed: true,
    });
    expect(await consentGone()).toBe(true);
  });

  it("disable ends with the consent gone when the store lock is never released", async () => {
    const { storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    const { io: enableIo } = createIo({ isTTY: true, ask: async () => "yes" });
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      enableIo,
    );
    const locks = path.join(storeDir, "locks");
    await fs.mkdir(locks, { recursive: true, mode: 0o700 });
    await fs.writeFile(
      path.join(locks, "root-mutation.lock"),
      JSON.stringify({
        schemaVersion: 1,
        token: "a".repeat(32),
        pid: process.pid,
        at: new Date().toISOString(),
      }),
      { mode: 0o600 },
    );

    const outcome = await runRetrospectiveCli(
      ["disable"],
      createIo({ isTTY: false }).io,
    );
    expect(outcome.code).toBe(0);
    expect(JSON.parse(outcome.stdout)).toEqual({
      schemaVersion: 1,
      enabled: false,
      removed: true,
    });
    await expect(fs.access(targetConsentPath)).rejects.toThrow();
  });

  it("two disables at once both wait for the very first report", async () => {
    const { storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    const { io: enableIo } = createIo({ isTTY: true, ask: async () => "yes" });
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      enableIo,
    );
    // The very first report sets up the store. It has checked the consent and
    // is being saved.
    const saving = Promise.withResolvers<void>();
    const saved = Promise.withResolvers<void>();
    const report = withSessionLock(
      storeDir,
      { hostId: "local", sessionId: "first" },
      async () => {
        saving.resolve();
        await saved.promise;
      },
    );
    await saving.promise;

    const answers = [1, 2].map(
      async () =>
        await runRetrospectiveCli(["disable"], createIo({ isTTY: false }).io),
    );
    const early = await Promise.race([
      Promise.race(answers).then(() => "answered"),
      delay(500).then(() => "waiting"),
    ]);
    expect(early).toBe("waiting");
    saved.resolve();
    await report;
    const outcomes = await Promise.all(answers);
    expect(outcomes.map((outcome) => outcome.code)).toEqual([0, 0]);
    expect(
      outcomes.map((outcome) => JSON.parse(outcome.stdout).removed).sort(),
    ).toEqual([false, true]);
    await expect(fs.access(targetConsentPath)).rejects.toThrow();
  });

  it("disable also works when the store folder is missing", async () => {
    const { storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    const { io: enableIo } = createIo({ isTTY: true, ask: async () => "yes" });
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      enableIo,
    );
    await fs.rm(storeDir, { recursive: true, force: true });

    const outcome = await runRetrospectiveCli(
      ["disable"],
      createIo({ isTTY: false }).io,
    );
    expect(outcome.code).toBe(0);
    expect(JSON.parse(outcome.stdout)).toEqual({
      schemaVersion: 1,
      enabled: false,
      removed: true,
    });
    await expect(fs.access(targetConsentPath)).rejects.toThrow();
  });

  it("consent-status with no file -> code 0, state: disabled", async () => {
    const { createIo } = await setupHarness();
    const { io, getWritten } = createIo();
    const outcome = await runRetrospectiveCli(["consent-status"], io);
    expect(outcome.code).toBe(0);
    expect(JSON.parse(outcome.stdout)).toEqual({
      schemaVersion: 1,
      state: "disabled",
      reason: "missing",
    });
    expect(getWritten()).toBe(
      "Reports are off. Turn them on with: ags retrospective enable\n",
    );
  });

  it("--store-root on a verb other than enable -> code 2", async () => {
    const { storeDir, createIo } = await setupHarness();
    const { io } = createIo();
    const outcomeIndex = await runRetrospectiveCli(
      ["index", "--store-root", storeDir],
      io,
    );
    expect(outcomeIndex.code).toBe(2);
    expect(outcomeIndex.stderr).toContain("Usage:");

    const outcomeDisable = await runRetrospectiveCli(
      ["disable", "--store-root", storeDir],
      io,
    );
    expect(outcomeDisable.code).toBe(2);

    const outcomeConsentStatus = await runRetrospectiveCli(
      ["consent-status", "--store-root", storeDir],
      io,
    );
    expect(outcomeConsentStatus.code).toBe(2);
  });

  it("the prompt text goes to io.write and stdout contains ONLY the JSON line", async () => {
    const { storeDir, sourceDir, createIo } = await setupHarness();
    const { io, getWritten } = createIo({
      isTTY: true,
      ask: async () => "yes",
    });
    const outcome = await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      io,
    );
    expect(outcome.code).toBe(0);
    expect(outcome.stdout).toBe('{"schemaVersion":1,"enabled":true}\n');
    expect(outcome.stderr).toBe("");
    const written = getWritten();
    expect(written).toContain(CONSENT_TEXT);
    expect(written).toContain(storeDir);
    expect(written).toContain(sourceDir);
    expect(written).toContain('Type "yes" to enable');
    expect(written).toContain("canonicalized (symlinks resolved)");
    expect(written).toContain("This uses path metadata only");
    expect(written).toContain("the check reads no transcript content");
    expect(written).toContain("record_outcome");
    expect(written).toContain("hashed session, check and attempt references");
    expect(written).toContain("not human correction");
  });

  it("text-on requires consent and a Git project before prompting", async () => {
    const { createIo } = await setupHarness();
    const { io: noConsentIo, getWritten: getNoConsentWritten } = createIo();
    const noConsent = await runRetrospectiveCli(["text-on"], noConsentIo);
    expect(JSON.parse(noConsent.stderr).error.code).toBe("CONSENT_REQUIRED");
    expect(getNoConsentWritten()).toContain(
      "Reports are off. Turn them on first",
    );

    const { storeDir, sourceDir, createIo: enabledIo } = await setupHarness();
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      enabledIo().io,
    );
    const { io: noTerminalIo, getWritten: getNoTerminalWritten } = enabledIo({
      isTTY: false,
    });
    const noTerminal = await runRetrospectiveCli(
      ["text-on", "--project", sourceDir],
      noTerminalIo,
    );
    expect(JSON.parse(noTerminal.stderr).error.code).toBe("TTY_REQUIRED");
    expect(getNoTerminalWritten()).toContain(
      "Turning on question text needs an interactive terminal.",
    );
    const { io: unknownIo, getWritten: getUnknownWritten } = enabledIo();
    const unknown = await runRetrospectiveCli(
      ["text-on", "--project", path.join(sourceDir, "not-a-repository")],
      unknownIo,
    );
    expect(JSON.parse(unknown.stderr).error.code).toBe("PROJECT_UNKNOWN");
    expect(getUnknownWritten()).toContain(
      "does not recognise a Git clone there.",
    );
  });

  /** A settings folder on a disk that cannot link, and a store that can. */
  function settingsDiskWithoutLinks(settingsDir: string) {
    const realLink = fs.link.bind(fs);
    return vi.spyOn(fs, "link").mockImplementation(async (existing, target) => {
      const touchesSettings = [String(existing), String(target)].some((name) =>
        name.startsWith(settingsDir),
      );
      if (touchesSettings)
        throw Object.assign(new Error("not supported"), { code: "ENOTSUP" });
      await realLink(existing, target);
    });
  }

  it.each(["8", "7"] as const)(
    "disable still turns reports off when the settings disk cannot link (version %s)",
    async (version) => {
      const { storeDir, sourceDir, targetConsentPath, createIo } =
        await setupHarness();
      await runRetrospectiveCli(
        ["enable", "--store-root", storeDir, "--source-root", sourceDir],
        createIo().io,
      );
      if (version === "7") {
        const current = await readConsent(targetConsentPath);
        if (current.state !== "enabled")
          throw new Error("expected enabled consent");
        const seven = { ...current.record, consentTextVersion: "7" as const };
        delete seven.grantId;
        delete seven.textChoices;
        await fs.writeFile(targetConsentPath, JSON.stringify(seven), {
          mode: 0o600,
        });
      }
      const link = settingsDiskWithoutLinks(path.dirname(targetConsentPath));
      try {
        const outcome = await runRetrospectiveCli(
          ["disable"],
          createIo({ isTTY: false }).io,
        );
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({
          schemaVersion: 1,
          enabled: false,
          removed: true,
        });
        await expect(fs.access(targetConsentPath)).rejects.toThrow();
      } finally {
        link.mockRestore();
      }
    },
  );

  it("refuses enable, text-off and a session when the settings disk cannot link", async () => {
    const project = await createTextProject();
    try {
      const session = await project.writeSession({
        forms: [
          { question: "CLI-NO-LINKS-MARKER", options: ["one"], chosen: 0 },
        ],
      });
      const settingsDir = path.dirname(project.consentPath);
      const before = await fs.readFile(project.consentPath);
      const link = settingsDiskWithoutLinks(settingsDir);
      try {
        for (const [args, written] of [
          [
            [
              "enable",
              "--store-root",
              project.storeRoot,
              "--source-root",
              project.sessionsRoot,
              "--no-agent-records",
            ],
            "Nothing changed:",
          ],
          [["text-off", "--all"], "Nothing changed:"],
          [["prepare", "--session", session.file], "Nothing was stored:"],
        ] as const) {
          const outcome = await project.cli([...args]);
          expect(outcome.code, args.join(" ")).toBe(1);
          expect(JSON.parse(outcome.stderr).error.code).toBe(
            "CONSENT_LINK_FAILED",
          );
          expect(outcome.written).toContain(written);
          expect(outcome.written).toContain(settingsDir);
        }
        expect(await fs.readFile(project.consentPath)).toEqual(before);
        const stored = await fs
          .readdir(project.storeRoot, { recursive: true })
          .catch(() => [] as string[]);
        expect(stored.some((file) => file.endsWith("report.html"))).toBe(false);
      } finally {
        link.mockRestore();
      }
    } finally {
      await project.dispose();
    }
  });

  it("says a report may still appear when the store stays busy, and still turns reports off", async () => {
    const { storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      createIo().io,
    );

    // Another AGS process keeps the store lock for the whole 5 seconds.
    const held = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const holder = whileNobodyPublishes(storeDir, async () => {
      held.resolve();
      await release.promise;
    });
    await held.promise;
    const io = createIo({ isTTY: false });
    const outcome = await runRetrospectiveCli(["disable"], io.io);
    release.resolve();
    await holder;

    expect(outcome.code).toBe(0);
    expect(JSON.parse(outcome.stdout)).toEqual({
      schemaVersion: 1,
      enabled: false,
      removed: true,
    });
    expect(io.getWritten()).toBe(
      "Reports are off. Another AGS process was still saving a report, so that one can still appear.\n",
    );
    await expect(fs.access(targetConsentPath)).rejects.toThrow();
  }, 30_000);

  it("says nothing when nothing can be saved in the store, and turns reports off", async () => {
    const { storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      createIo().io,
    );

    // The store sits on a disk without hard links: no lock and no report can be
    // written there, so no report can appear afterwards either.
    const realLink = fs.link.bind(fs);
    const link = vi.spyOn(fs, "link").mockImplementation(async (from, to) => {
      if ([String(from), String(to)].some((name) => name.startsWith(storeDir)))
        throw Object.assign(new Error("not supported"), { code: "ENOTSUP" });
      await realLink(from, to);
    });
    const io = createIo({ isTTY: false });
    try {
      const outcome = await runRetrospectiveCli(["disable"], io.io);
      expect(outcome.code).toBe(0);
      expect(JSON.parse(outcome.stdout)).toEqual({
        schemaVersion: 1,
        enabled: false,
        removed: true,
      });
    } finally {
      link.mockRestore();
    }
    expect(io.getWritten()).toBe("");
    await expect(fs.access(targetConsentPath)).rejects.toThrow();
  });

  it("disable waits for a process that holds only the store lock", async () => {
    const { storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      createIo().io,
    );
    const consentExists = async (): Promise<boolean> =>
      await fs
        .access(targetConsentPath)
        .then(() => true)
        .catch(() => false);
    expect(await consentExists()).toBe(true);

    // A server of version 0.13.0 knows only this lock.
    const held = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const holder = whileNobodyPublishes(storeDir, async () => {
      held.resolve();
      await release.promise;
    });
    await held.promise;

    const disable = runRetrospectiveCli(
      ["disable"],
      createIo({ isTTY: false }).io,
    );
    await delay(300);
    // Still waiting for the store, so the consent is untouched.
    expect(await consentExists()).toBe(true);
    release.resolve();
    const outcome = await disable;
    await holder;
    expect(outcome.code).toBe(0);
    expect(JSON.parse(outcome.stdout)).toEqual({
      schemaVersion: 1,
      enabled: false,
      removed: true,
    });
    expect(await consentExists()).toBe(false);
  });

  it("prepares a chosen session under an accepted version 7 without asking anything", async () => {
    const project = await createTextProject();
    try {
      const session = await project.writeSession({
        forms: [
          { question: "CLI-OLD-TEXT-MARKER", options: ["one"], chosen: 0 },
        ],
      });
      const current = await readConsent(project.consentPath);
      if (current.state !== "enabled")
        throw new Error("expected enabled consent");
      const seven = { ...current.record, consentTextVersion: "7" as const };
      delete seven.grantId;
      delete seven.textChoices;
      await fs.writeFile(project.consentPath, JSON.stringify(seven), {
        mode: 0o600,
      });

      const asked: string[] = [];
      const outcome = await runRetrospectiveCli(
        ["prepare", "--session", session.file],
        {
          isTTY: true,
          ask: async (question: string) => {
            asked.push(question);
            return "";
          },
          write: () => {},
          env: {
            ...process.env,
            XDG_CONFIG_HOME: path.join(project.home, "config"),
          },
          platform: process.platform,
          home: project.home,
        },
      );
      expect(outcome.code).toBe(0);
      expect(asked).toEqual([]);
      const written = JSON.parse(outcome.stdout) as {
        views: { ledger: string };
      };
      const ledger = JSON.parse(
        await fs.readFile(written.views.ledger, "utf8"),
      ) as { questionForms: { state: string; reason?: string } };
      expect(ledger.questionForms).toMatchObject({
        state: "not-measured",
        reason: "needs-consent",
      });
    } finally {
      await project.dispose();
    }
  });

  it("refuses text-on under an accepted version 7 before asking or looking anything up", async () => {
    const { tempHome, storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      createIo().io,
    );
    const current = await readConsent(targetConsentPath);
    if (current.state !== "enabled")
      throw new Error("expected enabled consent");
    const seven = { ...current.record, consentTextVersion: "7" as const };
    delete seven.grantId;
    delete seven.textChoices;
    await fs.writeFile(targetConsentPath, JSON.stringify(seven), {
      mode: 0o600,
    });
    const before = await fs.readFile(targetConsentPath);
    const asked: string[] = [];
    const { io, getWritten } = createIo({
      ask: async (question: string) => {
        asked.push(question);
        return "yes";
      },
    });
    const outcome = await runRetrospectiveCli(
      ["text-on", "--project", path.join(tempHome, "no-such-folder")],
      io,
    );
    expect(outcome.code).toBe(1);
    expect(JSON.parse(outcome.stderr).error.code).toBe("CONSENT_OUTDATED");
    expect(asked).toEqual([]);
    expect(getWritten()).toContain(
      "Nothing changed. Question text needs the new consent text.",
    );
    expect(await fs.readFile(targetConsentPath)).toEqual(before);
  });

  it("answers changed false for text-off under an accepted version 7", async () => {
    const { storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      createIo().io,
    );
    const current = await readConsent(targetConsentPath);
    if (current.state !== "enabled")
      throw new Error("expected enabled consent");
    const seven = { ...current.record, consentTextVersion: "7" as const };
    delete seven.grantId;
    delete seven.textChoices;
    await fs.writeFile(targetConsentPath, JSON.stringify(seven), {
      mode: 0o600,
    });
    const asked: string[] = [];
    const outcome = await runRetrospectiveCli(
      ["text-off", "--project", "/no/such/folder"],
      createIo({
        ask: async (question: string) => {
          asked.push(question);
          return "yes";
        },
      }).io,
    );
    expect(outcome.code).toBe(0);
    expect(JSON.parse(outcome.stdout)).toEqual({
      schemaVersion: 1,
      questionText: "off",
      changed: false,
      projects: [],
    });
    expect(asked).toEqual([]);
  });

  it("declines text-on without changing the consent record", async () => {
    const { tempHome, storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    const projectDir = path.join(tempHome, "declined-project");
    await fs.mkdir(projectDir);
    expect(
      spawnSync("git", ["init", "--quiet"], { cwd: projectDir }).status,
    ).toBe(0);
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      createIo().io,
    );
    const before = await readConsent(targetConsentPath);
    const { io, getWritten } = createIo({ ask: async () => "no" });
    const outcome = await runRetrospectiveCli(
      ["text-on", "--project", projectDir],
      io,
    );
    expect(JSON.parse(outcome.stderr).error.code).toBe("CONSENT_DECLINED");
    expect(getWritten()).toContain(
      "Nothing changed. Question text was not turned on.",
    );
    expect(await readConsent(targetConsentPath)).toEqual(before);
  });

  it("keeps an off project listed and makes no change for an unlisted project", async () => {
    const { tempHome, storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    const listed = path.join(tempHome, "listed");
    const unlisted = path.join(tempHome, "unlisted");
    await Promise.all([listed, unlisted].map((dir) => fs.mkdir(dir)));
    for (const dir of [listed, unlisted])
      expect(spawnSync("git", ["init", "--quiet"], { cwd: dir }).status).toBe(
        0,
      );
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      createIo().io,
    );
    const { io } = createIo({ ask: async () => "yes" });
    await runRetrospectiveCli(["text-on", "--project", listed], io);
    const first = await readConsent(targetConsentPath);
    if (first.state !== "enabled") throw new Error("expected enabled consent");
    const statusOn = await runRetrospectiveCli(
      ["consent-status"],
      createIo().io,
    );
    expect(JSON.parse(statusOn.stdout).questionText).toEqual([
      {
        name: path.basename(listed),
        id: first.record.textChoices?.[0].projectId.slice(0, 12),
        text: "on",
        since: first.record.textChoices?.[0].onSince,
      },
    ]);
    const off = await runRetrospectiveCli(
      ["text-off", "--project", listed],
      createIo().io,
    );
    expect(JSON.parse(off.stdout).changed).toBe(true);
    const disabled = await readConsent(targetConsentPath);
    if (disabled.state !== "enabled")
      throw new Error("expected enabled consent");
    expect(disabled.record.textChoices).toHaveLength(1);
    expect(disabled.record.textChoices?.[0].text).toBe("off");
    const status = await runRetrospectiveCli(["consent-status"], createIo().io);
    expect(JSON.parse(status.stdout)).toEqual({
      schemaVersion: 1,
      state: "enabled",
      storeRoot: storeDir,
      allowedSourceRoots: [sourceDir],
      allowedAgentRecordRoots: [],
      questionText: [
        {
          name: path.basename(listed),
          id: disabled.record.textChoices?.[0].projectId.slice(0, 12),
          text: "off",
          since: disabled.record.textChoices?.[0].changedAt,
        },
      ],
    });
    expect(JSON.parse(status.stdout)).not.toHaveProperty("textChoices");
    const noEntry = await runRetrospectiveCli(
      ["text-off", "--project", unlisted],
      createIo().io,
    );
    expect(JSON.parse(noEntry.stdout)).toMatchObject({
      questionText: "off",
      changed: false,
      projects: [],
    });
    expect(await readConsent(targetConsentPath)).toEqual(disabled);
  });

  it("identifies a text-off project before waiting for the settings lock", async () => {
    const { tempHome, storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      createIo().io,
    );
    const lockPath = `${targetConsentPath}.lock`;
    const lockBytes = JSON.stringify({
      token: "stale",
      at: new Date(Date.now() - 86_400_000).toISOString(),
    });
    await fs.writeFile(lockPath, lockBytes, { mode: 0o600 });
    const unknownProject = path.join(tempHome, "not-a-git-project");
    await fs.mkdir(unknownProject);
    let currentTime = 0;
    const now = vi
      .spyOn(performance, "now")
      .mockImplementation(() => (currentTime += 6_000));
    try {
      const { io } = createIo();
      const outcome = await runRetrospectiveCli(
        ["text-off", "--project", unknownProject],
        io,
      );
      expect(JSON.parse(outcome.stderr).error.code).toBe("PROJECT_UNKNOWN");
      expect(await fs.readFile(lockPath, "utf8")).toBe(lockBytes);
    } finally {
      now.mockRestore();
    }
  });

  it("refuses ambiguous IDs and a full list with plain explanations", async () => {
    const { tempHome, storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    const projectDir = path.join(tempHome, "full-list-target");
    await fs.mkdir(projectDir);
    expect(
      spawnSync("git", ["init", "--quiet"], { cwd: projectDir }).status,
    ).toBe(0);
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      createIo().io,
    );
    const current = await readConsent(targetConsentPath);
    if (current.state !== "enabled")
      throw new Error("expected enabled consent");
    const choices = Array.from({ length: 200 }, (_, index) => ({
      projectId: `abcdef${index.toString(16).padStart(58, "0")}`,
      name: `project-${index}`,
      text: "off" as const,
      choiceId: index.toString(16).padStart(32, "0"),
      onSince: null,
      changedAt: "2026-11-01T12:00:00.000Z",
    }));
    choices[0].projectId = `abcdef${"1".repeat(58)}`;
    choices[1].projectId = `abcdef${"2".repeat(58)}`;
    await writeConsent(
      { ...current.record, textChoices: choices },
      targetConsentPath,
    );
    const { io: ambiguousIo, getWritten: getAmbiguousWritten } = createIo();
    const ambiguous = await runRetrospectiveCli(
      ["text-off", "--id", "abcdef"],
      ambiguousIo,
    );
    expect(JSON.parse(ambiguous.stderr).error.code).toBe(
      "PROJECT_ID_AMBIGUOUS",
    );
    expect(getAmbiguousWritten()).toContain("Use the complete ID");

    const { io: fullIo, getWritten } = createIo({ ask: async () => "yes" });
    const full = await runRetrospectiveCli(
      ["text-on", "--project", projectDir],
      fullIo,
    );
    expect(JSON.parse(full.stderr).error.code).toBe("TEXT_CHOICES_FULL");
    expect(getWritten()).toContain("The list already has 200 projects");
  });

  it("returns consent-lock refusals without changing the file or stale lock", async () => {
    const { tempHome, storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    const projectDir = path.join(tempHome, "lock-project");
    await fs.mkdir(projectDir);
    expect(
      spawnSync("git", ["init", "--quiet"], { cwd: projectDir }).status,
    ).toBe(0);
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      createIo().io,
    );
    const original = await readConsent(targetConsentPath);
    if (original.state !== "enabled")
      throw new Error("expected enabled consent");
    const lockPath = `${targetConsentPath}.lock`;
    const lockBytes = JSON.stringify({
      token: "stale",
      at: new Date(Date.now() - 86_400_000).toISOString(),
    });
    const choices = [
      {
        projectId:
          (await identifyProject(projectDir, new AbortController().signal))
            ?.id ?? "",
        name: path.basename(projectDir),
        text: "off" as const,
        choiceId: "b".repeat(32),
        onSince: null,
        changedAt: "2026-11-01T12:00:00.000Z",
      },
    ];
    await writeConsent(
      { ...original.record, textChoices: choices },
      targetConsentPath,
    );
    const baseline = await readConsent(targetConsentPath);
    await fs.writeFile(lockPath, lockBytes, { mode: 0o600 });
    let currentTime = 0;
    const now = vi
      .spyOn(performance, "now")
      .mockImplementation(() => (currentTime += 6_000));
    try {
      const attempts: Array<{ args: string[]; ask?: () => Promise<string> }> = [
        {
          args: [
            "enable",
            "--store-root",
            storeDir,
            "--source-root",
            sourceDir,
          ],
          ask: async () => "yes",
        },
        { args: ["disable"] },
        { args: ["text-on", "--project", projectDir], ask: async () => "yes" },
        { args: ["text-off", "--all"] },
      ];
      for (const attempt of attempts) {
        const { io, getWritten } = createIo({ ask: attempt.ask });
        const outcome = await runRetrospectiveCli(attempt.args, io);
        expect(JSON.parse(outcome.stderr).error.code).toBe("CONSENT_BUSY");
        expect(getWritten()).toContain(lockPath);
        expect(await readConsent(targetConsentPath)).toEqual(baseline);
        expect(await fs.readFile(lockPath, "utf8")).toBe(lockBytes);
      }
    } finally {
      now.mockRestore();
    }
  });

  it("turns text on, off without a terminal, and on again with a new choice id", async () => {
    const { tempHome, storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    const projectDir = path.join(tempHome, "project");
    await fs.mkdir(projectDir);
    const git = spawnSync("git", ["init", "--quiet"], { cwd: projectDir });
    expect(git.status).toBe(0);
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      createIo().io,
    );
    let prompts = 0;
    let writtenBeforeAsk = "";
    let getWritten = () => "";
    const asked: string[] = [];
    const setup = createIo({
      ask: async (question) => {
        writtenBeforeAsk = getWritten();
        prompts += 1;
        asked.push(question);
        return "yes";
      },
    });
    getWritten = setup.getWritten;
    const { io } = setup;
    const enabled = await runRetrospectiveCli(
      ["text-on", "--project", projectDir],
      io,
    );
    expect(JSON.parse(enabled.stdout).questionText).toBe("on");
    const first = await readConsent(targetConsentPath);
    expect(first.state).toBe("enabled");
    if (first.state !== "enabled") throw new Error("expected enabled consent");
    const firstChoice = first.record.textChoices?.[0];
    if (!firstChoice) throw new Error("expected first text choice");

    const repeated = await runRetrospectiveCli(
      ["text-on", "--project", projectDir],
      createIo().io,
    );
    expect(JSON.parse(repeated.stdout).changed).toBe(false);
    expect(prompts).toBe(1);
    expect(asked[0]).toBe('Type "yes" to turn it on: ');
    const design = await fs.readFile(
      path.join(PACKAGE_ROOT, "..", "docs", "srs", "srs-session-record.md"),
      "utf8",
    );
    const promptSection = design
      .split("\n`text-on` prints this before it asks:\n")[1]
      ?.split("\n\n## Technical Requirements")[0];
    if (!promptSection)
      throw new Error("SRS text-on prompt contract not found.");
    const expectedPrompt =
      promptSection
        .split("\n")
        .filter((line) => line.startsWith("> "))
        .map((line) =>
          line
            .slice(2)
            .replace("<name>", firstChoice.name)
            .replace("<folder>", projectDir),
        )
        .join("\n") + " ";
    expect(writtenBeforeAsk).toBe(expectedPrompt);
    expect(getWritten()).toBe(expectedPrompt);

    const off = await runRetrospectiveCli(
      ["text-off", "--id", firstChoice.projectId.slice(0, 12)],
      createIo({ isTTY: false }).io,
    );
    expect(JSON.parse(off.stdout).projects).toEqual([
      { name: firstChoice.name, id: firstChoice.projectId.slice(0, 12) },
    ]);
    await new Promise((resolve) => setTimeout(resolve, 2));
    const onAgain = await runRetrospectiveCli(
      ["text-on", "--project", projectDir],
      io,
    );
    expect(JSON.parse(onAgain.stdout).questionText).toBe("on");
    const final = await readConsent(targetConsentPath);
    expect(final.state).toBe("enabled");
    if (final.state !== "enabled") throw new Error("expected enabled consent");
    const finalChoice = final.record.textChoices?.[0];
    expect(finalChoice?.choiceId).not.toBe(firstChoice.choiceId);
    expect(Date.parse(finalChoice?.onSince ?? "")).toBeGreaterThan(
      Date.parse(firstChoice.onSince ?? ""),
    );
  });

  it("text-off changes one project to off with a new choice ID", async () => {
    const { tempHome, storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    const projectDir = path.join(tempHome, "text-off-rotates-choice");
    await fs.mkdir(projectDir);
    expect(
      spawnSync("git", ["init", "--quiet"], { cwd: projectDir }).status,
    ).toBe(0);
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      createIo().io,
    );
    await runRetrospectiveCli(
      ["text-on", "--project", projectDir],
      createIo().io,
    );
    const before = await readConsent(targetConsentPath);
    if (before.state !== "enabled") throw new Error("expected enabled consent");
    const choiceBefore = before.record.textChoices?.[0];
    if (!choiceBefore) throw new Error("expected text choice");

    const off = await runRetrospectiveCli(
      ["text-off", "--project", projectDir],
      createIo({ isTTY: false }).io,
    );
    expect(off.code).toBe(0);

    const after = await readConsent(targetConsentPath);
    if (after.state !== "enabled") throw new Error("expected enabled consent");
    const choiceAfter = after.record.textChoices?.find(
      (choice) => choice.projectId === choiceBefore.projectId,
    );
    expect(choiceAfter?.text).toBe("off");
    expect(choiceAfter?.choiceId).not.toBe(choiceBefore.choiceId);
    expect(choiceAfter?.onSince).toBeNull();
  });

  it.each(["project", "id"] as const)(
    "text-off leaves the other project unchanged when selected by %s",
    async (selector) => {
      const { tempHome, storeDir, sourceDir, targetConsentPath, createIo } =
        await setupHarness();
      const firstFolder = path.join(tempHome, "first-project");
      const secondFolder = path.join(tempHome, "second-project");
      await Promise.all(
        [firstFolder, secondFolder].map((folder) => fs.mkdir(folder)),
      );
      for (const folder of [firstFolder, secondFolder])
        expect(
          spawnSync("git", ["init", "--quiet"], { cwd: folder }).status,
        ).toBe(0);
      await runRetrospectiveCli(
        ["enable", "--store-root", storeDir, "--source-root", sourceDir],
        createIo().io,
      );
      const io = createIo().io;
      await runRetrospectiveCli(["text-on", "--project", firstFolder], io);
      await runRetrospectiveCli(["text-on", "--project", secondFolder], io);
      const before = await readConsent(targetConsentPath);
      if (before.state !== "enabled")
        throw new Error("expected enabled consent");
      const firstBefore = before.record.textChoices?.find(
        (choice) => choice.name === path.basename(firstFolder),
      );
      const secondBefore = before.record.textChoices?.find(
        (choice) => choice.name === path.basename(secondFolder),
      );
      if (!firstBefore || !secondBefore)
        throw new Error("expected both project choices");
      expect(firstBefore.projectId.slice(0, 12)).not.toBe(
        secondBefore.projectId.slice(0, 12),
      );

      const args =
        selector === "project"
          ? ["text-off", "--project", firstFolder]
          : ["text-off", "--id", firstBefore.projectId.slice(0, 12)];
      const off = await runRetrospectiveCli(
        args,
        createIo({ isTTY: false }).io,
      );
      expect(off.code).toBe(0);

      const after = await readConsent(targetConsentPath);
      if (after.state !== "enabled")
        throw new Error("expected enabled consent");
      const firstAfter = after.record.textChoices?.find(
        (choice) => choice.projectId === firstBefore.projectId,
      );
      const secondAfter = after.record.textChoices?.find(
        (choice) => choice.projectId === secondBefore.projectId,
      );
      expect(firstAfter?.text).toBe("off");
      expect(secondAfter).toEqual(secondBefore);
    },
  );

  it("does not overwrite consent changed while enable is prompting", async () => {
    const { storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      createIo().io,
    );
    const { io, getWritten } = createIo({
      ask: async () => {
        const original = await readConsent(targetConsentPath);
        if (original.state !== "enabled") throw new Error("expected original");
        await writeConsent(
          { ...original.record, grantId: "f".repeat(32) },
          targetConsentPath,
        );
        return "yes";
      },
    });
    const outcome = await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      io,
    );
    expect(JSON.parse(outcome.stderr).error.code).toBe("CONSENT_CHANGED");
    expect(getWritten()).toContain(
      "settings or the folder changed in the meantime.",
    );
    const current = await readConsent(targetConsentPath);
    expect(current.state).toBe("enabled");
    if (current.state === "enabled")
      expect(current.record.grantId).toBe("f".repeat(32));
  });
  it("enable resets old project choices and creates a new grant", async () => {
    const { storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    const original = {
      schemaVersion: 1 as const,
      consentTextVersion: CONSENT_TEXT_VERSION,
      grantId: "1".repeat(32),
      grantedAt: "2026-11-01T12:00:00.000Z",
      storeRoot: storeDir,
      allowedSourceRoots: [sourceDir],
      allowedAgentRecordRoots: [],
      storageRiskAcknowledged: true as const,
      textChoices: [
        {
          projectId: "a".repeat(64),
          name: "old-project",
          text: "off" as const,
          choiceId: "b".repeat(32),
          onSince: null,
          changedAt: "2026-11-01T12:00:00.000Z",
        },
      ],
    };
    await writeConsent(original, targetConsentPath);
    const { io, getWritten } = createIo();
    const outcome = await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      io,
    );
    expect(outcome.code).toBe(0);
    expect(getWritten()).toContain(
      "Question text will be off for every project.",
    );
    const current = await readConsent(targetConsentPath);
    expect(current.state).toBe("enabled");
    if (current.state === "enabled") {
      expect(current.record.grantId).not.toBe(original.grantId);
      expect(current.record.textChoices).toEqual([]);
    }
  });

  it("rejects text-on when the Git clone is replaced while answering", async () => {
    const { tempHome, storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    const projectDir = path.join(tempHome, "replaced-clone");
    await fs.mkdir(projectDir);
    expect(
      spawnSync("git", ["init", "--quiet"], { cwd: projectDir }).status,
    ).toBe(0);
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      createIo().io,
    );
    const bytesBefore = await fs.readFile(targetConsentPath);
    const { io } = createIo({
      ask: async () => {
        await fs.rm(projectDir, { recursive: true, force: true });
        await fs.mkdir(projectDir);
        expect(
          spawnSync("git", ["init", "--quiet"], { cwd: projectDir }).status,
        ).toBe(0);
        return "yes";
      },
    });

    const outcome = await runRetrospectiveCli(
      ["text-on", "--project", projectDir],
      io,
    );

    expect(JSON.parse(outcome.stderr).error.code).toBe("CONSENT_CHANGED");
    expect(await fs.readFile(targetConsentPath)).toEqual(bytesBefore);
  });

  it("does not write text-on when consent changes during its prompt", async () => {
    const { tempHome, storeDir, sourceDir, targetConsentPath, createIo } =
      await setupHarness();
    const projectDir = path.join(tempHome, "project-race");
    await fs.mkdir(projectDir);
    expect(
      spawnSync("git", ["init", "--quiet"], { cwd: projectDir }).status,
    ).toBe(0);
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      createIo().io,
    );
    const { io, getWritten } = createIo({
      ask: async () => {
        const current = await readConsent(targetConsentPath);
        if (current.state !== "enabled")
          throw new Error("expected enabled consent");
        await writeConsent(
          { ...current.record, grantId: "e".repeat(32) },
          targetConsentPath,
        );
        return "yes";
      },
    });
    const outcome = await runRetrospectiveCli(
      ["text-on", "--project", projectDir],
      io,
    );
    expect(JSON.parse(outcome.stderr).error.code).toBe("CONSENT_CHANGED");
    expect(getWritten()).toContain(
      "settings or the folder changed in the meantime.",
    );
    const current = await readConsent(targetConsentPath);
    expect(current.state).toBe("enabled");
    if (current.state === "enabled")
      expect(current.record.textChoices).toEqual([]);
  });
  it.skipIf(process.platform === "win32")(
    "consent-status for a permissive file reports disabled with reason permissive",
    async () => {
      const { storeDir, sourceDir, targetConsentPath, createIo } =
        await setupHarness();
      const { io: enableIo } = createIo({
        isTTY: true,
        ask: async () => "yes",
      });
      await runRetrospectiveCli(
        ["enable", "--store-root", storeDir, "--source-root", sourceDir],
        enableIo,
      );
      await fs.chmod(targetConsentPath, 0o644);

      const { io } = createIo();
      const outcome = await runRetrospectiveCli(["consent-status"], io);
      expect(outcome.code).toBe(0);
      expect(JSON.parse(outcome.stdout)).toEqual({
        schemaVersion: 1,
        state: "disabled",
        reason: "permissive",
      });
    },
  );
});

describe("concurrent retrospective CLI consent changes", () => {
  it("keeps both project changes when separate processes turn text off", async () => {
    const root = await temporaryDirectory();
    const config = path.join(root, "config");
    const sessions = path.join(root, "sessions");
    const firstFolder = path.join(root, "first-project");
    const secondFolder = path.join(root, "second-project");
    await Promise.all(
      [config, sessions, firstFolder, secondFolder].map((dir) => fs.mkdir(dir)),
    );
    expect(
      spawnSync("git", ["init", "--quiet"], { cwd: firstFolder }).status,
    ).toBe(0);
    expect(
      spawnSync("git", ["init", "--quiet"], { cwd: secondFolder }).status,
    ).toBe(0);
    const first = await identifyProject(
      firstFolder,
      new AbortController().signal,
    );
    const second = await identifyProject(
      secondFolder,
      new AbortController().signal,
    );
    if (!first || !second) throw new Error("expected temporary Git projects");
    const env = { ...process.env, XDG_CONFIG_HOME: config };
    const consentPath = consentFilePath(env, process.platform, root);
    await writeConsent(
      {
        schemaVersion: 1,
        consentTextVersion: CONSENT_TEXT_VERSION,
        grantId: "a".repeat(32),
        grantedAt: "2026-11-01T12:00:00.000Z",
        storeRoot: path.join(root, "store"),
        allowedSourceRoots: [sessions],
        allowedAgentRecordRoots: [],
        storageRiskAcknowledged: true,
        textChoices: [first, second].map((project, index) => ({
          projectId: project.id,
          name: project.name,
          text: "on" as const,
          choiceId: index.toString(16).padStart(32, "0"),
          onSince: "2026-11-01T12:00:00.000Z",
          changedAt: "2026-11-01T12:00:00.000Z",
        })),
      },
      consentPath,
    );

    const results = await Promise.all([
      runCliAsync(["text-off", "--project", firstFolder], env),
      runCliAsync(["text-off", "--project", secondFolder], env),
    ]);
    expect(results.map((result) => result.status)).toEqual([0, 0]);
    const final = await readConsent(consentPath);
    expect(final.state).toBe("enabled");
    if (final.state === "enabled") {
      expect(final.record.textChoices?.map((choice) => choice.text)).toEqual([
        "off",
        "off",
      ]);
    }
  });
});

describe("retrospective CLI index", () => {
  type TestHarness = {
    tempHome: string;
    tempConfig: string;
    storeDir: string;
    sourceDir: string;
    targetConsentPath: string;
    createIo: (overrides?: Partial<CliIo>) => {
      io: CliIo;
      getWritten: () => string;
    };
  };

  async function setupHarness(): Promise<TestHarness> {
    const tempHome = await temporaryDirectory();
    const tempConfig = path.join(tempHome, "custom-config");
    await fs.mkdir(tempConfig, { recursive: true });
    const storeDir = path.join(tempHome, "store");
    await fs.mkdir(storeDir, { recursive: true, mode: 0o700 });
    const sourceDir = path.join(tempHome, "sessions");
    await fs.mkdir(sourceDir, { recursive: true });
    const targetConsentPath = consentFilePath(
      { XDG_CONFIG_HOME: tempConfig },
      process.platform,
      tempHome,
    );

    const createIo = (overrides?: Partial<CliIo>) => {
      let written = "";
      const io: CliIo = {
        isTTY: true,
        ask: async () => "yes",
        write: (text: string) => {
          written += text;
        },
        env: { XDG_CONFIG_HOME: tempConfig },
        platform: process.platform,
        home: tempHome,
        ...overrides,
      };
      return { io, getWritten: () => written };
    };

    return {
      tempHome,
      tempConfig,
      storeDir,
      sourceDir,
      targetConsentPath,
      createIo,
    };
  }

  it("--help includes index command in usage", async () => {
    const { createIo } = await setupHarness();
    const { io } = createIo();
    const outcome = await runRetrospectiveCli(["--help"], io);
    expect(outcome.code).toBe(0);
    expect(outcome.stdout).toContain(
      "agent-skills-standard-mcp retrospective index [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--folder NAME]",
    );
  });

  it("index with no consent file -> code 0, state: disabled", async () => {
    const { createIo } = await setupHarness();
    const { io } = createIo();
    const outcome = await runRetrospectiveCli(["index"], io);
    expect(outcome.code).toBe(0);
    expect(outcome.stderr).toBe("");
    expect(JSON.parse(outcome.stdout)).toEqual({
      schemaVersion: 1,
      state: "disabled",
      reason: "missing",
    });
  });

  it("index with invalid date -> code 1, stderr has INVALID_DATE", async () => {
    const { createIo } = await setupHarness();
    const { io } = createIo();
    const outcome = await runRetrospectiveCli(
      ["index", "--since", "2026-99-99"],
      io,
    );
    expect(outcome.code).toBe(1);
    expect(outcome.stdout).toBe("");
    expect(JSON.parse(outcome.stderr)).toEqual({
      schemaVersion: 1,
      error: { code: "INVALID_DATE" },
    });
  });

  it("index with invalid range (since > until) -> code 1, stderr has INVALID_RANGE", async () => {
    const { createIo } = await setupHarness();
    const { io } = createIo();
    const outcome = await runRetrospectiveCli(
      ["index", "--since", "2026-10-25", "--until", "2026-10-01"],
      io,
    );
    expect(outcome.code).toBe(1);
    expect(outcome.stdout).toBe("");
    expect(JSON.parse(outcome.stderr)).toEqual({
      schemaVersion: 1,
      error: { code: "INVALID_RANGE" },
    });
  });

  it("index with invalid folder (control character) -> code 1, stderr has INVALID_FOLDER", async () => {
    const { createIo } = await setupHarness();
    const { io } = createIo();
    const outcome = await runRetrospectiveCli(
      ["index", "--folder", "bad\x01folder"],
      io,
    );
    expect(outcome.code).toBe(1);
    expect(outcome.stdout).toBe("");
    expect(JSON.parse(outcome.stderr)).toEqual({
      schemaVersion: 1,
      error: { code: "INVALID_FOLDER" },
    });
  });

  it("index with unknown flag -> code 2 (usage error)", async () => {
    const { createIo } = await setupHarness();
    const { io } = createIo();
    const outcome = await runRetrospectiveCli(
      ["index", "--root", "/tmp/store"],
      io,
    );
    expect(outcome.code).toBe(2);
    expect(outcome.stderr).toContain("Invalid arguments.");
  });

  it("starting the packaged bin without arguments serves MCP and does not run the retrospective CLI", () => {
    const initialize = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "spec", version: "0" },
      },
    });
    const result = spawnSync(process.execPath, [CLI_PATH], {
      encoding: "utf8",
      input: `${initialize}\n`,
      timeout: 8_000,
      env: { ...process.env },
    });
    expect(result.stdout).toContain('"serverInfo"');
    expect(result.stderr).not.toContain("A command is required");
  });

  it("index with enabled consent produces written state with counts and date range", async () => {
    const { storeDir, sourceDir, createIo } = await setupHarness();
    const { io: enableIo } = createIo({
      isTTY: true,
      ask: async () => "yes",
    });
    await runRetrospectiveCli(
      ["enable", "--store-root", storeDir, "--source-root", sourceDir],
      enableIo,
    );

    const { io } = createIo();
    const outcome = await runRetrospectiveCli(
      ["index", "--since", "2026-10-01", "--until", "2026-10-31"],
      io,
    );
    expect(outcome.code).toBe(0);
    expect(outcome.stderr).toBe("");
    const parsed = JSON.parse(outcome.stdout);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.state).toBe("written");
    expect(typeof parsed.path).toBe("string");
    expect(path.isAbsolute(parsed.path)).toBe(true);
    expect(path.basename(parsed.path)).toBe("index.html");
    expect(typeof parsed.sessions).toBe("number");
    expect(typeof parsed.omitted).toBe("number");
    expect(typeof parsed.unreadable).toBe("number");
    expect(parsed.since).toBe("2026-10-01");
    expect(parsed.until).toBe("2026-10-31");
  });
});

describe("explicit local session selection", () => {
  it("prepares one selected native session through the CLI entry point", async () => {
    const root = await temporaryDirectory();
    const sessions = path.join(root, "sessions");
    const store = path.join(root, "store");
    const config = path.join(root, "config");
    const workspace = path.join(root, "workspace");
    await fs.mkdir(sessions, { recursive: true });
    await fs.mkdir(config, { recursive: true });
    const sessionFile = path.join(sessions, "selected-0001.jsonl");
    await fs.writeFile(
      sessionFile,
      [
        JSON.stringify({
          type: "session",
          version: 3,
          id: "selected-0001",
          timestamp: "2026-11-01T12:00:00.000Z",
          cwd: workspace,
        }),
        JSON.stringify({
          type: "message",
          id: "turn-1",
          timestamp: "2026-11-01T12:01:00.000Z",
          message: { role: "assistant", content: "work" },
        }),
        "",
      ].join("\n"),
      { mode: 0o600 },
    );
    const env = { XDG_CONFIG_HOME: config };
    const platform: NodeJS.Platform = "linux";
    await writeConsent(
      {
        schemaVersion: 1,
        consentTextVersion: CONSENT_TEXT_VERSION,
        grantId: "a".repeat(32),
        grantedAt: "2026-11-01T12:00:00.000Z",
        storeRoot: store,
        allowedSourceRoots: [sessions],
        allowedAgentRecordRoots: [],
        storageRiskAcknowledged: true,
      },
      consentFilePath(env, platform, root),
    );
    const io: CliIo = {
      isTTY: false,
      ask: async () => "",
      write: () => {},
      env,
      platform,
      home: root,
    };

    const outcome = await runRetrospectiveCli(
      ["prepare", "--session", sessionFile],
      io,
    );
    expect(outcome.code).toBe(0);
    const payload = JSON.parse(outcome.stdout) as {
      state: string;
      evidenceMode: string;
      sessions: number;
    };
    expect(payload.state).toBe("prepared");
    expect(payload.evidenceMode).toBe("native-files");
    expect(payload.sessions).toBe(1);
  });

  it("names the real reason for a refused chosen session", async () => {
    const root = await temporaryDirectory();
    const sessions = path.join(root, "sessions");
    const store = path.join(root, "store");
    const config = path.join(root, "config");
    await fs.mkdir(sessions, { recursive: true });
    await fs.mkdir(config, { recursive: true });
    const env = { XDG_CONFIG_HOME: config };
    const platform: NodeJS.Platform = "linux";
    await writeConsent(
      {
        schemaVersion: 1,
        consentTextVersion: CONSENT_TEXT_VERSION,
        grantId: "b".repeat(32),
        grantedAt: "2026-11-01T12:00:00.000Z",
        storeRoot: store,
        allowedSourceRoots: [sessions],
        allowedAgentRecordRoots: [],
        storageRiskAcknowledged: true,
      },
      consentFilePath(env, platform, root),
    );
    const broken = path.join(sessions, "broken.jsonl");
    await fs.writeFile(broken, "no json\n", { mode: 0o600 });
    const child = path.join(sessions, "child.jsonl");
    await fs.writeFile(
      child,
      `${JSON.stringify({
        type: "session",
        version: 3,
        id: "child-0001",
        timestamp: "2026-11-01T12:00:00.000Z",
        cwd: path.join(root, "workspace"),
        parentSession: "parent-0001",
      })}\n`,
      { mode: 0o600 },
    );
    const cases = [
      {
        file: broken,
        code: "UNAVAILABLE_SESSION",
        sentence: "AGS cannot read this file.",
      },
      {
        file: child,
        code: "CHILD_SESSION",
        sentence: "This session came from another one:",
      },
    ];
    for (const testCase of cases) {
      let written = "";
      const outcome = await runRetrospectiveCli(
        ["prepare", "--session", testCase.file],
        {
          isTTY: false,
          ask: async () => "",
          write: (text) => {
            written += text;
          },
          env,
          platform,
          home: root,
        },
      );
      expect(outcome.code, testCase.code).toBe(1);
      expect(JSON.parse(outcome.stderr), testCase.code).toEqual({
        schemaVersion: 1,
        error: { code: testCase.code },
      });
      expect(written, testCase.code).toContain(testCase.sentence);
    }
  });
});

describe("retrospective consent lock with built processes", () => {
  it("waits for an in-process text section before built text-off succeeds", async () => {
    const project = await createTextProject();
    const marker = "BUILT-TEXT-OFF-WAIT-MARKER";
    let release = () => {};
    const heldSection = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered = () => {};
    const sectionEntered = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let runPromise: ReturnType<TextProject["prepare"]> | undefined;
    try {
      const session = await project.writeSession({
        forms: [{ question: marker, options: ["one", "two"], chosen: 0 }],
      });
      const sectionRun = project.prepare(session, {
        insideSection: async () => {
          entered();
          await heldSection;
        },
      });
      runPromise = sectionRun;
      await sectionEntered;
      const offPromise = runCliAsync(
        ["text-off", "--all"],
        makeBuiltEnv(project),
      );
      let offFinished = false;
      void offPromise.then(() => {
        offFinished = true;
      });
      for (let turn = 0; turn < 5; turn += 1)
        await new Promise<void>((resolve) => setImmediate(resolve));
      await new Promise<void>((resolve) => setTimeout(resolve, 200));
      expect(offFinished).toBe(false);
      release();
      const [run, off] = await Promise.all([sectionRun, offPromise]);
      expect(run.state).toBe("prepared");
      expect(off.status).toBe(0);
      expect(await project.filesHolding(marker)).toHaveLength(2);
    } finally {
      release();
      if (runPromise) await runPromise.catch(() => undefined);
      await project.dispose();
    }
  });

  it("returns CONSENT_CHANGED when built text-off wins before publishing", async () => {
    const project = await createTextProject();
    const marker = "BUILT-TEXT-OFF-BEFORE-PUBLISH-MARKER";
    try {
      const session = await project.writeSession({
        forms: [{ question: marker, options: ["one", "two"], chosen: 0 }],
      });
      const result = await project.prepare(session, {
        afterSnapshot: async () => {
          const off = await runCliAsync(
            ["text-off", "--project", project.clone],
            makeBuiltEnv(project),
          );
          expect(off.status).toBe(0);
        },
      });
      expect(result).toMatchObject({
        state: "failed",
        code: "CONSENT_CHANGED",
      });
      expect(await project.filesHolding(marker)).toEqual([]);
    } finally {
      await project.dispose();
    }
  });

  it("keeps permitted text only in the record and report from the built stdio server", async () => {
    const project = await createTextProject();
    const marker = "BUILT-STDIO-QUESTION-MARKER";
    const optionMarker = "BUILT-STDIO-OPTION-MARKER";
    const answerMarker = "BUILT-STDIO-ANSWER-MARKER";
    const serverStderr: string[] = [];
    let stderrEnded: Promise<void> | undefined;
    let client: Client | undefined;
    try {
      const consent = await readConsent(project.consentPath);
      if (consent.state !== "enabled")
        throw new Error("expected enabled consent");
      const onSince = Date.parse(
        consent.record.textChoices?.[0]?.onSince ?? "",
      );
      const session = await project.writeSession({
        startedMs: Math.max(Date.now() - 2_000, onSince + 1),
        forms: [
          {
            question: marker,
            options: ["one", optionMarker],
            chosen: 1,
            typed: answerMarker,
          },
        ],
      });
      const server = await startBuiltServer(
        project.clone,
        project.home,
        session,
        serverStderr,
      );
      client = server.client;
      stderrEnded = server.stderrEnded;
      await bindServerSession(client, session);
      const response = await client.callTool({
        name: "prepare_retrospective",
        arguments: {},
      });
      const toolText = responseText(response);
      expect(response.isError).not.toBe(true);
      const markers = [marker, optionMarker, answerMarker];
      for (const value of markers) {
        expect(toolText).not.toContain(value);
        expect(JSON.stringify(response)).not.toContain(value);
      }
      const ledgerPath = toolText.match(/(?:- )?Ledger:\s*(\S+)/)?.[1];
      if (!ledgerPath)
        throw new Error("Built server did not return its ledger path.");
      const ledger = JSON.parse(await fs.readFile(ledgerPath, "utf8")) as {
        questionForms: { items: Array<{ text?: string }> };
      };
      expect(
        ledger.questionForms.items.some((item) => item.text === "included"),
      ).toBe(true);
      const ledgerText = await fs.readFile(ledgerPath, "utf8");
      for (const value of markers) expect(ledgerText).toContain(value);
      const held = await project.filesHolding(marker);
      expect(held).toHaveLength(2);
      const report = held.find((file) => path.basename(file) === "report.html");
      if (!report)
        throw new Error("Built server did not store its report page.");
      const reportText = await fs.readFile(
        path.join(project.storeRoot, report),
        "utf8",
      );
      for (const value of markers) expect(reportText).toContain(value);
      if (client) {
        await client.close();
        client = undefined;
      }
      await stderrEnded;
      const stderrText = serverStderr.join("");
      expect(stderrText).toContain("[ags-mcp] stdio transport connected");
      for (const value of markers) expect(stderrText).not.toContain(value);
    } finally {
      if (client) await client.close().catch(() => undefined);
      await project.dispose();
    }
  });

  it("marks a session folder-changed when the built server starts elsewhere", async () => {
    const project = await createTextProject();
    const marker = "BUILT-STDIO-OTHER-FOLDER-MARKER";
    let client: Client | undefined;
    try {
      const consent = await readConsent(project.consentPath);
      if (consent.state !== "enabled")
        throw new Error("expected enabled consent");
      const onSince = Date.parse(
        consent.record.textChoices?.[0]?.onSince ?? "",
      );
      const session = await project.writeSession({
        startedMs: Math.max(Date.now() - 2_000, onSince + 1),
        forms: [{ question: marker, options: ["one", "two"], chosen: 0 }],
      });
      const otherFolder = path.join(project.home, "different-start-folder");
      await fs.mkdir(otherFolder);
      const server = await startBuiltServer(
        otherFolder,
        project.home,
        session,
        [],
      );
      client = server.client;
      await bindServerSession(client, session);
      const response = await client.callTool({
        name: "prepare_retrospective",
        arguments: {},
      });
      const toolText = responseText(response);
      expect(toolText).not.toContain(marker);
      const ledgerPath = toolText.match(/(?:- )?Ledger:\s*(\S+)/)?.[1];
      if (!ledgerPath)
        throw new Error("Built server did not return its ledger path.");
      const ledger = JSON.parse(await fs.readFile(ledgerPath, "utf8")) as {
        questionForms: { items: Array<{ text?: string }> };
      };
      expect(
        ledger.questionForms.items.some(
          (item) => item.text === "folder-changed",
        ),
      ).toBe(true);
      expect(await project.filesHolding(marker)).toEqual([]);
    } finally {
      if (client) await client.close().catch(() => undefined);
      await project.dispose();
    }
  });

  it("reports an oversized selected native source without publishing", async () => {
    const root = await temporaryDirectory();
    const sessions = path.join(root, "sessions");
    const store = path.join(root, "store");
    const config = path.join(root, "config");
    const sessionFile = path.join(sessions, "large-0001.jsonl");
    await fs.mkdir(sessions, { recursive: true });
    await fs.mkdir(config, { recursive: true });
    const handle = await fs.open(sessionFile, "w");
    try {
      await handle.writeFile(
        `${JSON.stringify({
          type: "session",
          version: 3,
          id: "large-0001",
          timestamp: "2026-11-01T12:00:00.000Z",
          cwd: path.join(root, "workspace"),
        })}\n`,
      );
      await handle.truncate(128 * 1024 * 1024 + 1);
    } finally {
      await handle.close();
    }
    const env = { XDG_CONFIG_HOME: config };
    await writeConsent(
      {
        schemaVersion: 1,
        consentTextVersion: CONSENT_TEXT_VERSION,
        grantId: "c".repeat(32),
        grantedAt: "2026-11-01T12:00:00.000Z",
        storeRoot: store,
        allowedSourceRoots: [sessions],
        allowedAgentRecordRoots: [],
        storageRiskAcknowledged: true,
      },
      consentFilePath(env, "linux", root),
    );

    const outcome = await runRetrospectiveCli(
      ["prepare", "--session", sessionFile],
      {
        isTTY: false,
        ask: async () => "",
        write: () => {},
        env,
        platform: "linux",
        home: root,
      },
    );

    expect(outcome.code).toBe(1);
    expect(JSON.parse(outcome.stderr)).toEqual({
      schemaVersion: 1,
      error: {
        code: "SOURCE_TOO_LARGE",
        message:
          "Selected native session source exceeds the 134,217,728-byte (128 MiB) limit.",
      },
    });
    await expect(fs.lstat(store)).rejects.toMatchObject({ code: "ENOENT" });
  });
});
