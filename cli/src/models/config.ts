import { Agent } from '../constants';

/**
 * Represents a single skill entry in the configuration.
 */
export interface SkillEntry {
  /** Optional reference (branch/tag/sha) for this skill/category */
  ref?: string;
  /** List of sub-skill IDs to exclude during sync */
  exclude?: string[];
  /** List of sub-skill IDs to explicitly include (overrides detection) */
  include?: string[];
}

/**
 * Alias for SkillEntry used within the ConfigService for consistency.
 */
export type CategoryConfig = SkillEntry;

/**
 * Where the MCP integration is allowed to write configuration:
 *   - `project`        — only files inside this project (e.g. ./.mcp.json) (recommended)
 *   - `user`           — also user-home files (e.g. ~/.cursor/mcp.json) — sync prompts each write
 *   - `snippets-only`  — never edits any runtime config; just generates ./mcp-config-snippets/*.json
 *   - `disabled`       — no MCP-related changes at all
 */
export type McpScope = 'project' | 'user' | 'snippets-only' | 'disabled';

/**
 * How runtimes should launch the `agent-skills-standard-mcp` server:
 *   - `auto`   — default. Use a globally installed `ags-mcp` only when its
 *                version matches the CLI pin; otherwise fall back to npx
 *                (on win32, always npx — Node clients cannot spawn .cmd
 *                without a shell).
 *   - `global` — always launch the globally installed `ags-mcp` binary.
 *   - `npx`    — always launch via `npx -y --prefer-offline <pkg>@<pin>`;
 *                works without a global install.
 */
export type McpVia = 'auto' | 'npx' | 'global';

/**
 * How skill bodies reach the agent on hosts with native skill loading:
 *   - `off`    — default. MCP tools always return the full skill body.
 *   - `native` — Claude Code only. MCP `load_skills_for_files` /
 *                `load_skills_for_keywords` return a short pointer instead of
 *                the body, and `ags sync` also installs a flat native copy at
 *                `.claude/skills/<category>-<skill>/` so the host can load the
 *                same bytes as a host-managed skill and decide when to resend
 *                them. Any other value is treated as `off`.
 */
export type ContextReuse = 'off' | 'native';

/**
 * Optional MCP integration block for `.skillsrc`. The CLI never edits runtime
 * configs without explicit user consent recorded here.
 */
export interface McpConfig {
  /** Master toggle. `false` is equivalent to `scope: 'disabled'`. Default: false until user opts in. */
  enabled: boolean;
  /** Scope of writes allowed during `sync`. Default: 'snippets-only'. Recommended: 'project'. */
  scope: McpScope;
  /** True once the user has been asked at least once — prevents re-prompting on every sync. */
  prompted: boolean;
  /** Optional: pin a specific MCP server version. Default: MCP_COMPATIBLE_VERSION (the version this CLI release was built against). */
  version?: string;
  /**
   * How runtimes launch the MCP server. Default: `auto` (version-matched
   * global `ags-mcp` when available, otherwise the npx fallback).
   */
  via?: McpVia;
  /** Whether to additionally generate snippet files during MCP install. Default: false. */
  snippets?: boolean;
  /**
   * Native context reuse. Default: `off`. `native` asks the MCP to return
   * pointers instead of bodies for Claude Code and makes `ags sync` write the
   * flat native mirror under `.claude/skills/`. Invalid or unknown values are
   * treated as `off`.
   */
  context_reuse?: ContextReuse;
}

/**
 * Explicit package routing override. `path` is project-relative; files under
 * it use the listed framework categories instead of package evidence.
 */
export interface RoutingPackageSetting {
  path: string;
  frameworks?: string[];
}

/**
 * MCP package-aware routing settings. On by default; `package_aware: false`
 * restores the legacy repository-wide route.
 */
export interface RoutingConfig {
  package_aware?: boolean;
  packages?: RoutingPackageSetting[];
}

/**
 * The main configuration structure for agent-skills-standard (usually .skillsrc).
 */
export interface SkillConfig {
  /** Registry URL to sync from */
  registry: string;
  /** List of AI agents currently managed in this project */
  agents: Agent[];
  /** Map of categories and their associated skill configurations */
  skills: {
    [key: string]: SkillEntry;
  };
  /**
   * Skill reconciliation policy for ordinary sync.
   * - omitted — detect missing categories without changing existing filters.
   * - `auto` — also re-enable excluded skills when their dependencies match.
   * - `explicit` — configured include/exclude choices are authoritative;
   *   ordinary sync must not re-add removed detected categories.
   */
  skills_mode?: 'auto' | 'explicit';
  /** Whether to sync workflows, or a specific list of workflow names */
  workflows?: boolean | string[];
  /** List of file paths to PROTECT from being overwritten by sync */
  custom_overrides?: string[];
  /** Whether to delete orphaned skill folders (true by default) */
  prune?: boolean;
  /** Pinned git ref (release tag) for workflows */
  workflows_ref?: string;
  /** Pinned git ref (release tag) for specialists */
  specialists_ref?: string;
  /** Optional: opt-in MCP server integration. See McpConfig. */
  mcp?: McpConfig;
  /** Opt-in local MCP usage log (never uploaded). See docs/FRESHNESS.md "Usage telemetry". */
  telemetry?: boolean;
  /** MCP package-aware routing settings; MCP-only, no effect on installs. */
  routing?: RoutingConfig;
}
