import { createHash } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { McpServer } from "@modelcontextprotocol/server";
import fs from "fs-extra";
import os from "os";
import path from "path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import type { ResolvedConfig } from "../src/config";
import { createMcpHttpApp } from "../src/http";
import { buildServer } from "../src/server";
import { SessionTracker } from "../src/services/SessionTracker";
import { Agent } from "../../cli/src/constants";
import type { SkillConfig } from "../../cli/src/models/config";
import type {
  GitHubTreeItem,
  GitHubTreeResponse,
  RegistryMetadata,
} from "../../cli/src/models/types";
import type { GithubService } from "../../cli/src/services/GithubService";
import { SyncService } from "../../cli/src/services/SyncService";
import {
  acquireRoutingSyncLock,
  ROUTING_EPOCH_RELATIVE_PATH,
} from "../../cli/src/services/RoutingManifestService";
import {
  ROUTING_MANIFEST_SCHEMA,
  SUPPORTED_SCHEMAS,
  getRoutingStatus,
} from "../src/services/RoutingManifest";
import { ROUTING_MANIFEST_SCHEMA as CLI_ROUTING_MANIFEST_SCHEMA } from "../../cli/src/services/RoutingManifestService";

interface SkillFixture {
  files: string[];
  keywords: string[];
}

const BLOC_ID = "flutter-bloc";
const LANGUAGE_ID = "flutter-language";

function skillBody(id: string, triggers: SkillFixture, marker: string): string {
  return [
    "---",
    `name: ${id}`,
    `description: ${id}`,
    "metadata:",
    "  triggers:",
    `    files: ${JSON.stringify(triggers.files)}`,
    `    keywords: ${JSON.stringify(triggers.keywords)}`,
    "    exclude: []",
    "---",
    `# ${id}`,
    "",
    `Revision marker: ${marker}`,
    "",
  ].join("\n");
}

async function writeSkill(
  root: string,
  category: string,
  id: string,
  triggers: SkillFixture,
  marker: string,
): Promise<string> {
  const target = path.join(root, "skills", category, id);
  await fs.ensureDir(target);
  const skillPath = path.join(target, "SKILL.md");
  await fs.writeFile(skillPath, skillBody(id, triggers, marker));
  return skillPath;
}

async function makeFixture(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-delivery-"));
  const skills = path.join(root, "skills");
  await fs.ensureDir(skills);
  await fs.writeJson(path.join(skills, "metadata.json"), {
    file_routing: {
      dart: ["flutter"],
      ts: ["typescript"],
      "entity.ts": ["database"],
      "spec.ts": ["common"],
    },
    broad_globs: ["**/*.dart", "**/*.ts"],
    base_language_skills: {
      flutter: LANGUAGE_ID,
      typescript: "typescript-language",
    },
  });
  await writeSkill(
    root,
    "flutter",
    LANGUAGE_ID,
    { files: ["**/*.dart"], keywords: [] },
    "language-current",
  );
  await writeSkill(
    root,
    "flutter",
    BLOC_ID,
    { files: ["**_bloc.dart"], keywords: ["bloc", "state"] },
    "revision-A",
  );
  await writeSkill(
    root,
    "typescript",
    "typescript-language",
    { files: ["**/*.ts"], keywords: [] },
    "typescript-current",
  );
  await writeSkill(
    root,
    "database",
    "database-entity",
    { files: ["**/*.entity.ts"], keywords: [] },
    "entity-current",
  );
  await writeSkill(
    root,
    "common",
    "common-tdd",
    { files: ["**/*.spec.ts"], keywords: [] },
    "tdd-current",
  );
  await fs.writeFile(path.join(root, "AGENTS.md"), "# fixture\n");
  return root;
}

function configFor(root: string): ResolvedConfig {
  return {
    projectRoot: root,
    skillsDir: path.join(root, "skills"),
    metadataPath: path.join(root, "skills", "metadata.json"),
    setup: { kind: "ready" },
  };
}

function textOf(result: { content: unknown }): string {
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

function sha256(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

function toolInputProperties(
  tools: { tools: Array<{ name: string; inputSchema: unknown }> },
  name: string,
): string[] {
  const tool = tools.tools.find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`Tool ${name} is not registered.`);
  const schema = tool.inputSchema as {
    type?: string;
    properties?: Record<string, unknown>;
  };
  return Object.keys(schema.properties ?? {});
}

async function connectInMemory(
  root: string,
  tracker: SessionTracker,
): Promise<{
  client: Client;
  server: McpServer;
}> {
  const server = await buildServer(configFor(root), { tracker });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "delivery-test", version: "1.0.0" });
  await client.connect(clientTransport);
  return { client, server };
}

