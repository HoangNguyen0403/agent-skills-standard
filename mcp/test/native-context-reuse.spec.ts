import { createHash } from "node:crypto";
import type { Server } from "node:http";
import {
  Client as ModernClient,
  StreamableHTTPClientTransport as ModernHttpTransport,
} from "@modelcontextprotocol/client";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StreamableHTTPClientTransport as LegacyHttpTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import fs from "fs-extra";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ResolvedConfig } from "../src/config";
import { createMcpHttpApp } from "../src/http";
import { parseLookupResult } from "../src/retrospective/lookup-results";
import type { NativeIngressLoadResult } from "../src/retrospective/native-ingress";
import { buildServer } from "../src/server";
import {
  isNativeReuseClient,
  parseContextReuseSetting,
} from "../src/services/NativeContextReuse";
import { loadPolicyView } from "../src/services/PolicyIndex";
import { SessionTracker } from "../src/services/SessionTracker";
import { SkillIndex } from "../src/services/SkillIndex";
import {
  auditSessionCompliance,
  getCategoryGuide,
  getSkill,
  getWorkflow,
  loadSkillsForFiles,
  loadSkillsForKeywords,
  type ToolContext,
} from "../src/tools";

const LANGUAGE_ID = "flutter-language";
const SKILL_KEY = `flutter/${LANGUAGE_ID}`;
const NATIVE_NAME = `flutter-${LANGUAGE_ID}`;
/** Marker the server serves for this fixture; a pointer must never contain it. */
const BODY_MARKER = "# flutter-language rule body";
const NATIVE_SETTING = "mcp:\n  context_reuse: native\n";

interface Fixture {
  root: string;
  skillBody: string;
  cleanup: () => Promise<void>;
}

async function makeFixture(): Promise<Fixture> {
  const root = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "ags-native-reuse-")),
  );
  const skills = path.join(root, "skills");
  const skillDir = path.join(skills, "flutter", LANGUAGE_ID);
  await fs.ensureDir(skillDir);
  await fs.writeJson(path.join(skills, "metadata.json"), {
    file_routing: { dart: ["flutter"] },
    broad_globs: ["**/*.dart"],
    base_language_skills: { flutter: LANGUAGE_ID },
  });
  const skillBody = [
    "---",
    `name: ${LANGUAGE_ID}`,
    `description: ${LANGUAGE_ID}`,
    "metadata:",
    "  triggers:",
    '    files: ["**/*.dart"]',
    '    keywords: ["dart"]',
    "---",
    "# flutter-language rule body",
    "",
  ].join("\n");
  await fs.writeFile(path.join(skillDir, "SKILL.md"), skillBody);
  await fs.writeFile(path.join(root, "AGENTS.md"), "# fixture\n");
  return {
    root,
    skillBody,
    cleanup: () => fs.remove(root),
  };
}

/** Write the byte-identical CLI mirror the host would load as a native skill. */
async function writeMirror(
  root: string,
  content: string = "mirror",
  body?: string,
): Promise<string> {
  const dir = path.join(root, ".claude", "skills", NATIVE_NAME);
  await fs.ensureDir(dir);
  const file = path.join(dir, "SKILL.md");
  await fs.writeFile(file, body ?? content);
  return file;
}

async function writeSetting(root: string, setting: string): Promise<void> {
  await fs.writeFile(path.join(root, ".skillsrc"), setting);
}

async function makeCtx(
  root: string,
  clientName?: string | null,
  routingIngressLoader?: () => Promise<NativeIngressLoadResult>,
): Promise<ToolContext> {
  const skillsDir = path.join(root, "skills");
  const index = new SkillIndex(
    skillsDir,
    path.join(skillsDir, "metadata.json"),
    routingIngressLoader,
  );
  await index.load();
  return {
    projectRoot: root,
    index,
    tracker: new SessionTracker(),
    setup: { kind: "ready" },
    policy: loadPolicyView(root),
    ...(clientName === undefined
      ? {}
      : { clientNameOf: () => clientName as string | null }),
  };
}

function text(result: { content: Array<{ text: string }> }): string {
  return result.content.map((block) => block.text).join("\n");
}

/** A resolver that reports the native ingress as unavailable on a supported host. */
function unavailableIngress(): Promise<NativeIngressLoadResult> {
  return Promise.resolve({
    state: "unsupported-target",
    code: "NATIVE_UNSUPPORTED_TARGET",
    message: "test double",
  });
}

