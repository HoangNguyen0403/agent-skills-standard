import fs from "fs-extra";
import { close as closeDescriptor, read as readDescriptor } from "node:fs";
import { promisify } from "node:util";
import { minimatch } from "minimatch";
import path from "path";
import {
  loadNativeIngress,
  type NativeDirectory,
  type NativeIngressApi,
  type NativeIngressLoadResult,
} from "../retrospective/native-ingress";
import { parseSkill, SkillMetadata } from "./SkillParser";

const MAX_ROUTING_FILE_BYTES = 64 * 1024;
/**
 * Total candidate files one lookup may inspect. Work stays bounded per
 * request; above this ceiling the untouched legacy result is returned.
 */
const MAX_ROUTING_TOTAL_CANDIDATE_FILES = 256;
/** Cap no-follow directory traversal so one lookup stays bounded. */
const MAX_ROUTING_COMPONENTS = 64;
const readFd = promisify(readDescriptor);
const closeFd = promisify(closeDescriptor);
const ROUTING_DEPENDENCIES = ["@angular/core", "@angular/ssr", "@nestjs/core"];
const ROUTING_DEPENDENCY_SECTIONS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
];

type PackageRoutingIdentity = "angular" | "node" | "ambiguous" | "unknown";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function packageRoutingIdentity(value: unknown): PackageRoutingIdentity {
  if (!isRecord(value)) return "unknown";

  const dependencies: Record<string, unknown>[] = [];
  for (const sectionName of ROUTING_DEPENDENCY_SECTIONS) {
    const section = value[sectionName];
    if (section === undefined) continue;
    if (!isRecord(section)) return "unknown";
    dependencies.push(section);
  }

  for (const section of dependencies) {
    for (const name of ROUTING_DEPENDENCIES) {
      const entry = section[name];
      if (entry !== undefined && typeof entry !== "string") return "unknown";
    }
  }

  const isAngular =
    dependencies.some(
      (section) => typeof section["@angular/core"] === "string",
    ) ||
    dependencies.some((section) => typeof section["@angular/ssr"] === "string");
  const isNest = dependencies.some(
    (section) => typeof section["@nestjs/core"] === "string",
  );

  if (isAngular && isNest) return "ambiguous";
  if (isAngular) return "angular";
  return "node";
}

type FileReadResult =
  | { readonly state: "read"; readonly source: string }
  | { readonly state: "missing" }
  | { readonly state: "unsafe" };

function nativeErrorCode(error: unknown): string | null {
  return isRecord(error) && typeof error.code === "string" ? error.code : null;
}

/** Relative request paths only: no absolute roots, drive letters, dot segments or NUL. */
function routeComponents(file: string): string[] | null {
  const normalized = file.replace(/\\/g, "/");
  if (normalized.length === 0 || normalized.startsWith("/")) return null;
  if (/^[A-Za-z]:/.test(normalized)) return null;
  const components = normalized.split("/");
  if (components.length === 0 || components.length > MAX_ROUTING_COMPONENTS) {
    return null;
  }
  for (const component of components) {
    if (
      component === "" ||
      component === "." ||
      component === ".." ||
      component.includes("\0")
    ) {
      return null;
    }
  }
  return components;
}

async function readAndCloseDescriptor(fd: number): Promise<string | null> {
  const buffer = Buffer.allocUnsafe(MAX_ROUTING_FILE_BYTES + 1);
  let total = 0;
  try {
    while (total < buffer.length) {
      const { bytesRead } = await readFd(
        fd,
        buffer,
        total,
        buffer.length - total,
        total,
      );
      if (bytesRead === 0) break;
      total += bytesRead;
    }
  } catch {
    return null;
  } finally {
    await closeFd(fd).catch(() => undefined);
  }
  if (total > MAX_ROUTING_FILE_BYTES) return null;
  return buffer.toString("utf8", 0, total);
}

/**
 * Open one child through the native no-follow capability and read at most the
 * routing byte cap from the regular descriptor it returns. The descriptor is
 * always closed here. Absence is distinguished from every unsafe outcome.
 */