describe("required skill delivery through a shared server", () => {
  it("returns the full body on a repeated file lookup in one session", async () => {
    const root = await makeFixture();
    const tracker = new SessionTracker();
    const { client, server } = await connectInMemory(root, tracker);
    try {
      const first = await client.callTool({
        name: "load_skills_for_files",
        arguments: { files: ["lib/cart_bloc.dart"] },
      });
      const second = await client.callTool({
        name: "load_skills_for_files",
        arguments: { files: ["lib/cart_bloc.dart"] },
      });

      expect(textOf(first)).toContain("# flutter-bloc");
      expect(textOf(second)).toContain("# flutter-bloc");
      expect(textOf(second)).not.toContain("body omitted");
      expect(textOf(second)).not.toContain("already loaded this session");
    } finally {
      await client.close();
      await server.close();
      await fs.remove(root);
    }
  });

  it("returns the full body on a repeated keyword lookup in one session", async () => {
    const root = await makeFixture();
    const tracker = new SessionTracker();
    const { client, server } = await connectInMemory(root, tracker);
    try {
      const args = { keywords: ["bloc"] };
      const first = await client.callTool({
        name: "load_skills_for_keywords",
        arguments: args,
      });
      const second = await client.callTool({
        name: "load_skills_for_keywords",
        arguments: args,
      });

      expect(textOf(first)).toContain("# flutter-bloc");
      expect(textOf(second)).toContain("# flutter-bloc");
      expect(textOf(second)).not.toContain("body omitted");
    } finally {
      await client.close();
      await server.close();
      await fs.remove(root);
    }
  });

  it("serves a sibling request after a parent lookup through the same HTTP server", async () => {
    const root = await makeFixture();
    const tracker = new SessionTracker();
    const app = createMcpHttpApp(configFor(root), tracker);
    let httpServer: Server | undefined;
    let parent: Client | undefined;
    let sibling: Client | undefined;
    try {
      httpServer = app.listen(0);
      await once(httpServer, "listening");
      const address = httpServer.address();
      if (!address || typeof address === "string") {
        throw new Error("HTTP test server did not bind a TCP port.");
      }
      const endpoint = new URL(`http://127.0.0.1:${address.port}/mcp`);

      parent = new Client({ name: "parent-context", version: "1.0.0" });
      await parent.connect(new StreamableHTTPClientTransport(endpoint));
      sibling = new Client({ name: "sibling-context", version: "1.0.0" });
      await sibling.connect(new StreamableHTTPClientTransport(endpoint));

      const parentBody = await parent.callTool({
        name: "load_skills_for_files",
        arguments: { files: ["lib/cart_bloc.dart"] },
      });
      const siblingBody = await sibling.callTool({
        name: "load_skills_for_files",
        arguments: { files: ["lib/cart_bloc.dart"] },
      });

      expect(textOf(parentBody)).toContain("# flutter-bloc");
      expect(textOf(siblingBody)).toContain("# flutter-bloc");
      expect(textOf(siblingBody)).toContain("# flutter-language");
      expect(textOf(siblingBody)).not.toContain("already loaded this session");
    } finally {
      await parent?.close();
      await sibling?.close();
      if (httpServer?.listening) {
        httpServer.close();
        await once(httpServer, "close");
      }
      await fs.remove(root);
    }
  });

  it("reads the current revision of an edited skill body", async () => {
    const root = await makeFixture();
    const tracker = new SessionTracker();
    const { client, server } = await connectInMemory(root, tracker);
    try {
      const first = await client.callTool({
        name: "load_skills_for_files",
        arguments: { files: ["lib/cart_bloc.dart"] },
      });
      expect(textOf(first)).toContain("Revision marker: revision-A");

      await writeSkill(
        root,
        "flutter",
        BLOC_ID,
        { files: ["**_bloc.dart"], keywords: ["bloc", "state"] },
        "revision-B",
      );
      const second = await client.callTool({
        name: "load_skills_for_files",
        arguments: { files: ["lib/cart_bloc.dart"] },
      });

      expect(textOf(second)).toContain("Revision marker: revision-B");
      expect(textOf(second)).not.toContain("Revision marker: revision-A");
    } finally {
      await client.close();
      await server.close();
      await fs.remove(root);
    }
  });

  it("routes entity files to database guidance instead of the bare extension", async () => {
    const root = await makeFixture();
    const tracker = new SessionTracker();
    const { client, server } = await connectInMemory(root, tracker);
    try {
      const result = await client.callTool({
        name: "load_skills_for_files",
        arguments: { files: ["src/User.entity.ts"] },
      });

      expect(textOf(result)).toContain("# database-entity");
      expect(textOf(result)).toContain("# typescript-language");
    } finally {
      await client.close();
      await server.close();
      await fs.remove(root);
    }
  });

  it("routes spec files to common guidance instead of the bare extension", async () => {
    const root = await makeFixture();
    const tracker = new SessionTracker();
    const { client, server } = await connectInMemory(root, tracker);
    try {
      const result = await client.callTool({
        name: "load_skills_for_files",
        arguments: { files: ["src/user.spec.ts"] },
      });

      expect(textOf(result)).toContain("# common-tdd");
      expect(textOf(result)).toContain("# typescript-language");
    } finally {
      await client.close();
      await server.close();
      await fs.remove(root);
    }
  });

  it("does not record an unreadable skill as a returned body", async () => {
    const root = await makeFixture();
    const languagePath = path.join(
      root,
      "skills",
      "flutter",
      LANGUAGE_ID,
      "SKILL.md",
    );
    const languageDigest = sha256(await fs.readFile(languagePath, "utf8"));
    const tracker = new SessionTracker();
    const { client, server } = await connectInMemory(root, tracker);
    try {
      await fs.remove(
        path.join(root, "skills", "flutter", BLOC_ID, "SKILL.md"),
      );
      const loaded = await client.callTool({
        name: "load_skills_for_files",
        arguments: { files: ["lib/cart_bloc.dart"] },
      });
      expect(textOf(loaded)).toContain(
        "Could not read skill content for flutter/flutter-bloc",
      );
      expect(textOf(loaded)).toContain("# flutter-language");

      const loadEvents = tracker
        .events_()
        .filter((event) => event.via === "load_skills_for_files");
      expect(loadEvents).toHaveLength(1);
      const returnedBodies = loadEvents.flatMap((event) => event.loaded);
      expect(returnedBodies).toEqual([`flutter/${LANGUAGE_ID}`]);
      expect(tracker.loadedSkills()).toEqual([`flutter/${LANGUAGE_ID}`]);
      expect(loadEvents[0].selected).toEqual(
        expect.arrayContaining([
          `flutter/${BLOC_ID}`,
          `flutter/${LANGUAGE_ID}`,
        ]),
      );
      expect(loadEvents[0].bodyDigests?.[`flutter/${LANGUAGE_ID}`]).toBe(
        languageDigest,
      );
      expect(loadEvents[0].bodyDigests).not.toHaveProperty(
        `flutter/${BLOC_ID}`,
      );
    } finally {
      await client.close();
      await server.close();
      await fs.remove(root);
    }
  });

  it("removes the force_reload option from the public tool schemas", async () => {
    const root = await makeFixture();
    const tracker = new SessionTracker();
    const { client, server } = await connectInMemory(root, tracker);
    try {
      const tools = await client.listTools();

      expect(toolInputProperties(tools, "load_skills_for_files")).toEqual([
        "files",
      ]);
      expect(toolInputProperties(tools, "load_skills_for_keywords")).toEqual([
        "keywords",
      ]);
    } finally {
      await client.close();
      await server.close();
      await fs.remove(root);
    }
  });

  it("does not count an unmatched get_skill request as selected", async () => {
    const root = await makeFixture();
    const tracker = new SessionTracker();
    const { client, server } = await connectInMemory(root, tracker);
    try {
      await client.callTool({
        name: "get_skill",
        arguments: { category: "rust", name: "whatever" },
      });

      const missEvents = tracker
        .events_()
        .filter((event) => event.via === "get_skill");
      expect(missEvents).toHaveLength(1);
      expect(missEvents[0].input).toEqual(["rust/whatever"]);
      expect(missEvents[0].selected).toEqual([]);
      expect(missEvents[0].loaded).toEqual([]);
    } finally {
      await client.close();
      await server.close();
      await fs.remove(root);
    }
  });

  it("records selected skills separately from returned bodies and digests each returned body", async () => {
    const root = await makeFixture();
    const blocBody = await fs.readFile(
      path.join(root, "skills", "flutter", BLOC_ID, "SKILL.md"),
      "utf8",
    );
    const languageBody = await fs.readFile(
      path.join(root, "skills", "flutter", LANGUAGE_ID, "SKILL.md"),
      "utf8",
    );
    const tracker = new SessionTracker();
    const { client, server } = await connectInMemory(root, tracker);
    try {
      const args = { files: ["lib/cart_bloc.dart"] };
      await client.callTool({
        name: "load_skills_for_files",
        arguments: args,
      });
      await client.callTool({
        name: "load_skills_for_files",
        arguments: args,
      });

      const loadEvents = tracker
        .events_()
        .filter((event) => event.via === "load_skills_for_files");
      const selected = new Set(
        loadEvents.flatMap((event) => event.selected ?? []),
      );
      const returnedBodies = loadEvents.flatMap((event) => event.loaded);
      const digests = Object.assign(
        {},
        ...loadEvents.map((event) => event.bodyDigests ?? {}),
      );

      expect(selected).toEqual(
        new Set([`flutter/${BLOC_ID}`, `flutter/${LANGUAGE_ID}`]),
      );
      expect(returnedBodies).toHaveLength(4);
      expect(tracker.loadedSkills()).toEqual([
        `flutter/${BLOC_ID}`,
        `flutter/${LANGUAGE_ID}`,
      ]);
      expect(digests[`flutter/${BLOC_ID}`]).toBe(sha256(blocBody));
      expect(digests[`flutter/${LANGUAGE_ID}`]).toBe(sha256(languageBody));
    } finally {
      await client.close();
      await server.close();
      await fs.remove(root);
    }
  });
});

