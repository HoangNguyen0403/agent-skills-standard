import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import fs from "fs-extra";
import * as yaml from "js-yaml";
import path from "node:path";
import type { Cohort } from "./core";
import { COHORTS, parseVisibleFailures } from "./core";
import {
  canonicalProjectRoot,
  fixtureDir,
  listFixtures,
  loadFixture,
  listTaskIds,
  loadTask,
  MCP_PACKAGES_ROOT,
  REPO_ROOT,
  templateDir,
  type FixtureManifest,
} from "./data";
import {
  assertDiskHeadroom,
  cloneRunCopy,
  runCommand,
  runShell,
} from "./process";

const CLI_VERSION = "2.10.0";
const MCP_VERSION = "0.10.3";
const DEFAULT_REGISTRY =
  "https://github.com/HoangNguyen0403/agent-skills-standard";

interface Skillsrc {
  registry?: string;
  agents?: string[];
  skills?: Record<string, unknown>;
  mcp?: Record<string, unknown>;
  routing?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface McpProbeResult {
  tools: string[];
  routingStatus: unknown;
  files: Record<string, string[]>;
}

export interface PreparedTemplate {
  fixture: string;
  cohort: Cohort;
  templateDir: string;
  mcp?: McpProbeResult;
}

const PROBE_FILES: Record<string, string[]> = {
  "nest-react-monorepo": [
    "apps/api/src/orders/orders.service.ts",
    "apps/web/src/App.tsx",
    "apps/web/src/hooks/useCounter.ts",
    "packages/shared/src/money.spec.ts",
  ],
  "angular-nest-monorepo": [
    "apps/api/src/orders/orders.service.ts",
    "apps/web/src/app/orders/orders.service.ts",
    "apps/web/src/app/orders/order-list.component.ts",
  ],
  "next-app": ["app/api/orders/route.ts", "app/orders/OrderForm.tsx"],
};

export function buildSkillsrc(
  existing: Skillsrc | null,
  cohort: Cohort,
  categories: readonly string[],
): Skillsrc {
  const config: Skillsrc = existing
    ? structuredClone(existing)
    : {
        registry: DEFAULT_REGISTRY,
        agents: ["codex"],
        skills: Object.fromEntries(
          categories.map((category) => [category, { ref: "main" }]),
        ),
      };
  config.registry ??= DEFAULT_REGISTRY;
  config.agents = ["codex"];
  if (!config.skills || Object.keys(config.skills).length === 0) {
    config.skills = Object.fromEntries(
      categories.map((category) => [category, { ref: "main" }]),
    );
  }
  config.mcp = {
    ...(config.mcp ?? {}),
    enabled: true,
    scope: "project",
    prompted: true,
    version: MCP_VERSION,
    via: "npx",
  };
  const routing = { ...(config.routing ?? {}) };
  if (cohort === "C1-repo-wide") {
    routing.package_aware = false;
  } else {
    delete routing.package_aware;
  }
  if (Object.keys(routing).length > 0) config.routing = routing;
  else delete config.routing;
  return config;
}

async function detectCategories(
  dir: string,
  manifest: FixtureManifest,
): Promise<string[]> {
  if (manifest.categories?.length) return manifest.categories;
  if (manifest.skills && Object.keys(manifest.skills).length > 0) {
    return Object.keys(manifest.skills);
  }
  const categories = new Set<string>(["common"]);
  const packageFile = path.join(dir, "package.json");
  if (await fs.pathExists(packageFile)) {
    const pkg = await fs.readJson(packageFile).catch(() => ({}));
    const deps = {
      ...(pkg.dependencies ?? {}),
      ...(pkg.devDependencies ?? {}),
      ...(pkg.peerDependencies ?? {}),
    } as Record<string, unknown>;
    if (
      "typescript" in deps ||
      (await fs.pathExists(path.join(dir, "tsconfig.json")))
    ) {
      categories.add("typescript");
    }
    if ("next" in deps) {
      categories.add("nextjs");
      categories.add("react");
    } else if ("react" in deps) {
      categories.add("react");
    }
    if ("@nestjs/core" in deps) categories.add("nestjs");
    if ("vue" in deps) categories.add("vue");
    if ("svelte" in deps) categories.add("svelte");
  }
  if (await fs.pathExists(path.join(dir, "pubspec.yaml"))) {
    categories.add("flutter");
    categories.add("dart");
  }
  if (await fs.pathExists(path.join(dir, "go.mod"))) categories.add("golang");
  if (
    (await fs.pathExists(path.join(dir, "pyproject.toml"))) ||
    (await fs.pathExists(path.join(dir, "requirements.txt")))
  ) {
    categories.add("python");
  }
  return [...categories].sort();
}

async function readExistingSkillsrc(dir: string): Promise<Skillsrc | null> {
  const file = path.join(dir, ".skillsrc");
  if (!(await fs.pathExists(file))) return null;
  const parsed = yaml.load(await fs.readFile(file, "utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Invalid .skillsrc in ${dir}`);
  }
  return parsed as Skillsrc;
}

function escapeToml(value: string): string {
  return JSON.stringify(value);
}

async function ensureCodexMcpConfig(
  dir: string,
  mcpEntry: string,
): Promise<void> {
  const file = path.join(dir, ".codex", "config.toml");
  const relativeEntry = path.relative(dir, mcpEntry);
  const section = [
    "[mcp_servers.agent-skills-standard]",
    'command = "node"',
    `args = [${escapeToml(relativeEntry)}]`,
    'env = { SKILLS_PROJECT_ROOT = "." }',
    "",
  ].join("\n");
  const existing = (await fs.pathExists(file))
    ? (await fs.readFile(file, "utf8")).trim()
    : "";
  const target = section.trimEnd();
  const pattern = /\[mcp_servers\.agent-skills-standard\][\s\S]*?(?=\n\[|$)/;
  const next = pattern.test(existing)
    ? existing.replace(pattern, target)
    : existing.length > 0
      ? `${existing}\n\n${target}`
      : target;
  await fs.outputFile(file, `${next}\n`);
}

export async function ensureMcpPackageRoot(): Promise<string> {
  const root = path.join(MCP_PACKAGES_ROOT, `mcp-${MCP_VERSION}`);
  const entry = path.join(
    root,
    "node_modules",
    "agent-skills-standard-mcp",
    "dist",
    "index.js",
  );
  if (await fs.pathExists(entry)) return root;
  await fs.remove(root);
  await fs.ensureDir(root);
  const installed = await runCommand(
    "npm",
    [
      "install",
      "--prefix",
      root,
      `agent-skills-standard-mcp@${MCP_VERSION}`,
      "--omit=dev",
      "--no-audit",
      "--no-fund",
    ],
    { cwd: root, timeoutSec: 600 },
  );
  if (installed.code !== 0) {
    throw new Error(
      `npm install failed for agent-skills-standard-mcp@${MCP_VERSION}: ${installed.stderr || installed.stdout}`,
    );
  }
  if (!(await fs.pathExists(entry))) {
    throw new Error(`MCP install did not produce ${entry}`);
  }
  return root;
}

export async function ensureMcpPackage(): Promise<string> {
  return path.join(
    await ensureMcpPackageRoot(),
    "node_modules",
    "agent-skills-standard-mcp",
    "dist",
    "index.js",
  );
}

export function extractSkillIds(text: string): string[] {
  const ids = new Set<string>();
  for (const match of text.matchAll(/<!-- skill: ([^\s|]+)/g)) {
    ids.add(match[1]);
  }
  return [...ids].sort();
}

export function probeFilesForFixture(
  fixture: string,
  manifest: FixtureManifest,
): string[] {
  if (manifest.probeFiles?.length) return manifest.probeFiles;
  const known = PROBE_FILES[fixture];
  if (known) return known;
  return [];
}

interface SdkClient {
  connect(transport: unknown): Promise<void>;
  listTools(): Promise<{ tools: Array<{ name: string }> }>;
  callTool(args: {
    name: string;
    arguments: Record<string, unknown>;
  }): Promise<{ content?: Array<{ type: string; text?: string }> }>;
  close(): Promise<void>;
}

interface SdkTransport {
  close(): Promise<void>;
}

async function loadSdk(): Promise<{
  Client: new (info: { name: string; version: string }) => SdkClient;
  StdioClientTransport: new (options: {
    command: string;
    args: string[];
    cwd: string;
    env: Record<string, string>;
    stderr: "pipe";
  }) => SdkTransport;
}> {
  // The MCP SDK is a dependency of the `mcp` workspace, not the repo root.
  // Resolve it from there and import the concrete files at runtime.
  const require = createRequire(path.join(REPO_ROOT, "mcp", "package.json"));
  const clientUrl = pathToFileURL(
    require.resolve("@modelcontextprotocol/sdk/client/index.js"),
  ).href;
  const transportUrl = pathToFileURL(
    require.resolve("@modelcontextprotocol/sdk/client/stdio.js"),
  ).href;
  const [clientModule, transportModule] = await Promise.all([
    import(clientUrl),
    import(transportUrl),
  ]);
  return {
    Client: clientModule.Client as never,
    StdioClientTransport: transportModule.StdioClientTransport as never,
  };
}

function toolText(result: {
  content?: Array<{ type: string; text?: string }>;
}): string {
  return (result.content ?? [])
    .filter((item) => item.type === "text" && typeof item.text === "string")
    .map((item) => item.text)
    .join("\n");
}

export function mcpEnvForProject(projectRoot: string): Record<string, string> {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entryPair): entryPair is [string, string] =>
        typeof entryPair[1] === "string",
    ),
  );
  return {
    ...env,
    SKILLS_PROJECT_ROOT: canonicalProjectRoot(projectRoot),
    MCP_TRANSPORT: "stdio",
    NODE_ENV: "production",
  };
}

