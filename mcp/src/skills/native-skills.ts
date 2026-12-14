import type { Resource } from "@modelcontextprotocol/server";
import {
  SkillsExtension,
  skillEntry,
  type Skill,
  type SkillReadResult,
  type SkillSource,
  type SkillWarning,
} from "@modelcontextprotocol/server/ext/skills";
import { lookupWorkflow } from "../services/WorkflowIndex";

/**
 * Workflows served through the MCP Skills extension (SEP-2640). The list is
 * fixed: discovery must not widen the served surface to every local workflow
 * file, and each name corresponds to a canonical `.agents/workflows/<name>.md`.
 */
export const NATIVE_SKILL_NAMES = ["brainstorm", "code-review"] as const;

export type NativeSkillName = (typeof NATIVE_SKILL_NAMES)[number];

const BASE_URI = "skill://";

/**
 * Process-wide deduplication: the HTTP entry builds a fresh server per request,
 * so a per-source set would repeat the same warning on every request.
 */
const warnedDrops = new Set<string>();

function warnDroppedSkill(
  projectRoot: string,
  name: NativeSkillName,
  detail: string,
  onWarning?: (warning: SkillWarning) => void,
): void {
  const cleanDetail = detail.replace(/\s+/g, " ").trim();
  const key = `${projectRoot}\u0000${name}\u0000${cleanDetail}`;
  if (warnedDrops.has(key)) return;
  warnedDrops.add(key);
  const warning = {
    path: `skill://${name}/SKILL.md`,
    message: `native workflow "${name}" is not served as a skill: ${cleanDetail}`,
  };
  if (onWarning) {
    onWarning(warning);
    return;
  }
  process.stderr.write(`[ags-mcp] ${warning.message}\n`);
}

interface ResolvedNativeSkill {
  entry: Skill;
  markdown: string;
}

/**
 * The served `SKILL.md` is derived from the same `lookupWorkflow` resolution
 * behind `get_workflow`: its body is the canonical workflow body, and its
 * digest therefore changes whenever that source changes.
 */
function toSkillMarkdown(
  name: NativeSkillName,
  description: string,
  body: string,
): string {
  return `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n${body}\n`;
}

async function resolveNativeSkill(
  projectRoot: string,
  name: NativeSkillName,
  onWarning?: (warning: SkillWarning) => void,
): Promise<ResolvedNativeSkill | null> {
  const result = await lookupWorkflow(projectRoot, name);
  if (result.status !== "managed" && result.status !== "local_source") {
    return null;
  }
  if (result.body === undefined) {
    warnDroppedSkill(
      projectRoot,
      name,
      "workflow resolution returned no body",
      onWarning,
    );
    return null;
  }
  if (result.name !== name) {
    warnDroppedSkill(
      projectRoot,
      name,
      `workflow catalog name "${result.name}" does not match "${name}"`,
      onWarning,
    );
    return null;
  }

  const description = result.description?.trim() || `Workflow: ${name}`;
  const markdown = toSkillMarkdown(name, description, result.body);
  const entry = await skillEntry(name, { "SKILL.md": markdown });
  return { entry, markdown };
}

async function resolveNativeSkills(
  projectRoot: string,
  onWarning?: (warning: SkillWarning) => void,
): Promise<ResolvedNativeSkill[]> {
  const resolved = await Promise.all(
    NATIVE_SKILL_NAMES.map(async (name) => {
      try {
        return await resolveNativeSkill(projectRoot, name, onWarning);
      } catch (error) {
        warnDroppedSkill(
          projectRoot,
          name,
          error instanceof Error ? error.message : String(error),
          onWarning,
        );
        return null;
      }
    }),
  );
  return resolved.filter(
    (skill): skill is ResolvedNativeSkill => skill !== null,
  );
}

/**
 * Only the declared `SKILL.md` of a served workflow is readable. Every other
 * path, traversal attempt or unserved workflow resolves to `undefined`, which
 * the extension turns into a resource-not-found error.
 */
function declaredSkillName(uri: string): NativeSkillName | null {
  for (const name of NATIVE_SKILL_NAMES) {
    if (uri === `${BASE_URI}${name}/SKILL.md`) return name;
  }
  return null;
}

export function createNativeSkillsSource(
  projectRoot: string,
  onWarning?: (warning: SkillWarning) => void,
): SkillSource {
  return {
    async list() {
      const skills = await resolveNativeSkills(projectRoot, onWarning);
      return { skills: skills.map((skill) => skill.entry) };
    },

    async get(uri) {
      const name = declaredSkillName(uri);
      if (!name) return undefined;
      const resolved = await resolveNativeSkill(
        projectRoot,
        name,
        onWarning,
      ).catch((error: unknown) => {
        warnDroppedSkill(
          projectRoot,
          name,
          error instanceof Error ? error.message : String(error),
          onWarning,
        );
        return null;
      });
      return resolved?.entry;
    },

    async read(uri): Promise<SkillReadResult | undefined> {
      const name = declaredSkillName(uri);
      if (!name) return undefined;
      const resolved = await resolveNativeSkill(
        projectRoot,
        name,
        onWarning,
      ).catch((error: unknown) => {
        warnDroppedSkill(
          projectRoot,
          name,
          error instanceof Error ? error.message : String(error),
          onWarning,
        );
        return null;
      });
      if (!resolved) return undefined;
      return { text: resolved.markdown, mimeType: "text/markdown" };
    },

    async listResources(): Promise<Resource[]> {
      const skills = await resolveNativeSkills(projectRoot, onWarning);
      return skills.map(({ entry }) => {
        const manifest = Array.isArray(entry.resources) ? entry.resources : [];
        const skillMd = manifest.find((resource) => resource.uri === entry.uri);
        return {
          uri: entry.uri,
          name: entry.frontmatter.name,
          description: entry.frontmatter.description,
          mimeType: "text/markdown",
          ...(skillMd ? { size: skillMd.size } : {}),
        };
      });
    },
  };
}

export function createNativeSkillsExtension(
  projectRoot: string,
  onWarning?: (warning: SkillWarning) => void,
): SkillsExtension {
  return new SkillsExtension({
    source: createNativeSkillsSource(projectRoot, onWarning),
    cacheHint: { ttlMs: 0, cacheScope: "private" },
    ...(onWarning ? { onWarning } : {}),
  });
}