const repositorySkillsDir = fileURLToPath(
  new URL("../../skills", import.meta.url),
);

it.each([
  ["golang", "golang/golang-language"],
  ["metrics", "common/common-observability"],
])(
  "workload bounds skill delivery: returns the body for %s",
  async (keyword, id) => {
    const tracker = new SessionTracker();
    const { client, server } = await connectInMemory(
      path.dirname(repositorySkillsDir),
      tracker,
    );
    try {
      const result = await client.callTool({
        name: "load_skills_for_keywords",
        arguments: { keywords: [keyword] },
      });
      const body = await fs.readFile(
        path.join(repositorySkillsDir, id, "SKILL.md"),
        "utf8",
      );

      expect(result.isError).not.toBe(true);
      expect(textOf(result)).toContain(body.trim());
      expect(tracker.loadedSkills()).toContain(id);
    } finally {
      await client.close();
      await server.close();
    }
  },
);

async function makeCSharpConsumer(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-csharp-delivery-"));
  const skills = path.join(root, "skills");
  await fs.ensureDir(skills);
  await fs.copy(
    path.join(repositorySkillsDir, "csharp"),
    path.join(skills, "csharp"),
  );
  await fs.writeFile(path.join(root, "AGENTS.md"), "# C# consumer\n");
  return root;
}

describe("C# opt-in skill delivery", () => {
  it("returns the full C# baseline body from an installed consumer", async () => {
    const root = await makeCSharpConsumer();
    const tracker = new SessionTracker();
    const { client, server } = await connectInMemory(root, tracker);
    try {
      const installedBody = await fs.readFile(
        path.join(root, "skills/csharp/csharp-language/SKILL.md"),
        "utf8",
      );
      const first = textOf(
        await client.callTool({
          name: "load_skills_for_files",
          arguments: { files: ["src/Order.cs"] },
        }),
      );
      const repeat = textOf(
        await client.callTool({
          name: "load_skills_for_files",
          arguments: { files: ["src/Order.cs"] },
        }),
      );

      expect(first).toContain(installedBody);
      expect(repeat).toBe(first);
      expect(repeat).not.toContain("body omitted");
      expect(repeat).not.toContain("already loaded this session");
    } finally {
      await client.close();
      await server.close();
      await fs.remove(root);
    }
  });

  it("returns the full C# async body for a qualified keyword lookup", async () => {
    const root = await makeCSharpConsumer();
    const tracker = new SessionTracker();
    const { client, server } = await connectInMemory(root, tracker);
    try {
      const installedBody = await fs.readFile(
        path.join(root, "skills/csharp/csharp-async/SKILL.md"),
        "utf8",
      );
      const first = textOf(
        await client.callTool({
          name: "load_skills_for_keywords",
          arguments: { keywords: ["C# async cancellation"] },
        }),
      );
      const repeat = textOf(
        await client.callTool({
          name: "load_skills_for_keywords",
          arguments: { keywords: ["C# async cancellation"] },
        }),
      );

      expect(first).toContain(installedBody);
      expect(repeat).toBe(first);
      expect(repeat).not.toContain("body omitted");
    } finally {
      await client.close();
      await server.close();
      await fs.remove(root);
    }
  });
});

// ---------------------------------------------------------------------------
// Combined ingress: real local-registry acquisition -> real sync install ->
// real MCP transport from the synced consumer directory.
// ---------------------------------------------------------------------------

const LOCAL_PIN = "csharp-mcp-reviewed-pin";
const LOCAL_COMMIT = "2".repeat(40);
const LOCAL_DEFAULT_BRANCH = "main";
const LOCAL_REGISTRY = "https://github.com/acme/mcp-local-registry";

interface LocalRegistry {
  github: GithubService;
  calls: { treeRefs: string[]; rawPaths: string[] };
}

interface SyncedSession {
  client: Client;
  close: () => Promise<void>;
}

async function readLocalMetadata(): Promise<RegistryMetadata> {
  return (await fs.readJson(
    path.join(repositorySkillsDir, "metadata.json"),
  )) as RegistryMetadata;
}

function gitBlobSha(bytes: Buffer): string {
  return createHash("sha1")
    .update(`blob ${bytes.length}\0`)
    .update(bytes)
    .digest("hex");
}

async function makeLocalRegistry(): Promise<LocalRegistry> {
  const repositoryRoot = path.resolve(repositorySkillsDir, "..");
  const files = new Map<string, Buffer>();
  const walk = async (dir: string): Promise<void> => {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const rel = path.relative(repositoryRoot, full).replace(/\\/g, "/");
      files.set(rel, await fs.readFile(full));
    }
  };
  await walk(path.join(repositorySkillsDir, "csharp"));
  files.set(
    "skills/common/common-minimal/SKILL.md",
    Buffer.from(
      [
        "---",
        "name: common-minimal",
        "description: Minimal common control skill",
        "metadata:",
        "  triggers:",
        "    files: []",
        "    keywords: []",
        "---",
        "## **Priority: P1**",
        "",
      ].join("\n"),
      "utf8",
    ),
  );

  const tree: GitHubTreeItem[] = [];
  const directories = new Set<string>();
  for (const filePath of files.keys()) {
    const segments = filePath.split("/");
    for (let index = 1; index < segments.length; index += 1) {
      directories.add(segments.slice(0, index).join("/"));
    }
  }
  for (const dir of [...directories].sort()) {
    tree.push({
      path: dir,
      type: "tree",
      sha: createHash("sha1").update(`tree:${dir}`).digest("hex"),
      url: `local://${dir}`,
    });
  }
  for (const [filePath, bytes] of [...files.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    tree.push({
      path: filePath,
      type: "blob",
      sha: gitBlobSha(bytes),
      size: bytes.length,
      url: `local://${filePath}`,
    });
  }

  const metadata = await readLocalMetadata();
  const calls = { treeRefs: [] as string[], rawPaths: [] as string[] };
  const github = {
    getRepoInfo: async () => ({ default_branch: LOCAL_DEFAULT_BRANCH }),
    getRepoTree: async (
      _owner: string,
      _repo: string,
      ref: string,
      options?: { commit?: string },
    ): Promise<GitHubTreeResponse> => {
      calls.treeRefs.push(options?.commit ?? ref);
      return {
        sha: createHash("sha1").update("root-tree").digest("hex"),
        url: "https://local.example/tree",
        tree,
        truncated: false,
      };
    },
    getRawFile: async (
      _owner: string,
      _repo: string,
      ref: string,
      filePath: string,
    ): Promise<string | null> => {
      calls.rawPaths.push(`${ref}:${filePath}`);
      if (ref === LOCAL_DEFAULT_BRANCH && filePath === "skills/metadata.json") {
        return JSON.stringify(metadata);
      }
      return null;
    },
    getReleaseManifest: async () => null,
    downloadFilesConcurrentBytes: async (
      tasks: Array<{ path: string }>,
    ): Promise<{
      ok: Array<{ path: string; content: Buffer }>;
      failed: Array<{ path: string; reason: string }>;
    }> => {
      const ok: Array<{ path: string; content: Buffer }> = [];
      const failed: Array<{ path: string; reason: string }> = [];
      for (const task of tasks) {
        const content = files.get(task.path);
        if (content) ok.push({ path: task.path, content });
        else failed.push({ path: task.path, reason: "missing" });
      }
      return { ok, failed };
    },
  } as unknown as GithubService;
  return { github, calls };
}