async function readChildFile(
  api: NativeIngressApi,
  directory: NativeDirectory,
  component: string,
): Promise<FileReadResult> {
  let fd: number;
  try {
    fd = await api.openRegularFile(directory, component);
  } catch (error) {
    return nativeErrorCode(error) === "NATIVE_NOT_FOUND"
      ? { state: "missing" }
      : { state: "unsafe" };
  }
  const source = await readAndCloseDescriptor(fd);
  return source === null ? { state: "unsafe" } : { state: "read", source };
}

function directoryKey(components: string[], depth: number): string {
  return components.slice(0, depth).join("/");
}

/**
 * Merge one directory's evidence into the fold for the directories above it.
 * Any unknown or Angular evidence outranks Node-only evidence, because the
 * correction needs every manifest on the path to be Angular-free.
 */
function foldRoutingIdentity(
  ancestor: PackageRoutingIdentity | null,
  local: PackageRoutingIdentity | null,
): PackageRoutingIdentity | null {
  if (ancestor === "unknown" || local === "unknown") return "unknown";
  if (ancestor === "ambiguous" || local === "ambiguous") return "ambiguous";
  if (ancestor === "angular" || local === "angular") return "angular";
  if (ancestor === "node" || local === "node") return "node";
  return null;
}

/**
 * Combined identity for the path from the project root down to the file's
 * directory, walking the already-open directory chain from the root. A
 * directory contributes Angular evidence when it holds `angular.json` or a
 * manifest declaring Angular, and Node evidence only when its manifest parses
 * and every section is well formed. Only a confirmed NATIVE_NOT_FOUND reads
 * as absent; unreadable, oversized or unexpected reads make the path unknown
 * so legacy routing is kept.
 *
 * The per-request cache stores the fold for a directory prefix alone, so a
 * shallower entry never carries evidence from directories below it and any
 * file order yields the same result. The fold is final once it is non-node.
 */
async function resolvePathIdentity(
  api: NativeIngressApi,
  directories: NativeDirectory[],
  components: string[],
  cache: Map<string, PackageRoutingIdentity | null>,
): Promise<PackageRoutingIdentity> {
  // Fold of the routing identity from the project root down to the current
  // directory: null while every directory so far is neutral, and `node` only
  // once at least one manifest has been read.
  let identity: PackageRoutingIdentity | null = null;
  for (let depth = 0; depth < directories.length; depth++) {
    const key = directoryKey(components, depth);
    const cached = cache.get(key);
    if (cached !== undefined) {
      identity = cached;
      if (identity !== null && identity !== "node") break;
      continue;
    }

    const workspace = await readChildFile(
      api,
      directories[depth],
      "angular.json",
    );
    let local: PackageRoutingIdentity | null = null;
    if (workspace.state === "unsafe") {
      local = "unknown";
    } else if (workspace.state === "read") {
      local = "angular";
    } else {
      const manifest = await readChildFile(
        api,
        directories[depth],
        "package.json",
      );
      if (manifest.state === "unsafe") {
        local = "unknown";
      } else if (manifest.state === "read") {
        try {
          local = packageRoutingIdentity(
            JSON.parse(manifest.source) as unknown,
          );
        } catch {
          local = "unknown";
        }
      }
    }

    identity = foldRoutingIdentity(identity, local);
    cache.set(key, identity);
    if (identity !== null && identity !== "node") break;
  }

  // At least one manifest on the path is required; `node` implies one.
  return identity ?? "unknown";
}

async function readRoutingIdentity(
  api: NativeIngressApi,
  root: NativeDirectory,
  file: string,
  cache: Map<string, PackageRoutingIdentity | null>,
): Promise<PackageRoutingIdentity> {
  const components = routeComponents(file);
  if (components === null) return "unknown";
  const directoryComponents = components.slice(0, -1);
  const directories: NativeDirectory[] = [root];
  try {
    let current = root;
    for (const component of directoryComponents) {
      current = await api.openChildDirectory(current, component);
      directories.push(current);
    }
    return await resolvePathIdentity(
      api,
      directories,
      directoryComponents,
      cache,
    );
  } catch {
    return "unknown";
  } finally {
    for (let index = directories.length - 1; index >= 1; index--) {
      await api.closeDirectory(directories[index]).catch(() => undefined);
    }
  }
}

