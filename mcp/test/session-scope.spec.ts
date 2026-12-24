import { spawn } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "fs-extra";
import { describe, expect, it } from "vitest";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import {
  StdioClientTransport,
  getDefaultEnvironment,
} from "@modelcontextprotocol/client/stdio";
import { CLIENT_INFO_META_KEY } from "@modelcontextprotocol/server";
import type { ResolvedConfig } from "../src/config";
import { createStdioServer } from "../src/stdio";
import { SessionTracker } from "../src/services/SessionTracker";

const currentFileDir = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const tsxPackagePath = require.resolve("tsx/package.json");
const tsxPackage = JSON.parse(fs.readFileSync(tsxPackagePath, "utf8")) as {
  bin: string;
};
const tsxCli = path.resolve(path.dirname(tsxPackagePath), tsxPackage.bin);
const serverSrc = path.resolve(currentFileDir, "../src/index.ts");
const nodeModulesDir = path.resolve(currentFileDir, "../node_modules");

const NO_AGENT_ID_WARNING =
  "**This is not a record of your session.** Other sessions in this folder can use the same server process, and the host gives no session id to tell them apart. The list can contain skills they loaded.";

function configFor(root: string): ResolvedConfig {
  return {
    projectRoot: root,
    skillsDir: null,
    setup: { kind: "no-skills-dir", projectRoot: root, candidates: [] },
  };
}

async function writeReadyProject(root: string): Promise<void> {
  const skills = path.join(root, "skills");
  await fs.ensureDir(path.join(skills, "demo", "demo-skill"));
  await fs.writeJson(path.join(skills, "metadata.json"), {
    file_routing: {},
    broad_globs: [],
    base_language_skills: {},
  });
  await fs.writeFile(
    path.join(skills, "demo", "demo-skill", "SKILL.md"),
    "---\nname: demo-skill\ndescription: demo\n---\n# demo\n",
  );
  await fs.writeFile(path.join(root, "AGENTS.md"), "# fixture\n");
}

function envelope(clientName: string): Record<string, unknown> {
  return {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientCapabilities": {},
    [CLIENT_INFO_META_KEY]: { name: clientName, version: "1.0.0" },
  };
}

function discoverRequest(
  clientName: string,
  id: number = 42,
): Record<string, unknown> {
  return {
    jsonrpc: "2.0",
    id,
    method: "server/discover",
    params: { _meta: envelope(clientName) },
  };
}

/** Runs one server process over raw JSON-RPC lines and collects its answers. */
async function runRawServer(
  root: string,
  messages: Array<Record<string, unknown>>,
): Promise<{ code: number | null; responses: Array<Record<string, unknown>> }> {
  const child = spawn(process.execPath, [tsxCli, serverSrc], {
    cwd: root,
    env: childEnv(root, null),
    stdio: ["pipe", "pipe", "pipe"],
  });
  const stdoutChunks: Buffer[] = [];
  child.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
  for (const message of messages) {
    child.stdin.write(`${JSON.stringify(message)}\n`);
  }
  child.stdin.end();
  const [code] = (await once(child, "close")) as [
    number | null,
    NodeJS.Signals | null,
  ];
  const responses = Buffer.concat(stdoutChunks)
    .toString("utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  return { code, responses };
}

function resultText(result: { content?: unknown }): string {
  if (!Array.isArray(result.content)) return "";
  return result.content
    .map((item: unknown) =>
      typeof item === "object" &&
      item !== null &&
      "text" in item &&
      typeof item.text === "string"
        ? item.text
        : "",
    )
    .join("\n");
}

/**
 * States the agent id explicitly: the test runner can itself run inside a
 * Paseo agent, so an inherited value must not decide the child's environment.
 */
function childEnv(
  root: string,
  agentId: string | null,
): Record<string, string> {
  const env: Record<string, string> = {
    ...getDefaultEnvironment(),
    SKILLS_PROJECT_ROOT: root,
    MCP_TRANSPORT: "stdio",
    NODE_PATH: nodeModulesDir,
  };
  if (agentId === null) {
    delete env.PASEO_AGENT_ID;
  } else {
    env.PASEO_AGENT_ID = agentId;
  }
  return env;
}

async function connectStdioClient(
  root: string,
  clientName: string,
  agentId: string | null = null,
): Promise<Client> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [tsxCli, serverSrc],
    cwd: root,
    env: childEnv(root, agentId),
    stderr: "ignore",
  });
  const client = new Client(
    { name: clientName, version: "1.0.0" },
    { versionNegotiation: { mode: "auto" } },
  );
  await client.connect(transport);
  return client;
}