async function listInstallableFiles(root: string): Promise<string[]> {
  const collected: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const rel = path.relative(root, full).replace(/\\/g, "/");
      const [skillDir, ...innerParts] = rel.split("/");
      const inner = innerParts.join("/");
      if (!skillDir || !inner || skillDir === "_INDEX.md") continue;
      if (
        inner === "SKILL.md" ||
        /^(references|scripts|assets)\//.test(inner) ||
        /^(LICENSE|NOTICE)(?:\.(?:md|txt))?$/i.test(inner)
      ) {
        collected.push(rel);
      }
    }
  };
  await walk(root);
  return collected.sort();
}

async function runSyncedConsumer(
  config: SkillConfig,
  category: string,
): Promise<{ root: string; registry: LocalRegistry }> {
  const registry = await makeLocalRegistry();
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-mcp-synced-"));
  const originalCwd = process.cwd();
  process.chdir(root);
  try {
    await fs.writeFile(path.join(root, ".skillsrc"), JSON.stringify(config));
    await syncIntoRoot(root, registry, config, category);
    return { root, registry };
  } catch (error) {
    await fs.remove(root);
    throw error;
  } finally {
    process.chdir(originalCwd);
  }
}

async function syncIntoRoot(
  root: string,
  registry: LocalRegistry,
  config: SkillConfig,
  category: string,
): Promise<void> {
  const originalCwd = process.cwd();
  process.chdir(root);
  try {
    const sync = new SyncService(registry.github);
    const collected = await sync.assembleSkills(
      [category],
      config,
      undefined,
      { [category]: { ref: LOCAL_PIN, commit: LOCAL_COMMIT } },
      true,
    );
    await sync.beginInstall(config, {
      dryRun: false,
      force: [],
      scope: "skills",
      projectRoot: root,
    });
    await sync.writeSkills(collected, config);
    await sync.completeInstall(config, {
      skills: collected,
      workflows: [],
      specialistsOk: true,
      refreshIndices: true,
      completedSkillCategories: [category],
    });
  } finally {
    process.chdir(originalCwd);
  }
}

async function connectSyncedConsumer(root: string): Promise<SyncedSession> {
  const tracker = new SessionTracker();
  const server = await buildServer(
    {
      projectRoot: root,
      skillsDir: path.join(root, ".codex", "skills"),
      setup: { kind: "ready" as const },
    },
    { tracker },
  );
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "csharp-synced", version: "1.0.0" });
  await client.connect(clientTransport);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

describe("C# synced-consumer MCP ingress", () => {
  it("serves exact full C# bodies and repeats them from the synced selected consumer", async () => {
    const config: SkillConfig = {
      registry: LOCAL_REGISTRY,
      agents: [Agent.Codex],
      skills: { csharp: { ref: LOCAL_PIN } },
      workflows: [],
      custom_overrides: [],
    };
    const { root, registry } = await runSyncedConsumer(config, "csharp");
    let session: SyncedSession | undefined;

    try {
      expect(registry.calls.treeRefs).toContain(LOCAL_COMMIT);
      expect(registry.calls.rawPaths).toContain(
        `${LOCAL_DEFAULT_BRANCH}:skills/metadata.json`,
      );

      const sourceRoot = path.join(repositorySkillsDir, "csharp");
      const installedRoot = path.join(root, ".codex", "skills", "csharp");
      const installable = await listInstallableFiles(sourceRoot);
      expect(installable.length).toBeGreaterThan(0);
      for (const rel of installable) {
        expect(await fs.readFile(path.join(installedRoot, rel)), rel).toEqual(
          await fs.readFile(path.join(sourceRoot, rel)),
        );
      }

      const index = await fs.readFile(
        path.join(installedRoot, "_INDEX.md"),
        "utf8",
      );
      for (const skill of [
        "csharp-language",
        "csharp-tooling",
        "csharp-testing",
        "csharp-async",
      ]) {
        expect(index, skill).toContain(skill);
      }
      const router = await fs.readFile(path.join(root, "AGENTS.md"), "utf8");
      expect(router).toMatch(
        /\| `\*\.cs`, `\*\.csproj` \| `<SKILLS>\/csharp\/_INDEX\.md` \|/,
      );

      session = await connectSyncedConsumer(root);
      const languageBody = await fs.readFile(
        path.join(installedRoot, "csharp-language", "SKILL.md"),
        "utf8",
      );
      const asyncBody = await fs.readFile(
        path.join(installedRoot, "csharp-async", "SKILL.md"),
        "utf8",
      );

      const firstFile = textOf(
        await session.client.callTool({
          name: "load_skills_for_files",
          arguments: { files: ["src/Order.cs"] },
        }),
      );
      const repeatFile = textOf(
        await session.client.callTool({
          name: "load_skills_for_files",
          arguments: { files: ["src/Order.cs"] },
        }),
      );
      expect(firstFile).toContain(languageBody);
      expect(repeatFile).toBe(firstFile);

      const firstKeyword = textOf(
        await session.client.callTool({
          name: "load_skills_for_keywords",
          arguments: { keywords: ["C# async cancellation"] },
        }),
      );
      const repeatKeyword = textOf(
        await session.client.callTool({
          name: "load_skills_for_keywords",
          arguments: { keywords: ["C# async cancellation"] },
        }),
      );
      expect(firstKeyword).toContain(asyncBody);
      expect(repeatKeyword).toBe(firstKeyword);
    } finally {
      await session?.close();
      await fs.remove(root);
    }
  }, 20_000);

  it("does not serve C# bodies from the synced unselected consumer", async () => {
    const config: SkillConfig = {
      registry: LOCAL_REGISTRY,
      agents: [Agent.Codex],
      skills: { common: { ref: LOCAL_PIN } },
      workflows: [],
      custom_overrides: [],
    };
    const { root } = await runSyncedConsumer(config, "common");
    let session: SyncedSession | undefined;

    try {
      expect(
        await fs.pathExists(path.join(root, ".codex", "skills", "csharp")),
      ).toBe(false);
      const router = await fs.readFile(path.join(root, "AGENTS.md"), "utf8");
      expect(router).not.toContain("csharp/_INDEX.md");
      expect(router).not.toContain("*.csproj");

      const languageBody = await fs.readFile(
        path.join(repositorySkillsDir, "csharp/csharp-language/SKILL.md"),
        "utf8",
      );
      const asyncBody = await fs.readFile(
        path.join(repositorySkillsDir, "csharp/csharp-async/SKILL.md"),
        "utf8",
      );

      session = await connectSyncedConsumer(root);
      const fileText = textOf(
        await session.client.callTool({
          name: "load_skills_for_files",
          arguments: { files: ["src/Order.cs"] },
        }),
      );
      const keywordText = textOf(
        await session.client.callTool({
          name: "load_skills_for_keywords",
          arguments: { keywords: ["C# async cancellation"] },
        }),
      );
      expect(fileText).not.toContain(languageBody);
      expect(keywordText).not.toContain(asyncBody);
    } finally {
      await session?.close();
      await fs.remove(root);
    }
  }, 20_000);
});

