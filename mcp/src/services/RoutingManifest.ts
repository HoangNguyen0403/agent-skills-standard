import { constants as fsConstants } from "node:fs";
import { open } from "node:fs/promises";
import { createHash } from "node:crypto";
import fs from "fs-extra";
import path from "node:path";
import { z } from "zod";
import * as yaml from "js-yaml";

const MANIFEST_PATH = ".ags/routing-manifest.json";
const INSTALL_LOCK_PATH = ".ags/routing-sync.lock";
const INSTALL_EPOCH_PATH = ".ags/routing-epoch";
/**
 * The one schema this server parses and advertises. `z.literal`, the
 * unsupported check, and `supportedSchemas` all derive from it so they cannot
 * drift; the CLI publisher has a matching constant (parity-tested).
 */
export const ROUTING_MANIFEST_SCHEMA = 3 as const;
export const SUPPORTED_SCHEMAS = [ROUTING_MANIFEST_SCHEMA];
const DIGEST_PATTERN = /^[a-f0-9]{64}$/;

/**
 * Exact managed destinations per agent, mirrored from
 * cli/src/capabilities/agentCapabilities.ts (`path`) and the Kiro flattened
 * body layout in cli/src/services/SkillSyncService.ts. The MCP cannot import
 * CLI code, so this table must stay in step with those definitions.
 */
interface AgentSkillsLayout {
  skillsDir: string;
  flattenedBodies: boolean;
  /**
   * True where legacy sync always writes a managed per-category `_INDEX.md`.
   * Kiro writes none when it is the first target agent, so its index is
   * allowed but not required.
   */
  requiresCategoryIndices: boolean;
}

const AGENT_SKILLS_LAYOUT: Record<string, AgentSkillsLayout> = {
  cursor: {
    skillsDir: ".cursor/skills",
    flattenedBodies: false,
    requiresCategoryIndices: true,
  },
  trae: {
    skillsDir: ".trae/skills",
    flattenedBodies: false,
    requiresCategoryIndices: true,
  },
  claude: {
    skillsDir: ".claude/skills",
    flattenedBodies: false,
    requiresCategoryIndices: true,
  },
  copilot: {
    skillsDir: ".github/skills",
    flattenedBodies: false,
    requiresCategoryIndices: true,
  },
  antigravity: {
    skillsDir: ".agents/skills",
    flattenedBodies: false,
    requiresCategoryIndices: true,
  },
  codex: {
    skillsDir: ".codex/skills",
    flattenedBodies: false,
    requiresCategoryIndices: true,
  },
  opencode: {
    skillsDir: ".opencode/skills",
    flattenedBodies: false,
    requiresCategoryIndices: true,
  },
  gemini: {
    skillsDir: ".gemini/skills",
    flattenedBodies: false,
    requiresCategoryIndices: true,
  },
  roo: {
    skillsDir: ".roo/skills",
    flattenedBodies: false,
    requiresCategoryIndices: true,
  },
  windsurf: {
    skillsDir: ".windsurf/skills",
    flattenedBodies: false,
    requiresCategoryIndices: true,
  },
  // Kiro installs flattened `<category>-<id>/SKILL.md` bodies and never gets
  // category-index files. Older installs may still own one, so an index under
  // `.kiro/skills/<category>/` is allowed when present and never required.
  kiro: {
    skillsDir: ".kiro/skills",
    flattenedBodies: true,
    requiresCategoryIndices: false,
  },
};

function expectedSkillPath(
  agent: string,
  category: string,
  id: string,
): string | null {
  const layout = AGENT_SKILLS_LAYOUT[agent];
  if (!layout) return null;
  return layout.flattenedBodies
    ? `${layout.skillsDir}/${category}-${id}/SKILL.md`
    : `${layout.skillsDir}/${category}/${id}/SKILL.md`;
}

function expectedIndexPath(agent: string, category: string): string | null {
  const layout = AGENT_SKILLS_LAYOUT[agent];
  if (!layout) return null;
  return `${layout.skillsDir}/${category}/_INDEX.md`;
}

type StatusState =
  "absent" | "unsupported" | "invalid" | "stale" | "mismatch" | "valid";

export interface RoutingStatus {
  state: StatusState;
  supportedSchemas: number[];
  activation: "inactive";
  projectId?: string;
  generation?: string;
  reason?: string;
  observedSchema?: number;
}