describe("mcp.context_reuse setting", () => {
  it("defaults to off when the setting or the file is absent", () => {
    expect(parseContextReuseSetting(null)).toBe("off");
    expect(parseContextReuseSetting("")).toBe("off");
    expect(parseContextReuseSetting("agents:\n  - claude\n")).toBe("off");
  });

  it("accepts the exact native literal and the explicit off literal", () => {
    expect(parseContextReuseSetting(NATIVE_SETTING)).toBe("native");
    expect(parseContextReuseSetting("mcp:\n  context_reuse: off\n")).toBe(
      "off",
    );
  });

  it("treats unknown literals, wrong types and malformed YAML as off", () => {
    expect(parseContextReuseSetting("mcp:\n  context_reuse: sometimes\n")).toBe(
      "off",
    );
    expect(parseContextReuseSetting("mcp:\n  context_reuse: true\n")).toBe(
      "off",
    );
    expect(parseContextReuseSetting("mcp: native\n")).toBe("off");
    expect(parseContextReuseSetting("mcp:\n - context_reuse\n")).toBe("off");
    expect(parseContextReuseSetting("mcp: [unclosed\n")).toBe("off");
  });

  it("allowlists only the exact client name", () => {
    expect(isNativeReuseClient("claude-code")).toBe(true);
    expect(isNativeReuseClient("Claude-Code")).toBe(false);
    expect(isNativeReuseClient("claude-code-2")).toBe(false);
    expect(isNativeReuseClient("codex")).toBe(false);
    expect(isNativeReuseClient("")).toBe(false);
    expect(isNativeReuseClient(null)).toBe(false);
    expect(isNativeReuseClient(undefined)).toBe(false);
  });
});