describe("stdio protocol negotiation for process-sharing clients", () => {
  it("leaves a caller-supplied transport on the 2026-07-28 revision", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-own-transport-"));
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    createStdioServer(configFor(root), new SessionTracker(), {
      transport: serverTransport,
    });
    const client = new Client(
      { name: "omp-coding-agent", version: "1.0.0" },
      { versionNegotiation: { mode: "auto" } },
    );
    try {
      await client.connect(clientTransport);
      expect(client.getNegotiatedProtocolVersion()).toBe("2026-07-28");
    } finally {
      await client.close();
      await fs.remove(root);
    }
  });

  it("names the Paseo agent that the server process was started for", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-shared-"));
    try {
      await writeReadyProject(root);
      const client = await connectStdioClient(
        root,
        "omp-coding-agent",
        "agent-shared-123",
      );
      try {
        expect(client.getNegotiatedProtocolVersion()).toBe("2025-11-25");

        const bodies = [
          resultText(
            await client.callTool({
              name: "audit_session_compliance",
              arguments: {},
            }),
          ),
          resultText(
            await client.callTool({ name: "get_session_cost", arguments: {} }),
          ),
        ];
        for (const body of bodies) {
          expect(body).toContain("started for Paseo agent `agent-shared-123`");
          expect(body).toContain("unless the MCP entry names `PASEO_AGENT_ID`");
          expect(body).not.toContain("This is not a record of your session.");
        }
      } finally {
        await client.close();
      }
    } finally {
      await fs.remove(root);
    }
  });

  it("warns that the host names no Paseo agent", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-no-agent-"));
    try {
      await writeReadyProject(root);
      const client = await connectStdioClient(root, "omp-coding-agent");
      try {
        const bodies = [
          resultText(
            await client.callTool({
              name: "audit_session_compliance",
              arguments: {},
            }),
          ),
          resultText(
            await client.callTool({ name: "get_session_cost", arguments: {} }),
          ),
        ];
        for (const body of bodies) {
          expect(body).toContain(NO_AGENT_ID_WARNING);
        }
      } finally {
        await client.close();
      }
    } finally {
      await fs.remove(root);
    }
  });

  it("negotiates 2025-11-25 with omp-coding-agent and 2026-07-28 with other clients", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-scope-"));
    try {
      const ompClient = await connectStdioClient(root, "omp-coding-agent");
      try {
        expect(ompClient.getNegotiatedProtocolVersion()).toBe("2025-11-25");
        const result = await ompClient.callTool({
          name: "list_categories",
          arguments: {},
        });
        expect(result.isError).not.toBe(true);
      } finally {
        await ompClient.close();
      }

      const otherClient = await connectStdioClient(root, "claude-code");
      try {
        expect(otherClient.getNegotiatedProtocolVersion()).toBe("2026-07-28");
      } finally {
        await otherClient.close();
      }
    } finally {
      await fs.remove(root);
    }
  });

  it("answers server/discover from omp-coding-agent with handshake versions only", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-discover-"));
    try {
      const { code, responses } = await runRawServer(root, [
        discoverRequest("omp-coding-agent"),
      ]);
      expect(code).toBe(0);
      expect(responses).toHaveLength(1);

      const response = responses[0];
      expect(response.error).toBeUndefined();
      const result = response.result as Record<string, unknown>;
      expect(result.supportedVersions).toContain("2025-11-25");
      expect(result.supportedVersions).not.toContain("2026-07-28");
      expect(result.capabilities).toMatchObject({ tools: expect.anything() });
      expect(typeof result.instructions).toBe("string");
      expect(result.instructions).not.toBe("");
    } finally {
      await fs.remove(root);
    }
  });

  it("keeps answering a client that remembers the 2026-07-28 revision", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-remembered-"));
    try {
      await writeReadyProject(root);
      const { code, responses } = await runRawServer(root, [
        discoverRequest("omp-coding-agent", 1),
        {
          jsonrpc: "2.0",
          id: 2,
          method: "tools/list",
          params: { _meta: envelope("omp-coding-agent") },
        },
        {
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: {
            name: "audit_session_compliance",
            arguments: {},
            _meta: envelope("omp-coding-agent"),
          },
        },
        {
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: {
            name: "get_session_cost",
            arguments: {},
            _meta: envelope("omp-coding-agent"),
          },
        },
      ]);
      expect(code).toBe(0);

      const byId = new Map(
        responses.map((response) => [response.id, response]),
      );
      for (const id of [1, 2, 3, 4]) {
        const response = byId.get(id);
        expect(response, `answer for request ${id}`).toBeDefined();
        expect(response?.error).toBeUndefined();
      }

      const discover = byId.get(1)?.result as Record<string, unknown>;
      expect(discover.supportedVersions).not.toContain("2026-07-28");

      const tools = byId.get(2)?.result as {
        tools?: Array<{ name: string }>;
      };
      expect(tools.tools?.map((tool) => tool.name)).toContain(
        "audit_session_compliance",
      );

      const audit = byId.get(3)?.result as { isError?: boolean };
      expect(audit.isError).not.toBe(true);
      const auditText = resultText(audit);
      expect(auditText).toContain("# Session compliance");
      expect(auditText).toContain(NO_AGENT_ID_WARNING);

      const cost = byId.get(4)?.result as { isError?: boolean };
      expect(cost.isError).not.toBe(true);
      const costText = resultText(cost);
      expect(costText).toContain("# Session Telemetry");
      expect(costText).toContain(NO_AGENT_ID_WARNING);
    } finally {
      await fs.remove(root);
    }
  });

  it("answers a request that never asks server/discover first", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-no-discover-"));
    try {
      await writeReadyProject(root);
      const { code, responses } = await runRawServer(root, [
        {
          jsonrpc: "2.0",
          id: 7,
          method: "tools/call",
          params: {
            name: "audit_session_compliance",
            arguments: {},
            _meta: envelope("omp-coding-agent"),
          },
        },
      ]);
      expect(code).toBe(0);
      expect(responses).toHaveLength(1);

      const response = responses[0];
      expect(response.id).toBe(7);
      expect(response.error).toBeUndefined();
      const text = resultText(response.result);
      expect(text).toContain("# Session compliance");
      expect(text).toContain(NO_AGENT_ID_WARNING);
    } finally {
      await fs.remove(root);
    }
  });

  it("scopes both server/discover answers with their own ids", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-two-discover-"));
    try {
      const { code, responses } = await runRawServer(root, [
        discoverRequest("omp-coding-agent", 42),
        {
          jsonrpc: "2.0",
          id: "42",
          method: "server/discover",
          params: { _meta: envelope("omp-coding-agent") },
        },
      ]);
      expect(code).toBe(0);
      expect(responses).toHaveLength(2);

      for (const id of [42, "42"]) {
        const response = responses.find((item) => item.id === id);
        expect(response, `answer for id ${String(id)}`).toBeDefined();
        const result = response?.result as Record<string, unknown>;
        expect(result.supportedVersions).toContain("2025-11-25");
        expect(result.supportedVersions).not.toContain("2026-07-28");
      }
    } finally {
      await fs.remove(root);
    }
  });

  it("offers 2026-07-28 to a client that keeps one server process per session", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-other-"));
    try {
      const { code, responses } = await runRawServer(root, [
        discoverRequest("claude-code"),
      ]);
      expect(code).toBe(0);
      expect(responses).toHaveLength(1);
      const result = responses[0].result as Record<string, unknown>;
      expect(result.supportedVersions).toContain("2026-07-28");
    } finally {
      await fs.remove(root);
    }
  });
});
