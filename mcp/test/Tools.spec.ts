import fs from "fs-extra";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildServer } from "../src/server";
import { SetupHint } from "../src/config";
import { SessionTracker } from "../src/services/SessionTracker";
import { loadPolicyView } from "../src/services/PolicyIndex";
import { SkillIndex } from "../src/services/SkillIndex";
import {
  loadNativeIngress,
  type NativeIngressLoadResult,
} from "../src/retrospective/native-ingress";
import {
  auditSessionCompliance,
  getCategoryGuide,
  getSessionCost,
  getSkill,
  listCategories,
  loadSkillsForFiles,
  loadSkillsForKeywords,
  getWorkflow,
  listWorkflows,
} from "../src/tools";

async function fixture(): Promise<{
  root: string;
  cleanup: () => Promise<void>;
}> {
  const root = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "ags-tools-fixture-")),
  );
  const skills = path.join(root, "skills");
  await fs.ensureDir(skills);
  await fs.writeJson(path.join(skills, "metadata.json"), {
    file_routing: { dart: ["flutter"] },
    broad_globs: ["**/*.dart"],
    base_language_skills: { flutter: "flutter-language" },
  });
  await writeSkill(skills, "flutter", "flutter-language", {
    files: ["**/*.dart"],
    keywords: ["dart"],
  });
  await writeSkill(skills, "flutter", "flutter-bloc", {
    files: ["**_bloc.dart"],
    keywords: ["bloc", "state"],
  });
  await fs.ensureDir(path.join(skills, "flutter", "references"));
  await fs.writeFile(
    path.join(skills, "flutter", "references", "framework-map.md"),
    "# Flutter Framework Map\n\nReviewed: fixture\n",
  );
  // Canonical ids frequently include the category prefix; get_skill should allow
  // callers to omit it (compatibility with varied runtime naming conventions).
  await writeSkill(
    skills,
    "quality-engineering",
    "quality-engineering-playwright-cli",
    {
      keywords: ["playwright-cli", "browser automation"],
    },
  );
  await fs.writeFile(path.join(root, "AGENTS.md"), "# fixture\n");
  return { root, cleanup: () => fs.remove(root) };
}

async function writeSkill(
  dir: string,
  cat: string,
  id: string,
  triggers: { files?: string[]; keywords?: string[]; exclude?: string[] },
): Promise<void> {
  const target = path.join(dir, cat, id);
  await fs.ensureDir(target);
  const content = `---\nname: ${id}\ndescription: ${id}\nmetadata:\n  triggers:\n    files: ${JSON.stringify(triggers.files ?? [])}\n    keywords: ${JSON.stringify(triggers.keywords ?? [])}\n    exclude: ${JSON.stringify(triggers.exclude ?? [])}\n---\n# ${id}\n`;
  await fs.writeFile(path.join(target, "SKILL.md"), content);
}

async function makeCtx(
  skillsDir: string | null,
  setup: SetupHint = { kind: "ready" },
  projectRoot = "/tmp/x",
  routingIngressLoader?: () => Promise<NativeIngressLoadResult>,
) {
  const index = new SkillIndex(
    skillsDir,
    skillsDir ? path.join(skillsDir, "metadata.json") : undefined,
    routingIngressLoader,
  );
  await index.load();
  return {
    projectRoot,
    index,
    tracker: new SessionTracker(),
    setup,
    policy: loadPolicyView(projectRoot),
  };
}

function text(result: { content: Array<{ text: string }> }): string {
  return result.content.map((c) => c.text).join("\n");
}

describe("tools — graceful start", () => {
  it("returns setup guidance when skillsDir is null and setup is no-skills-dir", async () => {
    const ctx = await makeCtx(null, {
      kind: "no-skills-dir",
      projectRoot: "/tmp/x",
      candidates: ["skills"],
    });
    const out = await loadSkillsForFiles({ files: ["lib/foo.dart"] }, ctx);
    expect(text(out)).toContain("No skills are installed");
    expect(text(out)).toContain("agent-skills-standard@latest sync");
  });

  it("returns setup guidance for no-agents-md", async () => {
    const ctx = await makeCtx(null, {
      kind: "no-agents-md",
      searchedFrom: "/tmp",
    });
    const out = await listCategories({}, ctx);
    expect(text(out)).toContain("No `AGENTS.md`");
    expect(text(out)).toContain("init");
  });
});

describe("tools — positive guidance on no match", () => {
  let f: { root: string; cleanup: () => Promise<void> };
  beforeEach(async () => {
    f = await fixture();
  });
  afterEach(async () => {
    await f.cleanup();
  });

  it("returns category list when load_skills_for_files matches nothing", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));
    const out = await loadSkillsForFiles({ files: ["readme.txt"] }, ctx);
    const t = text(out);
    expect(t).toContain("No skills are routed");
    expect(t).toContain("Available categories");
    expect(t).toContain("flutter");
  });

  it("returns category list when load_skills_for_keywords matches nothing", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));
    const out = await loadSkillsForKeywords({ keywords: ["nonexistent"] }, ctx);
    expect(text(out)).toContain("Available categories");
  });

  it('does NOT use the phrase "not found"', async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));
    const out = await loadSkillsForFiles({ files: ["x.txt"] }, ctx);
    expect(text(out)).not.toMatch(/not found/i);
  });
});