export interface RegistryMetadata {
  file_routing: Record<string, string[]>;
  broad_globs: string[];
  base_language_skills: Record<string, string>;
  /** Category names declared by the registry metadata. */
  categories: string[];
  /**
   * Map of foundational skill id → list of substring patterns. When ANY skill
   * whose id contains one of these substrings appears in a match result, the
   * foundational skill is also surfaced. Mirrors the same composite-trigger
   * semantics that `IndexGeneratorService` bakes into the static `_INDEX.md`.
   *
   * Format: { "common/best-practices": ["architecture", "api", "error-handling", ...] }
   */
  foundational_composite_rules: Record<string, string[]>;
}

export interface MatchResult {
  skill: SkillMetadata;
  /** What caused the match — useful for audit and debugging. */
  matchedBy: "file" | "keyword" | "composite" | "direct";
  /** The trigger value that matched (glob, keyword, or skill id). */
  reason: string;
  /**
   * Relevance tier used to order results — lower is more relevant.
   * 0 = narrow file glob, 1 = base-language broad glob, 2 = exact keyword,
   * 3 = partial keyword, 4 = composite (foundational, cross-cutting).
   */
  tier: number;
}

/**
 * In-memory index of all SKILL.md files under the configured skillsDir, plus
 * the registry metadata that drives the tier model. Built once at server start
 * and refreshed on demand.
 */
export function isKiroSkillsDir(skillsDir: string | null): boolean {
  return (
    skillsDir !== null && path.basename(path.dirname(skillsDir)) === ".kiro"
  );
}

export class SkillIndex {
  private skillsDir: string | null;
  private metadataPath?: string;
  private readonly routingIngressLoader: () => Promise<NativeIngressLoadResult>;
  private routingIngress: Promise<NativeIngressLoadResult> | null = null;
  private skills: SkillMetadata[] = [];
  private metadata: RegistryMetadata = {
    file_routing: {},
    broad_globs: [],
    base_language_skills: {},
    categories: [],
    foundational_composite_rules: {},
  };
  private knownCategories: string[];
  private loaded = false;

  constructor(
    skillsDir: string | null,
    metadataPath?: string,
    routingIngressLoader?: () => Promise<NativeIngressLoadResult>,
    knownCategories: readonly string[] = [],
  ) {
    this.skillsDir = skillsDir;
    this.metadataPath = metadataPath;
    this.routingIngressLoader = routingIngressLoader ?? loadNativeIngress;
    this.knownCategories = [...knownCategories];
  }

  async load(): Promise<void> {
    if (this.skillsDir === null) {
      // No skills installed yet — keep an empty but valid state.
      this.loaded = true;
      return;
    }
    this.metadata = await this.loadMetadata();
    this.knownCategories = Array.from(
      new Set([...this.knownCategories, ...this.metadata.categories]),
    );
    this.skills = await this.scanSkills(this.knownCategories);
    // When metadata.json is absent (no sync step run), derive file_routing
    // directly from the triggers.files globs already parsed from SKILL.md files.
    // This makes load_skills_for_files work out-of-the-box without requiring
    // any offline sync or metadata generation step.
    if (
      Object.keys(this.metadata.file_routing).length === 0 &&
      this.skills.length > 0
    ) {
      this.metadata = {
        ...this.metadata,
        file_routing: this.deriveFileRouting(),
      };
    }
    this.loaded = true;
  }

  /**
   * Derive a file_routing map from scanned SKILL.md triggers.files globs.
   * Used as a fallback when metadata.json is not present on disk.
   * Extracts the file extension from each glob (e.g. `**\/*.dart` → `dart`)
   * and maps it to the skill's category.
   */
  private deriveFileRouting(): Record<string, string[]> {
    const routing: Record<string, string[]> = {};
    for (const skill of this.skills) {
      for (const glob of skill.triggers.files) {
        const ext = path.extname(glob).replace(/^\./, "");
        if (!ext) continue;
        if (!routing[ext]) routing[ext] = [];
        if (!routing[ext].includes(skill.category)) {
          routing[ext].push(skill.category);
        }
      }
    }
    return routing;
  }

  /** True when no skills directory was found at startup. */
  isEmpty(): boolean {
    return this.skillsDir === null || this.skills.length === 0;
  }

