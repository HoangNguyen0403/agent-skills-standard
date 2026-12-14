import path from "path";
import * as yaml from "js-yaml";
import { z } from "zod";

export interface FrameworkDetectionEntry {
  dependencies?: string[];
}

export type FrameworkDetection = Record<string, FrameworkDetectionEntry>;

export interface RoutingPackageSetting {
  /** Project-relative directory the setting applies to. */
  path: string;
  frameworks: string[];
}

export interface RoutingSettings {
  packageAware: boolean;
  packages: RoutingPackageSetting[];
  /** Configuration entries that were ignored, surfaced in the package block. */
  warnings: string[];
}

export interface PackageEvidence {
  /** Project-relative package directory ("" is the project root). */
  relativePath: string;
  dependencies: Set<string>;
  /** False when the manifest declares no dependency sections at all. */
  hasDependencySections: boolean;
  manifestKind: "package.json" | "other" | "none";
}

export interface PackageLookup {
  evidence: PackageEvidence | null;
  /** Why no usable package evidence exists; null when evidence was found. */
  reason: string | null;
}

export interface PackageRoutingDecision {
  packagePath: string | null;
  frameworks: string[];
  excludedCategories: Set<string>;
  /** Fail-open or unification explanation, or null when evidence decided. */
  note: string | null;
  configured: boolean;
  /** True when evidence was missing or unusable, so nothing was gated. */
  uncertain: boolean;
  /** Per-skill exclusions for cases narrower than a whole category. */
  excludedSkillIds: Set<string>;
}

const RoutingConfigSchema = z.object({
  routing: z
    .object({
      package_aware: z.boolean().optional(),
      packages: z
        .array(
          z.object({
            path: z.string(),
            frameworks: z.array(z.string()).optional(),
          }),
        )
        .optional(),
    })
    .optional(),
});

export function normalizePackagePath(value: string): string | null {
  const normalized = value
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/\/+$/, "");
  if (
    normalized.startsWith("/") ||
    normalized.split("/").includes("..") ||
    /^[A-Za-z]:/.test(normalized) ||
    normalized.startsWith("//")
  ) {
    return null;
  }
  return normalized;
}

/**
 * Parse `.skillsrc` routing configuration. Missing or malformed configuration
 * falls back to package-aware defaults; invalid package entries are ignored
 * with a warning that names the entry index.
 */
export function parseRoutingSettings(source: string | null): RoutingSettings {
  let raw: unknown = null;
  if (source !== null) {
    try {
      raw = yaml.load(source);
    } catch {
      raw = null;
    }
  }
  const parsed = RoutingConfigSchema.safeParse(raw);
  const routing = parsed.success ? (parsed.data.routing ?? {}) : {};
  const warnings: string[] = [];
  const packages = (routing.packages ?? []).flatMap((pkg, index) => {
    const normalized = normalizePackagePath(pkg.path);
    if (normalized === null) {
      warnings.push(
        `routing.packages entry ${index} is not project-relative; ignored`,
      );
      return [];
    }
    return [{ path: normalized, frameworks: pkg.frameworks ?? [] }];
  });
  return {
    packageAware: routing.package_aware !== false,
    packages,
    warnings,
  };
}

/**
 * Normalize an input to a project-relative slash path. Host-absolute inputs
 * use `path.relative` against the resolved project root. Foreign-platform
 * input (a Windows drive path on POSIX) needs exactly one occurrence of the
 * project root's folder name; zero or several occurrences are outside.
 */
export function projectRelative(
  projectRoot: string,
  realRoot: string,
  file: string,
  platform: NodeJS.Platform = process.platform,
): { rel: string; outside: boolean } {
  const pathImpl = platform === "win32" ? path.win32 : path.posix;
  const isOutsideRel = (rel: string): boolean =>
    rel === ".." ||
    rel.startsWith("../") ||
    rel.startsWith("..\\") ||
    pathImpl.isAbsolute(rel);
  if (pathImpl.isAbsolute(file)) {
    const rel = pathImpl.relative(realRoot, file).replace(/\\/g, "/");
    if (!isOutsideRel(rel)) return { rel, outside: false };
    // A caller may hold the lexical root while the input uses its realpath (or
    // the reverse). Accept the lexical mapping only when it stays inside.
    const lexical = path.relative(projectRoot, file).split(path.sep).join("/");
    return lexical.length > 0 && !isOutsideRel(lexical)
      ? { rel: lexical, outside: false }
      : { rel, outside: true };
  }

  const normalized = file.replace(/\\/g, "/");
  if (!/^[A-Za-z]:\//.test(normalized)) {
    const absolute = path.resolve(projectRoot, file);
    const rel = path.relative(projectRoot, absolute).split(path.sep).join("/");
    return { rel, outside: isOutsideRel(rel) };
  }

  const rootName = pathImpl.basename(realRoot);
  const segments = normalized.slice(2).split("/").filter(Boolean);
  const matches = segments.flatMap((segment, index) =>
    segment === rootName ? [index] : [],
  );
  if (matches.length !== 1) {
    return { rel: normalized, outside: true };
  }
  const rel = segments.slice(matches[0] + 1).join("/");
  return { rel, outside: rel.length === 0 };
}

/** A gated entry needs at least one dependency; empty entries never gate. */
function isGated(gated: FrameworkDetection, category: string): boolean {
  const entry = gated[category];
  return (
    Object.hasOwn(gated, category) && (entry.dependencies?.length ?? 0) > 0
  );
}

function hasEvidence(
  detection: FrameworkDetectionEntry,
  evidence: PackageEvidence,
): boolean {
  return (detection.dependencies ?? []).some((dependency) =>
    evidence.dependencies.has(dependency),
  );
}