describe("tools — get_skill suggestions", () => {
  let f: { root: string; cleanup: () => Promise<void> };
  beforeEach(async () => {
    f = await fixture();
  });
  afterEach(async () => {
    await f.cleanup();
  });

  it("resolves close category-local matches before falling back to suggestions", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));
    const out = await getSkill({ category: "flutter", name: "bloc" }, ctx);
    const t = text(out);
    expect(t).not.toContain("Closest matches");
    expect(t).toContain("flutter/flutter-bloc");
  });

  it("getSkill records estimatedTokens on full body return", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));
    await getSkill({ category: "flutter", name: "flutter-bloc" }, ctx);
    const event = ctx.tracker.events_().find((e) => e.via === "get_skill");
    expect(event?.loaded).toEqual(["flutter/flutter-bloc"]);
    expect(event?.estimatedTokens).toBeGreaterThan(0);
    expect(ctx.tracker.skillContextCost().totalEstimatedTokens).toBeGreaterThan(
      0,
    );
  });

  it("getSkill records loaded: [] when skill file body is absent", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));
    const skillPath = path.join(
      f.root,
      "skills",
      "flutter",
      "flutter-bloc",
      "SKILL.md",
    );
    await fs.remove(skillPath);
    const out = await getSkill(
      { category: "flutter", name: "flutter-bloc" },
      ctx,
    );
    expect(text(out)).toContain("SKILL.md is missing");
    const event = ctx.tracker.events_().find((e) => e.via === "get_skill");
    expect(event?.loaded).toEqual([]);
    expect(event?.estimatedTokens).toBeUndefined();
    expect(ctx.tracker.summary().skillsLoaded).toBe(0);
  });

  it("resolves prefixless ids to canonical prefixed ids", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));
    const out = await getSkill(
      { category: "quality-engineering", name: "playwright-cli" },
      ctx,
    );
    const t = text(out);
    expect(t).toContain(
      "quality-engineering/quality-engineering-playwright-cli",
    );
  });

  it("lists all categories when category is wrong", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));
    const out = await getSkill({ category: "rust", name: "whatever" }, ctx);
    expect(text(out)).toContain("Available categories");
    expect(text(out)).toContain("flutter");
  });

  it("does not leak filesystem paths in error responses", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));
    const out = await getSkill({ category: "rust", name: "whatever" }, ctx);
    expect(text(out)).not.toMatch(/\/var\/folders|\/tmp|\/Users\//);
  });

  it("load_skills_for_files guidance for files without extension", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));
    const out = await loadSkillsForFiles({ files: ["Dockerfile"] }, ctx);
    expect(text(out)).toContain("Files have no extensions");
  });

  it("auditSessionCompliance returns no skills loaded (none yet) if tracker is empty", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));
    const out = await auditSessionCompliance({}, ctx);
    expect(text(out)).toContain("_(none yet)_");
  });

  it("loads a category guide when framework-map exists", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));
    const out = await getCategoryGuide({ category: "flutter" }, ctx);
    const t = text(out);
    expect(t).toContain("Category Guide: flutter");
    expect(t).toContain("flutter/flutter-language");
    expect(t).toContain("Flutter Framework Map");
  });

  it("returns friendly guidance when a category guide is absent", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));
    const out = await getCategoryGuide(
      { category: "quality-engineering" },
      ctx,
    );
    expect(text(out)).toContain("does not provide a category guide yet");
  });
});