describe("backend request diagnosis through canonical MCP ingress", () => {
  it("routes neutral latency symptoms to debugging and Python only with qualified stack intent", async () => {
    const root = path.resolve(repositorySkillsDir, "..");
    const tracker = new SessionTracker();
    const { client, server } = await connectInMemory(root, tracker);
    try {
      const lookup = async (keywords: string[]): Promise<string> =>
        textOf(
          await client.callTool({
            name: "load_skills_for_keywords",
            arguments: { keywords },
          }),
        );

      const poolWait = await lookup(["connection pool wait"]);
      const upstreamTimeout = await lookup(["upstream timeout"]);
      const disconnect = await lookup([
        "Investigate upstream timeout and cancellation after the client disconnects",
      ]);
      const fastapi = await lookup(["upstream timeout", "python async"]);

      for (const [concept, text, provenance] of [
        [
          "connection pool wait",
          poolWait,
          "<!-- skill: common/common-debugging | matched: keyword:connection pool wait -->",
        ],
        [
          "upstream timeout",
          upstreamTimeout,
          "<!-- skill: common/common-debugging | matched: keyword:upstream timeout -->",
        ],
        [
          "disconnect prompt",
          disconnect,
          "<!-- skill: common/common-debugging | matched: keyword:upstream timeout -->",
        ],
      ] as const) {
        expect(text, concept).toContain(provenance);
        expect(text, concept).toContain("# Debugging Expert");
        expect(text, concept).toContain("## Request latency triage");
        expect(text, concept).not.toContain(
          "skill: python/python-async-runtime",
        );
      }

      expect(fastapi).toContain(
        "<!-- skill: common/common-debugging | matched: keyword:upstream timeout -->",
      );
      expect(fastapi).toContain("# Debugging Expert");
      expect(fastapi).toContain("## Request latency triage");
      expect(fastapi).toContain(
        "<!-- skill: python/python-async-runtime | matched: keyword:python async -->",
      );
    } finally {
      await client.close();
      await server.close();
    }
  });
});