function matchExplicitPackage(
  file: string,
  packages: RoutingPackageSetting[],
): RoutingPackageSetting | null {
  let best: RoutingPackageSetting | null = null;
  for (const setting of packages) {
    const matches =
      setting.path === "" ||
      file === setting.path ||
      file.startsWith(`${setting.path}/`);
    if (!matches) continue;
    if (!best || setting.path.length > best.path.length) best = setting;
  }
  return best;
}

function keepAll(
  args: DecidePackageRoutingArgs,
  reason: string,
): PackageRoutingDecision {
  const packagePath = args.lookup.evidence?.relativePath ?? null;
  return {
    packagePath,
    frameworks: [],
    excludedCategories: new Set(),
    note: reason,
    configured: false,
    uncertain: true,
    excludedSkillIds: new Set(),
  };
}

export interface DecidePackageRoutingArgs {
  file: string;
  lookup: PackageLookup;
  settings: RoutingSettings;
  gated: FrameworkDetection;
  legacyCategories: string[];
  /**
   * #400 path evidence: Angular found, none found, or the path could not be
   * read safely (uncertain keeps everything).
   */
  angularPathEvidence: "angular" | "none" | "uncertain";
}

/**
 * Decide which gated categories survive for one file. `routing.packages` wins
 * over evidence; uncertain evidence keeps every legacy category; gating never
 * removes the last route. Angular evidence follows #400: any angular.json or
 * Angular dependency on the path keeps the category.
 */
export function decidePackageRouting(
  args: DecidePackageRoutingArgs,
): PackageRoutingDecision {
  const file = args.file.replace(/\\/g, "/").replace(/^\.\//, "");
  const explicit = matchExplicitPackage(file, args.settings.packages);
  if (explicit) {
    const unknown = explicit.frameworks.filter(
      (framework) => !Object.hasOwn(args.gated, framework),
    );
    const nonGated = explicit.frameworks.filter(
      (framework) =>
        Object.hasOwn(args.gated, framework) && !isGated(args.gated, framework),
    );
    if (unknown.length > 0 || nonGated.length > 0) {
      const reasons: string[] = [];
      if (unknown.length > 0) {
        reasons.push(`unknown framework(s) ${unknown.join(", ")}`);
      }
      if (nonGated.length > 0) {
        reasons.push(`not gated: ${nonGated.join(", ")}`);
      }
      return {
        packagePath: args.lookup.evidence?.relativePath ?? explicit.path,
        frameworks: explicit.frameworks,
        excludedCategories: new Set(),
        note: `routing.packages names ${reasons.join("; ")}; kept all legacy categories`,
        configured: true,
        uncertain: false,
        excludedSkillIds: new Set(),
      };
    }
    const allowed = new Set(explicit.frameworks);
    const excluded = new Set(
      args.legacyCategories.filter(
        (category) => isGated(args.gated, category) && !allowed.has(category),
      ),
    );
    if (
      args.legacyCategories.length > 0 &&
      excluded.size === args.legacyCategories.length
    ) {
      return {
        packagePath: args.lookup.evidence?.relativePath ?? explicit.path,
        frameworks: explicit.frameworks.filter((framework) =>
          isGated(args.gated, framework),
        ),
        excludedCategories: new Set(),
        note: "routing.packages would remove the last route for this file; kept all legacy categories",
        configured: true,
        uncertain: true,
        excludedSkillIds: new Set(),
      };
    }
    return {
      packagePath: args.lookup.evidence?.relativePath ?? explicit.path,
      frameworks: explicit.frameworks.filter((framework) =>
        isGated(args.gated, framework),
      ),
      excludedCategories: excluded,
      note: null,
      configured: true,
      uncertain: false,
      excludedSkillIds: new Set(),
    };
  }

  const evidence = args.lookup.evidence;
  if (!evidence) {
    return keepAll(
      args,
      `${args.lookup.reason ?? "package is undetermined"}; kept all legacy categories`,
    );
  }
  if (
    !evidence.hasDependencySections ||
    evidence.manifestKind !== "package.json"
  ) {
    return keepAll(
      args,
      "package manifest has no dependency sections or is not package.json; kept all legacy categories",
    );
  }

  const frameworks = args.legacyCategories.filter(
    (category) =>
      isGated(args.gated, category) &&
      hasEvidence(args.gated[category], evidence),
  );
  const kept = new Set(frameworks);
  const excluded = new Set(
    args.legacyCategories.filter(
      (category) => isGated(args.gated, category) && !kept.has(category),
    ),
  );

  let note: string | null = null;
  // #400 treats angular.json or an Angular dependency anywhere on the path as
  // Angular evidence, stricter and broader than the nearest-manifest check.
  if (excluded.has("angular") && args.angularPathEvidence === "angular") {
    excluded.delete("angular");
    note = "angular kept: angular workspace evidence on the path";
  }
  if (excluded.has("angular") && args.angularPathEvidence === "uncertain") {
    excluded.delete("angular");
    note = "angular kept: Angular evidence on the path is uncertain";
    return {
      packagePath: evidence.relativePath,
      frameworks,
      excludedCategories: excluded,
      note,
      configured: false,
      uncertain: true,
      excludedSkillIds: new Set(),
    };
  }

  if (
    args.legacyCategories.length > 0 &&
    excluded.size === args.legacyCategories.length
  ) {
    return {
      packagePath: evidence.relativePath,
      frameworks,
      excludedCategories: new Set(),
      note: "gating would remove the last route for this file; kept all legacy categories",
      configured: false,
      uncertain: true,
      excludedSkillIds: new Set(),
    };
  }
  return {
    packagePath: evidence.relativePath,
    frameworks,
    excludedCategories: excluded,
    note,
    configured: false,
    uncertain: false,
    excludedSkillIds: new Set(),
  };
}