describe("tools — happy path tracker", () => {
  let f: { root: string; cleanup: () => Promise<void> };
  beforeEach(async () => {
    f = await fixture();
  });
  afterEach(async () => {
    await f.cleanup();
  });

  it("records a load_skills_for_files call into the audit log", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));
    await loadSkillsForFiles({ files: ["lib/cart_bloc.dart"] }, ctx);
    const audit = await auditSessionCompliance({}, ctx);
    const t = text(audit);
    expect(t).toContain("flutter/flutter-bloc");
    expect(t).toContain("flutter/flutter-language");
    expect(t).toContain("Skills loaded: 2");
  });

  it("audit log handles zero events without crashing", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));
    const audit = await auditSessionCompliance({}, ctx);
    expect(text(audit)).toContain("Skills loaded: 0");
    expect(text(audit)).toContain("_(none yet)_");
  });

  it("provenance defaults to unavailable when no host token usage is supplied", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));
    await loadSkillsForFiles({ files: ["lib/cart_bloc.dart"] }, ctx);

    const cost = await getSessionCost({ workflow: "implement-feature" }, ctx);
    const t = text(cost);

    expect(t).toContain("# Session Telemetry");
    expect(t).toContain("| **Workflow** | implement-feature |");
    expect(t).toContain("| **MCP Tool Calls** | 2 |");
    expect(t).toContain("| **Skills Loaded** | 2 |");
    expect(t).toContain("| **No-Match Calls** | 0 |");
    expect(t).toContain("| **Cost Provenance** | unavailable |");
    expect(t).toContain(
      "| **Cost Status** | Partial - host usage or pricing fields missing |",
    );
    expect(
      t.match(/unavailable \(host did not expose token usage\)/g)?.length,
    ).toBeGreaterThanOrEqual(6);
    expect(t).not.toContain("[Agent: fill");
    expect(t).not.toContain("$0.00");
    expect(t).toContain(
      "| **Missing Host Fields** | promptTokens, completionTokens, inputCostPer1M, outputCostPer1M |",
    );
    expect(t).toContain("load_skills_for_files");
    expect(t).toContain("get_session_cost");
  });

  it("counts discovered workflows only after their bodies are fetched", async () => {
    const workflowsDir = path.join(f.root, ".agents", "workflows");
    await fs.ensureDir(workflowsDir);
    await fs.writeFile(
      path.join(workflowsDir, "dev-fix.md"),
      "---\ndescription: Bug fixing\n---\n# Dev Fix\nReproduce first.",
    );
    const ctx = await makeCtx(
      path.join(f.root, "skills"),
      { kind: "ready" },
      f.root,
    );

    await listWorkflows({}, ctx);
    const discovery = ctx.tracker
      .events_()
      .find((event) => event.via === "list_workflows");
    expect(discovery?.input).toEqual([]);
    expect(discovery?.loaded).toEqual([]);
    expect(discovery?.discovered).toEqual(["workflow/dev-fix"]);
    expect(ctx.tracker.summary().workflowsLoaded).toBe(0);
    expect(ctx.tracker.loadedWorkflows()).toEqual([]);

    await getWorkflow({ name: "dev-fix" }, ctx);
    await getWorkflow({ name: "dev-fix" }, ctx);

    expect(ctx.tracker.summary().workflowsLoaded).toBe(1);
    expect(ctx.tracker.loadedWorkflows()).toEqual(["workflow/dev-fix"]);
  });

  it("does not count category discovery as loaded skill bodies", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));

    await listCategories({}, ctx);
    const discovery = ctx.tracker
      .events_()
      .find((event) => event.via === "list_categories");
    expect(discovery?.input).toEqual([]);
    expect(discovery?.loaded).toEqual([]);
    expect(discovery?.discovered).toContain("category/flutter");

    expect(ctx.tracker.summary().guidesLoaded).toBe(0);
    expect(ctx.tracker.summary().skillsLoaded).toBe(0);
  });

  it("does not count a missing category guide as a loaded body", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));

    await getCategoryGuide({ category: "quality-engineering" }, ctx);

    expect(ctx.tracker.summary().skillsLoaded).toBe(0);
    expect(ctx.tracker.loadedSkills()).toEqual([]);
    expect(ctx.tracker.loadedGuides()).toEqual([]);
    expect(ctx.tracker.summary().guidesLoaded).toBe(0);
  });

  it("counts returned category guides separately and uniquely", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));

    await getCategoryGuide({ category: "flutter" }, ctx);
    await getCategoryGuide({ category: "flutter" }, ctx);

    expect(ctx.tracker.summary().skillsLoaded).toBe(0);
    expect(ctx.tracker.loadedSkills()).toEqual([]);
    expect(ctx.tracker.loadedGuides()).toEqual(["category/flutter"]);
    expect(ctx.tracker.summary().guidesLoaded).toBe(1);
  });

  it("keeps AGS consultation observations local to the tracker session", async () => {
    const workflowsDir = path.join(f.root, ".agents", "workflows");
    await fs.ensureDir(workflowsDir);
    await fs.writeFile(
      path.join(workflowsDir, "dev-fix.md"),
      "---\ndescription: Bug fixing\n---\n# Dev Fix\nReproduce first.",
    );
    const firstSession = await makeCtx(
      path.join(f.root, "skills"),
      { kind: "ready" },
      f.root,
    );
    const nextSession = await makeCtx(
      path.join(f.root, "skills"),
      { kind: "ready" },
      f.root,
    );

    await listWorkflows({}, firstSession);
    await getWorkflow({ name: "dev-fix" }, firstSession);
    expect(firstSession.tracker.loadedWorkflows()).toEqual([
      "workflow/dev-fix",
    ]);
    expect(nextSession.tracker.loadedWorkflows()).toEqual([]);
    expect(nextSession.tracker.events_()).toEqual([]);
    expect(nextSession.tracker.summary().workflowsLoaded).toBe(0);
  });

  it("renders host provenance with real numbers when the request is host-flagged", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));

    const cost = await getSessionCost(
      {
        workflow: "verify-work",
        model: "example-model",
        promptTokens: 1_000_000,
        completionTokens: 500_000,
        inputCostPer1M: 2,
        outputCostPer1M: 10,
        currency: "USD",
        costSource: "host",
      },
      ctx,
    );
    const t = text(cost);

    expect(t).toContain("| **Prompt Tokens** | 1000000 |");
    expect(t).toContain("| **Cost Provenance** | host |");
    expect(t).not.toContain("$0.00");
  });

  it("surfaces missingHostFields for a partially host-flagged request", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));

    const cost = await getSessionCost(
      { workflow: "verify-work", promptTokens: 1000, costSource: "host" },
      ctx,
    );
    const t = text(cost);

    expect(t).toContain("| **Cost Provenance** | unavailable |");
    expect(t).toContain(
      "| **Missing Host Fields** | completionTokens, inputCostPer1M, outputCostPer1M |",
    );
  });

  it("reports no coverage gaps when every routed category loads a skill", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));
    await loadSkillsForFiles({ files: ["lib/cart_bloc.dart"] }, ctx);
    const audit = await auditSessionCompliance({}, ctx);
    const t = text(audit);
    expect(t).toContain("## Coverage gaps");
    expect(t).toContain(
      "none — every routed category loaded at least one skill",
    );
  });

  it("tracks get_skill misses without inflating telemetry no-match counts for cost calls", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));

    await getSkill({ category: "rust", name: "whatever" }, ctx);
    const cost = await getSessionCost({ workflow: "code-review" }, ctx);
    const t = text(cost);

    expect(t).toContain("| **No-Match Calls** | 1 |");
    expect(t).toContain("get_skill");
    expect(t).toContain("get_session_cost");
  });
});

