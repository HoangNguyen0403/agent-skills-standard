import os from "os";
import path from "path";
import fs from "fs-extra";
import * as yaml from "js-yaml";

/** Reason a project state may be incomplete — surfaced to the LLM via tool responses. */
export type SetupHint =
  | { kind: "ready" }
  | { kind: "no-agents-md"; searchedFrom: string }
  | { kind: "no-skills-dir"; projectRoot: string; candidates: string[] }
  | { kind: "invalid-root"; requested: string; reason: string };

/**
 * Roots broad enough that treating every SKILL.md found anywhere beneath
 * them as authoritative instructions would mean the entire filesystem (or
 * entire home directory) effectively becomes trusted input. An operator
 * pointing SKILLS_PROJECT_ROOT at one of these is almost certainly a
 * misconfiguration, not an intentional narrow project root.
 */
function isDangerouslyBroadRoot(resolved: string): boolean {
  if (path.dirname(resolved) === resolved) {
    return true; // filesystem root, e.g. "/" or "C:\" — dirname of root is itself
  }
  const home = os.homedir();
  const stripTrailingSlash = (p: string) => p.replace(/[/\\]+$/, "");
  if (home && stripTrailingSlash(resolved) === stripTrailingSlash(home)) {
    return true; // bare home directory
  }
  return false;
}

export interface ResolvedConfig {
  /** Absolute path to the project root. May be cwd if AGENTS.md was not found. */
  projectRoot: string;
  /** Absolute path to the skills directory, or `null` if no skills installed yet. */
  skillsDir: string | null;
  /** Optional: absolute path to a metadata.json. */
  metadataPath?: string;
  /**
   * Category names declared in the project `.skillsrc`. Used to split Kiro's
   * flattened `<category>-<skill>/` packages without guessing at hyphens.
   */
  categories?: string[];
  /** Setup state. `kind: 'ready'` means everything resolved. Otherwise the LLM gets a guided hint. */
  setup: SetupHint;
}

/**
 * Resolves the project the MCP server should serve skills from.
 *
 * Resolution order:
 * 1. SKILLS_PROJECT_ROOT env var
 * 2. Walk up from process.cwd() looking for AGENTS.md
 * 3. Fall back to process.cwd() with a setup hint
 *
 * The skills directory is detected by checking, in order:
 *   <root>/skills              (registry layout)
 *   <root>/.claude/skills
 *   <root>/.cursor/skills
 *   <root>/.gemini/skills
 *   <root>/.kiro/skills
 *   <root>/.windsurf/skills
 *   <root>/.continue/skills
 *   <root>/.antigravity/skills
 *   <root>/.trae/skills
 *   <root>/.roo/skills
 *   <root>/.github/skills
 *   <root>/.opencode/skills
 *
 * Never throws — returns a config with `setup.kind !== 'ready'` if anything is missing,
 * so tools can deliver helpful guidance instead of the server crashing on first run.
 */
export async function resolveConfig(): Promise<ResolvedConfig> {
  const explicit = process.env.SKILLS_PROJECT_ROOT;
  const startDir = process.cwd();

  let projectRoot: string;
  let setup: SetupHint = { kind: "ready" };

  if (explicit) {
    const resolved = path.resolve(explicit);

    if (isDangerouslyBroadRoot(resolved)) {
      return {
        projectRoot: resolved,
        skillsDir: null,
        setup: {
          kind: "invalid-root",
          requested: resolved,
          reason:
            "SKILLS_PROJECT_ROOT resolves to the filesystem root or the home directory — refusing to treat every file beneath it as a potential skill source. Point it at a specific project directory instead.",
        },
      };
    }

    let stat;
    try {
      stat = await fs.stat(resolved);
    } catch {
      stat = null;
    }
    if (!stat?.isDirectory()) {
      return {
        projectRoot: resolved,
        skillsDir: null,
        setup: {
          kind: "invalid-root",
          requested: resolved,
          reason: `SKILLS_PROJECT_ROOT ("${resolved}") does not exist or is not a directory.`,
        },
      };
    }

    projectRoot = resolved;
  } else {
    const found = await findProjectRoot(startDir);
    if (found) {
      projectRoot = found;
    } else {
      projectRoot = path.resolve(startDir);
      setup = { kind: "no-agents-md", searchedFrom: startDir };
    }
  }

  const categories = await readConfiguredCategories(projectRoot);
  const skillsDir = await findSkillsDir(projectRoot);
  if (!skillsDir) {
    return {
      projectRoot,
      skillsDir: null,
      categories,
      setup:
        setup.kind === "ready"
          ? {
              kind: "no-skills-dir",
              projectRoot,
              candidates: SKILL_DIR_CANDIDATES,
            }
          : setup,
    };
  }

  const metadataCandidate = path.join(skillsDir, "metadata.json");
  const metadataPath = (await fs.pathExists(metadataCandidate))
    ? metadataCandidate
    : undefined;

  return { projectRoot, skillsDir, metadataPath, categories, setup };
}

/**
 * Every editor skill root the CLI can install into. Kept in sync with
 * `AGENT_CAPABILITIES` in the CLI by a cross-package test; the MCP package
 * cannot import CLI code, so the list stays literal here. Existing order is
 * preserved for compatibility, with later editor roots appended.
 */
export const SKILL_DIR_CANDIDATES = [
  "skills",
  ".agents/skills",
  ".claude/skills",
  ".cursor/skills",
  ".codex/skills",
  ".gemini/skills",
  ".kiro/skills",
  ".windsurf/skills",
  ".continue/skills",
  ".antigravity/skills",
  ".trae/skills",
  ".roo/skills",
  ".github/skills",
  ".opencode/skills",
];

async function readConfiguredCategories(
  projectRoot: string,
): Promise<string[]> {
  const configPath = path.join(projectRoot, ".skillsrc");
  if (!(await fs.pathExists(configPath))) return [];
  try {
    const parsed = yaml.load(await fs.readFile(configPath, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return [];
    }
    if (!("skills" in parsed)) return [];
    const skills = parsed.skills;
    if (!skills || typeof skills !== "object" || Array.isArray(skills)) {
      return [];
    }
    return Object.keys(skills);
  } catch {
    return [];
  }
}

async function findSkillsDir(root: string): Promise<string | null> {
  for (const candidate of SKILL_DIR_CANDIDATES) {
    const full = path.join(root, candidate);
    if (await fs.pathExists(full)) {
      return full;
    }
  }
  return null;
}

async function findProjectRoot(start: string): Promise<string | null> {
  let current = path.resolve(start);
  while (true) {
    if (await fs.pathExists(path.join(current, "AGENTS.md"))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}