  ensureLoaded(): void {
    if (!this.loaded) {
      throw new Error("SkillIndex.load() must be called before querying.");
    }
  }

  /** All categories present on disk (one subdirectory per category). */
  listCategories(): string[] {
    this.ensureLoaded();
    return Array.from(new Set(this.skills.map((s) => s.category))).sort();
  }

  /** All skills in a category. */
  listSkillsInCategory(category: string): SkillMetadata[] {
    this.ensureLoaded();
    return this.skills.filter((s) => s.category === category);
  }

  /** Direct lookup. */
  findSkill(category: string, id: string): SkillMetadata | undefined {
    this.ensureLoaded();
    const direct = this.skills.find(
      (s) => s.category === category && s.id === id,
    );
    if (direct) return direct;

    // Compatibility: allow callers to omit the category prefix in the skill id.
    // Canonical on-disk ids are often "{category}-{skill}" (e.g. "quality-engineering-playwright-cli"),
    // but some runtimes/users naturally try "playwright-cli". Prefer canonical naming while
    // making direct lookup forgiving.
    const prefixed = id.startsWith(`${category}-`) ? id : `${category}-${id}`;
    return this.skills.find(
      (s) => s.category === category && s.id === prefixed,
    );
  }

  /**
   * Apply only the confirmed Angular SSR correction when the native ingress
   * proves every manifest from the file's directory up to the project root is
   * Node-only and no `angular.json` appears on that path. Every unavailable or
   * unsafe condition returns the untouched legacy matches.
   */
  async matchFilesForProject(
    files: string[],
    projectRoot: string,
  ): Promise<MatchResult[]> {
    const matches = this.matchFiles(files);
    const angularSsr = matches.find(
      (match) =>
        match.skill.category === "angular" &&
        match.skill.id === "angular-ssr" &&
        match.matchedBy === "file",
    );
    if (!angularSsr) return matches;

    const candidateFiles = Array.from(
      new Set(
        files.filter((file) => {
          const normalized = file.replace(/\\/g, "/");
          return (
            !this.isExcluded(angularSsr.skill, normalized) &&
            angularSsr.skill.triggers.files.some((glob) =>
              minimatch(normalized, glob, { matchBase: true }),
            )
          );
        }),
      ),
    );
    if (candidateFiles.length === 0) return matches;
    if (candidateFiles.length > MAX_ROUTING_TOTAL_CANDIDATE_FILES) {
      return matches;
    }

    let ingress: NativeIngressLoadResult;
    try {
      ingress = await this.loadRoutingIngressOnce();
    } catch {
      return matches;
    }
    if (ingress.state !== "available") return matches;

    let rootDirectory: NativeDirectory;
    try {
      rootDirectory = await ingress.api.openRoot(projectRoot);
    } catch {
      return matches;
    }

    try {
      // Per-request only: files sharing a directory reuse its resolved
      // manifest identity instead of re-reading and re-parsing it.
      const packageCache = new Map<string, PackageRoutingIdentity | null>();
      for (const file of candidateFiles) {
        const identity = await readRoutingIdentity(
          ingress.api,
          rootDirectory,
          file,
          packageCache,
        );
        if (identity !== "node") return matches;
      }

      const directMatches = matches.filter(
        (match) =>
          match.matchedBy !== "composite" &&
          !(
            match.skill.category === "angular" &&
            match.skill.id === "angular-ssr"
          ),
      );
      return [...directMatches, ...this.expandComposites(directMatches)];
    } finally {
      await ingress.api.closeDirectory(rootDirectory).catch(() => undefined);
    }
  }

  private loadRoutingIngressOnce(): Promise<NativeIngressLoadResult> {
    if (this.routingIngress === null) {
      const pending = this.routingIngressLoader();
      this.routingIngress = pending;
      // A rejected load is not cached, so a later lookup can retry.
      pending.catch(() => {
        if (this.routingIngress === pending) this.routingIngress = null;
      });
      return pending;
    }
    return this.routingIngress;
  }