export async function probeTemplateMcp(
  templateDirPath: string,
  fixture: string,
  manifest: FixtureManifest,
): Promise<McpProbeResult> {
  const projectRoot = canonicalProjectRoot(templateDirPath);
  const entry = path.join(
    projectRoot,
    ".ags-mcp",
    "node_modules",
    "agent-skills-standard-mcp",
    "dist",
    "index.js",
  );
  if (!(await fs.pathExists(entry))) {
    throw new Error(`MCP server missing at ${entry}`);
  }
  const { Client, StdioClientTransport } = await loadSdk();
  const client = new Client({
    name: "ags-value-trial-prepare",
    version: "1.0.0",
  });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    cwd: projectRoot,
    env: mcpEnvForProject(projectRoot),
    stderr: "pipe",
  });
  let startTimer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      client.connect(transport),
      new Promise((_, reject) => {
        startTimer = setTimeout(
          () => reject(new Error("MCP server did not start within 30s")),
          30_000,
        );
      }),
    ]);
    clearTimeout(startTimer);
    const tools = await client.listTools();
    const toolNames = tools.tools.map((tool) => tool.name).sort();
    if (!toolNames.includes("load_skills_for_files")) {
      throw new Error(
        `MCP server did not expose load_skills_for_files; got ${toolNames.join(", ")}`,
      );
    }
    const routingStatusResult = await client.callTool({
      name: "get_routing_status",
      arguments: {},
    });
    const routingText = toolText(routingStatusResult);
    let routingStatus: unknown = routingText;
    try {
      routingStatus = JSON.parse(routingText);
    } catch {
      // Keep the raw text when the server does not emit JSON.
    }
    const probeFiles = probeFilesForFixture(fixture, manifest);
    if (probeFiles.length === 0) {
      throw new Error(
        `No MCP probe files for fixture ${fixture}; add fixture.json.probeFiles.`,
      );
    }
    const files: Record<string, string[]> = {};
    for (const file of probeFiles) {
      if (!(await fs.pathExists(path.join(projectRoot, file)))) {
        throw new Error(`MCP probe file does not exist: ${file}`);
      }
      const result = await client.callTool({
        name: "load_skills_for_files",
        arguments: { files: [file] },
      });
      files[file] = extractSkillIds(toolText(result));
    }
    if (Object.values(files).every((ids) => ids.length === 0)) {
      throw new Error(
        `MCP server returned no skills for any probe file in ${projectRoot}`,
      );
    }
    return { tools: toolNames, routingStatus, files };
  } finally {
    clearTimeout(startTimer);
    await client.close().catch(() => undefined);
    await transport.close().catch(() => undefined);
  }
}