describe("native pointer delivery", () => {
  let fixture: Fixture;

  beforeEach(async () => {
    fixture = await makeFixture();
  });

  afterEach(async () => {
    await fixture.cleanup();
  });

  it("returns a pointer with the exact marker and body when the mirror matches", async () => {
    await writeSetting(fixture.root, NATIVE_SETTING);
    await writeMirror(fixture.root, "mirror", fixture.skillBody);
    const ctx = await makeCtx(fixture.root, "claude-code");

    const out = await loadSkillsForFiles({ files: ["lib/foo.dart"] }, ctx);
    const body = text(out);
    const digest = createHash("sha256").update(fixture.skillBody).digest("hex");

    expect(body).toContain(
      `<!-- skill: ${SKILL_KEY} | matched: file:**/*.dart; delivery: native-skill ${NATIVE_NAME} -->`,
    );
    expect(body).toContain(
      `Native skill: invoke the Skill tool with \`${NATIVE_NAME}\` now, before editing files it covers (SHA-256 ${digest.slice(0, 12)}). Re-invoke it whenever you need these rules again: Claude Code re-sends the full text if it is no longer in your context and returns a short "already loaded" note if it is.`,
    );
    expect(body).not.toContain(BODY_MARKER);

    expect(ctx.tracker.delegatedSkills()).toEqual([SKILL_KEY]);
    expect(ctx.tracker.loadedSkills()).toEqual([]);
    expect(ctx.tracker.bodyDigests()[SKILL_KEY]).toBe(digest);

    const parsed = parseLookupResult("load_skills_for_files", body);
    expect(parsed.bodies).toEqual([{ id: SKILL_KEY, reused: true }]);
  });

  it("reports delegated skills separately from full bodies in the audit", async () => {
    await writeSetting(fixture.root, NATIVE_SETTING);
    await writeMirror(fixture.root, "mirror", fixture.skillBody);
    const ctx = await makeCtx(fixture.root, "claude-code");

    await loadSkillsForFiles({ files: ["lib/foo.dart"] }, ctx);
    const audit = text(await auditSessionCompliance({}, ctx));

    expect(audit).toContain("Skills loaded: 0");
    expect(audit).toContain("Skills delegated to a native mirror: 1");
    expect(audit).toContain("## Delegated native skills");
    expect(audit).toContain(`- ${SKILL_KEY}`);
    expect(audit).toContain(
      "native pointer returned flutter/flutter-language (body read by the host)",
    );
    expect(audit).not.toContain(
      `route to "flutter", but no flutter skill body was returned`,
    );
  });

  it("delegates keyword lookups too", async () => {
    await writeSetting(fixture.root, NATIVE_SETTING);
    await writeMirror(fixture.root, "mirror", fixture.skillBody);
    const ctx = await makeCtx(fixture.root, "claude-code");

    const out = await loadSkillsForKeywords({ keywords: ["dart"] }, ctx);

    expect(text(out)).toContain(`delivery: native-skill ${NATIVE_NAME}`);
    expect(ctx.tracker.delegatedSkills()).toEqual([SKILL_KEY]);
  });

  it("keeps the full body for get_skill even with every pointer condition met", async () => {
    await writeSetting(fixture.root, NATIVE_SETTING);
    await writeMirror(fixture.root, "mirror", fixture.skillBody);
    const ctx = await makeCtx(fixture.root, "claude-code");

    const out = await getSkill({ category: "flutter", name: LANGUAGE_ID }, ctx);

    expect(text(out)).toContain(BODY_MARKER);
    expect(text(out)).not.toContain("delivery: native-skill");
    expect(ctx.tracker.loadedSkills()).toEqual([SKILL_KEY]);
    expect(ctx.tracker.delegatedSkills()).toEqual([]);
  });

  it("keeps category guides and workflows full under pointer conditions", async () => {
    await writeSetting(fixture.root, NATIVE_SETTING);
    await writeMirror(fixture.root, "mirror", fixture.skillBody);
    const references = path.join(
      fixture.root,
      "skills",
      "flutter",
      "references",
    );
    await fs.ensureDir(references);
    await fs.writeFile(
      path.join(references, "framework-map.md"),
      "# Flutter Framework Map\n\nReviewed: fixture\n",
    );
    const workflows = path.join(fixture.root, ".agents", "workflows");
    await fs.ensureDir(workflows);
    await fs.writeFile(
      path.join(workflows, "dev-fix.md"),
      "---\ndescription: Bug fixing\n---\n# Dev Fix\nReproduce first.",
    );
    const ctx = await makeCtx(fixture.root, "claude-code");

    const guide = text(await getCategoryGuide({ category: "flutter" }, ctx));
    const workflow = text(await getWorkflow({ name: "dev-fix" }, ctx));

    expect(guide).toContain("Flutter Framework Map");
    expect(guide).not.toContain("delivery: native-skill");
    expect(workflow).toContain("Reproduce first.");
    expect(workflow).not.toContain("delivery: native-skill");
  });

  it("keeps the full body when the setting is off", async () => {
    await writeMirror(fixture.root, "mirror", fixture.skillBody);
    const ctx = await makeCtx(fixture.root, "claude-code");

    const out = await loadSkillsForFiles({ files: ["lib/foo.dart"] }, ctx);

    expect(text(out)).toContain(BODY_MARKER);
    expect(ctx.tracker.delegatedSkills()).toEqual([]);
  });

  it("keeps the full body when the setting is invalid", async () => {
    await writeSetting(fixture.root, "mcp:\n  context_reuse: sometimes\n");
    await writeMirror(fixture.root, "mirror", fixture.skillBody);
    const ctx = await makeCtx(fixture.root, "claude-code");

    const out = await loadSkillsForFiles({ files: ["lib/foo.dart"] }, ctx);

    expect(text(out)).toContain(BODY_MARKER);
    expect(ctx.tracker.delegatedSkills()).toEqual([]);
  });

  it("keeps the full body for a client outside the allowlist", async () => {
    await writeSetting(fixture.root, NATIVE_SETTING);
    await writeMirror(fixture.root, "mirror", fixture.skillBody);
    const ctx = await makeCtx(fixture.root, "codex");

    const out = await loadSkillsForFiles({ files: ["lib/foo.dart"] }, ctx);

    expect(text(out)).toContain(BODY_MARKER);
    expect(ctx.tracker.delegatedSkills()).toEqual([]);
  });

  it("keeps the full body when the client identity is unknown", async () => {
    await writeSetting(fixture.root, NATIVE_SETTING);
    await writeMirror(fixture.root, "mirror", fixture.skillBody);
    const ctx = await makeCtx(fixture.root);

    const out = await loadSkillsForFiles({ files: ["lib/foo.dart"] }, ctx);

    expect(text(out)).toContain(BODY_MARKER);
    expect(ctx.tracker.delegatedSkills()).toEqual([]);
  });

  it("keeps the full body when the mirror is missing", async () => {
    await writeSetting(fixture.root, NATIVE_SETTING);
    const ctx = await makeCtx(fixture.root, "claude-code");

    const out = await loadSkillsForFiles({ files: ["lib/foo.dart"] }, ctx);

    expect(text(out)).toContain(BODY_MARKER);
    expect(ctx.tracker.delegatedSkills()).toEqual([]);
  });

  it("keeps the full body when the mirror body is not a regular file", async () => {
    await writeSetting(fixture.root, NATIVE_SETTING);
    await fs.ensureDir(
      path.join(fixture.root, ".claude", "skills", NATIVE_NAME, "SKILL.md"),
    );
    const ctx = await makeCtx(fixture.root, "claude-code");

    const out = await loadSkillsForFiles({ files: ["lib/foo.dart"] }, ctx);

    expect(text(out)).toContain(BODY_MARKER);
    expect(ctx.tracker.delegatedSkills()).toEqual([]);
  });

  it("keeps the full body when the mirror exceeds the byte ceiling", async () => {
    await writeSetting(fixture.root, NATIVE_SETTING);
    // One byte over the 1 MiB mirror cap; the body a host would load is not
    // the body this server would return, and the read is bounded.
    await writeMirror(fixture.root, "mirror", "a".repeat(1024 * 1024 + 1));
    const ctx = await makeCtx(fixture.root, "claude-code");

    const out = await loadSkillsForFiles({ files: ["lib/foo.dart"] }, ctx);

    expect(text(out)).toContain(BODY_MARKER);
    expect(ctx.tracker.delegatedSkills()).toEqual([]);
  });

  it("keeps the full body when the mirror differs by one byte", async () => {
    await writeSetting(fixture.root, NATIVE_SETTING);
    await writeMirror(fixture.root, "mirror", `${fixture.skillBody}x`);
    const ctx = await makeCtx(fixture.root, "claude-code");

    const out = await loadSkillsForFiles({ files: ["lib/foo.dart"] }, ctx);

    expect(text(out)).toContain(BODY_MARKER);
    expect(ctx.tracker.delegatedSkills()).toEqual([]);
  });

  it("keeps the full body when the mirror body is a symlink", async () => {
    await writeSetting(fixture.root, NATIVE_SETTING);
    const mirror = await writeMirror(fixture.root, "mirror", fixture.skillBody);
    const target = path.join(fixture.root, "outside-skill.md");
    await fs.writeFile(target, fixture.skillBody);
    await fs.remove(mirror);
    await fs.symlink(target, mirror);
    const ctx = await makeCtx(fixture.root, "claude-code");

    const out = await loadSkillsForFiles({ files: ["lib/foo.dart"] }, ctx);

    expect(text(out)).toContain(BODY_MARKER);
    expect(ctx.tracker.delegatedSkills()).toEqual([]);
  });

  it("keeps the full body when the native ingress is unavailable", async () => {
    await writeSetting(fixture.root, NATIVE_SETTING);
    await writeMirror(fixture.root, "mirror", fixture.skillBody);
    const ctx = await makeCtx(fixture.root, "claude-code", unavailableIngress);

    const out = await loadSkillsForFiles({ files: ["lib/foo.dart"] }, ctx);

    expect(text(out)).toContain(BODY_MARKER);
    expect(ctx.tracker.delegatedSkills()).toEqual([]);
  });
});

