import { createHash } from "node:crypto";
import * as yaml from "js-yaml";
import { z } from "zod";
import {
  type NativeDirectory,
  type NativeIngressApi,
  type NativeIngressLoadResult,
} from "../retrospective/native-ingress";
import { readNativeChildFile } from "./NativeFileRead";

/**
 * Host-native context reuse. `native` makes the lookup tools return a pointer
 * instead of a body when the host already holds a byte-identical copy as a
 * native skill; every uncertain condition keeps the full body.
 */
export type ContextReuseMode = "off" | "native";

/**
 * Hosts that own skill reuse. Exact, case-sensitive `clientInfo.name` values:
 * a lookalike name must not downgrade delivery to a pointer.
 */
export const NATIVE_REUSE_CLIENTS = ["claude-code"] as const;

/** `.skillsrc` is tiny; a larger file is treated as unconfigured. */
const MAX_CONFIG_BYTES = 64 * 1024;
/**
 * A mirror larger than this never earns a pointer. Serving the full body is
 * the safe outcome, and the cap keeps one lookup's read work bounded.
 */
const MAX_MIRROR_BYTES = 1024 * 1024;

const MIRROR_NAMESPACE = ".claude";
const MIRROR_SKILLS_DIRECTORY = "skills";
const MIRROR_BODY_NAME = "SKILL.md";
const SAFE_COMPONENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const ContextReuseConfigSchema = z.object({
  mcp: z
    .object({
      context_reuse: z.enum(["off", "native"]).optional(),
    })
    .optional(),
});

export interface ContextReuseEvidence {
  readonly mode: ContextReuseMode;
  /**
   * `category/id` → SHA-256 hex of the verified mirror bytes. Empty unless
   * `mode` is `native`.
   */
  readonly mirrors: ReadonlyMap<string, string>;
}

/**
 * Parse `mcp.context_reuse` from `.skillsrc`. Anything other than the exact
 * literal `native` — including malformed YAML, unknown literals and unrelated
 * shapes — reads as `off`.
 */
export function parseContextReuseSetting(
  source: string | null,
): ContextReuseMode {
  if (source === null) return "off";
  let raw: unknown;
  try {
    raw = yaml.load(source);
  } catch {
    return "off";
  }
  const parsed = ContextReuseConfigSchema.safeParse(raw);
  if (!parsed.success) return "off";
  return parsed.data.mcp?.context_reuse === "native" ? "native" : "off";
}

export function isNativeReuseClient(name: string | null | undefined): boolean {
  if (typeof name !== "string") return false;
  return (NATIVE_REUSE_CLIENTS as readonly string[]).includes(name);
}

/** Flat native skill name written by the CLI mirror: `<category>-<id>`. */
export function nativeSkillName(category: string, id: string): string {
  return `${category}-${id}`;
}

async function readContextReuseMode(
  api: NativeIngressApi,
  root: NativeDirectory,
): Promise<ContextReuseMode> {
  for (const name of [".skillsrc", ".skillsrc.yaml"]) {
    const config = await readNativeChildFile(api, root, name, MAX_CONFIG_BYTES);
    // Only a confirmed absence continues the `.skillsrc` → `.skillsrc.yaml`
    // walk; every other outcome is uncertainty, which means `off`.
    if (config.state === "missing") continue;
    return config.state === "read"
      ? parseContextReuseSetting(config.bytes.toString("utf8"))
      : "off";
  }
  return parseContextReuseSetting(null);
}

async function openChildDirectory(
  api: NativeIngressApi,
  parent: NativeDirectory,
  component: string,
): Promise<NativeDirectory | null> {
  try {
    return await api.openChildDirectory(parent, component);
  } catch {
    return null;
  }
}

async function closeDirectories(
  api: NativeIngressApi,
  directories: NativeDirectory[],
): Promise<void> {
  for (const directory of [...directories].reverse()) {
    await api.closeDirectory(directory).catch(() => undefined);
  }
}

/**
 * SHA-256 of one mirror body read through the no-follow capability. A symlink,
 * a missing file, an oversized file or any read failure returns null, so the
 * caller keeps the full body.
 */
async function readMirrorDigest(
  api: NativeIngressApi,
  skillsDirectory: NativeDirectory,
  flatName: string,
): Promise<string | null> {
  const directory = await openChildDirectory(api, skillsDirectory, flatName);
  if (directory === null) return null;
  try {
    const body = await readNativeChildFile(
      api,
      directory,
      MIRROR_BODY_NAME,
      MAX_MIRROR_BYTES,
    );
    if (body.state !== "read") return null;
    return createHash("sha256").update(body.bytes).digest("hex");
  } finally {
    await api.closeDirectory(directory).catch(() => undefined);
  }
}

/**
 * Read `mcp.context_reuse` and, when it is `native`, the digest of each flat
 * mirror body `<projectRoot>/.claude/skills/<category>-<id>/SKILL.md`.
 *
 * Configuration is re-read on every call so an edit takes effect on the next
 * lookup. The mirror is read only through the root-confined native ingress:
 * no pathname fallback and no symlinks. An unavailable ingress or any unsafe
 * condition yields `off`/no mirrors, which keeps full delivery.
 */
export async function readNativeContextReuse(
  loadIngress: () => Promise<NativeIngressLoadResult>,
  projectRoot: string,
  skills: ReadonlyArray<{ category: string; id: string }>,
): Promise<ContextReuseEvidence> {
  const off: ContextReuseEvidence = { mode: "off", mirrors: new Map() };
  if (skills.length === 0) return off;

  let ingress: NativeIngressLoadResult;
  try {
    ingress = await loadIngress();
  } catch {
    return off;
  }
  if (ingress.state !== "available") return off;
  const api = ingress.api;

  let root: NativeDirectory;
  try {
    root = await api.openRoot(projectRoot);
  } catch {
    return off;
  }

  const opened: NativeDirectory[] = [root];
  try {
    const mode = await readContextReuseMode(api, root);
    if (mode !== "native") return { mode, mirrors: new Map() };

    const mirrors = new Map<string, string>();
    const namespace = await openChildDirectory(api, root, MIRROR_NAMESPACE);
    if (namespace === null) return { mode, mirrors };
    opened.push(namespace);
    const skillsDirectory = await openChildDirectory(
      api,
      namespace,
      MIRROR_SKILLS_DIRECTORY,
    );
    if (skillsDirectory === null) return { mode, mirrors };
    opened.push(skillsDirectory);

    for (const skill of skills) {
      const flatName = nativeSkillName(skill.category, skill.id);
      if (
        !SAFE_COMPONENT.test(skill.category) ||
        !SAFE_COMPONENT.test(skill.id) ||
        !SAFE_COMPONENT.test(flatName)
      ) {
        continue;
      }
      const digest = await readMirrorDigest(api, skillsDirectory, flatName);
      if (digest !== null) {
        mirrors.set(`${skill.category}/${skill.id}`, digest);
      }
    }
    return { mode, mirrors };
  } finally {
    await closeDirectories(api, opened);
  }
}