export async function prepareCohort(options: {
  fixture: string;
  cohort: Cohort;
  force?: boolean;
  fixtureManifest?: FixtureManifest;
  sourceDir?: string;
  destinationDir?: string;
  checkDisk?: boolean;
}): Promise<PreparedTemplate> {
  if (options.checkDisk !== false) assertDiskHeadroom();
  const manifest =
    options.fixtureManifest ?? (await loadFixture(options.fixture));
  const source = options.sourceDir ?? fixtureDir(options.fixture);
  const destination = canonicalProjectRoot(
    options.destinationDir ?? templateDir(options.fixture, options.cohort),
  );
  const marker = path.join(destination, ".ags-value-trial-prepared.json");
  if (!options.force && (await fs.pathExists(marker))) {
    const existingMarker = await fs.readJson(marker).catch(() => ({}));
    return {
      fixture: options.fixture,
      cohort: options.cohort,
      templateDir: destination,
      ...(existingMarker.mcp ? { mcp: existingMarker.mcp } : {}),
    };
  }
  if (!(await fs.pathExists(source))) {
    throw new Error(`Fixture directory missing: ${source}`);
  }
  await fs.remove(destination);
  await cloneRunCopy(source, destination);

  if (manifest.installCommand.trim().length > 0) {
    const installed = await runShell(manifest.installCommand, {
      cwd: destination,
      timeoutSec: 900,
      env: { CI: "1", NO_COLOR: "1" },
      logPath: path.join(destination, ".ags-value-trial-install.log"),
    });
    if (installed.code !== 0) {
      throw new Error(
        `Fixture install failed in ${destination}: ${installed.stderr || installed.stdout}`,
      );
    }
  }

  if (options.cohort !== "C0-none") {
    const existing = await readExistingSkillsrc(destination);
    const categories = await detectCategories(destination, manifest);
    const config = buildSkillsrc(existing, options.cohort, categories);
    await fs.writeFile(
      path.join(destination, ".skillsrc"),
      yaml.dump(config, { noRefs: true, lineWidth: -1 }),
    );
    const synced = await runCommand(
      "npx",
      ["-y", `agent-skills-standard@${CLI_VERSION}`, "sync", "--yes"],
      {
        cwd: destination,
        timeoutSec: 1200,
        env: { CI: "1", NO_COLOR: "1" },
        logPath: path.join(destination, ".ags-value-trial-sync.log"),
      },
    );
    if (synced.code !== 0) {
      throw new Error(
        `ags sync failed in ${destination}: ${synced.stderr || synced.stdout}`,
      );
    }
    const mcpRoot = await ensureMcpPackageRoot();
    await cloneRunCopy(
      path.join(mcpRoot, "node_modules"),
      path.join(destination, ".ags-mcp", "node_modules"),
    );
    const mcpEntry = path.join(
      destination,
      ".ags-mcp",
      "node_modules",
      "agent-skills-standard-mcp",
      "dist",
      "index.js",
    );
    await ensureCodexMcpConfig(destination, mcpEntry);
  } else {
    await assertNoAgsFiles(destination);
  }

  let mcp: McpProbeResult | undefined;
  if (options.cohort !== "C0-none") {
    mcp = await probeTemplateMcp(destination, options.fixture, manifest);
  }
  await fs.writeJson(
    marker,
    {
      fixture: options.fixture,
      cohort: options.cohort,
      preparedAt: new Date().toISOString(),
      ...(mcp ? { mcp } : {}),
    },
    { spaces: 2 },
  );
  return {
    fixture: options.fixture,
    cohort: options.cohort,
    templateDir: destination,
    ...(mcp ? { mcp } : {}),
  };
}