const manifestFileSchema = z
  .object({
    agent: z.string().min(1),
    category: z.string().min(1),
    path: z.string(),
    sha256: z.string().regex(DIGEST_PATTERN),
  })
  .strict();
const manifestBodySchema = z
  .object({
    agent: z.string().min(1),
    category: z.string().min(1),
    id: z.string().min(1),
    path: z.string(),
    sha256: z.string().regex(DIGEST_PATTERN),
  })
  .strict();

const manifestSchema = z
  .object({
    schemaVersion: z.literal(ROUTING_MANIFEST_SCHEMA),
    projectId: z.string().regex(DIGEST_PATTERN),
    generation: z.string().regex(DIGEST_PATTERN),
    configuration: z
      .object({
        path: z.literal(".skillsrc"),
        sha256: z.string().regex(DIGEST_PATTERN),
      })
      .strict(),
    inputs: z
      .object({
        effectiveConfig: z.unknown(),
        routing: z.unknown(),
      })
      .strict(),
    targetAgents: z.array(z.string().min(1)),
    selectedSkills: z.array(
      z
        .object({
          category: z.string().min(1),
          id: z.string().min(1),
          ref: z.string(),
          commit: z.string().nullable(),
        })
        .strict(),
    ),
    bodies: z.array(manifestBodySchema),
    indices: z.array(manifestFileSchema),
  })
  .strict();

type Manifest = z.infer<typeof manifestSchema>;

function sha256(bytes: string | Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonical(item)).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function stripAngleBrackets(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith("<") && trimmed.endsWith(">")) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Canonical `routing` binding. Mirrors the CLI publisher; both sides must
 * normalize identically or a truthful candidate reads stale. `package_aware`
 * defaults to true and packages drop non-project-relative paths, matching
 * parseRoutingSettings in PackageRouting.ts.
 */
