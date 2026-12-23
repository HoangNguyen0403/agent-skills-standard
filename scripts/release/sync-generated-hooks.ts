import fs from "node:fs";
import path from "node:path";

/**
 * Tracked repository copies of the canonical PreToolUse hook script.
 * HookService owns the script body; this module only keeps the copies in
 * lockstep with it so the release version marker cannot drift.
 */
export const GENERATED_HOOK_PATHS = [
  ".claude/hooks/preedit-skill-loader.js",
  ".github/hooks/preedit-skill-loader.js",
  ".codex/hooks/preedit-skill-loader.js",
] as const;
export const GENERATED_OMP_HOOK_PATH = ".omp/hooks/pre/ags.js";

export interface HookSyncResult {
  written: string[];
  unchanged: string[];
}

/** Canonical template plus the revision that must survive a version bump. */
export interface CanonicalHookTemplate {
  template: string;
  revision: string;
}

const HOOK_VERSION_MARKER_RE = /^\/\/ ags-hook-version: \S+$/m;

/**
 * Loads the embedded hook template and its template revision from the CLI
 * source.
 *
 * Imported lazily because the template's version marker is bound to
 * cli/package.json at module load, and release preparation bumps that file
 * first. The revision is static, so it survives module caching when the
 * version does not.
 */
export async function loadCanonicalHookTemplate(): Promise<CanonicalHookTemplate> {
  const mod = await import("../../cli/src/services/HookService");
  return {
    template: mod.UNIVERSAL_SKILL_LOADER_JS,
    revision: mod.HOOK_TEMPLATE_REVISION,
  };
}
export async function loadCanonicalOmpHookTemplate(): Promise<CanonicalHookTemplate> {
  const mod = await import("../../cli/src/services/HookService");
  return {
    template: mod.OMP_HOOK_JS,
    revision: mod.OMP_HOOK_TEMPLATE_REVISION,
  };
}

/**
 * Renders the canonical template for the version being prepared.
 *
 * The script body is taken verbatim from the single embedded template; only
 * the declared version marker is release input. The marker is
 * `<version>+<revision>` exactly as HookService renders it, because installed
 * scripts are refreshed only on an exact marker mismatch — dropping the
 * revision would make the next `ags sync` see the shipped hook as newer than
 * the template and never refresh it. A template without that marker, or a
 * missing revision, is rejected rather than written.
 */
export function renderHookTemplate(
  template: string,
  version: string,
  revision: string,
): string {
  if (!HOOK_VERSION_MARKER_RE.test(template)) {
    throw new Error(
      "Canonical hook template is missing its ags-hook-version marker; refusing to write a versionless hook.",
    );
  }
  if (typeof revision !== "string" || revision.length === 0) {
    throw new Error(
      "Canonical hook template revision is missing; refusing to write a hook whose marker cannot refresh existing installs.",
    );
  }
  return template.replace(
    HOOK_VERSION_MARKER_RE,
    `// ags-hook-version: ${version}+${revision}`,
  );
}

/**
 * Writes every tracked generated hook copy from the canonical template.
 * Byte-compares first so repeated preparation of the same version leaves
 * files untouched.
 */
export async function syncGeneratedHooks(opts: {
  rootDir: string;
  version: string;
  template?: string;
  revision?: string;
}): Promise<HookSyncResult> {
  let template = opts.template;
  let revision = opts.revision;
  if (template === undefined || revision === undefined) {
    // Importing HookService loads cli/package.json, so only do it when the
    // caller did not inject the rendered inputs.
    const canonical = await loadCanonicalHookTemplate();
    template ??= canonical.template;
    revision ??= canonical.revision;
  }
  const rendered = renderHookTemplate(template, opts.version, revision);
  const result: HookSyncResult = { written: [], unchanged: [] };

  for (const relPath of GENERATED_HOOK_PATHS) {
    const absPath = path.join(opts.rootDir, relPath);
    let current: string | undefined;
    try {
      current = fs.readFileSync(absPath, "utf8");
    } catch {
      current = undefined;
    }

    if (current === rendered) {
      result.unchanged.push(relPath);
      continue;
    }

    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, rendered, "utf8");
    result.written.push(relPath);
  }

  const omp = await loadCanonicalOmpHookTemplate();
  const ompRendered = renderHookTemplate(
    omp.template,
    opts.version,
    omp.revision,
  );
  const ompPath = path.join(opts.rootDir, GENERATED_OMP_HOOK_PATH);
  let currentOmp: string | undefined;
  try {
    currentOmp = fs.readFileSync(ompPath, "utf8");
  } catch {
    currentOmp = undefined;
  }
  if (currentOmp === ompRendered)
    result.unchanged.push(GENERATED_OMP_HOOK_PATH);
  else {
    fs.mkdirSync(path.dirname(ompPath), { recursive: true });
    fs.writeFileSync(ompPath, ompRendered, "utf8");
    result.written.push(GENERATED_OMP_HOOK_PATH);
  }

  return result;
}
