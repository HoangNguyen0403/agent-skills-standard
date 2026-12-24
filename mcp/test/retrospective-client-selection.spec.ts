import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  CLIENT_INFO_META_KEY,
  type McpServer,
} from "@modelcontextprotocol/server";
import { outcomeStoreFile } from "../src/retrospective/outcome-store";
import { buildServer } from "../src/server";
import {
  CONSENT_TEXT_VERSION,
  writeConsent,
  type ConsentRecord,
} from "../src/retrospective/consent";
import { SessionTracker } from "../src/services/SessionTracker";
import {
  createClientNameResolver,
  sessionSelectionEnv,
} from "../src/services/ClientIdentity";

const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryRoots.map((dir) =>
      fs.rm(dir, { recursive: true, force: true }).catch(() => undefined),
    ),
  );
  temporaryRoots.length = 0;
});

type RegisteredTool = {
  handler: (
    args: Record<string, unknown>,
    requestContext?: unknown,
  ) => Promise<{ content: Array<{ text: string }> }>;
};

/** The SDK keeps its registered tools outside the public types; tests read them directly. */
type ServerWithTools = { _registeredTools: Record<string, RegisteredTool> };

function toolsOf(server: McpServer): Record<string, RegisteredTool> {
  const withTools = server as unknown as ServerWithTools;
  return withTools._registeredTools;
}

/** A 2026-era request envelope that names one client, as on a single request. */
function envelope(clientName: string): unknown {
  return {
    mcpReq: { envelope: { [CLIENT_INFO_META_KEY]: { name: clientName } } },
  };
}

function consentRecord(
  storeRoot: string,
  allowedSourceRoots: string[],
): ConsentRecord {
  return {
    schemaVersion: 1,
    consentTextVersion: CONSENT_TEXT_VERSION,
    grantId: "b".repeat(32),
    grantedAt: new Date().toISOString(),
    storeRoot,
    allowedSourceRoots,
    storageRiskAcknowledged: true,
  };
}

async function createSkillsFixture(root: string): Promise<string> {
  const skills = path.join(root, "skills");
  await fs.mkdir(skills, { recursive: true });
  await fs.writeFile(
    path.join(skills, "metadata.json"),
    JSON.stringify({
      file_routing: { ts: ["typescript"] },
      broad_globs: ["**/*.ts"],
      base_language_skills: { typescript: "typescript-language" },
    }),
  );
  const skillDir = path.join(skills, "typescript", "typescript-language");
  await fs.mkdir(skillDir, { recursive: true });
  await fs.writeFile(
    path.join(skillDir, "SKILL.md"),
    `---\nname: typescript-language\ndescription: typescript rules\nmetadata:\n  triggers:\n    files: ["**/*.ts"]\n    keywords: ["typescript"]\n---\n# typescript\n`,
  );
  return skills;
}

type Fixture = {
  tracker: SessionTracker;
  consentPath: string;
  storeRoot: string;
  hostEnv: NodeJS.ProcessEnv;
  server: McpServer;
};

/**
 * A real stdio server over a consented store and one OMP session whose
 * environment is exactly what an OMP agent hands its own server.
 */
async function setup(prefix: string): Promise<Fixture> {
  const root = await fs.mkdtemp(
    path.join(await fs.realpath(os.tmpdir()), `ags-client-${prefix}-`),
  );
  temporaryRoots.push(root);
  const workspace = path.join(root, "workspace");
  const sessions = path.join(root, "sessions");
  const store = path.join(root, "store");
  const consentPath = path.join(root, "consent.json");
  await fs.mkdir(workspace, { recursive: true });
  await fs.mkdir(sessions, { recursive: true, mode: 0o700 });
  await writeConsent(consentRecord(store, [sessions]), consentPath);

  const tracker = new SessionTracker();
  tracker.record({
    via: "load_skills_for_files",
    input: ["src/index.ts"],
    loaded: ["typescript-language"],
  });
  const observed = tracker.observedToolCalls();
  const atMs = Date.parse(observed[observed.length - 1].at);
  const sessionId = "sess-main-owner";
  const sessionFile = path.join(sessions, `${sessionId}.jsonl`);
  const callId = "call-1";
  await fs.writeFile(
    sessionFile,
    [
      JSON.stringify({
        type: "session",
        version: 3,
        id: sessionId,
        timestamp: new Date(atMs).toISOString(),
        cwd: workspace,
      }),
      JSON.stringify({
        type: "message",
        id: "msg-1",
        timestamp: new Date(atMs - 50).toISOString(),
        message: {
          role: "assistant",
          content: [
            {
              type: "toolCall",
              id: callId,
              name: "write",
              arguments: {
                path: "xd://mcp__agent_skills_standard_load_skills_for_files",
                files: ["src/index.ts"],
              },
            },
          ],
        },
      }),
      JSON.stringify({
        type: "message",
        id: "res-1",
        timestamp: new Date(atMs + 50).toISOString(),
        message: {
          role: "toolResult",
          toolCallId: callId,
          toolName: "write",
          content: [{ type: "text", text: "ok" }],
        },
      }),
    ].join("\n") + "\n",
    { mode: 0o600 },
  );

  const skillsDir = await createSkillsFixture(root);
  const server = await buildServer(
    { projectRoot: workspace, skillsDir, setup: { kind: "ready" } },
    {
      transport: "stdio",
      tracker,
      consentPath,
      hostEnv: { PI_SESSION_FILE: sessionFile, PI_SESSION_ID: sessionId },
    },
  );
  return {
    tracker,
    consentPath,
    storeRoot: store,
    hostEnv: { PI_SESSION_FILE: sessionFile, PI_SESSION_ID: sessionId },
    server,
  };
}

