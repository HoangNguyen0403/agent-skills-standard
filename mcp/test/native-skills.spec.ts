import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "fs-extra";
import os from "os";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  Client,
  InMemoryTransport,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import {
  StdioClientTransport,
  getDefaultEnvironment,
} from "@modelcontextprotocol/client/stdio";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import { Client as LegacyClient } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport as LegacyStreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { JSONRPCMessage, Transport } from "@modelcontextprotocol/server";
import type { ResolvedConfig } from "../src/config";
import { createMcpHttpApp } from "../src/http";
import { createStdioServer } from "../src/stdio";
import { SessionTracker } from "../src/services/SessionTracker";

const looseResult = z.looseObject({});
const WORKFLOW_MARKERS = {
  brainstorm: "Brainstorm body marker",
  "code-review": "Code review body marker",
} as const;

const currentFileDir = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const tsxPackagePath = require.resolve("tsx/package.json");
const tsxPackage = JSON.parse(fs.readFileSync(tsxPackagePath, "utf8")) as {
  bin: string;
};
const tsxCli = path.resolve(path.dirname(tsxPackagePath), tsxPackage.bin);
const serverSrc = path.resolve(currentFileDir, "../src/index.ts");
const nodeModulesDir = path.resolve(currentFileDir, "../node_modules");

function configFor(root: string): ResolvedConfig {
  return {
    projectRoot: root,
    skillsDir: null,
    setup: { kind: "no-skills-dir", projectRoot: root, candidates: [] },
  };
}

function workflowMarkdown(description: string, body: string): string {
  return `---\ndescription: ${JSON.stringify(description)}\n---\n\n${body}\n`;
}

async function writeWorkflow(
  root: string,
  name: keyof typeof WORKFLOW_MARKERS,
  description: string,
  marker = WORKFLOW_MARKERS[name],
): Promise<void> {
  const workflowsDir = path.join(root, ".agents", "workflows");
  await fs.ensureDir(workflowsDir);
  await fs.writeFile(
    path.join(workflowsDir, `${name}.md`),
    workflowMarkdown(description, marker),
  );
}

async function startHttp(root: string): Promise<{
  httpServer: Server;
  endpoint: URL;
}> {
  const app = createMcpHttpApp(configFor(root), new SessionTracker());
  const httpServer = app.listen(0);
  await once(httpServer, "listening");
  const address = httpServer.address();
  if (!address || typeof address === "string") {
    throw new Error("HTTP test server did not bind a TCP port.");
  }
  return {
    httpServer,
    endpoint: new URL(`http://127.0.0.1:${address.port}/mcp`),
  };
}

function closeServer(httpServer: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    httpServer.close((error) => (error ? reject(error) : resolve()));
  });
}

function parseRpcMessages(text: string): Array<Record<string, unknown>> {
  const trimmed = text.trim();
  if (trimmed.length === 0) return [];
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed) as unknown;
    return Array.isArray(parsed)
      ? (parsed as Array<Record<string, unknown>>)
      : [parsed as Record<string, unknown>];
  }
  const messages: Array<Record<string, unknown>> = [];
  for (const line of trimmed.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice("data:".length).trim();
    if (data.length === 0) continue;
    try {
      messages.push(JSON.parse(data) as Record<string, unknown>);
    } catch {
      // Ignore non-JSON keep-alive frames.
    }
  }
  return messages;
}

function expectModernCache(result: Record<string, unknown>): void {
  expect(result.resultType).toBe("complete");
  expect(result.ttlMs).toBe(0);
  expect(result.cacheScope).toBe("private");
}

function expectModernCapabilities(client: Client): void {
  const capabilities = client.getServerCapabilities();
  expect(capabilities?.resources).toBeDefined();
  const extensions = (
    capabilities as { extensions?: Record<string, unknown> } | undefined
  )?.extensions;
  expect(extensions?.["io.modelcontextprotocol/skills"]).toEqual({});
}

