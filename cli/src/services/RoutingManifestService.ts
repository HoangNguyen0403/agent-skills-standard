import { constants as fsConstants } from 'node:fs';
import { open } from 'node:fs/promises';
import { isOverriddenRel } from './install/pathMatch';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'fs-extra';
import * as yaml from 'js-yaml';
import path from 'node:path';
import type { CollectedSkill, RemoteMetadata } from '../models/types';
import type { SkillConfig } from '../models/config';
import type { ManifestEntry } from './LockfileService';
import { ensureAgsGitignore } from './install/agsGitignore';
import { renameWithRetry } from './install/renameWithRetry';
import { assertNoSymlinksUnderRoot } from './install/safePath';

export const ROUTING_MANIFEST_RELATIVE_PATH = '.ags/routing-manifest.json';
export const ROUTING_SYNC_LOCK_RELATIVE_PATH = '.ags/routing-sync.lock';
export const ROUTING_EPOCH_RELATIVE_PATH = '.ags/routing-epoch';

export interface RoutingManifestBody {
  agent: string;
  category: string;
  id: string;
  path: string;
  sha256: string;
}

export interface RoutingManifestIndex {
  agent: string;
  category: string;
  path: string;
  sha256: string;
}

/**
 * Schema version the publisher writes. The MCP reader advertises the versions
 * it accepts, and a parity test asserts this value is in that list.
 */
export const ROUTING_MANIFEST_SCHEMA = 3 as const;

export interface RoutingManifest {
  schemaVersion: typeof ROUTING_MANIFEST_SCHEMA;
  projectId: string;
  generation: string;
  configuration: { path: '.skillsrc'; sha256: string };
  inputs: { effectiveConfig: unknown; routing: RemoteMetadata };
  targetAgents: string[];
  selectedSkills: Array<{
    category: string;
    id: string;
    ref: string;
    commit: string | null;
  }>;
  bodies: RoutingManifestBody[];
  indices: RoutingManifestIndex[];
}

export type RoutingManifestPublishResult =
  | { status: 'published'; manifest: RoutingManifest }
  | {
      status: 'refused';
      reason:
        | 'empty-target-set'
        | 'configuration-mismatch'
        | 'configuration-unreadable'
        | 'binding-path-invalid'
        | 'body-provenance-mismatch'
        | 'body-overridden'
        | 'incomplete-body-bindings'
        | 'incomplete-index-bindings'
        | 'index-provenance-mismatch';
    };

/**
 * Resolves a project to its canonical identity. `realpath.native` is the
 * accurate form; where it is unavailable (some Windows/network filesystems)
 * fall back to the JS implementation so both CLI and MCP still agree on the
 * digest used as `projectId`.
 */
export async function resolveProjectRoot(projectRoot: string): Promise<string> {
  try {
    return await fs.realpath.native(projectRoot);
  } catch {
    return fs.realpath(projectRoot);
  }
}

async function describeLockHolder(root: string): Promise<string> {
  let holder: Record<string, unknown> | null = null;
  try {
    // The hardened reader rejects FIFOs and symlinks without blocking, so a
    // hostile lock path cannot hang the diagnostic.
    const bytes = await readProjectFile(root, ROUTING_SYNC_LOCK_RELATIVE_PATH);
    const parsed: unknown = JSON.parse(bytes.toString('utf8'));
    if (
      parsed !== null &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed)
    ) {
      holder = parsed as Record<string, unknown>;
    }
  } catch {
    holder = null;
  }
  const pid = holder?.pid;
  if (typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid <= 0) {
    return 'The holder process and start time are unknown.';
  }
  const startedAt =
    typeof holder?.startedAt === 'string' ? holder.startedAt : 'unknown';
  let liveness: string;
  try {
    process.kill(pid, 0);
    liveness = 'still running';
  } catch (error) {
    liveness =
      (error as NodeJS.ErrnoException).code === 'ESRCH'
        ? 'no longer running'
        : 'running (permission denied to signal it)';
  }
  return `Holder pid ${pid}, started ${startedAt}; that process is ${liveness} on this host.`;
}