const AGS_MARKERS = [
  ".skillsrc",
  ".skills-lock.json",
  ".ags-mcp",
  ".codex/skills",
  ".agents/skills",
  ".claude/skills",
  ".cursor/skills",
  ".opencode/skills",
  ".gemini/skills",
  ".kiro/skills",
  ".github/skills",
];

export async function assertNoAgsFiles(dir: string): Promise<void> {
  const found: string[] = [];
  for (const marker of AGS_MARKERS) {
    if (await fs.pathExists(path.join(dir, marker))) found.push(marker);
  }
  if (found.length > 0) {
    throw new Error(
      `C0 template ${dir} contains AGS files: ${found.join(", ")}. C0 must be AGS-free.`,
    );
  }
}

async function walkFiles(
  root: string,
  prefix = "",
): Promise<Array<{ rel: string; file: string }>> {
  const entries = await fs.readdir(path.join(root, prefix), {
    withFileTypes: true,
  });
  const out: Array<{ rel: string; file: string }> = [];
  for (const entry of entries) {
    const rel = path.join(prefix, entry.name);
    if (
      entry.name === "node_modules" ||
      entry.name === ".git" ||
      entry.name === ".skillsrc" ||
      entry.name === ".skills-lock.json" ||
      // The shadow routing manifest binds the routing setting by design
      // (CLI 2.10.0), so it is the one installed file C1 and C2 may differ in.
      rel === path.join(".ags", "routing-manifest.json") ||
      entry.name.startsWith(".ags-value-trial")
    ) {
      continue;
    }
    if (entry.isDirectory()) out.push(...(await walkFiles(root, rel)));
    else if (entry.isFile()) out.push({ rel, file: path.join(root, rel) });
  }
  return out;
}