const OUTCOME_ARGS = {
  check_id: "11111111-1111-4111-8111-111111111111",
  attempt_id: "22222222-2222-4222-8222-222222222222",
  outcome: "failed" as const,
};

const eligibleCompletion = {
  role: "orchestrator" as const,
  activeTasks: 0,
  pendingTasks: 0,
};

describe("session selection by client name", () => {
  it("treats the two exact names as clients whose sessions AGS cannot read", () => {
    const env = {
      PASEO_AGENT_ID: "agent-1",
      PI_SESSION_FILE: "/tmp/s.jsonl",
      PI_SESSION_ID: "sess",
      PATH: "/bin",
    };
    expect(sessionSelectionEnv("codex-mcp-client", env)).toEqual({
      PATH: "/bin",
    });
    expect(sessionSelectionEnv("claude-code", env)).toEqual({ PATH: "/bin" });
    expect(sessionSelectionEnv("omp-coding-agent", env)).toBe(env);
    expect(sessionSelectionEnv("unknown-client", env)).toBe(env);
    expect(sessionSelectionEnv(null, env)).toBe(env);
  });

  it("reads a connection-scoped name when the request carries none", () => {
    const resolve = createClientNameResolver(() => ({
      name: "codex-mcp-client",
    }));
    expect(resolve()).toBe("codex-mcp-client");
  });

  it("prepares counts only for a codex client in an OMP agent's environment", async () => {
    const fixture = await setup("codex");
    const tool = toolsOf(fixture.server)["prepare_retrospective"];

    const result = await tool.handler(
      { title: "fix the parser" },
      envelope("codex-mcp-client"),
    );

    expect(result.content[0].text).toContain("evidence mode: tracker-only");
  });

  it("prepares counts only for claude-code in an OMP agent's environment", async () => {
    const fixture = await setup("claude");
    const tool = toolsOf(fixture.server)["prepare_retrospective"];

    const result = await tool.handler(
      { title: "fix the parser" },
      envelope("claude-code"),
    );

    expect(result.content[0].text).toContain("evidence mode: tracker-only");
  });

  it("prepares the session for an OMP client", async () => {
    const fixture = await setup("omp");
    const tool = toolsOf(fixture.server)["prepare_retrospective"];

    const result = await tool.handler(
      { title: "fix the parser" },
      envelope("omp-coding-agent"),
    );

    expect(result.content[0].text).toContain("evidence mode: native-files");
  });

  it("keeps today's behavior for an unknown client name", async () => {
    const fixture = await setup("unknown");
    const tool = toolsOf(fixture.server)["prepare_retrospective"];

    const result = await tool.handler(
      { title: "fix the parser" },
      envelope("some-other-client"),
    );

    expect(result.content[0].text).toContain("evidence mode: native-files");
  });

  it("publishes nothing for an automatic run from a codex client", async () => {
    const fixture = await setup("auto-codex");
    const tool = toolsOf(fixture.server)["get_session_cost"];

    const result = await tool.handler(
      {
        workflow: "implement-feature",
        outcome: "implemented",
        completion: eligibleCompletion,
      },
      envelope("codex-mcp-client"),
    );

    expect(result.content[0].text).toContain(
      "requires a positively bound native session",
    );
  });

  it.each(["claude-code", "codex-mcp-client"])(
    "refuses an outcome record from %s and stores nothing",
    async (clientName) => {
      const fixture = await setup("outcome-refused");
      const tool = toolsOf(fixture.server)["record_outcome"];

      const result = await tool.handler(OUTCOME_ARGS, envelope(clientName));

      expect(result.content[0].text).toBe(
        "Outcome record rejected: no trusted host session context.",
      );
      await expect(
        fs.access(outcomeStoreFile(fixture.storeRoot)),
      ).rejects.toThrow();
    },
  );

  it.each(["omp-coding-agent", "some-other-client"])(
    "accepts an outcome record from %s",
    async (clientName) => {
      const fixture = await setup("outcome-accepted");
      const tool = toolsOf(fixture.server)["record_outcome"];

      const result = await tool.handler(OUTCOME_ARGS, envelope(clientName));

      expect(result.content[0].text).toBe("Outcome record accepted.");
      await expect(
        fs.access(outcomeStoreFile(fixture.storeRoot)),
      ).resolves.toBeUndefined();
    },
  );

  it("prepares the bound session for an automatic run from an OMP client", async () => {
    const fixture = await setup("auto-omp");
    const tool = toolsOf(fixture.server)["get_session_cost"];

    const result = await tool.handler(
      {
        workflow: "implement-feature",
        outcome: "implemented",
        completion: eligibleCompletion,
      },
      envelope("omp-coding-agent"),
    );

    expect(result.content[0].text).toContain("Retrospective prepared");
  });
});