describe("tools — project policy integration", () => {
  let policyFixture: { root: string; cleanup: () => Promise<void> };

  beforeEach(async () => {
    policyFixture = await fixture();
  });

  afterEach(async () => {
    await policyFixture.cleanup();
  });

  it("load_skills_for_files appends matching rules and required checks when policy exists", async () => {
    const agsDir = path.join(policyFixture.root, ".ags");
    await fs.mkdirp(agsDir);
    await fs.writeJson(path.join(agsDir, "policy.json"), {
      schema_version: 1,
      rules: [
        {
          id: "no-edit-cart",
          kind: "protected_path",
          paths: ["lib/cart*.dart"],
          action: "block",
          reason: "Cart is locked",
          source: { origin: "declared" },
        },
        {
          id: "cart-tests",
          kind: "required_check",
          when_changed: ["lib/**"],
          checks: ["pnpm test:cart"],
          action: "warn",
          reason: "Cart changes require tests",
          source: { origin: "declared" },
        },
      ],
    });

    const ctx = await makeCtx(
      path.join(policyFixture.root, "skills"),
      { kind: "ready" },
      policyFixture.root,
    );

    const out = await loadSkillsForFiles(
      { files: ["lib/cart_bloc.dart"] },
      ctx,
    );
    const t = text(out);

    expect(t).toContain("## Project policy for these files");
    expect(t).toContain(
      "- lib/cart_bloc.dart: no-edit-cart (block) — Cart is locked",
    );
    expect(t).toContain("Required checks");
    expect(t).toContain(
      "cart-tests (warn) — Cart changes require tests: pnpm test:cart",
    );
  });

  it("load_skills_for_files appends nothing when no policy file exists", async () => {
    const ctx = await makeCtx(
      path.join(policyFixture.root, "skills"),
      { kind: "ready" },
      policyFixture.root,
    );

    const out = await loadSkillsForFiles(
      { files: ["lib/cart_bloc.dart"] },
      ctx,
    );
    const t = text(out);

    expect(t).not.toContain("Project policy");
    expect(t).not.toContain("Required checks");
  });

  it("load_skills_for_files appends 'Project policy not loaded: <problem>' when policy is invalid", async () => {
    const agsDir = path.join(policyFixture.root, ".ags");
    await fs.mkdirp(agsDir);
    await fs.writeFile(path.join(agsDir, "policy.json"), "{ invalid JSON ");

    const ctx = await makeCtx(
      path.join(policyFixture.root, "skills"),
      { kind: "ready" },
      policyFixture.root,
    );

    const out = await loadSkillsForFiles(
      { files: ["lib/cart_bloc.dart"] },
      ctx,
    );
    const t = text(out);

    expect(t).toContain("Project policy not loaded:");
    expect(t).not.toContain("## Project policy for these files");
  });

  it("buildServer registers tools with advisory sentence in descriptions", async () => {
    const server = await buildServer({
      projectRoot: policyFixture.root,
      skillsDir: path.join(policyFixture.root, "skills"),
      metadataPath: path.join(policyFixture.root, "skills", "metadata.json"),
      setup: { kind: "ready" },
    });
    interface ServerWithTools {
      _registeredTools: Record<string, { description: string }>;
    }
    const registeredTools = (server as unknown as ServerWithTools)
      ._registeredTools;
    const advisory =
      "Also returns matching rules from .ags/policy.json when present (advisory; not a security boundary).";
    expect(registeredTools["load_skills_for_files"].description).toContain(
      advisory,
    );
    expect(registeredTools["audit_session_compliance"].description).toContain(
      advisory,
    );
  });
  it("routes Angular SSR from the full package path through the MCP lookup", async () => {
    const ingress = await loadNativeIngress();
    const skillsDir = path.join(policyFixture.root, "skills");
    const registrySkillsDir = path.resolve(__dirname, "../../skills");
    await fs.copy(
      path.join(registrySkillsDir, "metadata.json"),
      path.join(skillsDir, "metadata.json"),
    );
    await fs.copy(
      path.join(registrySkillsDir, "angular"),
      path.join(skillsDir, "angular"),
    );
    await fs.copy(
      path.join(registrySkillsDir, "common", "common-performance-engineering"),
      path.join(skillsDir, "common", "common-performance-engineering"),
    );
    await fs.copy(
      path.join(registrySkillsDir, "typescript", "typescript-language"),
      path.join(skillsDir, "typescript", "typescript-language"),
    );
    await fs.copy(
      path.join(registrySkillsDir, "common", "common-best-practices"),
      path.join(skillsDir, "common", "common-best-practices"),
    );
    await fs.writeJson(path.join(policyFixture.root, "package.json"), {
      name: "mixed-workspace",
      private: true,
      devDependencies: { typescript: "5.9.0" },
    });
    await fs.ensureDir(path.join(policyFixture.root, "packages", "api"));
    await fs.writeJson(
      path.join(policyFixture.root, "packages", "api", "package.json"),
      {
        name: "qa-api",
        private: true,
        devDependencies: { typescript: "5.9.0" },
      },
    );
    await fs.writeFile(
      path.join(policyFixture.root, "packages", "api", "server.ts"),
      'import "node:http";\n',
    );
    await fs.ensureDir(path.join(policyFixture.root, "packages", "web"));
    await fs.writeJson(
      path.join(policyFixture.root, "packages", "web", "package.json"),
      {
        name: "web",
        dependencies: {
          "@angular/core": "^20.0.0",
          "@angular/ssr": "^20.0.0",
        },
      },
    );
    await fs.writeFile(
      path.join(policyFixture.root, "packages", "web", "server.ts"),
      'import "node:http";\n',
    );
    await fs.writeFile(
      path.join(policyFixture.root, "packages", "web", "app.component.ts"),
      "export class AppComponent {}\n",
    );
    await fs.ensureDir(path.join(policyFixture.root, "packages", "ambiguous"));
    await fs.writeJson(
      path.join(policyFixture.root, "packages", "ambiguous", "package.json"),
      {
        dependencies: {
          "@angular/core": "^20.0.0",
          "@nestjs/core": "^10.0.0",
        },
      },
    );
    await fs.ensureDir(path.join(policyFixture.root, "packages", "malformed"));
    await fs.writeFile(
      path.join(policyFixture.root, "packages", "malformed", "package.json"),
      "{",
    );
    await fs.ensureDir(path.join(policyFixture.root, "packages", "unknown"));
    await fs.writeJson(
      path.join(policyFixture.root, "packages", "unknown", "package.json"),
      {
        name: "unknown",
        private: true,
        devDependencies: { typescript: "5.9.0" },
      },
    );
    await fs.writeFile(
      path.join(policyFixture.root, "packages", "unknown", "server.ts"),
      "export {};\n",
    );
    await fs.ensureDir(path.join(policyFixture.root, ".ags"));
    await fs.writeJson(path.join(policyFixture.root, ".ags", "policy.json"), {
      schema_version: 1,
      rules: [
        {
          id: "api-server-check",
          kind: "required_check",
          when_changed: ["packages/api/**"],
          checks: ["pnpm test:api"],
          action: "warn",
          reason: "API changes require tests",
          source: { origin: "declared" },
        },
        {
          id: "docs-no-match-check",
          kind: "required_check",
          when_changed: ["docs/**"],
          checks: ["pnpm test:docs"],
          action: "warn",
          reason: "No-match paths need review",
          source: { origin: "declared" },
        },
      ],
    });
    const fallbackRoot = path.join(policyFixture.root, "legacy");
    await fs.ensureDir(path.join(fallbackRoot, ".ags"));
    await fs.copy(
      path.join(policyFixture.root, ".ags", "policy.json"),
      path.join(fallbackRoot, ".ags", "policy.json"),
    );
    const legacyCtx = await makeCtx(skillsDir, { kind: "ready" }, fallbackRoot);
    const evidenceSources: Record<string, string> = {
      "packages/unknown/server.ts": "export {};\n",
      "packages/malformed/server.ts": 'import "node:http";\n',
      "packages/ambiguous/server.ts": 'import "node:http";\n',
      "packages/api/type-declaration.server.ts":
        'import type { IncomingMessage } from "node:http";\n',
      "packages/api/type-specifier.server.ts":
        'import { type IncomingMessage } from "node:http";\n',
      "packages/api/binding.server.ts":
        'import { createServer } from "node:http";\n',
      "packages/api/empty-clause.server.ts": 'import {} from "node:fs";\n',
      "packages/api/dynamic.server.ts":
        'const pending = import("node:http");\nexport { pending };\n',
      "packages/api/unknown-builtin.server.ts":
        'import "node:not-a-builtin";\n',
      "packages/api/parse-error.server.ts":
        'import "node:http";\nconst broken = ;\n',
      "packages/api/comment.server.ts":
        '// import "node:http";\n/*\nimport "node:fs";\n*/\nexport {};\n',
      "packages/api/string.server.ts":
        'const source = `\nimport "node:http";\n`;\nexport { source };\n',
      "packages/api/attributed.server.ts":
        'import "node:fs" with { type: "json" };\n',
      "packages/api/attributed-empty.server.ts": 'import "node:fs" with {};\n',
      "packages/api/empty-clause-cr.server.ts":
        'import // comment\r{} from "node:fs";\n',
      "packages/api/empty-clause-u2028.server.ts":
        'import // comment\u2028{} from "node:fs";\n',
      "packages/manifest-entry/server.server.ts": 'import "node:http";\n',
    };
    for (const [file, source] of Object.entries(evidenceSources)) {
      await fs.outputFile(path.join(policyFixture.root, file), source);
      await fs.outputFile(path.join(fallbackRoot, file), source);
    }
    await fs.outputFile(
      path.join(
        policyFixture.root,
        "packages",
        "manifest-entry",
        "package.json",
      ),
      '{"dependencies": {"@angular/core": 5}}',
    );
    await fs.writeFile(
      path.join(policyFixture.root, "packages", "api", "multi.server.ts"),
      [
        'import "node:http";',
        'import "node:fs";',
        "const port = Number(process.env.PORT ?? 3000);",
        "console.log(port);",
        "",
      ].join("\n"),
    );
    const bestPracticesBodyLine =
      "- **SOLID**: Follow SRP (One reason to change), OCP (Open to extension), LSP, ISP, DIP.";
    const fallbackFiles = Object.keys(evidenceSources);
    const plainNodeRoot = path.join(policyFixture.root, "qa-node");
    await fs.ensureDir(path.join(plainNodeRoot, "src"));
    await fs.writeJson(path.join(plainNodeRoot, "package.json"), {
      name: "qa-node",
      private: true,
      devDependencies: { typescript: "5.9.0" },
    });
    await fs.writeFile(
      path.join(plainNodeRoot, "src", "server.ts"),
      'import "node:http";\n',
    );
    const plainNodeCtx = await makeCtx(
      skillsDir,
      { kind: "ready" },
      plainNodeRoot,
    );

    const ctx = await makeCtx(skillsDir, { kind: "ready" }, policyFixture.root);
    const unavailableCtx = await makeCtx(
      skillsDir,
      { kind: "ready" },
      policyFixture.root,
      async () => ({
        state: "artifact-missing",
        code: "NATIVE_ARTIFACT_MISSING",
        message: "native ingress asset is absent",
      }),
    );

    // Remove only the Package context block (to the next section or the end),
    // so every other section is still compared.
    const stripContext = (value: string): string => {
      const start = value.indexOf("\n\n## Package context");
      if (start < 0) return value;
      const next = value.indexOf("\n\n## ", start + 2);
      return next < 0
        ? value.slice(0, start)
        : value.slice(0, start) + value.slice(next);
    };
    for (const file of fallbackFiles) {
      const actual = text(
        await loadSkillsForFiles({ files: [file] }, unavailableCtx),
      );
      const legacy = text(
        await loadSkillsForFiles({ files: [file] }, legacyCtx),
      );
      // No ingress means no package-aware decision, so no context block; the
      // skill bodies stay the legacy set.
      expect(actual, file).not.toContain("## Package context");
      expect(stripContext(actual), file).toEqual(stripContext(legacy));
      expect(legacy, file).toContain("## Package context");
      expect(legacy, file).toContain("no supported package manifest found");
    }
    const legacyApi = text(
      await loadSkillsForFiles(
        { files: ["packages/api/server.ts"] },
        unavailableCtx,
      ),
    );
    expect(legacyApi).toContain("<!-- skill: typescript/typescript-language |");
    expect(legacyApi).toContain(
      "api-server-check (warn) — API changes require tests: pnpm test:api",
    );

    if (ingress.state !== "available") return;

    const plainNode = text(
      await loadSkillsForFiles({ files: ["src/server.ts"] }, plainNodeCtx),
    );
    expect(plainNode).not.toContain("angular/angular-ssr");
    expect(plainNode).not.toContain("common/common-performance-engineering");
    expect(plainNode).toContain("<!-- skill: typescript/typescript-language |");
    expect(plainNode).toContain("<!-- skill: common/common-best-practices |");
    expect(plainNode).toContain(bestPracticesBodyLine);

    const apiOnly = text(
      await loadSkillsForFiles({ files: ["packages/api/server.ts"] }, ctx),
    );
    expect(apiOnly).not.toContain("angular/angular-ssr");
    expect(apiOnly).not.toContain("common/common-performance-engineering");
    expect(apiOnly).toContain("<!-- skill: typescript/typescript-language |");
    expect(apiOnly).toContain("<!-- skill: common/common-best-practices |");
    expect(apiOnly).toContain(bestPracticesBodyLine);
    const apiMulti = text(
      await loadSkillsForFiles(
        { files: ["packages/api/multi.server.ts"] },
        ctx,
      ),
    );
    expect(apiMulti).not.toContain("angular/angular-ssr");
    expect(apiMulti).not.toContain("common/common-performance-engineering");
    expect(apiMulti).toContain("<!-- skill: typescript/typescript-language |");
    expect(apiMulti).toContain(
      "api-server-check (warn) — API changes require tests: pnpm test:api",
    );
    const noMatch = text(
      await loadSkillsForFiles({ files: ["docs/no-match.txt"] }, ctx),
    );
    expect(noMatch).toContain("did not match any tier-eligible skill");
    expect(noMatch).toContain(
      "docs-no-match-check (warn) — No-match paths need review: pnpm test:docs",
    );

    const angular = text(
      await loadSkillsForFiles(
        {
          files: ["packages/web/server.ts", "packages/web/app.component.ts"],
        },
        ctx,
      ),
    );
    expect(angular).toContain("angular/angular-components");
    expect(angular).toContain("<!-- skill: common/common-best-practices |");

    expect(angular).toContain("angular/angular-ssr");
    const apiFirst = text(
      await loadSkillsForFiles(
        {
          files: [
            "packages/api/server.ts",
            "packages/web/server.ts",
            "packages/web/app.component.ts",
          ],
        },
        ctx,
      ),
    );
    const webFirst = text(
      await loadSkillsForFiles(
        {
          files: [
            "packages/web/app.component.ts",
            "packages/web/server.ts",
            "packages/api/server.ts",
          ],
        },
        ctx,
      ),
    );
    expect(apiFirst.split("<!-- skill: angular/angular-ssr |")).toHaveLength(2);
    expect(webFirst.split("<!-- skill: angular/angular-ssr |")).toHaveLength(2);
    expect(apiFirst).toContain("API changes require tests: pnpm test:api");
    expect(webFirst).toContain("API changes require tests: pnpm test:api");
    expect(apiFirst.match(/<!-- skill: [^ ]+/g)?.sort()).toEqual(
      webFirst.match(/<!-- skill: [^ ]+/g)?.sort(),
    );

    // Safety paths keep the full legacy match set; a well-formed Node path
    // drops Angular SSR without reading the candidate file's contents.
    const safetyFiles = [
      "packages/malformed/server.ts",
      "packages/ambiguous/server.ts",
      "packages/manifest-entry/server.server.ts",
    ];
    const safetyExplains: Record<string, boolean> = {
      "packages/malformed/server.ts": true,
      "packages/ambiguous/server.ts": false,
      "packages/manifest-entry/server.server.ts": true,
    };
    for (const file of safetyFiles) {
      const actual = text(await loadSkillsForFiles({ files: [file] }, ctx));
      const legacy = text(
        await loadSkillsForFiles({ files: [file] }, legacyCtx),
      );
      expect(stripContext(actual), file).toEqual(stripContext(legacy));
      expect(actual, file).toContain("angular/angular-ssr");
      if (safetyExplains[file]) {
        expect(actual, file).toContain("## Package context");
      } else {
        expect(actual, file).not.toContain("## Package context");
      }
    }
    for (const file of fallbackFiles.filter(
      (candidate) => !safetyFiles.includes(candidate),
    )) {
      const actual = text(await loadSkillsForFiles({ files: [file] }, ctx));
      // Package-aware gating removes the whole Angular category when the
      // nearest package declares dependencies but no Angular evidence, which
      // is broader than #400's angular-ssr-only correction.
      expect(actual, file).not.toContain("angular/angular-ssr");
      expect(actual, file).toContain(
        "<!-- skill: typescript/typescript-language |",
      );
      expect(actual, file).toContain("## Package context");
    }

    const noManifestRoot = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), "ags-tools-no-manifest-")),
    );
    try {
      await fs.ensureDir(path.join(noManifestRoot, "src"));
      await fs.writeFile(
        path.join(noManifestRoot, "src", "server.ts"),
        'import { createServer } from "node:http";\nexport { createServer };\n',
      );
      const noManifestCtx = await makeCtx(
        skillsDir,
        { kind: "ready" },
        noManifestRoot,
      );
      expect(
        text(
          await loadSkillsForFiles({ files: ["src/server.ts"] }, noManifestCtx),
        ),
      ).toContain("angular/angular-ssr");
    } finally {
      await fs.remove(noManifestRoot);
    }
  });
});