class HttpCapture {
  readonly fetch = async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const body = typeof init?.body === "string" ? init.body : undefined;
    if (body !== undefined) this.#recordRequests(body);
    const response = await fetch(input, init);
    this.#pending.push(
      response
        .clone()
        .text()
        .then((text) => this.#recordResponses(text)),
    );
    return response;
  };

  readonly #requestIds = new Map<string, unknown>();
  readonly #responses = new Map<string, Record<string, unknown>>();
  #pending: Promise<void>[] = [];

  #recordRequests(text: string): void {
    for (const message of parseRpcMessages(text)) {
      if (typeof message.method === "string" && message.id !== undefined) {
        this.#requestIds.set(message.method, message.id);
      }
    }
  }

  #recordResponses(text: string): void {
    for (const message of parseRpcMessages(text)) {
      if (
        message.id !== undefined &&
        (message.result !== undefined || message.error !== undefined)
      ) {
        this.#responses.set(String(message.id), message);
      }
    }
  }

  async call<T>(
    method: string,
    fn: () => Promise<T>,
  ): Promise<{ value: T; result: Record<string, unknown> }> {
    const before = this.#requestIds.get(method);
    const value = await fn();
    await Promise.all(this.#pending);
    const id = this.#requestIds.get(method);
    if (id === undefined || id === before) {
      throw new Error(`No captured request for ${method}.`);
    }
    const message = this.#responses.get(String(id));
    if (!message) throw new Error(`No captured response for ${method}.`);
    if (message.result === undefined) {
      throw new Error(
        `Captured an error for ${method}: ${JSON.stringify(message.error)}`,
      );
    }
    return { value, result: message.result as Record<string, unknown> };
  }
}

async function connectModern(endpoint: URL): Promise<{
  client: Client;
  capture: HttpCapture;
}> {
  const capture = new HttpCapture();
  const client = new Client(
    { name: "native-skills-test", version: "1.0.0" },
    { versionNegotiation: { mode: { pin: "2026-07-28" } } },
  );
  await client.connect(
    new StreamableHTTPClientTransport(endpoint, { fetch: capture.fetch }),
  );
  return { client, capture };
}

class MessageTap implements Transport {
  onmessage?: Transport["onmessage"];
  onerror?: Transport["onerror"];
  onclose?: Transport["onclose"];
  readonly inbound: JSONRPCMessage[] = [];
  readonly outbound: JSONRPCMessage[] = [];

  constructor(private readonly inner: Transport) {
    inner.onmessage = (message, extra) => {
      this.inbound.push(message);
      this.onmessage?.(message, extra);
    };
    inner.onerror = (error) => this.onerror?.(error);
    inner.onclose = () => this.onclose?.();
  }

  start(): Promise<void> {
    return this.inner.start();
  }

  send(
    message: JSONRPCMessage,
    options?: Parameters<Transport["send"]>[1],
  ): Promise<void> {
    this.outbound.push(message);
    return this.inner.send(message, options);
  }

  close(): Promise<void> {
    return this.inner.close();
  }

  async call<T>(
    method: string,
    fn: () => Promise<T>,
  ): Promise<{ value: T; result: Record<string, unknown> }> {
    const before = this.outbound.length;
    const value = await fn();
    const request = this.outbound
      .slice(before)
      .find((message) => "method" in message && message.method === method);
    if (!request || !("id" in request)) {
      throw new Error(`No outbound ${method} request.`);
    }
    const response = this.inbound.find(
      (message) =>
        !("method" in message) && "id" in message && message.id === request.id,
    );
    if (!response || !("result" in response)) {
      throw new Error(`No response for ${method}.`);
    }
    return { value, result: response.result as Record<string, unknown> };
  }
}