export function canonicalRoutingPolicy(raw: unknown): {
  package_aware: boolean;
  packages: { path: string; frameworks: string[] }[];
} | null {
  if (raw === undefined || raw === null) {
    return { package_aware: true, packages: [] };
  }
  if (typeof raw !== "object" || Array.isArray(raw)) return null;
  const routing = raw as Record<string, unknown>;
  if (
    routing.package_aware !== undefined &&
    typeof routing.package_aware !== "boolean"
  ) {
    return null;
  }
  const rawPackages = routing.packages ?? [];
  if (!Array.isArray(rawPackages)) return null;
  const packages: { path: string; frameworks: string[] }[] = [];
  for (const rawPackage of rawPackages) {
    if (
      rawPackage === null ||
      typeof rawPackage !== "object" ||
      Array.isArray(rawPackage)
    ) {
      return null;
    }
    const { path: rawPath, frameworks } = rawPackage as Record<string, unknown>;
    if (typeof rawPath !== "string") return null;
    if (
      frameworks !== undefined &&
      (!Array.isArray(frameworks) ||
        !frameworks.every((item) => typeof item === "string"))
    ) {
      return null;
    }
    const normalizedPath = rawPath
      .replace(/\\/g, "/")
      .replace(/^\.\//, "")
      .replace(/\/+$/, "");
    if (
      normalizedPath.startsWith("/") ||
      normalizedPath.split("/").includes("..") ||
      /^[A-Za-z]:/.test(normalizedPath) ||
      normalizedPath.startsWith("//")
    ) {
      continue;
    }
    // The runtime keeps the first entry for an equal normalized path, so
    // later duplicates must not reach the digest.
    if (packages.some((entry) => entry.path === normalizedPath)) continue;
    packages.push({
      path: normalizedPath,
      frameworks: [...((frameworks as string[] | undefined) ?? [])].sort(),
    });
  }
  packages.sort(
    (left, right) =>
      compareText(left.path, right.path) ||
      compareText(left.frameworks.join(","), right.frameworks.join(",")),
  );
  return { package_aware: routing.package_aware !== false, packages };
}

/** Mirrors ConfigService.parseLegacyList for scalar legacy exclude values. */
function parseLegacyList(value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed || trimmed === "[]") return [];
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return trimmed
      .slice(1, -1)
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }
  if (trimmed.startsWith("- ")) {
    return trimmed
      .replace(/^-\s+/, "")
      .split(/\s+-\s+/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return trimmed
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizedRoutingConfig(
  value: unknown,
): Record<string, unknown> | null {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    return null;
  const config = value as Record<string, unknown>;
  if (typeof config.registry !== "string") return null;
  const agents = config.agents ?? [];
  if (
    !Array.isArray(agents) ||
    !agents.every((agent) => typeof agent === "string")
  ) {
    return null;
  }
  if (
    config.skills_mode !== undefined &&
    config.skills_mode !== null &&
    typeof config.skills_mode !== "string"
  )
    return null;
  const rawSkills = config.skills;
  if (
    rawSkills === null ||
    typeof rawSkills !== "object" ||
    Array.isArray(rawSkills)
  ) {
    return null;
  }
  const skills: Record<
    string,
    { ref: string | null; include: string[]; exclude: string[] }
  > = {};
  for (const [category, rawSkill] of Object.entries(rawSkills).sort(
    ([left], [right]) => compareText(left, right),
  )) {
    if (rawSkill === null) {
      skills[category] = { ref: null, include: [], exclude: [] };
      continue;
    }
    if (typeof rawSkill !== "object" || Array.isArray(rawSkill)) {
      return null;
    }
    const skill = rawSkill as Record<string, unknown>;
    // Mirror ConfigService.normalizeRawConfig: a non-string ref and
    // non-array include are dropped, and a scalar legacy exclude is parsed as
    // a list. The CLI accepts these shapes, so a candidate published from
    // them must still validate here.
    skills[category] = {
      ref: typeof skill.ref === "string" ? skill.ref : null,
      include: Array.isArray(skill.include)
        ? skill.include
            .filter((item): item is string => typeof item === "string")
            .sort()
        : [],
      exclude: Array.isArray(skill.exclude)
        ? skill.exclude
            .filter((item): item is string => typeof item === "string")
            .sort()
        : typeof skill.exclude === "string"
          ? parseLegacyList(skill.exclude).sort()
          : [],
    };
  }
  const customOverrides = config.custom_overrides ?? [];
  if (
    !Array.isArray(customOverrides) ||
    !customOverrides.every((item) => typeof item === "string")
  )
    return null;
  const routing = canonicalRoutingPolicy(config.routing);
  if (!routing) return null;
  return {
    registry: stripAngleBrackets(config.registry),
    agents: agents
      .map((agent) => (agent.toLowerCase() === "openai" ? "codex" : agent))
      .sort(),
    skills_mode:
      typeof config.skills_mode === "string" ? config.skills_mode : null,
    skills,
    custom_overrides: [...customOverrides].sort(),
    routing,
  };
}

function safeProjectPath(root: string, relative: string): string | null {
  if (
    relative.length === 0 ||
    path.isAbsolute(relative) ||
    relative.includes("\\") ||
    relative
      .split("/")
      .some((part) => part === "" || part === "." || part === "..")
  ) {
    return null;
  }
  const resolved = path.resolve(root, relative);
  if (resolved === root || !resolved.startsWith(`${root}${path.sep}`)) {
    return null;
  }
  return resolved;
}

async function readProjectFile(
  root: string,
  relative: string,
): Promise<Buffer | null> {
  const resolved = safeProjectPath(root, relative);
  if (!resolved) throw new Error("unsafe-path");
  let current = root;
  let leafIsRegularFile = false;
  for (const segment of path.relative(root, resolved).split(path.sep)) {
    current = path.join(current, segment);
    let stat;
    try {
      stat = await fs.lstat(current);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
    if (stat.isSymbolicLink()) throw new Error("symlink");
    leafIsRegularFile = current === resolved && stat.isFile();
  }
  // Reject FIFOs, sockets and directories before open(2): opening a FIFO for
  // reading blocks indefinitely. The handle check below stays as defence in
  // depth against a leaf swapped after this lstat.
  if (!leafIsRegularFile) throw new Error("not-file");
  const handle = await open(
    resolved,
    fsConstants.O_RDONLY |
      (fsConstants.O_NOFOLLOW ?? 0) |
      (fsConstants.O_NONBLOCK ?? 0),
  );
  try {
    if (!(await handle.stat()).isFile()) throw new Error("not-file");
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

function hasCompleteBindings(manifest: Manifest): boolean {
  const agents = new Set(manifest.targetAgents);
  if (
    agents.size !== manifest.targetAgents.length ||
    agents.size === 0 ||
    manifest.targetAgents.some((agent) => !AGENT_SKILLS_LAYOUT[agent])
  ) {
    return false;
  }
  const selectedSkills = new Set(
    manifest.selectedSkills.map(
      (skill) => `${skill.category}\u0000${skill.id}`,
    ),
  );
  if (selectedSkills.size !== manifest.selectedSkills.length) return false;
  const bindings = new Set<string>();
  const paths = new Set<string>();
  for (const body of manifest.bodies) {
    const skill = `${body.category}\u0000${body.id}`;
    const binding = `${body.agent}\u0000${skill}`;
    if (
      !agents.has(body.agent) ||
      !selectedSkills.has(skill) ||
      expectedSkillPath(body.agent, body.category, body.id) !== body.path ||
      bindings.has(binding) ||
      paths.has(body.path)
    ) {
      return false;
    }
    bindings.add(binding);
    paths.add(body.path);
  }
  if (bindings.size !== agents.size * selectedSkills.size) return false;
  for (const agent of agents) {
    for (const skill of selectedSkills) {
      if (!bindings.has(`${agent}\u0000${skill}`)) return false;
    }
  }
  const indexBindings = new Set<string>();
  const indexPaths = new Set<string>();
  for (const index of manifest.indices) {
    const binding = `${index.agent}\u0000${index.category}`;
    if (
      !agents.has(index.agent) ||
      expectedIndexPath(index.agent, index.category) !== index.path ||
      indexBindings.has(binding) ||
      indexPaths.has(index.path)
    ) {
      return false;
    }
    indexBindings.add(binding);
    indexPaths.add(index.path);
  }
  const indexCategories = new Set(
    manifest.selectedSkills.map((skill) => skill.category),
  );
  for (const agent of agents) {
    if (!AGENT_SKILLS_LAYOUT[agent].requiresCategoryIndices) continue;
    for (const category of indexCategories) {
      if (!indexBindings.has(`${agent}\u0000${category}`)) return false;
    }
  }
  return true;
}

/**
 * Mirrors the CLI resolver so both sides derive the same `projectId` digest.
 * `realpath.native` is preferred; a filesystem that rejects it falls back to
 * the JS implementation instead of reporting the project unavailable.
 */
async function resolveProjectRoot(projectRoot: string): Promise<string> {
  try {
    return await fs.realpath.native(projectRoot);
  } catch {
    return fs.realpath(projectRoot);
  }
}

async function installInProgress(root: string): Promise<boolean> {
  return (await readProjectFile(root, INSTALL_LOCK_PATH)) !== null;
}

function parseInstallEpoch(bytes: Buffer): number | null {
  const text = bytes.toString("utf8").trim();
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) ? value : null;
}

function response(
  state: StatusState,
  details: Partial<RoutingStatus> = {},
): RoutingStatus {
  return {
    state,
    supportedSchemas: SUPPORTED_SCHEMAS,
    activation: "inactive",
    ...details,
  };
}

export async function getRoutingStatus(
  projectRoot: string,
): Promise<RoutingStatus> {
  let root: string;
  try {
    root = await resolveProjectRoot(projectRoot);
  } catch {
    return response("invalid", { reason: "project-root-unavailable" });
  }

  let epochBefore: number | null;
  let manifestBytes: Buffer | null;
  try {
    const epochBytes = await readProjectFile(root, INSTALL_EPOCH_PATH);
    epochBefore = epochBytes ? parseInstallEpoch(epochBytes) : null;
    if (epochBytes && epochBefore === null) {
      return response("invalid", { reason: "install-epoch-invalid" });
    }
    if (await installInProgress(root)) {
      return response("stale", { reason: "install-in-progress" });
    }
    manifestBytes = await readProjectFile(root, MANIFEST_PATH);
  } catch {
    return response("invalid", { reason: "manifest-path-invalid" });
  }
  if (!manifestBytes) return response("absent");

  let candidate: unknown;
  try {
    candidate = JSON.parse(manifestBytes.toString("utf8")) as unknown;
  } catch {
    return response("invalid", { reason: "manifest-json-invalid" });
  }
  if (
    candidate === null ||
    typeof candidate !== "object" ||
    Array.isArray(candidate)
  ) {
    return response("invalid", { reason: "manifest-schema-invalid" });
  }
  const raw = candidate as Record<string, unknown>;
  if (
    typeof raw.schemaVersion === "number" &&
    raw.schemaVersion !== ROUTING_MANIFEST_SCHEMA
  ) {
    return response("unsupported", {
      observedSchema: raw.schemaVersion,
      reason: "schema-unsupported",
    });
  }
  const parsed = manifestSchema.safeParse(candidate);
  if (!parsed.success) {
    return response("invalid", { reason: "manifest-schema-invalid" });
  }
  const manifest: Manifest = parsed.data;
  if (manifest.projectId !== sha256(root)) {
    return response("mismatch", {
      projectId: manifest.projectId,
      generation: manifest.generation,
      reason: "project-mismatch",
    });
  }
  if (!hasCompleteBindings(manifest)) {
    return response("invalid", {
      projectId: manifest.projectId,
      generation: manifest.generation,
      reason: "bindings-invalid",
    });
  }
  const { generation, ...generationContent } = manifest;
  if (sha256(canonical(generationContent)) !== generation) {
    return response("invalid", { reason: "generation-invalid" });
  }

  try {
    const configBytes = await readProjectFile(
      root,
      manifest.configuration.path,
    );
    if (!configBytes) {
      return response("stale", {
        projectId: manifest.projectId,
        generation,
        reason: "configuration-missing",
      });
    }
    let currentConfig: Record<string, unknown> | null = null;
    try {
      currentConfig = normalizedRoutingConfig(
        // Same parser schema as ConfigService.loadConfig. js-yaml 5.5.0 parses
        // YAML 1.2 core scalars under the default schema (for example unquoted
        // `0123` becomes 123), so JSON_SCHEMA would read a truthful candidate
        // as stale.
        yaml.load(configBytes.toString("utf8")),
      );
    } catch {
      // Treat unreadable project configuration as a non-ready candidate.
    }
    if (!currentConfig) {
      return response("stale", {
        projectId: manifest.projectId,
        generation,
        reason: "configuration-invalid",
      });
    }
    if (
      sha256(canonical(manifest.inputs.effectiveConfig)) !==
      manifest.configuration.sha256
    ) {
      return response("invalid", {
        projectId: manifest.projectId,
        generation,
        reason: "configuration-digest-invalid",
      });
    }
    if (sha256(canonical(currentConfig)) !== manifest.configuration.sha256) {
      return response("stale", {
        projectId: manifest.projectId,
        generation,
        reason: "configuration-changed",
      });
    }
    if (
      Array.isArray(currentConfig.agents) &&
      currentConfig.agents.length > 0 &&
      canonical(currentConfig.agents) !== canonical(manifest.targetAgents)
    ) {
      return response("invalid", {
        projectId: manifest.projectId,
        generation,
        reason: "bindings-invalid",
      });
    }
    for (const file of manifest.bodies) {
      const bytes = await readProjectFile(root, file.path);
      if (!bytes || sha256(bytes) !== file.sha256) {
        return response("stale", {
          projectId: manifest.projectId,
          generation,
          reason: bytes ? "body-changed" : "body-missing",
        });
      }
    }
    for (const file of manifest.indices) {
      const bytes = await readProjectFile(root, file.path);
      if (!bytes || sha256(bytes) !== file.sha256) {
        return response("stale", {
          projectId: manifest.projectId,
          generation,
          reason: bytes ? "index-changed" : "index-missing",
        });
      }
    }
    const finalManifestBytes = await readProjectFile(root, MANIFEST_PATH);
    if (!finalManifestBytes || !finalManifestBytes.equals(manifestBytes)) {
      return response("stale", {
        projectId: manifest.projectId,
        generation,
        reason: "generation-changed",
      });
    }
    if (await installInProgress(root)) {
      return response("stale", {
        projectId: manifest.projectId,
        generation,
        reason: "install-in-progress",
      });
    }
    // A cooperating install can start and finish entirely between the checks
    // above without replacing this candidate. Its durable epoch counter still
    // moves, so a changed value invalidates everything read in between.
    const finalEpochBytes = await readProjectFile(root, INSTALL_EPOCH_PATH);
    const epochAfter = finalEpochBytes
      ? parseInstallEpoch(finalEpochBytes)
      : null;
    if (finalEpochBytes && epochAfter === null) {
      return response("invalid", {
        projectId: manifest.projectId,
        generation,
        reason: "install-epoch-invalid",
      });
    }
    if (epochAfter !== epochBefore) {
      return response("stale", {
        projectId: manifest.projectId,
        generation,
        reason: "install-epoch-changed",
      });
    }
  } catch {
    return response("invalid", {
      projectId: manifest.projectId,
      generation,
      reason: "manifest-path-invalid",
    });
  }
  return response("valid", { projectId: manifest.projectId, generation });
}