describe("native pointer through a real MCP connection", () => {
  let fixture: Fixture;

  beforeEach(async () => {
    fixture = await makeFixture();
  });

  afterEach(async () => {
    await fixture.cleanup();
  });

  async function connect(clientName: string): Promise<{
    client: Client;
    tracker: SessionTracker;
    close: () => Promise<void>;
  }> {
    const config: ResolvedConfig = {
      projectRoot: fixture.root,
      skillsDir: path.join(fixture.root, "skills"),
      metadataPath: path.join(fixture.root, "skills", "metadata.json"),
      setup: { kind: "ready" },
    };
    const tracker = new SessionTracker();
    const server = await buildServer(config, { tracker });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: clientName, version: "2.1.346" });
    await client.connect(clientTransport);
    return {
      client,
      tracker,
      close: async () => {
        await client.close();
        await server.close();
      },
    };
  }

  it("delivers pointers to claude-code and full bodies to another client", async () => {
    await writeSetting(fixture.root, NATIVE_SETTING);
    await writeMirror(fixture.root, "mirror", fixture.skillBody);

    const claude = await connect("claude-code");
    try {
      const result = await claude.client.callTool({
        name: "load_skills_for_files",
        arguments: { files: ["lib/foo.dart"] },
      });
      const body = (result.content as Array<{ text?: string }>)
        .map((block) => block.text ?? "")
        .join("\n");
      expect(body).toContain(`delivery: native-skill ${NATIVE_NAME}`);
      expect(body).not.toContain(BODY_MARKER);
      expect(claude.tracker.delegatedSkills()).toEqual([SKILL_KEY]);
    } finally {
      await claude.close();
    }

    const codex = await connect("codex");
    try {
      const result = await codex.client.callTool({
        name: "load_skills_for_files",
        arguments: { files: ["lib/foo.dart"] },
      });
      const body = (result.content as Array<{ text?: string }>)
        .map((block) => block.text ?? "")
        .join("\n");
      expect(body).toContain(BODY_MARKER);
      expect(codex.tracker.delegatedSkills()).toEqual([]);
    } finally {
      await codex.close();
    }
  });

  it("re-reads the setting on the next request", async () => {
    await writeMirror(fixture.root, "mirror", fixture.skillBody);
    const session = await connect("claude-code");
    try {
      const before = await session.client.callTool({
        name: "load_skills_for_files",
        arguments: { files: ["lib/foo.dart"] },
      });
      expect(
        (before.content as Array<{ text?: string }>)
          .map((block) => block.text ?? "")
          .join("\n"),
      ).toContain(BODY_MARKER);

      await writeSetting(fixture.root, NATIVE_SETTING);
      const after = await session.client.callTool({
        name: "load_skills_for_files",
        arguments: { files: ["lib/foo.dart"] },
      });
      expect(
        (after.content as Array<{ text?: string }>)
          .map((block) => block.text ?? "")
          .join("\n"),
      ).toContain(`delivery: native-skill ${NATIVE_NAME}`);
    } finally {
      await session.close();
    }
  });
});