async function productEvidenceToolsFixture(): Promise<{
  root: string;
  cleanup: () => Promise<void>;
}> {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "ags-tools-pe-fixture-"),
  );
  const skills = path.join(root, "skills");
  await fs.ensureDir(skills);
  await fs.writeJson(path.join(skills, "metadata.json"), {
    file_routing: {
      json: ["common", "product-management"],
      md: ["common", "product-management"],
    },
    broad_globs: [],
    base_language_skills: {},
  });
  const realCommon = path.join(
    __dirname,
    "../../skills/common/common-software-requirements",
  );
  await fs.copy(
    realCommon,
    path.join(skills, "common", "common-software-requirements"),
  );

  await writeSkill(skills, "product-management", "product-evidence", {
    files: ["docs/product/*/evidence.json"],
    keywords: [
      "product evidence ledger",
      "product decision authority",
      "product evidence freshness",
    ],
  });

  await writeSkill(skills, "product-management", "product-investment", {
    files: [],
    keywords: ["product investment analysis", "product ROI scenario"],
  });

  await fs.ensureDir(path.join(skills, "product-management", "references"));
  const realFrameworkMap = path.join(
    __dirname,
    "../../skills/product-management/references/framework-map.md",
  );
  await fs.copy(
    realFrameworkMap,
    path.join(skills, "product-management", "references", "framework-map.md"),
  );

  await fs.writeFile(path.join(root, "AGENTS.md"), "# fixture\n");
  return { root, cleanup: () => fs.remove(root) };
}