  /**
   * Match files against the index. Implements the tier model:
   *   - File extension routes to N candidate categories via file_routing
   *   - Within each category, only skills whose `triggers.files` glob matches
   *     the file path are returned
   *   - Skills with broad globs (e.g. `**\/*.ts`) are demoted: they match only
   *     if they are the registered `base_language_skills` for that category
   *   - `exclude` patterns in a skill suppress matches
   */
  matchFiles(files: string[]): MatchResult[] {
    this.ensureLoaded();
    const results: MatchResult[] = [];
    const seen = new Set<string>();

    for (const fileRaw of files) {
      const file = fileRaw.replace(/\\/g, "/");
      const categories = this.routeCategories(file);

      for (const category of categories) {
        const categorySkills = this.listSkillsInCategory(category);
        const baseSkillId = this.metadata.base_language_skills[category];

        for (const skill of categorySkills) {
          if (this.isExcluded(skill, file)) continue;

          for (const glob of skill.triggers.files) {
            if (!minimatch(file, glob, { matchBase: true })) continue;

            const isBroad = this.metadata.broad_globs.includes(glob);
            const isBaseLanguage = skill.id === baseSkillId;
            if (isBroad && !isBaseLanguage) continue; // demoted

            const key = `${skill.category}/${skill.id}`;
            if (seen.has(key)) break;
            seen.add(key);
            // Narrow globs are the strongest file-relevance signal; a base-language
            // skill only appears via its broad glob, so it ranks one tier lower.
            results.push({
              skill,
              matchedBy: "file",
              reason: glob,
              tier: isBroad ? 1 : 0,
            });
            break;
          }
        }
      }
    }

    const ranked = [...results].sort((a, b) => a.tier - b.tier);
    return [...ranked, ...this.expandComposites(results)];
  }

  /**
   * Resolve the categories for a file the way the generated router table reads:
   * the longest matching `file_routing` key is listed first, then the bare
   * extension row. Both rows apply to a compound name (`spec.ts` does not hide
   * the framework skills that match `*.ts`); per-skill globs still filter.
   * Keys starting with `_` are suffix rules (`_test.go` → `*_test.go`); other
   * keys match the exact name or a `.<key>` suffix. `_comment` is never a
   * route. Falls back to the bare extension.
   */
  private routeCategories(file: string): string[] {
    const name = path.posix.basename(file);
    let key = "";
    for (const candidate of Object.keys(this.metadata.file_routing)) {
      if (candidate === "_comment" || candidate.length <= key.length) continue;
      const matches = candidate.startsWith("_")
        ? name.endsWith(candidate)
        : name === candidate || name.endsWith(`.${candidate}`);
      if (matches) key = candidate;
    }

    const ext = path.extname(name).replace(/^\./, "");
    const compound =
      key && key !== ext ? (this.metadata.file_routing[key] ?? []) : [];
    const fallback =
      !ext || ext === "_comment" ? [] : (this.metadata.file_routing[ext] ?? []);
    return [...new Set([...compound, ...fallback])];
  }

  /**
   * Match keyword phrases against every skill's `triggers.keywords`.
   * Case-insensitive: exact input matches rank highest; otherwise the complete
   * declared trigger must occur in the input at word boundaries. Triggers
   * shorter than three characters only match exactly.
   */
  matchKeywords(keywords: string[]): MatchResult[] {
    this.ensureLoaded();
    const results: MatchResult[] = [];
    const seen = new Set<string>();
    const lowered = keywords.map((k) => k.toLowerCase());

    for (const skill of this.skills) {
      for (const trigger of skill.triggers.keywords) {
        const triggerLc = trigger.toLowerCase();
        const match = this.matchKeyword(lowered, triggerLc);
        if (!match.hit) continue;

        const key = `${skill.category}/${skill.id}`;
        if (seen.has(key)) break;
        seen.add(key);
        results.push({
          skill,
          matchedBy: "keyword",
          reason: trigger,
          tier: match.exact ? 2 : 3,
        });
        break;
      }
    }

    const ranked = [...results].sort((a, b) => a.tier - b.tier);
    return [...ranked, ...this.expandComposites(results)];
  }

  /**
   * Match exact input first, then complete declared triggers at input
   * word boundaries.
   */
  private matchKeyword(
    inputLowered: string[],
    triggerLc: string,
  ): { hit: boolean; exact: boolean } {
    if (inputLowered.includes(triggerLc)) return { hit: true, exact: true };

    for (const k of inputLowered) {
      if (triggerLc.length >= 3 && this.hasBoundaryMatch(k, triggerLc)) {
        return { hit: true, exact: false };
      }
    }
    return { hit: false, exact: false };
  }