describe("backend fundamentals discovery through canonical MCP ingress", () => {
  const root = path.resolve(repositorySkillsDir, "..");
  const methodologyPath = path.join(
    repositorySkillsDir,
    "system-design/system-design-methodology/SKILL.md",
  );

  it("serves the methodology body for both aliases with provenance, no framework bundle, and a stand-alone fallback", async () => {
    const tracker = new SessionTracker();
    const { client, server } = await connectInMemory(root, tracker);
    try {
      const body = await fs.readFile(methodologyPath, "utf8");

      for (const alias of ["backend fundamentals", "backend engineering"]) {
        const text = textOf(
          await client.callTool({
            name: "load_skills_for_keywords",
            arguments: { keywords: [alias] },
          }),
        );

        expect(text, alias).toContain(
          `<!-- skill: system-design/system-design-methodology | matched: keyword:${alias} -->`,
        );
        expect(text, alias).toContain(body);
        expect(text, alias).toContain(
          "## Discovery Lane - Backend Fundamentals",
        );
        expect(text, alias).toContain("references/backend-fundamentals.md");
        expect(text, alias).toContain("Stand-alone default");
        expect(text, alias).toContain("ingress/edge");
        expect(text, alias).toContain("protocol/HTTP");
        expect(text, alias).toContain("runtime/middleware");
        expect(text, alias).toContain("data or dependency");
        expect(text, alias).toContain("cannot be read");
        expect(text, alias).toContain("answer from this path");
        expect(text.match(/<!-- skill: /g) ?? [], alias).toHaveLength(1);
        expect(text, alias).not.toContain("## Constraint ownership");
      }
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("keeps bare backend and routine CRUD off the discovery lane", async () => {
    const tracker = new SessionTracker();
    const { client, server } = await connectInMemory(root, tracker);
    try {
      for (const query of [
        "backend",
        "implement CRUD endpoints for user profiles",
      ]) {
        const text = textOf(
          await client.callTool({
            name: "load_skills_for_keywords",
            arguments: { keywords: [query] },
          }),
        );

        expect(text, query).not.toContain(
          "<!-- skill: system-design/system-design-methodology ",
        );
        expect(text, query).not.toContain("# System Design Methodology");
      }
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("keeps connection pool wait on common-debugging, not the discovery lane", async () => {
    const tracker = new SessionTracker();
    const { client, server } = await connectInMemory(root, tracker);
    try {
      const text = textOf(
        await client.callTool({
          name: "load_skills_for_keywords",
          arguments: { keywords: ["connection pool wait"] },
        }),
      );

      expect(text).toContain(
        "<!-- skill: common/common-debugging | matched: keyword:connection pool wait -->",
      );
      expect(text).not.toContain(
        "<!-- skill: system-design/system-design-methodology ",
      );
    } finally {
      await client.close();
      await server.close();
    }
  });
});
describe("routing manifest MCP status", () => {
  it("reports a missing generation over the MCP SDK transport without changing lookup", async () => {
    const root = await makeFixture();
    const tracker = new SessionTracker();
    const { client, server } = await connectInMemory(root, tracker);
    try {
      const before = await client.callTool({
        name: "load_skills_for_files",
        arguments: { files: ["lib/cart_bloc.dart"] },
      });
      const statusResult = await client.callTool({
        name: "get_routing_status",
        arguments: {},
      });
      expect(JSON.parse(textOf(statusResult))).toMatchObject({
        state: "absent",
        supportedSchemas: [3],
        activation: "inactive",
      });
      const after = await client.callTool({
        name: "load_skills_for_files",
        arguments: { files: ["lib/cart_bloc.dart"] },
      });
      expect(after.content).toEqual(before.content);
    } finally {
      await client.close();
      await server.close();
      await fs.remove(root);
    }
  });

  it("validates a synced generation and fails closed on stale, corrupt and unsupported inputs", async () => {
    const config: SkillConfig = {
      registry: LOCAL_REGISTRY,
      agents: [Agent.Codex],
      skills: { csharp: { ref: LOCAL_PIN } },
      workflows: [],
      custom_overrides: [],
    };
    const { root } = await runSyncedConsumer(config, "csharp");
    let session: SyncedSession | undefined;
    try {
      session = await connectSyncedConsumer(root);
      const readStatus = async (): Promise<string> =>
        textOf(
          await session!.client.callTool({
            name: "get_routing_status",
            arguments: {},
          }),
        );
      const initialText = await readStatus();
      const initial = JSON.parse(initialText) as {
        state: string;
        projectId: string;
        generation: string;
        activation: string;
      };
      expect(initial).toMatchObject({
        state: "valid",
        activation: "inactive",
      });
      expect(initialText).not.toContain(root);
      expect(initialText).not.toContain("Revision marker:");
      expect(initialText).not.toContain("SKILL.md");

      const configPath = path.join(root, ".skillsrc");
      const originalConfig = await fs.readJson(configPath);
      await fs.writeJson(configPath, {
        ...originalConfig,
        mcp: { enabled: true, scope: "project", prompted: true },
      });
      expect(JSON.parse(await readStatus())).toMatchObject({ state: "valid" });
      await fs.writeJson(configPath, {
        ...originalConfig,
        skills: {
          ...originalConfig.skills,
          csharp: { ...originalConfig.skills.csharp, ref: "changed-ref" },
        },
      });
      expect(JSON.parse(await readStatus())).toMatchObject({
        state: "stale",
        reason: "configuration-changed",
      });
      await fs.writeJson(configPath, originalConfig);

      const installLockPath = path.join(root, ".ags/routing-sync.lock");
      await fs.outputFile(installLockPath, "{}\n");
      expect(JSON.parse(await readStatus())).toMatchObject({
        state: "stale",
        reason: "install-in-progress",
      });
      await fs.remove(installLockPath);

      await fs.writeFile(
        path.join(root, ".ags", ".routing-manifest-interrupted.tmp"),
        "{",
      );
      expect(JSON.parse(await readStatus())).toMatchObject({
        state: "valid",
        generation: initial.generation,
      });

      const bodyPath = path.join(
        root,
        ".codex/skills/csharp/csharp-language/SKILL.md",
      );
      const originalBody = await fs.readFile(bodyPath);
      await fs.appendFile(bodyPath, "\nmodified after sync\n");
      expect(JSON.parse(await readStatus())).toMatchObject({
        state: "stale",
        reason: "body-changed",
      });
      await fs.writeFile(bodyPath, originalBody);

      const indexPath = path.join(root, ".codex/skills/csharp/_INDEX.md");
      const originalIndex = await fs.readFile(indexPath);
      await fs.appendFile(indexPath, "\nretained excluded skill\n");
      expect(JSON.parse(await readStatus())).toMatchObject({
        state: "stale",
        reason: "index-changed",
      });
      await fs.writeFile(indexPath, originalIndex);

      const manifestPath = path.join(root, ".ags/routing-manifest.json");
      const validManifest = await fs.readFile(manifestPath);
      await fs.writeFile(manifestPath, "{");
      expect(JSON.parse(await readStatus())).toMatchObject({
        state: "invalid",
        reason: "manifest-json-invalid",
      });
      await fs.writeJson(manifestPath, { schemaVersion: 99 });
      expect(JSON.parse(await readStatus())).toMatchObject({
        state: "unsupported",
        observedSchema: 99,
      });
      await fs.writeFile(manifestPath, validManifest);
    } finally {
      await session?.close();
      await fs.remove(root);
    }
  });
  it("binds routing settings and stales when they change", async () => {
    const config: SkillConfig = {
      registry: LOCAL_REGISTRY,
      agents: [Agent.Codex],
      skills: { csharp: { ref: LOCAL_PIN } },
      workflows: [],
      custom_overrides: [],
    };
    const { root, registry } = await runSyncedConsumer(config, "csharp");
    let session: SyncedSession | undefined;
    try {
      session = await connectSyncedConsumer(root);
      const readStatus = async () =>
        JSON.parse(
          textOf(
            await session!.client.callTool({
              name: "get_routing_status",
              arguments: {},
            }),
          ),
        ) as { state: string; reason?: string };
      expect(await readStatus()).toMatchObject({ state: "valid" });

      const configPath = path.join(root, ".skillsrc");
      // Equivalent to absent: the runtime defaults package_aware to true.
      await fs.writeJson(configPath, {
        ...config,
        routing: { package_aware: true, packages: [] },
      });
      expect(await readStatus()).toMatchObject({ state: "valid" });

      await fs.writeJson(configPath, {
        ...config,
        routing: { package_aware: false },
      });
      expect(await readStatus()).toMatchObject({
        state: "stale",
        reason: "configuration-changed",
      });

      const packageRoute = {
        ...config,
        routing: {
          package_aware: true,
          packages: [{ path: "src", frameworks: ["angular"] }],
        },
      };
      await fs.writeJson(configPath, packageRoute);
      await syncIntoRoot(root, registry, packageRoute, "csharp");
      expect(await readStatus()).toMatchObject({ state: "valid" });

      await fs.writeJson(configPath, {
        ...packageRoute,
        routing: {
          package_aware: true,
          packages: [{ path: "src", frameworks: ["react"] }],
        },
      });
      expect(await readStatus()).toMatchObject({
        state: "stale",
        reason: "configuration-changed",
      });
    } finally {
      await session?.close();
      await fs.remove(root);
    }
  });
  it("validates mixed-case package paths published by the CLI", async () => {
    const config: SkillConfig = {
      registry: LOCAL_REGISTRY,
      agents: [Agent.Codex],
      skills: { csharp: { ref: LOCAL_PIN } },
      workflows: [],
      custom_overrides: [],
      routing: {
        packages: [
          { path: "apps/Web", frameworks: ["react"] },
          { path: "apps/api", frameworks: ["nestjs"] },
        ],
      },
    };
    const { root } = await runSyncedConsumer(config, "csharp");
    let session: SyncedSession | undefined;
    try {
      session = await connectSyncedConsumer(root);
      expect(
        JSON.parse(
          textOf(
            await session.client.callTool({
              name: "get_routing_status",
              arguments: {},
            }),
          ),
        ),
      ).toMatchObject({ state: "valid" });
    } finally {
      await session?.close();
      await fs.remove(root);
    }
  });
  it("reports configuration-invalid for malformed routing policy", async () => {
    const config: SkillConfig = {
      registry: LOCAL_REGISTRY,
      agents: [Agent.Codex],
      skills: { csharp: { ref: LOCAL_PIN } },
      workflows: [],
      custom_overrides: [],
    };
    const { root } = await runSyncedConsumer(config, "csharp");
    let session: SyncedSession | undefined;
    try {
      session = await connectSyncedConsumer(root);
      const configPath = path.join(root, ".skillsrc");
      const cases: unknown[] = [
        { routing: "packages" },
        { routing: { package_aware: "yes" } },
        { routing: { packages: "src" } },
        { routing: { packages: [null] } },
        { routing: { packages: [{ frameworks: [] }] } },
        { routing: { packages: [{ path: "src", frameworks: "react" }] } },
        { routing: { packages: [{ path: "src", frameworks: [1] }] } },
      ];
      for (const malformed of cases) {
        await fs.writeJson(configPath, { ...config, ...malformed });
        expect(
          JSON.parse(
            textOf(
              await session.client.callTool({
                name: "get_routing_status",
                arguments: {},
              }),
            ),
          ),
          JSON.stringify(malformed),
        ).toMatchObject({
          state: "stale",
          reason: "configuration-invalid",
        });
      }
      // Runtime-ignored entries keep the effective policy unchanged.
      for (const dropped of [
        "/abs",
        "../escape",
        "C:/win",
        "\\\\server\\share",
        "src/../lib",
      ]) {
        await fs.writeJson(configPath, {
          ...config,
          routing: { packages: [{ path: dropped }] },
        });
        expect(
          JSON.parse(
            textOf(
              await session.client.callTool({
                name: "get_routing_status",
                arguments: {},
              }),
            ),
          ),
          dropped,
        ).toMatchObject({ state: "valid" });
      }
    } finally {
      await session?.close();
      await fs.remove(root);
    }
  });
  it("advertises exactly the schema it accepts", async () => {
    const config: SkillConfig = {
      registry: LOCAL_REGISTRY,
      agents: [Agent.Codex],
      skills: { csharp: { ref: LOCAL_PIN } },
      workflows: [],
      custom_overrides: [],
    };
    const { root } = await runSyncedConsumer(config, "csharp");
    try {
      expect(await getRoutingStatus(root)).toMatchObject({
        state: "valid",
        supportedSchemas: [ROUTING_MANIFEST_SCHEMA],
      });
      const manifestPath = path.join(root, ".ags/routing-manifest.json");
      const manifest = await fs.readJson(manifestPath);
      await fs.writeJson(manifestPath, {
        ...manifest,
        schemaVersion: ROUTING_MANIFEST_SCHEMA - 1,
      });
      expect(await getRoutingStatus(root)).toMatchObject({
        state: "unsupported",
        supportedSchemas: [ROUTING_MANIFEST_SCHEMA],
      });
      // Parity with what the CLI writes: every published version must be in
      // the advertised list.
      expect(SUPPORTED_SCHEMAS).toContain(CLI_ROUTING_MANIFEST_SCHEMA);
    } finally {
      await fs.remove(root);
    }
  });
  it("refuses a pre-binding schema as unsupported", async () => {
    const config: SkillConfig = {
      registry: LOCAL_REGISTRY,
      agents: [Agent.Codex],
      skills: { csharp: { ref: LOCAL_PIN } },
      workflows: [],
      custom_overrides: [],
    };
    const { root } = await runSyncedConsumer(config, "csharp");
    let session: SyncedSession | undefined;
    try {
      session = await connectSyncedConsumer(root);
      const manifestPath = path.join(root, ".ags/routing-manifest.json");
      const manifest = await fs.readJson(manifestPath);
      await fs.writeJson(manifestPath, { ...manifest, schemaVersion: 2 });
      expect(
        JSON.parse(
          textOf(
            await session.client.callTool({
              name: "get_routing_status",
              arguments: {},
            }),
          ),
        ),
      ).toMatchObject({ state: "unsupported", observedSchema: 2 });
    } finally {
      await session?.close();
      await fs.remove(root);
    }
  });
  it("normalizes a legacy bare-category routing config", async () => {
    const config: SkillConfig = {
      registry: LOCAL_REGISTRY,
      agents: [Agent.Codex],
      skills: { csharp: {} },
      workflows: [],
      custom_overrides: [],
    };
    const { root } = await runSyncedConsumer(config, "csharp");
    let session: SyncedSession | undefined;
    try {
      const configPath = path.join(root, ".skillsrc");
      const legacy = await fs.readJson(configPath);
      legacy.skills.csharp = null;
      await fs.writeJson(configPath, legacy);
      session = await connectSyncedConsumer(root);
      expect(
        JSON.parse(
          textOf(
            await session.client.callTool({
              name: "get_routing_status",
              arguments: {},
            }),
          ),
        ),
      ).toMatchObject({ state: "valid" });
    } finally {
      await session?.close();
      await fs.remove(root);
    }
  });
  it("rejects incomplete and duplicate selected-skill bindings", async () => {
    const config: SkillConfig = {
      registry: LOCAL_REGISTRY,
      agents: [Agent.Codex],
      skills: { csharp: { ref: LOCAL_PIN } },
      workflows: [],
      custom_overrides: [],
    };
    const { root } = await runSyncedConsumer(config, "csharp");
    let session: SyncedSession | undefined;
    try {
      session = await connectSyncedConsumer(root);
      const manifestPath = path.join(root, ".ags/routing-manifest.json");
      const manifest = await fs.readJson(manifestPath);
      manifest.bodies.pop();
      await fs.writeJson(manifestPath, manifest);
      const incomplete = JSON.parse(
        textOf(
          await session.client.callTool({
            name: "get_routing_status",
            arguments: {},
          }),
        ),
      );
      expect(incomplete).toMatchObject({
        state: "invalid",
        reason: "bindings-invalid",
      });

      manifest.bodies = [
        ...(await fs.readJson(manifestPath)).bodies,
        (await fs.readJson(manifestPath)).bodies[0],
      ];
      await fs.writeJson(manifestPath, manifest);
      const duplicate = JSON.parse(
        textOf(
          await session.client.callTool({
            name: "get_routing_status",
            arguments: {},
          }),
        ),
      );
      expect(duplicate).toMatchObject({
        state: "invalid",
        reason: "bindings-invalid",
      });
    } finally {
      await session?.close();
      await fs.remove(root);
    }
  });

  it("rejects wrong-project candidates before following their target paths", async () => {
    const config: SkillConfig = {
      registry: LOCAL_REGISTRY,
      agents: [Agent.Codex],
      skills: { csharp: { ref: LOCAL_PIN } },
      workflows: [],
      custom_overrides: [],
    };
    const { root } = await runSyncedConsumer(config, "csharp");
    const { root: wrongRoot } = await runSyncedConsumer(config, "csharp");
    let session: SyncedSession | undefined;
    try {
      const manifest = await fs.readJson(
        path.join(root, ".ags/routing-manifest.json"),
      );
      manifest.bodies[0].path = "/outside/should-not-be-read";
      await fs.ensureDir(path.join(wrongRoot, ".ags"));
      await fs.writeJson(
        path.join(wrongRoot, ".ags/routing-manifest.json"),
        manifest,
      );
      session = await connectSyncedConsumer(wrongRoot);
      const text = textOf(
        await session.client.callTool({
          name: "get_routing_status",
          arguments: {},
        }),
      );
      expect(JSON.parse(text)).toMatchObject({
        state: "mismatch",
        reason: "project-mismatch",
      });
      expect(text).not.toContain("/outside/should-not-be-read");
    } finally {
      await session?.close();
      await fs.remove(root);
      await fs.remove(wrongRoot);
    }
  });

  it("rejects symlinked body files and parent directories", async () => {
    const config: SkillConfig = {
      registry: LOCAL_REGISTRY,
      agents: [Agent.Codex],
      skills: { csharp: { ref: LOCAL_PIN } },
      workflows: [],
      custom_overrides: [],
    };
    const { root } = await runSyncedConsumer(config, "csharp");
    let session: SyncedSession | undefined;
    try {
      session = await connectSyncedConsumer(root);
      const bodyPath = path.join(
        root,
        ".codex/skills/csharp/csharp-language/SKILL.md",
      );
      const alternateBody = path.join(
        root,
        ".codex/skills/csharp/csharp-tooling/SKILL.md",
      );
      const backupBody = `${bodyPath}.saved`;
      const originalSkillDir = path.dirname(bodyPath);
      const backupSkillDir = `${originalSkillDir}.saved`;

      await fs.rename(bodyPath, backupBody);
      await fs.symlink(alternateBody, bodyPath);
      const fileStatus = JSON.parse(
        textOf(
          await session.client.callTool({
            name: "get_routing_status",
            arguments: {},
          }),
        ),
      );
      expect(fileStatus).toMatchObject({ state: "invalid" });
      await fs.remove(bodyPath);
      await fs.rename(backupBody, bodyPath);

      await fs.rename(originalSkillDir, backupSkillDir);
      await fs.symlink(
        path.join(root, ".codex/skills/csharp/csharp-tooling"),
        originalSkillDir,
        "dir",
      );
      const parentStatus = JSON.parse(
        textOf(
          await session.client.callTool({
            name: "get_routing_status",
            arguments: {},
          }),
        ),
      );
      expect(parentStatus).toMatchObject({ state: "invalid" });
      await fs.remove(originalSkillDir);
      await fs.rename(backupSkillDir, originalSkillDir);
    } finally {
      await session?.close();
      await fs.remove(root);
    }
  });

  it("reports stale when an overlapping install finishes without replacing the candidate", async () => {
    const config: SkillConfig = {
      registry: LOCAL_REGISTRY,
      agents: [Agent.Codex],
      skills: { csharp: { ref: LOCAL_PIN } },
      workflows: [],
      custom_overrides: [],
    };
    const { root } = await runSyncedConsumer(config, "csharp");
    const bodyPath = await fs.realpath(
      path.join(root, ".codex/skills/csharp/csharp-language/SKILL.md"),
    );
    // Windows may report the real path with a `\\?\` prefix, expanded 8.3
    // temp names or different drive-letter case than `lstat` receives, so
    // match the project-relative suffix with normalised separators.
    const bodySuffix = "/.codex/skills/csharp/csharp-language/SKILL.md";
    const isBody = (value: string): boolean =>
      value
        .replace(/\\/g, "/")
        .toLowerCase()
        .endsWith(bodySuffix.toLowerCase());
    expect(isBody(bodyPath)).toBe(true);
    const actualLstat = fs.lstat.bind(fs);
    let overlapped = false;
    const overlap = vi
      .spyOn(fs, "lstat")
      .mockImplementation(async (target, options) => {
        const stats = await actualLstat(target, options);
        if (!overlapped && isBody(String(target))) {
          // A cooperating writer starts and finishes while the reader is
          // inspecting installed bytes; the manifest itself is never replaced.
          overlapped = true;
          const release = await acquireRoutingSyncLock(root);
          await release();
        }
        return stats;
      });
    try {
      const status = await getRoutingStatus(root);
      expect(overlapped).toBe(true);
      expect(status).toMatchObject({
        state: "stale",
        reason: "install-epoch-changed",
      });
      const epoch = await fs.readFile(
        path.join(root, ROUTING_EPOCH_RELATIVE_PATH),
        "utf8",
      );
      expect(Number.isSafeInteger(Number(epoch.trim()))).toBe(true);
    } finally {
      overlap.mockRestore();
      await fs.remove(root);
    }
  });

  it("rejects a body binding outside the named agent managed directory", async () => {
    const config: SkillConfig = {
      registry: LOCAL_REGISTRY,
      agents: [Agent.Codex],
      skills: { csharp: { ref: LOCAL_PIN } },
      workflows: [],
      custom_overrides: [],
    };
    const { root } = await runSyncedConsumer(config, "csharp");
    try {
      const manifestPath = path.join(root, ".ags/routing-manifest.json");
      const manifest = await fs.readJson(manifestPath);
      const body = manifest.bodies[0] as { category: string; id: string };
      manifest.bodies[0].path = `.claude/skills/${body.category}/${body.id}/SKILL.md`;
      await fs.writeJson(manifestPath, manifest);
      await expect(getRoutingStatus(root)).resolves.toMatchObject({
        state: "invalid",
        reason: "bindings-invalid",
      });
    } finally {
      await fs.remove(root);
    }
  });

  const itPosix = process.platform === "win32" ? it.skip : it;
  itPosix(
    "rejects a pre-existing FIFO leaf without opening it",
    { timeout: 3000 },
    async () => {
      const config: SkillConfig = {
        registry: LOCAL_REGISTRY,
        agents: [Agent.Codex],
        skills: { csharp: { ref: LOCAL_PIN } },
        workflows: [],
        custom_overrides: [],
      };
      const { root } = await runSyncedConsumer(config, "csharp");
      const bodyPath = path.join(
        root,
        ".codex/skills/csharp/csharp-language/SKILL.md",
      );
      await fs.remove(bodyPath);
      execFileSync("mkfifo", [bodyPath]);
      try {
        await expect(getRoutingStatus(root)).resolves.toMatchObject({
          state: "invalid",
        });
      } finally {
        await fs.remove(root);
      }
    },
  );
});