async function treeHash(root: string): Promise<string> {
  const hash = createHash("sha256");
  const files = (await walkFiles(root)).sort((a, b) =>
    a.rel.localeCompare(b.rel),
  );
  for (const entry of files) {
    hash.update(entry.rel);
    hash.update(await fs.readFile(entry.file));
  }
  return hash.digest("hex");
}

export async function verifyPreparedFixtures(
  fixture: string,
): Promise<{ c1: McpProbeResult | undefined; c2: McpProbeResult | undefined }> {
  const c0 = templateDir(fixture, "C0-none");
  const c1 = templateDir(fixture, "C1-repo-wide");
  const c2 = templateDir(fixture, "C2-package-aware");
  for (const dir of [c0, c1, c2]) {
    if (!(await fs.pathExists(dir)))
      throw new Error(`Missing prepared template: ${dir}`);
  }
  await assertNoAgsFiles(c0);
  const c0CodexConfig = path.join(c0, ".codex", "config.toml");
  if (await fs.pathExists(c0CodexConfig)) {
    assert.ok(
      !(await fs.readFile(c0CodexConfig, "utf8")).includes(
        "agent-skills-standard-mcp",
      ),
      "C0 must not reference the AGS MCP server",
    );
  }
  const c1Config = await readExistingSkillsrc(c1);
  const c2Config = await readExistingSkillsrc(c2);
  assert.equal(
    (c1Config?.routing as { package_aware?: unknown } | undefined)
      ?.package_aware,
    false,
    "C1 must set routing.package_aware: false",
  );
  const c2Routing = c2Config?.routing as
    { package_aware?: unknown } | undefined;
  assert.notEqual(
    c2Routing?.package_aware,
    false,
    "C2 must keep package-aware routing on",
  );
  const withoutRouting = (config: Skillsrc | null) => {
    if (!config) return null;
    const copy = structuredClone(config);
    delete copy.routing;
    return copy;
  };
  assert.deepEqual(
    withoutRouting(c1Config),
    withoutRouting(c2Config),
    "C1 and C2 .skillsrc must differ only by routing",
  );
  assert.equal(
    await treeHash(c1),
    await treeHash(c2),
    "C1 and C2 installed trees must be identical",
  );
  const markers: Array<McpProbeResult | undefined> = [];
  for (const dir of [c1, c2]) {
    const entry = path.join(
      dir,
      ".ags-mcp",
      "node_modules",
      "agent-skills-standard-mcp",
      "dist",
      "index.js",
    );
    assert.ok(await fs.pathExists(entry), `${dir} must contain the MCP entry`);
    const text = await fs.readFile(
      path.join(dir, ".codex", "config.toml"),
      "utf8",
    );
    assert.ok(
      text.includes("agent-skills-standard-mcp") &&
        text.includes("dist/index.js"),
      `${dir} .codex/config.toml must point at the installed MCP entry`,
    );
    const marker = await fs.readJson(
      path.join(dir, ".ags-value-trial-prepared.json"),
    );
    assert.ok(marker.mcp, `${dir} marker must record the MCP probe`);
    markers.push(marker.mcp as McpProbeResult);
  }
  return { c1: markers[0], c2: markers[1] };
}

export function printMcpDiff(
  fixture: string,
  c1: McpProbeResult | undefined,
  c2: McpProbeResult | undefined,
  expectRoutingDifference = false,
): void {
  if (!c1 || !c2) {
    console.warn(`WARNING: ${fixture}: MCP probe result missing from marker.`);
    return;
  }
  const allFiles = [
    ...new Set([...Object.keys(c1.files), ...Object.keys(c2.files)]),
  ].sort();
  let differences = 0;
  console.log(`MCP skill probe: ${fixture}`);
  for (const file of allFiles) {
    const left = c1.files[file] ?? [];
    const right = c2.files[file] ?? [];
    const onlyC1 = left.filter((id) => !right.includes(id));
    const onlyC2 = right.filter((id) => !left.includes(id));
    if (onlyC1.length > 0 || onlyC2.length > 0) differences += 1;
    console.log(`  ${file}`);
    console.log(`    C1: ${left.length > 0 ? left.join(", ") : "(none)"}`);
    console.log(`    C2: ${right.length > 0 ? right.join(", ") : "(none)"}`);
    if (onlyC1.length > 0) console.log(`    C1-only: ${onlyC1.join(", ")}`);
    if (onlyC2.length > 0) console.log(`    C2-only: ${onlyC2.join(", ")}`);
  }
  if (differences === 0) {
    if (expectRoutingDifference) {
      throw new Error(
        `${fixture}: fixture.json declares expectRoutingDifference=true, but C1 and C2 returned identical MCP skills for every probe file. The routing trial cannot measure package-aware routing on this fixture.`,
      );
    }
    console.warn(
      `WARNING: ${fixture}: C1 and C2 returned identical MCP skills for every probe file; the routing trial may not distinguish cohorts on this fixture.`,
    );
  }
}