describe("tools — product evidence & PM routing", () => {
  let peFixture: { root: string; cleanup: () => Promise<void> };

  beforeEach(async () => {
    peFixture = await productEvidenceToolsFixture();
  });

  afterEach(async () => {
    await peFixture.cleanup();
  });

  it("returns exact body and direct provenance for getSkill on installed PM skill", async () => {
    const ctx = await makeCtx(
      path.join(peFixture.root, "skills"),
      { kind: "ready" },
      peFixture.root,
    );
    const out = await getSkill(
      { category: "product-management", name: "product-investment" },
      ctx,
    );
    const body = text(out);
    expect(body).toContain("# product-investment");
    expect(body).toContain("matched: direct");
  });

  it("returns gap guidance when a skill does not exist in installed category", async () => {
    const ctx = await makeCtx(
      path.join(peFixture.root, "skills"),
      { kind: "ready" },
      peFixture.root,
    );
    const out = await getSkill(
      { category: "product-management", name: "missing-skill" },
      ctx,
    );
    expect(text(out)).toContain(
      'it does not contain a skill named "missing-skill"',
    );
  });

  it("routes scoped docs/product/*/evidence.json and rejects unrelated files", async () => {
    const ctx = await makeCtx(
      path.join(peFixture.root, "skills"),
      { kind: "ready" },
      peFixture.root,
    );
    const matched = await loadSkillsForFiles(
      { files: ["docs/product/analytics/evidence.json"] },
      ctx,
    );
    expect(text(matched)).toContain("# product-evidence");
    expect(text(matched)).toContain(
      "matched: file:docs/product/*/evidence.json",
    );

    const unrelated = await loadSkillsForFiles(
      { files: ["README.md", "package.json"] },
      ctx,
    );
    expect(text(unrelated)).not.toContain("product-evidence");
    expect(text(unrelated)).toContain("did not match any tier-eligible skill");
  });

  it("routes qualified PM keywords and rejects bare negative keywords", async () => {
    const ctx = await makeCtx(
      path.join(peFixture.root, "skills"),
      { kind: "ready" },
      peFixture.root,
    );
    const matched = await loadSkillsForKeywords(
      { keywords: ["product investment analysis"] },
      ctx,
    );
    expect(text(matched)).toContain("# product-investment");
    expect(text(matched)).toContain(
      "matched: keyword:product investment analysis",
    );

    const bare = await loadSkillsForKeywords(
      { keywords: ["ROI", "market", "strategy"] },
      ctx,
    );
    expect(text(bare)).not.toContain("product-investment");
    expect(text(bare)).toContain(
      "No skill keyword triggers matched: ROI, market, strategy",
    );
  });

  it("serves category guide for product-management", async () => {
    const ctx = await makeCtx(
      path.join(peFixture.root, "skills"),
      { kind: "ready" },
      peFixture.root,
    );
    const out = await getCategoryGuide({ category: "product-management" }, ctx);
    const body = text(out);
    expect(body).toContain("# Product Management Framework Map");
    expect(body).toContain("Evidence-Based Management");
    expect(body).toContain("validate-product-evidence.mjs");
    expect(body).toContain("evaluate-investment.mjs");
  });

  it("handles absence/exclusion when product-management is removed", async () => {
    await fs.remove(path.join(peFixture.root, "skills", "product-management"));
    const ctx = await makeCtx(
      path.join(peFixture.root, "skills"),
      { kind: "ready" },
      peFixture.root,
    );

    const out = await getSkill(
      { category: "product-management", name: "product-investment" },
      ctx,
    );
    expect(text(out)).toContain(
      'Category "product-management" does not exist in this project.',
    );

    const kw = await loadSkillsForKeywords(
      { keywords: ["product investment analysis"] },
      ctx,
    );
    expect(text(kw)).toContain(
      "No skill keyword triggers matched: product investment analysis",
    );
  });
});