describe("native pointer isolation over HTTP", () => {
  let fixture: Fixture;
  let httpServer: Server | undefined;

  beforeEach(async () => {
    fixture = await makeFixture();
  });

  afterEach(async () => {
    if (httpServer?.listening) {
      const server = httpServer;
      httpServer = undefined;
      const closing = Promise.withResolvers<void>();
      server.close((error) =>
        error ? closing.reject(error) : closing.resolve(),
      );
      await closing.promise;
    }
    await fixture.cleanup();
  });

  async function startServer(): Promise<URL> {
    const config: ResolvedConfig = {
      projectRoot: fixture.root,
      skillsDir: path.join(fixture.root, "skills"),
      metadataPath: path.join(fixture.root, "skills", "metadata.json"),
      setup: { kind: "ready" },
    };
    const started = createMcpHttpApp(config, new SessionTracker()).listen(0);
    httpServer = started;
    const listening = Promise.withResolvers<void>();
    started.once("listening", () => listening.resolve());
    await listening.promise;
    const address = started.address();
    if (!address || typeof address === "string") {
      throw new Error("HTTP test server did not bind a TCP port.");
    }
    return new URL(`http://127.0.0.1:${address.port}/mcp`);
  }

  it("gives pointers only to the claude-code connection", async () => {
    await writeSetting(fixture.root, NATIVE_SETTING);
    await writeMirror(fixture.root, "mirror", fixture.skillBody);
    const endpoint = await startServer();
    const claude = new ModernClient(
      { name: "claude-code", version: "2.1.346" },
      { versionNegotiation: { mode: { pin: "2026-07-28" } } },
    );
    const other = new ModernClient(
      { name: "codex", version: "0.167.0" },
      { versionNegotiation: { mode: { pin: "2026-07-28" } } },
    );
    try {
      await claude.connect(new ModernHttpTransport(endpoint));
      await other.connect(new ModernHttpTransport(endpoint));

      const claudeBody = await callLoad(claude);
      const otherBody = await callLoad(other);

      expect(claudeBody).toContain(`delivery: native-skill ${NATIVE_NAME}`);
      expect(claudeBody).not.toContain(BODY_MARKER);
      expect(otherBody).toContain(BODY_MARKER);
      expect(otherBody).not.toContain("delivery: native-skill");
    } finally {
      await claude.close();
      await other.close();
    }
  });

  it("keeps the full body for a 2025-era HTTP client with no request identity", async () => {
    await writeSetting(fixture.root, NATIVE_SETTING);
    await writeMirror(fixture.root, "mirror", fixture.skillBody);
    const endpoint = await startServer();

    // Legacy stateless serving builds a fresh server per request: the
    // initialize-scoped clientInfo never reaches the tool call that matters.
    const legacy = new Client({ name: "claude-code", version: "2.1.346" });
    try {
      await legacy.connect(new LegacyHttpTransport(endpoint));
      const result = await legacy.callTool({
        name: "load_skills_for_files",
        arguments: { files: ["lib/foo.dart"] },
      });
      const body = (result.content as Array<{ text?: string }>)
        .map((block) => block.text ?? "")
        .join("\n");

      expect(body).toContain(BODY_MARKER);
      expect(body).not.toContain("delivery: native-skill");
    } finally {
      await legacy.close();
    }
  });
});

async function callLoad(client: ModernClient): Promise<string> {
  const result = await client.callTool({
    name: "load_skills_for_files",
    arguments: { files: ["lib/foo.dart"] },
  });
  return (result.content as Array<{ text?: string }>)
    .map((block) => block.text ?? "")
    .join("\n");
}