  /**
   * True when `needle` occurs in `haystack` without being embedded inside a
   * larger alphanumeric run on either side (e.g. "ts" must not match inside
   * "tests"). Needles that start/end with a non-alphanumeric char (e.g.
   * "@riverpod") are exempt from that side's check since there's no word to
   * accidentally split.
   */
  private hasBoundaryMatch(haystack: string, needle: string): boolean {
    const isWordChar = (ch: string) => /[a-z0-9]/i.test(ch);
    let idx = haystack.indexOf(needle);
    while (idx !== -1) {
      const before = idx > 0 ? haystack[idx - 1] : "";
      const after =
        idx + needle.length < haystack.length
          ? haystack[idx + needle.length]
          : "";
      const leftOk = !(isWordChar(before) && isWordChar(needle[0] ?? ""));
      const rightOk = !(
        isWordChar(after) && isWordChar(needle[needle.length - 1] ?? "")
      );
      if (leftOk && rightOk) return true;
      idx = haystack.indexOf(needle, idx + 1);
    }
    return false;
  }

  /** Returns the file_routing map so the agent can discover which categories handle which extensions. */
  getRouting(): Record<string, string[]> {
    this.ensureLoaded();
    return this.metadata.file_routing;
  }

  /** Path to a category-level guide such as references/framework-map.md, if present. */
  getCategoryGuidePath(category: string): string | null {
    this.ensureLoaded();
    if (!this.skillsDir) return null;
    const hit = this.listCategories().find(
      (entry) => entry.toLowerCase() === category.toLowerCase(),
    );
    if (!hit) return null;
    return path.join(this.skillsDir, hit, "references", "framework-map.md");
  }

  /**
   * Expand a set of direct match results with composite-triggered foundational
   * skills. Mirrors the same `String.includes` semantics that the CLI's
   * IndexGeneratorService uses when baking composites into static `_INDEX.md`.
   *
   * For each rule `"<category>/<id>": [pattern, ...]`, if any direct match's
   * skill id contains any pattern, the foundational skill is appended.
   *
   * Composite-triggered results are deduped against the seed set and against
   * other composites — each (category, id) appears at most once.
   *
   * Composites are NOT recursive — a composite-triggered skill cannot trigger
   * further composites. This matches the static index generator's behaviour
   * and prevents infinite loops if rules are configured carelessly.
   */
  expandComposites(seeds: MatchResult[]): MatchResult[] {
    this.ensureLoaded();
    const seenKeys = new Set(
      seeds.map((r) => `${r.skill.category}/${r.skill.id}`),
    );
    const out: MatchResult[] = [];

    for (const [foundationalRef, patterns] of Object.entries(
      this.metadata.foundational_composite_rules,
    )) {
      const slash = foundationalRef.indexOf("/");
      if (slash < 0) continue;
      const cat = foundationalRef.slice(0, slash);
      const idStub = foundationalRef.slice(slash + 1);

      // The composite key in metadata.json is e.g. "common/best-practices".
      // The on-disk skill id is "common-best-practices" (category prefix included).
      // Resolve to whichever convention the registry uses.
      const skill =
        this.findSkill(cat, `${cat}-${idStub}`) ?? this.findSkill(cat, idStub);
      if (!skill) continue;

      const skillKey = `${skill.category}/${skill.id}`;
      if (seenKeys.has(skillKey)) continue;

      const trigger = seeds.find((s) =>
        patterns.some((p) => s.skill.id.includes(p)),
      );
      if (!trigger) continue;

      seenKeys.add(skillKey);
      out.push({
        skill,
        matchedBy: "composite",
        reason: `via ${trigger.skill.category}/${trigger.skill.id}`,
        tier: 4,
      });
    }

    return out;
  }

  private isExcluded(skill: SkillMetadata, fileRaw: string): boolean {
    const file = fileRaw.replace(/\\/g, "/");
    return skill.triggers.exclude.some((glob) =>
      minimatch(file, glob, { matchBase: true }),
    );
  }