describe("tools — system-design category guide & architecture role routing", () => {
  it("serves the system-design category guide from the canonical registry", async () => {
    const registrySkillsDir = path.resolve(__dirname, "../../skills");
    const ctx = await makeCtx(registrySkillsDir);

    const out = await getCategoryGuide({ category: "system-design" }, ctx);
    const body = text(out);

    expect(body).toContain("# Category Guide: system-design");
    expect(body).toContain("specialist-system-architect");
    expect(body).toContain("design-solution");
  });

  it("routes broad system architect keyword queries through loadSkillsForKeywords", async () => {
    const registrySkillsDir = path.resolve(__dirname, "../../skills");
    const ctx = await makeCtx(registrySkillsDir);

    const out = await loadSkillsForKeywords(
      { keywords: ["system architect"] },
      ctx,
    );
    const body = text(out);

    expect(body).toContain("skill: system-design/system-design-methodology");
    expect(body).not.toContain(
      "skill: specialists/specialist-system-architect",
    );
  });
});

describe("tools — session scope warnings and coverage gaps", () => {
  let f: { root: string; cleanup: () => Promise<void> };
  beforeEach(async () => {
    f = await fixture();
  });
  afterEach(async () => {
    await f.cleanup();
  });

  const HTTP_WARNING =
    "**This is not a record of your session.** This HTTP server keeps one list for all of its clients, so it can contain skills that others loaded.";
  const NO_AGENT_ID_WARNING =
    "**This is not a record of your session.** Other sessions in this folder can use the same server process, and the host gives no session id to tell them apart. The list can contain skills they loaded.";

  async function noticesFor(overrides: {
    transport?: "stdio" | "sse";
    hostEnv?: NodeJS.ProcessEnv;
    clientName?: string;
  }): Promise<{ audit: string; cost: string }> {
    const ctx = {
      ...(await makeCtx(path.join(f.root, "skills"))),
      transport: overrides.transport ?? ("stdio" as const),
      hostEnv: overrides.hostEnv ?? {},
      clientNameOf: () => overrides.clientName ?? "omp-coding-agent",
    };
    return {
      audit: text(await auditSessionCompliance({}, ctx)),
      cost: text(await getSessionCost({}, ctx)),
    };
  }

  it("warns when an HTTP server keeps one list for all of its clients", async () => {
    const { audit, cost } = await noticesFor({
      transport: "sse",
      clientName: "claude-code",
    });
    expect(audit).toContain(HTTP_WARNING);
    expect(cost).toContain(HTTP_WARNING);
  });

  it("warns when the host names no Paseo agent", async () => {
    const hostEnvs: NodeJS.ProcessEnv[] = [
      {},
      { PASEO_AGENT_ID: "" },
      { PASEO_AGENT_ID: "  " },
      { PASEO_AGENT_ID: "${PASEO_AGENT_ID:-}" },
    ];
    for (const hostEnv of hostEnvs) {
      const { audit, cost } = await noticesFor({ hostEnv });
      expect(audit).toContain(NO_AGENT_ID_WARNING);
      expect(cost).toContain(NO_AGENT_ID_WARNING);
    }
  });

  it("names the Paseo agent the process was started for, as a condition", async () => {
    for (const agentId of ["agent-abc-123", " agent-abc-123 "]) {
      const { audit, cost } = await noticesFor({
        hostEnv: { PASEO_AGENT_ID: agentId },
      });
      for (const body of [audit, cost]) {
        expect(body).toContain("started for Paseo agent `agent-abc-123`");
        expect(body).toContain("unless the MCP entry names `PASEO_AGENT_ID`");
        expect(body).not.toContain("This is not a record of your session.");
      }
    }
  });

  it("stays silent for clients that keep one server process per session", async () => {
    const hostEnvs: NodeJS.ProcessEnv[] = [
      {},
      { PASEO_AGENT_ID: "agent-abc-123" },
    ];
    for (const clientName of ["claude-code", "unknown-client"]) {
      for (const hostEnv of hostEnvs) {
        const { audit, cost } = await noticesFor({ clientName, hostEnv });
        for (const body of [audit, cost]) {
          expect(body).not.toContain("This is not a record of your session.");
          expect(body).not.toContain("started for Paseo agent");
        }
      }
    }
  });

  it("reports coverage gaps as not assessed when no recorded file lookup routes to a category", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));
    await loadSkillsForFiles({ files: ["README"] }, ctx);
    const audit = text(await auditSessionCompliance({}, ctx));
    expect(audit).toContain("load_skills_for_files(README)");
    expect(audit).toContain("## Coverage gaps");
    expect(audit).toContain(
      "_(not assessed: no recorded file lookup routes to a category)_",
    );
    expect(audit).not.toContain(
      "every routed category loaded at least one skill",
    );
    expect(audit).toContain("Server process started:");
    expect(audit).toContain("Lookups before that are not listed.");
  });

  it("judges coverage with the routing the lookup used", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-routing-"));
    try {
      const skills = path.join(root, "skills");
      await fs.ensureDir(skills);
      await fs.writeJson(path.join(skills, "metadata.json"), {
        file_routing: {
          "spec.ts": ["quality-engineering"],
          Dockerfile: ["infra"],
        },
        broad_globs: [],
        base_language_skills: {},
      });
      await writeSkill(
        skills,
        "quality-engineering",
        "quality-engineering-specs",
        { files: ["**/*.spec.ts"] },
      );
      const ctx = await makeCtx(skills);

      await loadSkillsForFiles({ files: ["src/demo.spec.ts"] }, ctx);
      const covered = text(await auditSessionCompliance({}, ctx));
      expect(covered).toContain(
        "none — every routed category loaded at least one skill",
      );
      expect(covered).not.toContain("not assessed");

      await loadSkillsForFiles({ files: ["Dockerfile"] }, ctx);
      const gap = text(await auditSessionCompliance({}, ctx));
      expect(gap).toContain('Lookup paths with Dockerfile route to "infra"');
      expect(gap).not.toContain("not assessed");
    } finally {
      await fs.remove(root);
    }
  });

  it("reports coverage gaps as not assessed when no file lookup is recorded", async () => {
    const ctx = await makeCtx(path.join(f.root, "skills"));
    const audit = text(await auditSessionCompliance({}, ctx));
    expect(audit).toContain("## Coverage gaps");
    expect(audit).toContain(
      "_(not assessed: no recorded file lookup routes to a category)_",
    );
    expect(audit).toContain("Server process started:");
    expect(audit).toContain("Lookups before that are not listed.");
  });
});