export interface VisibleBaseline {
  command: string;
  pass: boolean;
  failures: string[];
}

export async function visibleCommandsForFixture(
  fixture: string,
): Promise<string[]> {
  const commands = new Set<string>();
  for (const taskId of await listTaskIds()) {
    const task = await loadTask(taskId);
    if (task.fixture === fixture && task.visibleTestCommand.trim().length > 0) {
      commands.add(task.visibleTestCommand);
    }
  }
  return [...commands];
}

export function normalizeVisibleBaselines(raw: {
  visible?: VisibleBaseline;
  visibleCommands?: Record<string, { pass: boolean; failures: string[] }>;
}): Record<string, VisibleBaseline> {
  const out: Record<string, VisibleBaseline> = {};
  if (raw.visible?.command) out[raw.visible.command] = raw.visible;
  for (const [command, baseline] of Object.entries(raw.visibleCommands ?? {})) {
    out[command] = { command, ...baseline };
  }
  return out;
}

export async function readVisibleBaselines(
  template: string,
): Promise<Record<string, VisibleBaseline>> {
  const marker = path.join(template, ".ags-value-trial-prepared.json");
  if (!(await fs.pathExists(marker))) return {};
  return normalizeVisibleBaselines(
    (await fs.readJson(marker).catch(() => ({}))) as {
      visible?: VisibleBaseline;
      visibleCommands?: Record<string, { pass: boolean; failures: string[] }>;
    },
  );
}

export async function recordVisibleBaselines(
  fixture: string,
  commands: readonly string[],
): Promise<void> {
  for (const cohort of COHORTS) {
    const dir = templateDir(fixture, cohort);
    for (const [index, command] of commands.entries()) {
      const logPath = path.join(dir, `.ags-value-trial-visible-${index}.log`);
      const result = await runShell(command, {
        cwd: dir,
        timeoutSec: 900,
        env: { CI: "1", NO_COLOR: "1" },
        logPath,
      });
      const failures = parseVisibleFailures(
        `${result.stdout}\n${result.stderr}`,
      );
      const markerFile = path.join(dir, ".ags-value-trial-prepared.json");
      const marker = (await fs.pathExists(markerFile))
        ? await fs.readJson(markerFile).catch(() => ({}))
        : {};
      marker.visibleCommands ??= {};
      marker.visibleCommands[command] = {
        pass: result.code === 0 && !result.timedOut,
        failures,
      };
      marker.visible = {
        command,
        pass: result.code === 0 && !result.timedOut,
        failures,
      };
      await fs.writeJson(markerFile, marker, { spaces: 2 });
      if (result.code !== 0 || result.timedOut) {
        throw new Error(
          `${fixture}/${cohort}: base visible suite failed (${command}). See ${logPath}`,
        );
      }
    }
  }
}

export async function prepareAll(options: {
  fixture?: string;
  all?: boolean;
  force?: boolean;
}): Promise<PreparedTemplate[]> {
  const targets = options.all
    ? await listFixtures()
    : options.fixture
      ? [options.fixture]
      : [];
  if (targets.length === 0) {
    throw new Error("Pass --fixture <name> or --all.");
  }
  const prepared: PreparedTemplate[] = [];
  for (const fixture of targets) {
    const manifest = await loadFixture(fixture);
    for (const cohort of COHORTS) {
      prepared.push(
        await prepareCohort({
          fixture,
          cohort,
          force: options.force,
          fixtureManifest: manifest,
        }),
      );
    }
    const visibleCommands = await visibleCommandsForFixture(fixture);
    if (visibleCommands.length > 0) {
      await recordVisibleBaselines(fixture, visibleCommands);
    } else {
      console.warn(
        `WARNING: ${fixture}: no task declares visibleTestCommand; base visible suite not checked.`,
      );
    }
    const probe = await verifyPreparedFixtures(fixture);
    printMcpDiff(
      fixture,
      probe.c1,
      probe.c2,
      manifest.expectRoutingDifference === true,
    );
  }
  return prepared;
}