const LOCK_SIGNAL_EXIT_CODES: Array<[NodeJS.Signals, number]> = [
  ['SIGINT', 130],
  ['SIGTERM', 143],
];

/**
 * Releases the lock on a terminating signal. The shadow candidate is withdrawn
 * first because an interrupted install has an unverified installed set: a
 * candidate that still described the previous selection could keep reading
 * `valid`. SIGTERM is not deliverable on Windows, so only SIGINT applies there.
 */
function registerLockSignalHandlers(
  root: string,
  release: () => Promise<void>,
): () => void {
  const handlers = LOCK_SIGNAL_EXIT_CODES.map(([signal, code]) => {
    const handler = async () => {
      try {
        await withdrawRoutingManifest(root);
      } catch {
        // Fail closed on the lock release even when withdrawal is unavailable.
      }
      try {
        await release();
      } finally {
        process.exit(code);
      }
    };
    process.on(signal, handler);
    return [signal, handler] as const;
  });
  return () => {
    for (const [signal, handler] of handlers) process.off(signal, handler);
  };
}

export async function acquireRoutingSyncLock(
  projectRoot: string,
): Promise<() => Promise<void>> {
  const root = await resolveProjectRoot(projectRoot);
  await assertNoDirectorySymlink(root);
  // The lock file needs its parent; the ignore-state write is deferred until
  // after acquisition so concurrent writers cannot race that temp+rename.
  await fs.ensureDir(path.join(root, '.ags'));
  const lockPath = path.join(root, ROUTING_SYNC_LOCK_RELATIVE_PATH);
  const handle = await open(lockPath, 'wx', 0o600).catch(
    async (error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        const holder = await describeLockHolder(root);
        throw new Error(
          `A skill install is already in progress. ${holder} If no ordinary \`ags sync\`, \`ags uninstall\`, or skill-selection apply process is running, remove the stale .ags/routing-sync.lock and retry.`,
        );
      }
      throw error;
    },
  );
  const identity = await handle.stat();
  try {
    await handle.writeFile(
      `${JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() })}\n`,
    );
    await handle.sync();
    // Manage ignore state only after the lock exists so a concurrent writer
    // cannot race the temp+rename write. A failure releases the lock below.
    await ensureAgsGitignore(root);
    await bumpInstallEpoch(root);
  } catch (error) {
    await handle.close();
    await fs.unlink(lockPath).catch(() => undefined);
    throw error;
  }

  let released = false;
  let unregisterSignals: () => void = () => {};
  const release = async () => {
    if (released) return;
    released = true;
    unregisterSignals();
    await handle.close();
    let epochError: unknown;
    try {
      await bumpInstallEpoch(root);
    } catch (error) {
      epochError = error;
    }
    try {
      const current = await fs.lstat(lockPath);
      if (current.dev === identity.dev && current.ino === identity.ino) {
        await fs.unlink(lockPath);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (epochError) {
      throw new Error(
        `Released the routing lock, but the install epoch could not be advanced (${epochError instanceof Error ? epochError.message : String(epochError)}). This is a partial release; a concurrent reader may have missed the install.`,
      );
    }
  };
  unregisterSignals = registerLockSignalHandlers(root, release);
  return release;
}

/** Removes a previously published candidate after a refused publication. */
export async function withdrawRoutingManifest(
  projectRoot: string,
): Promise<void> {
  const root = await resolveProjectRoot(projectRoot);
  await assertNoDirectorySymlink(root);
  const manifestPath = path.join(root, ROUTING_MANIFEST_RELATIVE_PATH);
  try {
    const current = await fs.lstat(manifestPath);
    if (current.isSymbolicLink() || !current.isFile()) return;
    await fs.remove(manifestPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

function sha256(bytes: string | Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonical(item)).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * Increments the durable install epoch. Readers compare the value before and
 * after inspecting a candidate so an install that starts and finishes during
 * the read is detected even when it never replaces the manifest bytes.
 */
async function readInstallEpoch(root: string): Promise<number> {
  let bytes: Buffer;
  try {
    bytes = await readProjectFile(root, ROUTING_EPOCH_RELATIVE_PATH);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
    throw error;
  }
  const parsed = Number.parseInt(bytes.toString('utf8').trim(), 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
}

async function bumpInstallEpoch(root: string): Promise<void> {
  const epochPath = path.join(root, ROUTING_EPOCH_RELATIVE_PATH);
  const current = await readInstallEpoch(root);
  const temporaryPath = `${epochPath}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporaryPath, `${current + 1}\n`, {
      flag: 'wx',
      mode: 0o600,
    });
    await renameWithRetry(temporaryPath, epochPath);
  } finally {
    await fs.remove(temporaryPath);
  }
}

function stripAngleBrackets(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('<') && trimmed.endsWith('>')) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Mirrors ConfigService.parseLegacyList so scalar legacy `exclude` values
 * normalize exactly like the CLI's own configuration migration.
 */
function parseLegacyList(value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '[]') return [];
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed
      .slice(1, -1)
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  if (trimmed.startsWith('- ')) {
    return trimmed
      .replace(/^-\s+/, '')
      .split(/\s+-\s+/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return trimmed
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Canonical `routing` binding. Mirrors the MCP runtime's effective settings:
 * `package_aware` defaults to true, packages drop non-project-relative paths,
 * and semantically unordered lists are sorted so key order, entry order, and
 * whitespace never change the digest. Keep in step with the MCP mirror in
 * mcp/src/services/RoutingManifest.ts.
 */
export function canonicalRoutingPolicy(raw: unknown): {
  package_aware: boolean;
  packages: { path: string; frameworks: string[] }[];
} | null {
  if (raw === undefined || raw === null) {
    return { package_aware: true, packages: [] };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) return null;
  const routing = raw as Record<string, unknown>;
  if (
    routing.package_aware !== undefined &&
    typeof routing.package_aware !== 'boolean'
  ) {
    return null;
  }
  const rawPackages = routing.packages ?? [];
  if (!Array.isArray(rawPackages)) return null;
  const packages: { path: string; frameworks: string[] }[] = [];
  for (const rawPackage of rawPackages) {
    if (
      rawPackage === null ||
      typeof rawPackage !== 'object' ||
      Array.isArray(rawPackage)
    ) {
      return null;
    }
    const { path: rawPath, frameworks } = rawPackage as Record<string, unknown>;
    if (typeof rawPath !== 'string') return null;
    if (
      frameworks !== undefined &&
      (!Array.isArray(frameworks) ||
        !frameworks.every((item) => typeof item === 'string'))
    ) {
      return null;
    }
    // The runtime ignores entries it cannot normalize, so binding them would
    // create staleness no routing change can resolve.
    const normalizedPath = rawPath
      .replace(/\\/g, '/')
      .replace(/^\.\//, '')
      .replace(/\/+$/, '');
    if (
      normalizedPath.startsWith('/') ||
      normalizedPath.split('/').includes('..') ||
      /^[A-Za-z]:/.test(normalizedPath) ||
      normalizedPath.startsWith('//')
    ) {
      continue;
    }
    // The runtime keeps the first entry for an equal normalized path, so
    // later duplicates must not reach the digest.
    if (packages.some((entry) => entry.path === normalizedPath)) continue;
    packages.push({
      path: normalizedPath,
      frameworks: [...((frameworks as string[] | undefined) ?? [])].sort(
        compareText,
      ),
    });
  }
  packages.sort(
    (left, right) =>
      compareText(left.path, right.path) ||
      compareText(left.frameworks.join(','), right.frameworks.join(',')),
  );
  return { package_aware: routing.package_aware !== false, packages };
}

/**
 * Normalizes raw `.skillsrc` bytes to the routing-relevant shape bound in the
 * manifest. It mirrors `normalizedRoutingConfig` in
 * mcp/src/services/RoutingManifest.ts plus the CLI's legacy migrations; keep
 * both copies in step or published candidates read as stale.
 */
function normalizeRoutingConfigSnapshot(
  raw: unknown,
): Record<string, unknown> | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const config = raw as Record<string, unknown>;
  if (typeof config.registry !== 'string') return null;
  const agents = config.agents ?? [];
  if (
    !Array.isArray(agents) ||
    !agents.every((agent) => typeof agent === 'string')
  ) {
    return null;
  }
  if (
    config.skills_mode !== undefined &&
    config.skills_mode !== null &&
    typeof config.skills_mode !== 'string'
  ) {
    return null;
  }
  const rawSkills = config.skills;
  if (
    rawSkills === null ||
    typeof rawSkills !== 'object' ||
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
    if (rawSkill === null || rawSkill === undefined) {
      skills[category] = { ref: null, include: [], exclude: [] };
      continue;
    }
    if (typeof rawSkill !== 'object' || Array.isArray(rawSkill)) {
      return null;
    }
    const skill = rawSkill as Record<string, unknown>;
    skills[category] = {
      ref: typeof skill.ref === 'string' ? skill.ref : null,
      include: Array.isArray(skill.include)
        ? skill.include
            .filter((item): item is string => typeof item === 'string')
            .sort()
        : [],
      exclude: Array.isArray(skill.exclude)
        ? skill.exclude
            .filter((item): item is string => typeof item === 'string')
            .sort()
        : typeof skill.exclude === 'string'
          ? parseLegacyList(skill.exclude).sort()
          : [],
    };
  }
  const customOverrides = config.custom_overrides ?? [];
  if (
    !Array.isArray(customOverrides) ||
    !customOverrides.every((item) => typeof item === 'string')
  ) {
    return null;
  }
  const routing = canonicalRoutingPolicy(config.routing);
  if (!routing) return null;
  return {
    registry: stripAngleBrackets(config.registry),
    agents: agents
      .map((agent) =>
        agent.toLowerCase() === 'openai' ? 'codex' : agent.toLowerCase(),
      )
      .sort(compareText),
    skills_mode:
      typeof config.skills_mode === 'string' ? config.skills_mode : null,
    skills,
    custom_overrides: [...customOverrides].sort(),
    routing,
  };
}

function safeRelativePath(root: string, relative: string): string {
  if (
    !relative ||
    path.isAbsolute(relative) ||
    relative.includes('\\') ||
    relative
      .split('/')
      .some((part) => part === '' || part === '..' || part === '.')
  ) {
    throw new Error(
      'Routing manifest contains an unsafe project-relative path.',
    );
  }
  const resolved = path.resolve(root, relative);
  if (resolved === root || !resolved.startsWith(`${root}${path.sep}`)) {
    throw new Error('Routing manifest path escapes the project root.');
  }
  return resolved;
}

async function readProjectFile(
  root: string,
  relative: string,
): Promise<Buffer> {
  const resolved = safeRelativePath(root, relative);
  // Containment and symlink walking come from the shared helper. The routing
  // reader stays stricter than that helper on the leaf: it must be a regular
  // file and is opened with O_NOFOLLOW|O_NONBLOCK, so a FIFO substituting for
  // the lock or manifest cannot block the CLI.
  await assertNoSymlinksUnderRoot(root, resolved);
  if (!(await fs.lstat(resolved)).isFile()) {
    throw new Error('Routing manifest input is not a regular file.');
  }
  const handle = await open(
    resolved,
    fsConstants.O_RDONLY |
      (fsConstants.O_NOFOLLOW ?? 0) |
      (fsConstants.O_NONBLOCK ?? 0),
  );
  try {
    if (!(await handle.stat()).isFile()) {
      throw new Error('Routing manifest input is not a regular file.');
    }
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

async function assertNoDirectorySymlink(root: string): Promise<void> {
  const directory = path.join(root, '.ags');
  try {
    const stat = await fs.lstat(directory);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new Error(
        'Routing manifest directory is not a real project directory.',
      );
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

function skillSource(
  source: string,
): { category: string; id: string; ref: string } | null {
  const match = /^skill:([^/]+)\/([^@/]+)@(.+)$/.exec(source);
  return match ? { category: match[1], id: match[2], ref: match[3] } : null;
}

/**
 * Managed destinations per agent, mirrored from
 * cli/src/capabilities/agentCapabilities.ts (`path`) and the Kiro flattened
 * body layout written by SkillSyncService. Publication refuses any entry whose
 * path does not match this table; the MCP keeps an equivalent table.
 */
const AGENT_SKILLS_LAYOUT: Record<
  string,
  {
    skillsDir: string;
    flattenedBodies: boolean;
    requiresCategoryIndices: boolean;
  }
> = {
  cursor: {
    skillsDir: '.cursor/skills',
    flattenedBodies: false,
    requiresCategoryIndices: true,
  },
  trae: {
    skillsDir: '.trae/skills',
    flattenedBodies: false,
    requiresCategoryIndices: true,
  },
  claude: {
    skillsDir: '.claude/skills',
    flattenedBodies: false,
    requiresCategoryIndices: true,
  },
  copilot: {
    skillsDir: '.github/skills',
    flattenedBodies: false,
    requiresCategoryIndices: true,
  },
  antigravity: {
    skillsDir: '.agents/skills',
    flattenedBodies: false,
    requiresCategoryIndices: true,
  },
  codex: {
    skillsDir: '.codex/skills',
    flattenedBodies: false,
    requiresCategoryIndices: true,
  },
  opencode: {
    skillsDir: '.opencode/skills',
    flattenedBodies: false,
    requiresCategoryIndices: true,
  },
  gemini: {
    skillsDir: '.gemini/skills',
    flattenedBodies: false,
    requiresCategoryIndices: true,
  },
  roo: {
    skillsDir: '.roo/skills',
    flattenedBodies: false,
    requiresCategoryIndices: true,
  },
  windsurf: {
    skillsDir: '.windsurf/skills',
    flattenedBodies: false,
    requiresCategoryIndices: true,
  },
  kiro: {
    skillsDir: '.kiro/skills',
    flattenedBodies: true,
    requiresCategoryIndices: false,
  },
};

function expectedBodyPath(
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

export async function publishRoutingManifest(args: {
  projectRoot: string;
  config: SkillConfig;
  entries: Record<string, ManifestEntry>;
  skills: CollectedSkill[];
  targetAgents: string[];
  routing: RemoteMetadata | null;
  /** Index paths (project-relative) this install actually generated or emptied. */
  writtenIndexPaths: string[];
}): Promise<RoutingManifestPublishResult> {
  const root = await resolveProjectRoot(args.projectRoot);
  await assertNoDirectorySymlink(root);
  const writtenIndexPaths = new Set(args.writtenIndexPaths);
  const targetAgents = [...new Set(args.targetAgents)].sort(compareText);
  if (targetAgents.length === 0) {
    return { status: 'refused', reason: 'empty-target-set' };
  }
  if (targetAgents.some((agent) => !AGENT_SKILLS_LAYOUT[agent])) {
    return { status: 'refused', reason: 'binding-path-invalid' };
  }
  const routingPolicy = canonicalRoutingPolicy(args.config.routing);
  if (!routingPolicy) {
    return { status: 'refused', reason: 'configuration-unreadable' };
  }
  const effectiveConfig = {
    registry: args.config.registry,
    agents: [...(args.config.agents ?? [])]
      .map((agent) => {
        const normalizedAgent = agent.toLowerCase();
        return normalizedAgent === 'openai' ? 'codex' : normalizedAgent;
      })
      .sort(compareText),
    skills_mode: args.config.skills_mode ?? null,
    skills: Object.fromEntries(
      Object.entries(args.config.skills)
        .sort(([left], [right]) => compareText(left, right))
        .map(([category, skill]) => [
          category,
          {
            ref: skill.ref ?? null,
            // ConfigService preserves configured order, but list order is not
            // routing-relevant; both mirrors below sort so file order can
            // never block publication or invalidate a candidate.
            include: [...(skill.include ?? [])].sort(),
            exclude: [...(skill.exclude ?? [])].sort(),
          },
        ]),
    ),
    custom_overrides: [...(args.config.custom_overrides ?? [])].sort(),
    routing: routingPolicy,
  };
  // Publication binds the selection-time configuration to the exact bytes a
  // reader will validate. A configuration edited while this install ran must
  // not produce a candidate stamped with inputs it no longer describes.
  let configurationSnapshot: Record<string, unknown> | null;
  try {
    // Same parser schema as ConfigService.loadConfig. js-yaml 5.5.0 parses
    // YAML 1.2 core scalars under the default schema (for example unquoted `0123`
    // becomes the integer 123) while JSON_SCHEMA keeps the string, which would
    // make a truthful candidate read as mismatched.
    const configurationBytes = await readProjectFile(root, '.skillsrc');
    configurationSnapshot = normalizeRoutingConfigSnapshot(
      yaml.load(configurationBytes.toString('utf8')),
    );
  } catch {
    return { status: 'refused', reason: 'configuration-unreadable' };
  }
  if (!configurationSnapshot) {
    return { status: 'refused', reason: 'configuration-unreadable' };
  }
  if (canonical(configurationSnapshot) !== canonical(effectiveConfig)) {
    return { status: 'refused', reason: 'configuration-mismatch' };
  }
  const selectedSkills = Array.from(
    new Map(
      args.skills.map((skill) => [
        `${skill.category}/${skill.skill}`,
        {
          category: skill.category,
          id: skill.skill,
          ref:
            skill.origin?.ref ??
            args.config.skills[skill.category]?.ref ??
            'main',
          commit: skill.origin?.commit ?? null,
        },
      ]),
    ).values(),
  ).sort((left, right) =>
    compareText(`${left.category}/${left.id}`, `${right.category}/${right.id}`),
  );
  const expectedBindings = new Set(
    targetAgents.flatMap((agent) =>
      selectedSkills.map(
        (skill) => `${agent}\u0000${skill.category}\u0000${skill.id}`,
      ),
    ),
  );
  const observedBindings = new Set<string>();
  const bodies: RoutingManifestBody[] = [];
  const selectedIds = new Set(
    selectedSkills.map((skill) => `${skill.category}/${skill.id}`),
  );
  for (const [relative, entry] of Object.entries(args.entries).sort(
    ([left], [right]) => compareText(left, right),
  )) {
    if (entry.owner !== 'skill' || path.posix.basename(relative) !== 'SKILL.md')
      continue;
    const source = skillSource(entry.source);
    if (!source || !selectedIds.has(`${source.category}/${source.id}`))
      continue;
    const skill = selectedSkills.find(
      (candidate) =>
        candidate.category === source.category && candidate.id === source.id,
    );
    const overridden = isOverriddenRel(
      relative,
      args.config.custom_overrides ?? [],
    );
    if (overridden) return { status: 'refused', reason: 'body-overridden' };
    if (
      !skill ||
      !targetAgents.includes(entry.agent) ||
      source.ref !== skill.ref
    ) {
      return { status: 'refused', reason: 'body-provenance-mismatch' };
    }
    if (
      expectedBodyPath(entry.agent, source.category, source.id) !== relative
    ) {
      return { status: 'refused', reason: 'binding-path-invalid' };
    }
    const binding = `${entry.agent}\u0000${source.category}\u0000${source.id}`;
    if (observedBindings.has(binding)) {
      return { status: 'refused', reason: 'incomplete-body-bindings' };
    }
    const bytes = await readProjectFile(root, relative);
    if (sha256(bytes) !== entry.sha256) {
      return { status: 'refused', reason: 'body-provenance-mismatch' };
    }
    observedBindings.add(binding);
    bodies.push({
      agent: entry.agent,
      category: source.category,
      id: source.id,
      path: relative,
      sha256: sha256(bytes),
    });
  }
  if (
    observedBindings.size !== expectedBindings.size ||
    [...expectedBindings].some((binding) => !observedBindings.has(binding))
  ) {
    return { status: 'refused', reason: 'incomplete-body-bindings' };
  }

  // Only categories with selected skills need an index. A configured category
  // whose skills are all excluded produces no index this run and must not
  // block publication; this mirrors the MCP reader's requirement.
  const selectedCategories = new Set(
    selectedSkills.map((skill) => skill.category),
  );
  const indices: RoutingManifestIndex[] = [];
  const observedIndexBindings = new Set<string>();
  for (const [relative, entry] of Object.entries(args.entries).sort(
    ([left], [right]) => compareText(left, right),
  )) {
    const category = entry.source.startsWith('index:')
      ? entry.source.slice('index:'.length)
      : '';
    if (
      entry.owner !== 'index' ||
      path.posix.basename(relative) !== '_INDEX.md' ||
      !selectedCategories.has(category)
    )
      continue;
    if (!targetAgents.includes(entry.agent)) {
      return { status: 'refused', reason: 'index-provenance-mismatch' };
    }
    // A retained index this run never rewrote may still list skills the
    // current selection excludes; it must not be certified.
    if (!writtenIndexPaths.has(relative)) {
      return { status: 'refused', reason: 'index-provenance-mismatch' };
    }
    if (expectedIndexPath(entry.agent, category) !== relative) {
      return { status: 'refused', reason: 'binding-path-invalid' };
    }
    const bytes = await readProjectFile(root, relative);
    if (sha256(bytes) !== entry.sha256) {
      return { status: 'refused', reason: 'index-provenance-mismatch' };
    }
    observedIndexBindings.add(`${entry.agent}\u0000${category}`);
    indices.push({
      agent: entry.agent,
      category,
      path: relative,
      sha256: sha256(bytes),
    });
  }

  for (const agent of targetAgents) {
    if (!AGENT_SKILLS_LAYOUT[agent].requiresCategoryIndices) continue;
    for (const category of selectedCategories) {
      if (!observedIndexBindings.has(`${agent}\u0000${category}`)) {
        return { status: 'refused', reason: 'incomplete-index-bindings' };
      }
    }
  }

  const routing: RemoteMetadata = {
    file_routing: args.routing?.file_routing ?? {},
    broad_globs: args.routing?.broad_globs ?? [],
    base_language_skills: args.routing?.base_language_skills ?? {},
    foundational_composite_rules:
      args.routing?.foundational_composite_rules ?? {},
  };
  const manifestContent = {
    schemaVersion: ROUTING_MANIFEST_SCHEMA,
    projectId: sha256(root),
    configuration: {
      path: '.skillsrc' as const,
      sha256: sha256(canonical(effectiveConfig)),
    },
    inputs: { effectiveConfig, routing },
    targetAgents,
    selectedSkills,
    bodies,
    indices,
  };
  const manifest: RoutingManifest = {
    ...manifestContent,
    generation: sha256(canonical(manifestContent)),
  };
  const manifestPath = path.join(root, ROUTING_MANIFEST_RELATIVE_PATH);
  const directory = path.dirname(manifestPath);
  await fs.ensureDir(directory);
  await assertNoDirectorySymlink(root);
  try {
    const current = await fs.lstat(manifestPath);
    if (current.isSymbolicLink() || !current.isFile()) {
      throw new Error('Routing manifest target is not a regular project file.');
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const temporaryPath = path.join(
    directory,
    `.routing-manifest-${randomUUID()}.tmp`,
  );
  try {
    await fs.writeFile(
      temporaryPath,
      `${JSON.stringify(manifest, null, 2)}\n`,
      { flag: 'wx' },
    );
    await fs.rename(temporaryPath, manifestPath);
  } finally {
    await fs.remove(temporaryPath);
  }
  return { status: 'published', manifest };
}
