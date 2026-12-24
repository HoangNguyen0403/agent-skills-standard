import { createHash } from "node:crypto";
import { decisionInputSchema, type DecisionInput } from "./decision-contract";
import { SKILL_DIR_CANDIDATES } from "../config";

/**
 * Structural identity of this MCP server's own tool calls, shared by session
 * discovery (binding) and aggregation (skill-load accounting).
 *
 * OMP records a call to this server as a `write` whose `path` argument is
 * `xd://mcp__agent_skills_standard_<tool>`. Aggregation records only the matched
 * tool name; the validated payload of `record_decision` is the sole argument-body
 * exception. Other argument bodies remain private.
 */
export const SERVER_TOOL_DEVICE_PREFIX = "xd://mcp__agent_skills_standard_";

/** Tools of this server that load skills, workflows or guides into a session. */
export const SKILL_LOAD_TOOLS: readonly string[] = [
  "load_skills_for_files",
  "load_skills_for_keywords",
  "get_skill",
  "get_category_guide",
  "get_workflow",
];

/** Server tools that are finalization or housekeeping and never count as work. */
export const SERVER_HOUSEKEEPING_TOOLS: readonly string[] = [
  "prepare_retrospective",
  "prepare_retrospective_index",
  "get_retrospective_status",
  "get_session_cost",
  "audit_session_compliance",
];

const SAFE_TOOL_NAME = /^[a-zA-Z0-9_-]+$/;

/**
 * Name prefix OMP uses when an `eval` cell or `bash` command calls one of this
 * server's tools: `mcp__agent_skills_standard_<tool>`.
 */
export const SERVER_TOOL_MCP_PREFIX = "mcp__agent_skills_standard_";

/** Dotted form OMP uses for the same tools inside an `eval` status event. */
export const SERVER_TOOL_DOTTED_PREFIX = "agent_skills_standard.";

/**
 * Tool name from a structurally recorded embedded call (`eval` status event or
 * `bash` tool command), or `null` for unrelated operations and malformed names.
 */
export function extractEmbeddedServerToolName(op: unknown): string | null {
  if (typeof op !== "string") return null;
  const prefix = op.startsWith(SERVER_TOOL_MCP_PREFIX)
    ? SERVER_TOOL_MCP_PREFIX
    : op.startsWith(SERVER_TOOL_DOTTED_PREFIX)
      ? SERVER_TOOL_DOTTED_PREFIX
      : null;
  if (prefix === null) return null;
  const tool = op.slice(prefix.length);
  return tool.length > 0 && SAFE_TOOL_NAME.test(tool) ? tool : null;
}

/** URI prefix of the host's own skill-loading reads (`read skill://<name>`). */
export const HOST_SKILL_URI_PREFIX = "skill://";

/** Editor install roots (without the trailing `/skills`) that a direct read may name. */
const EDITOR_SKILL_ROOTS: Record<string, true> = Object.fromEntries(
  SKILL_DIR_CANDIDATES.filter((dir) => dir !== "skills").map((dir) => [
    dir.slice(0, -"/skills".length),
    true,
  ]),
);

const SKILL_ID_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const MAX_HOST_SKILL_ID_LENGTH = 96;
// Skill package layout directories: a second segment naming one of these is a
// file location inside the skill, not part of the skill id.
const SKILL_PACKAGE_DIRECTORIES: Record<string, true> = {
  references: true,
  scripts: true,
  assets: true,
  templates: true,
  examples: true,
  evals: true,
  docs: true,
};

function isSkillNameSegment(segment: string): boolean {
  return (
    !segment.endsWith(".md") && SKILL_PACKAGE_DIRECTORIES[segment] !== true
  );
}

/**
 * Skill id from an OMP `read skill://...` call, or `null`.
 *
 * Only `read` calls qualify; the id is the first path segment, plus the second
 * segment when it looks like a skill name (matches the segment pattern, does
 * not end in `.md`, and is not a package directory such as `references`). Each
 * segment must match the segment pattern; anything else yields `null`. Query
 * strings and fragments are cut before parsing. The id is path-derived: it is
 * NOT validated against the registry.
 */