  private async loadMetadata(): Promise<RegistryMetadata> {
    if (!this.metadataPath || !(await fs.pathExists(this.metadataPath))) {
      return {
        file_routing: {},
        broad_globs: [],
        base_language_skills: {},
        categories: [],
        foundational_composite_rules: {},
      };
    }
    const raw = await fs.readFile(this.metadataPath, "utf8");
    const parsed = JSON.parse(raw) as {
      file_routing?: Record<string, string[]>;
      broad_globs?: string[];
      base_language_skills?: Record<string, string>;
      foundational_composite_rules?: Record<string, string[]>;
      categories?: Record<string, unknown>;
    };

    const baseSkills = { ...(parsed.base_language_skills ?? {}) };
    delete (baseSkills as Record<string, string>)._comment;

    const fileRouting = { ...(parsed.file_routing ?? {}) };
    delete (fileRouting as Record<string, string[]>)
      ._comment as unknown as undefined;

    const composites = { ...(parsed.foundational_composite_rules ?? {}) };
    delete (composites as Record<string, string[]>)
      ._comment as unknown as undefined;

    return {
      file_routing: fileRouting,
      broad_globs: parsed.broad_globs ?? [],
      base_language_skills: baseSkills,
      categories: Object.keys(parsed.categories ?? {}),
      foundational_composite_rules: composites,
    };
  }

  private async scanSkills(
    knownCategories: readonly string[],
  ): Promise<SkillMetadata[]> {
    if (this.skillsDir === null) return [];
    if (this.isKiroFlatLayout()) {
      return this.scanFlattenedSkills(knownCategories);
    }
    const out: SkillMetadata[] = [];
    const categories = await fs.readdir(this.skillsDir);

    for (const category of categories) {
      const categoryDir = path.join(this.skillsDir, category);
      const stat = await fs.stat(categoryDir).catch(() => null);
      if (!stat?.isDirectory()) continue;

      const skillDirs = await fs.readdir(categoryDir);
      for (const skillId of skillDirs) {
        const skillPath = path.join(categoryDir, skillId, "SKILL.md");
        if (!(await fs.pathExists(skillPath))) continue;
        const parsed = await parseSkill(skillPath, category, skillId);
        if (parsed) out.push(parsed);
      }
    }

    return out;
  }

  /**
   * Kiro is the one host whose CLI sync writes `<category>-<skill>/SKILL.md`
   * directly under its skills root. Category names contain hyphens, so the
   * split uses the known category list (longest prefix wins), never the first
   * hyphen. Without a list, fall back to the category prefix Kiro bakes into
   * the skill's display name (`<Category> - <skill>`).
   */
  private isKiroFlatLayout(): boolean {
    return isKiroSkillsDir(this.skillsDir);
  }

  private async scanFlattenedSkills(
    knownCategories: readonly string[],
  ): Promise<SkillMetadata[]> {
    if (this.skillsDir === null) return [];
    const out: SkillMetadata[] = [];
    const categories = [...knownCategories].sort(
      (left, right) => right.length - left.length,
    );
    const entries = await fs.readdir(this.skillsDir);

    for (const entry of entries) {
      if (entry.startsWith(".")) continue;
      const packageDir = path.join(this.skillsDir, entry);
      const stat = await fs.stat(packageDir).catch(() => null);
      if (!stat?.isDirectory()) continue;
      const skillPath = path.join(packageDir, "SKILL.md");
      if (!(await fs.pathExists(skillPath))) continue;

      const category =
        categories.find((candidate) => entry.startsWith(`${candidate}-`)) ??
        (await this.categoryFromDisplayName(skillPath, entry));
      if (!category) continue;
      const skillId = entry.slice(category.length + 1);
      if (!skillId) continue;
      const parsed = await parseSkill(skillPath, category, skillId);
      if (parsed) out.push(parsed);
    }

    return out;
  }

  private async categoryFromDisplayName(
    skillPath: string,
    entry: string,
  ): Promise<string | null> {
    const preview = await parseSkill(skillPath, "", entry);
    const separator = preview?.name.indexOf(" - ") ?? -1;
    if (separator <= 0) return null;
    const prefix = preview!.name.slice(0, separator);
    const category = prefix.charAt(0).toLowerCase() + prefix.slice(1);
    return entry.startsWith(`${category}-`) ? category : null;
  }
}