async function postRpc(
  endpoint: URL,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Array<Record<string, unknown>>> {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(200);
  return parseRpcMessages(await response.text());
}

async function startModernStdio(root: string): Promise<{
  client: Client;
  tap: MessageTap;
}> {
  const tap = new MessageTap(
    new StdioClientTransport({
      command: process.execPath,
      args: [tsxCli, serverSrc],
      cwd: root,
      env: {
        ...getDefaultEnvironment(),
        SKILLS_PROJECT_ROOT: root,
        MCP_TRANSPORT: "stdio",
        NODE_PATH: nodeModulesDir,
      },
      stderr: "ignore",
    }),
  );
  const client = new Client(
    { name: "native-skills-stdio", version: "1.0.0" },
    { versionNegotiation: { mode: { pin: "2026-07-28" } } },
  );
  await client.connect(tap);
  return { client, tap };
}

async function runServerToExit(
  root: string,
): Promise<{ code: number | null; stderr: string }> {
  const child = spawn(process.execPath, [tsxCli, serverSrc], {
    cwd: root,
    env: {
      ...getDefaultEnvironment(),
      SKILLS_PROJECT_ROOT: root,
      MCP_TRANSPORT: "stdio",
      NODE_PATH: nodeModulesDir,
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  const chunks: Buffer[] = [];
  child.stderr?.on("data", (chunk: Buffer) => chunks.push(chunk));
  const [code] = (await once(child, "exit")) as [
    number | null,
    NodeJS.Signals | null,
  ];
  return { code, stderr: Buffer.concat(chunks).toString("utf8") };
}

function textOf(result: { content?: unknown }): string {
  if (!Array.isArray(result.content)) return "";
  return result.content
    .map((block: unknown) => {
      if (typeof block !== "object" || block === null) return "";
      const record = block as { type?: unknown; text?: unknown };
      return record.type === "text" && typeof record.text === "string"
        ? record.text
        : "";
    })
    .join("\n");
}

function manifestOf(skill: {
  resources: unknown;
}): Array<{ uri: string; digest: string; size: number }> {
  if (!Array.isArray(skill.resources)) {
    throw new Error("Expected a static skill manifest.");
  }
  return skill.resources as Array<{
    uri: string;
    digest: string;
    size: number;
  }>;
}

describe("native workflow discovery through the MCP Skills extension", () => {
  it("declares the extension and lists complete manifests with verifiable files", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-native-"));
    await writeWorkflow(root, "brainstorm", "Explore an idea");
    await writeWorkflow(root, "code-review", "Review a diff");
    const { httpServer, endpoint } = await startHttp(root);
    const { client, capture } = await connectModern(endpoint);
    try {
      const skills = new SkillsClient(client);
      expect(client.getNegotiatedProtocolVersion()).toBe("2026-07-28");
      expect(skills.supported).toBe(true);
      expect(skills.directoryRead).toBe(false);
      expectModernCapabilities(client);

      const listed = await capture.call("skills/list", () => skills.list());
      const listing = listed.value;
      expectModernCache(listed.result);
      expect(listing.skills.map((skill) => skill.frontmatter.name)).toEqual([
        "brainstorm",
        "code-review",
      ]);
      expect(listing.ttlMs).toBe(0);
      expect(listing.cacheScope).toBe("private");

      const got = await capture.call("skills/get", () =>
        skills.get("skill://brainstorm/SKILL.md"),
      );
      expectModernCache(got.result);

      for (const skill of listing.skills) {
        const name = skill.frontmatter.name as keyof typeof WORKFLOW_MARKERS;
        expect(skill.frontmatter.description).not.toBe("");
        const manifest = manifestOf(skill);
        expect(manifest).toHaveLength(1);
        expect(manifest[0].uri).toBe(`skill://${name}/SKILL.md`);

        const read = await capture.call("resources/read", () =>
          skills.read(skill),
        );
        expectModernCache(read.result);
        expect(read.value.verified).toBe(true);
        expect(read.value.bytes.byteLength).toBe(manifest[0].size);
        expect(
          `sha256:${createHash("sha256")
            .update(read.value.bytes)
            .digest("hex")}`,
        ).toBe(manifest[0].digest);
        expect(read.value.body).toContain(WORKFLOW_MARKERS[name]);
      }

      const resources = await client.listResources();
      expect(resources.resources.map((resource) => resource.uri)).toEqual(
        expect.arrayContaining([
          "skill://brainstorm/SKILL.md",
          "skill://code-review/SKILL.md",
        ]),
      );
    } finally {
      await client.close();
      await closeServer(httpServer);
      await fs.remove(root);
    }
  });

  it("reads only declared manifest files and rejects traversal and unserved workflows", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-native-"));
    await writeWorkflow(root, "brainstorm", "Explore an idea");
    await writeWorkflow(root, "code-review", "Review a diff");
    await fs.writeFile(
      path.join(root, ".agents", "workflows", "dev-fix.md"),
      workflowMarkdown("Fix a defect", "Unserved workflow body"),
    );
    const { httpServer, endpoint } = await startHttp(root);
    const { client } = await connectModern(endpoint);
    try {
      const skills = new SkillsClient(client);
      const listing = await skills.list();
      const brainstorm = listing.skills.find(
        (skill) => skill.frontmatter.name === "brainstorm",
      );
      if (!brainstorm) throw new Error("brainstorm was not listed");

      await expect(
        skills.read(brainstorm, "references/missing.md"),
      ).rejects.toThrow();

      const denied = [
        "skill://brainstorm/references/missing.md",
        "skill://dev-fix/SKILL.md",
        "skill://brainstorm/../dev-fix/SKILL.md",
        "skill://brainstorm/../../etc/passwd",
      ];
      for (const uri of denied) {
        await expect(
          client.request(
            { method: "resources/read", params: { uri } },
            looseResult,
          ),
        ).rejects.toThrow();
      }

      await expect(skills.get("skill://dev-fix/SKILL.md")).rejects.toThrow();
    } finally {
      await client.close();
      await closeServer(httpServer);
      await fs.remove(root);
    }
  });

  it("resolves current workflow content without reading ahead of a request", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-native-"));
    const { httpServer, endpoint } = await startHttp(root);
    const { client } = await connectModern(endpoint);
    try {
      const skills = new SkillsClient(client);
      expect((await skills.list()).skills).toEqual([]);

      await writeWorkflow(root, "brainstorm", "Explore an idea", "Revision A");
      await writeWorkflow(root, "code-review", "Review a diff");
      const first = await skills.list();
      const firstBrainstorm = first.skills.find(
        (skill) => skill.frontmatter.name === "brainstorm",
      );
      if (!firstBrainstorm) throw new Error("brainstorm was not listed");
      const firstDigest = manifestOf(firstBrainstorm)[0].digest;

      await writeWorkflow(
        root,
        "brainstorm",
        "Explore a revised idea",
        "Revision B",
      );
      const updated = await skills.get("skill://brainstorm/SKILL.md");
      const updatedDigest = manifestOf(updated.skill)[0].digest;
      expect(updatedDigest).not.toBe(firstDigest);
      expect(updated.skill.frontmatter.description).toBe(
        "Explore a revised idea",
      );

      const file = await skills.read(updated.skill);
      expect(file.verified).toBe(true);
      expect(file.body).toContain("Revision B");
      expect(file.body).not.toContain("Revision A");
    } finally {
      await client.close();
      await closeServer(httpServer);
      await fs.remove(root);
    }
  });

  it("keeps tools and workflow output unchanged for a 2025-era client over HTTP", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-native-"));
    await writeWorkflow(root, "brainstorm", "Explore an idea");
    const { httpServer, endpoint } = await startHttp(root);
    const client = new LegacyClient({
      name: "legacy-http-client",
      version: "1.0.0",
    });
    try {
      await client.connect(new LegacyStreamableHTTPClientTransport(endpoint));

      const tools = await client.listTools();
      expect(tools.tools.map((tool) => tool.name)).toEqual(
        expect.arrayContaining([
          "get_workflow",
          "list_workflows",
          "list_categories",
          "load_skills_for_files",
        ]),
      );

      const call = await client.callTool({
        name: "get_workflow",
        arguments: { name: "brainstorm" },
      });
      expect(textOf(call)).toContain(
        "<!-- Provenance: Loaded workflow/brainstorm via get_workflow -->",
      );
      expect(textOf(call)).toContain("# Workflow: brainstorm");
      expect(textOf(call)).toContain(WORKFLOW_MARKERS.brainstorm);
    } finally {
      await client.close();
      await closeServer(httpServer);
      await fs.remove(root);
    }
  });

  it("negotiates 2024-11-05 from a raw initialize and serves the 12-tool HTTP surface", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-native-"));
    await writeWorkflow(root, "brainstorm", "Explore an idea");
    const { httpServer, endpoint } = await startHttp(root);
    try {
      const initialize = await postRpc(endpoint, {
        jsonrpc: "2.0",
        id: 100,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "raw-2024-client", version: "1.0.0" },
        },
      });
      const initialized = initialize.find((message) => message.id === 100);
      expect(initialized?.result).toMatchObject({
        protocolVersion: "2024-11-05",
      });

      const listed = await postRpc(
        endpoint,
        { jsonrpc: "2.0", id: 101, method: "tools/list", params: {} },
        { "mcp-protocol-version": "2024-11-05" },
      );
      const tools = listed.find((message) => message.id === 101)?.result as
        { tools?: Array<{ name: string }> } | undefined;
      expect(tools?.tools?.map((tool) => tool.name).sort()).toEqual([
        "audit_session_compliance",
        "get_category_guide",
        "get_eval_report",
        "get_routing_status",
        "get_session_cost",
        "get_skill",
        "get_workflow",
        "list_categories",
        "list_workflows",
        "load_skills_for_files",
        "load_skills_for_keywords",
        "verify_eval_run",
      ]);
    } finally {
      await closeServer(httpServer);
      await fs.remove(root);
    }
  });

  it("warns once and omits a workflow whose generated skill entry is invalid", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-native-"));
    await writeWorkflow(root, "brainstorm", "Explore an idea");
    await writeWorkflow(root, "code-review", "x".repeat(1_100));
    const warningLines: string[] = [];
    const stderr = vi
      .spyOn(process.stderr, "write")
      .mockImplementation((chunk: string | Uint8Array) => {
        warningLines.push(String(chunk));
        return true;
      });
    const { httpServer, endpoint } = await startHttp(root);
    const { client } = await connectModern(endpoint);
    try {
      const skills = new SkillsClient(client);
      const first = await skills.list();
      const second = await skills.list();
      expect(first.skills.map((skill) => skill.frontmatter.name)).toEqual([
        "brainstorm",
      ]);
      expect(second.skills.map((skill) => skill.frontmatter.name)).toEqual([
        "brainstorm",
      ]);
      await expect(
        skills.get("skill://code-review/SKILL.md"),
      ).rejects.toThrow();

      const call = await client.callTool({
        name: "get_workflow",
        arguments: { name: "code-review" },
      });
      expect(textOf(call)).toContain(WORKFLOW_MARKERS["code-review"]);
    } finally {
      await client.close();
      await closeServer(httpServer);
      await fs.remove(root);
      stderr.mockRestore();
    }

    const warnings = warningLines.filter((line) =>
      line.includes('native workflow "code-review"'),
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("not served as a skill");
  });

  it("round-trips YAML-sensitive descriptions through the served frontmatter", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-native-"));
    const { httpServer, endpoint } = await startHttp(root);
    const { client } = await connectModern(endpoint);
    try {
      const skills = new SkillsClient(client);
      const descriptions = [
        'He said "hello"',
        "C:\\path\\to\\file",
        "line one\nline two",
        "owner: hoang",
        "café — 日本語",
      ];
      for (const description of descriptions) {
        await writeWorkflow(root, "brainstorm", description);
        const got = await skills.get("skill://brainstorm/SKILL.md");
        expect(got.skill.frontmatter.description).toBe(description);
        const read = await skills.read(got.skill);
        expect(read.verified).toBe(true);
      }
    } finally {
      await client.close();
      await closeServer(httpServer);
      await fs.remove(root);
    }
  });

  it("serves the 2026-07-28 era and native workflows over real stdio", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-native-"));
    await writeWorkflow(root, "brainstorm", "Explore an idea");
    await writeWorkflow(root, "code-review", "Review a diff");
    const { client, tap } = await startModernStdio(root);
    try {
      expect(client.getNegotiatedProtocolVersion()).toBe("2026-07-28");
      expectModernCapabilities(client);

      const skills = new SkillsClient(client);
      const listed = await tap.call("skills/list", () => skills.list());
      expectModernCache(listed.result);
      expect(
        listed.value.skills.map((skill) => skill.frontmatter.name),
      ).toEqual(["brainstorm", "code-review"]);
      expect(listed.value.ttlMs).toBe(0);
      expect(listed.value.cacheScope).toBe("private");

      const got = await tap.call("skills/get", () =>
        skills.get("skill://brainstorm/SKILL.md"),
      );
      expectModernCache(got.result);

      const read = await tap.call("resources/read", () =>
        skills.read(got.value.skill),
      );
      expectModernCache(read.result);
      expect(read.value.verified).toBe(true);
      expect(read.value.body).toContain(WORKFLOW_MARKERS.brainstorm);
    } finally {
      await client.close();
      await fs.remove(root);
    }
  }, 20_000);

  it("keeps tool access and legacy skills for older clients over stdio", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-native-"));
    await writeWorkflow(root, "brainstorm", "Explore an idea");
    const tracker = new SessionTracker();
    const [legacyClientTransport, legacyServerTransport] =
      InMemoryTransport.createLinkedPair();
    const legacyServer = createStdioServer(configFor(root), tracker, {
      transport: legacyServerTransport,
    });
    const client = new LegacyClient({
      name: "legacy-stdio-client",
      version: "1.0.0",
    });
    const [discoveryClientTransport, discoveryServerTransport] =
      InMemoryTransport.createLinkedPair();
    const discoveryServer = createStdioServer(configFor(root), tracker, {
      transport: discoveryServerTransport,
    });
    const discoveryClient = new Client({
      name: "legacy-skills-client",
      version: "1.0.0",
    });
    try {
      await client.connect(legacyClientTransport);
      const tools = await client.listTools();
      expect(tools.tools.map((tool) => tool.name)).toContain("list_workflows");

      const call = await client.callTool({
        name: "list_workflows",
        arguments: {},
      });
      expect(textOf(call)).toContain("**brainstorm**");

      await discoveryClient.connect(discoveryClientTransport);
      const skills = new SkillsClient(discoveryClient);
      expect(skills.supported).toBe(true);
      const listing = await skills.list();
      expect(listing.skills.map((skill) => skill.frontmatter.name)).toEqual([
        "brainstorm",
      ]);
      const file = await skills.read(listing.skills[0]);
      expect(file.verified).toBe(true);
      expect(file.body).toContain(WORKFLOW_MARKERS.brainstorm);
    } finally {
      await client.close();
      await discoveryClient.close();
      await legacyServer.close().catch(() => undefined);
      await discoveryServer.close().catch(() => undefined);
      await fs.remove(root);
    }
  });

  it("exits non-zero before serving when the local server build fails", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-native-"));
    const skillsDir = path.join(root, ".agents", "skills");
    await fs.ensureDir(skillsDir);
    await fs.writeFile(path.join(skillsDir, "metadata.json"), "{ not json");
    try {
      const { code, stderr } = await runServerToExit(root);
      expect(code).not.toBe(0);
      expect(stderr).toContain("[ags-mcp] fatal:");
    } finally {
      await fs.remove(root);
    }
  }, 20_000);
});