export function extractHostSkillId(
  name: unknown,
  args: unknown,
): string | null {
  if (name !== "read") return null;
  if (typeof args !== "object" || args === null) return null;
  if (!("path" in args) || typeof args.path !== "string") return null;
  const targetPath = args.path;

  if (targetPath.startsWith(HOST_SKILL_URI_PREFIX)) {
    const remainder = targetPath.slice(HOST_SKILL_URI_PREFIX.length);
    const cutIndex = remainder.search(/[?#]/);
    const rest = cutIndex >= 0 ? remainder.slice(0, cutIndex) : remainder;

    const segments = rest.split("/");
    // A trailing slash names the same package; every other empty segment is invalid.
    if (segments[segments.length - 1] === "") segments.pop();
    if (segments.length === 0) return null;
    for (const segment of segments) {
      if (!SKILL_ID_SEGMENT.test(segment)) return null;
    }

    const firstSegment = segments[0];
    const skillId =
      segments.length >= 2 && isSkillNameSegment(segments[1])
        ? `${firstSegment}/${segments[1]}`
        : firstSegment;
    if (skillId.length > MAX_HOST_SKILL_ID_LENGTH) return null;
    return skillId;
  }

  // Direct reads of installed SKILL.md files (e.g. .agents/skills/<cat>/<skill>/SKILL.md
  // or .claude/skills/<skill>/SKILL.md).
  const cutIndex = targetPath.search(/[?#]/);
  const cleanPath = (cutIndex >= 0 ? targetPath.slice(0, cutIndex) : targetPath)
    .replace(/\\/g, "/")
    // A read selector (`:1-20`, `:raw`, `:raw:2-4`) slices the file; it is not
    // part of the last path segment.
    .replace(/(SKILL\.md):[0-9A-Za-z_:,+-]{1,64}$/, "$1");
  const parts = cleanPath.split("/");
  if (parts[parts.length - 1] !== "SKILL.md") return null;
  const skillsIdx = parts.lastIndexOf("skills");
  if (skillsIdx < 0) return null;
  const isRegistryRoot = skillsIdx === 0;
  const isEditorRoot =
    skillsIdx > 0 && EDITOR_SKILL_ROOTS[parts[skillsIdx - 1]] === true;
  if (!isRegistryRoot && !isEditorRoot) return null;
  const rel = parts.slice(skillsIdx + 1, parts.length - 1);
  if (rel.length < 1 || rel.length > 2) return null;
  for (const segment of rel) {
    if (!SKILL_ID_SEGMENT.test(segment) || !isSkillNameSegment(segment)) {
      return null;
    }
  }
  const skillId = rel.join("/");
  if (skillId.length > MAX_HOST_SKILL_ID_LENGTH) return null;
  // The direct-file path names a private install location, so only the same
  // stable hash the ledger uses for unsafe ids is kept; no path fragment is
  // stored. A `skill://` read of the same skill folds onto this entry there.
  const hash = createHash("sha256").update(skillId, "utf8").digest("hex");
  return `skill-${hash.slice(0, 8)}`;
}

/**
 * Returns the tool name a recorded tool call addressed, or `null` when the call
 * carries no usable name. A `write` to this server's device path yields the
 * server tool name; any other `write` yields `null`; every other tool yields its
 * own recorded name.
 */
export function extractServerToolName(
  name: unknown,
  args: unknown,
): string | null {
  if (typeof name !== "string") return null;
  if (name === "write" && typeof args === "object" && args !== null) {
    if ("path" in args && typeof args.path === "string") {
      const targetPath = args.path;
      if (targetPath.startsWith(SERVER_TOOL_DEVICE_PREFIX)) {
        const toolSuffix = targetPath.slice(SERVER_TOOL_DEVICE_PREFIX.length);
        if (toolSuffix.length > 0 && SAFE_TOOL_NAME.test(toolSuffix)) {
          return toolSuffix;
        }
      }
    }
    return null;
  }
  if (name !== "write") return name;
  return null;
}

/** Extracts only the bounded decision payload from this server's own tool. */
export function extractDecisionArgs(
  name: unknown,
  args: unknown,
): DecisionInput | null {
  let raw: unknown;
  if (name === "record_decision") {
    if (typeof args === "string") {
      if (args.length > 4096) return null;
      try {
        raw = JSON.parse(args);
      } catch {
        return null;
      }
    } else {
      raw = args;
    }
  } else if (
    name === "write" &&
    typeof args === "object" &&
    args !== null &&
    "path" in args &&
    args.path === `${SERVER_TOOL_DEVICE_PREFIX}record_decision` &&
    "content" in args &&
    typeof args.content === "string" &&
    args.content.length <= 4096
  ) {
    try {
      raw = JSON.parse(args.content);
    } catch {
      return null;
    }
  } else {
    return null;
  }
  const parsed = decisionInputSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
