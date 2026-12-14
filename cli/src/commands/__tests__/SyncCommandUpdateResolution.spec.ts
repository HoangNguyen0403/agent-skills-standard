import { execFileSync } from 'node:child_process';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import inquirer from 'inquirer';
import * as yaml from 'js-yaml';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Agent } from '../../constants';
import type { SkillConfig } from '../../models/config';
import { ConfigService } from '../../services/ConfigService';
import { DetectionService } from '../../services/DetectionService';
import {
  GithubRequestError,
  GithubService,
} from '../../services/GithubService';
import { FakeRegistryTransport } from './fixtures/FakeRegistryTransport';
import { LOCKFILE_NAME, sha256 } from '../../services/LockfileService';
import {
  acquireRoutingSyncLock,
  canonicalRoutingPolicy as cliCanonicalRoutingPolicy,
  publishRoutingManifest,
  ROUTING_MANIFEST_SCHEMA,
  withdrawRoutingManifest,
} from '../../services/RoutingManifestService';
import {
  AGS_GITIGNORE_LINES,
  ensureAgsGitignore,
} from '../../services/install/agsGitignore';
import { SyncService } from '../../services/SyncService';
import { resolveConfig, type ResolvedConfig } from '../../../../mcp/src/config';
import { SkillIndex } from '../../../../mcp/src/services/SkillIndex';
import { loadPolicyView } from '../../../../mcp/src/services/PolicyIndex';
import { SessionTracker } from '../../../../mcp/src/services/SessionTracker';
import {
  loadSkillsForFiles,
  loadSkillsForKeywords,
  type ToolContext,
  type ToolResult,
} from '../../../../mcp/src/tools';
import {
  canonicalRoutingPolicy as mcpCanonicalRoutingPolicy,
  getRoutingStatus,
} from '../../../../mcp/src/services/RoutingManifest';
import { normalizePackagePath } from '../../../../mcp/src/services/PackageRouting';
import { SyncCommand, SyncOutcome } from '../sync';
import { loadNativeIngress } from '../../../../mcp/src/retrospective/native-ingress';

const hasPathSuffix = (value: string, suffix: string): boolean =>
  value.replace(/\\/g, '/').endsWith(suffix);

vi.mock('inquirer', () => ({
  default: {
    prompt: vi.fn(),
  },
}));

const COMMON_OLD = 'common-v2.9.0';
const COMMON_OLD_COMMIT = 'a'.repeat(40);
const COMMON_NEW = 'common-v2.9.4';
const COMMON_NEW_COMMIT = 'b'.repeat(40);
const WORKFLOWS_OLD = 'workflows-v1.0.0';
const WORKFLOWS_OLD_COMMIT = 'c'.repeat(40);
const WORKFLOWS_NEW = 'workflows-v1.0.2';
const WORKFLOWS_NEW_COMMIT = 'd'.repeat(40);
const SPECIALISTS_OLD = 'specialists-v1.0.0';
const SPECIALISTS_OLD_COMMIT = 'e'.repeat(40);
const SPECIALISTS_NEW = 'specialists-v1.0.1';
const SPECIALISTS_NEW_COMMIT = 'f'.repeat(40);

const WORKFLOW_PATH = '.agents/workflows/custom-flow.md';
const SPECIALIST_PATH = 'skills/specialists/reviewer/SKILL.md';
const ALPHA_PATH = 'skills/common/alpha/SKILL.md';
const BETA_PATH = 'skills/common/beta/SKILL.md';

const skillMarkdown = (name: string, body: string): string =>
  [
    '---',
    `name: ${name}`,
    `description: ${name} test skill`,
    'metadata:',
    '  triggers:',
    '    files: []',
    '    keywords: []',
    '---',
    '## **Priority: P1**',
    '',
    body,
    '',
  ].join('\n');

const workflowMarkdown = (body: string): string =>
  [
    '---',
    'name: custom-flow',
    'description: custom flow test workflow',
    '---',
    '',
    body,
    '',
  ].join('\n');

const specialistMarkdown = (body: string): string =>
  [
    '---',
    'name: specialist-reviewer',
    'description: reviewer specialist',
    '---',
    '',
    body,
    '',
  ].join('\n');

const metadataFor = (versions: {
  common: string;
  workflows: string;
  specialists: string;
}): string =>
  JSON.stringify({
    global: { author: 'test', repository: 'https://github.com/example/repo' },
    categories: {
      common: { version: versions.common, tag_prefix: 'common-v' },
      specialists: {
        version: versions.specialists,
        tag_prefix: 'specialists-v',
      },
    },
    releases: {
      workflows: { version: versions.workflows, tag_prefix: 'workflows-v' },
    },
    file_routing: { ts: ['common'] },
    broad_globs: ['**/*.ts'],
    base_language_skills: { common: 'alpha' },
  });

describe('SyncCommand version-update resolution refresh', () => {
  let tempDir: string;
  let originalCwd: string;
  let originalHome: string | undefined;
  let originalUserProfile: string | undefined;
  let originalIsTTYDescriptor: PropertyDescriptor | undefined;
  let transport: FakeRegistryTransport;

  const writeConfig = async (): Promise<void> => {
    await fs.outputFile(
      path.join(tempDir, '.skillsrc'),
      JSON.stringify(
        {
          registry: 'https://github.com/example/repo',
          agents: [Agent.Claude],
          skills_mode: 'explicit',
          skills: { common: { ref: COMMON_OLD } },
          workflows: ['custom-flow'],
          workflows_ref: WORKFLOWS_OLD,
          specialists_ref: SPECIALISTS_OLD,
          mcp: { enabled: false, scope: 'disabled', prompted: true },
          custom_overrides: [],
        },
        null,
        2,
      ),
    );
  };

  const runCommand = async (
    options: {
      yes?: boolean;
      dryRun?: boolean;
      json?: boolean;
      acceptAttributionChanges?: boolean;
    } = {},
  ): Promise<SyncOutcome> => {
    const command = new SyncCommand(
      new ConfigService(),
      new DetectionService(),
      new SyncService(transport as unknown as GithubService),
    );
    return command.run(options);
  };

  /**
   * Publishes the old and new release snapshots. `alpha`, the workflow and the
   * specialist change bytes in the new release; `beta` only exists there, so a
   * verifier loaded for the old release rejects it as "not listed".
   */
  const publishReleases = (options: { tamperNewRelease?: boolean } = {}) => {
    transport.publish(COMMON_OLD, COMMON_OLD_COMMIT, {
      [ALPHA_PATH]: skillMarkdown('alpha', 'alpha-v2.9.0'),
    });
    transport.publish(WORKFLOWS_OLD, WORKFLOWS_OLD_COMMIT, {
      [WORKFLOW_PATH]: workflowMarkdown('workflow-v1.0.0'),
    });
    transport.publish(SPECIALISTS_OLD, SPECIALISTS_OLD_COMMIT, {
      [SPECIALIST_PATH]: specialistMarkdown('specialist-v1.0.0'),
    });
    transport.publishManifest(COMMON_OLD, COMMON_OLD_COMMIT);
    transport.publishManifest(WORKFLOWS_OLD, WORKFLOWS_OLD_COMMIT);
    transport.publishManifest(SPECIALISTS_OLD, SPECIALISTS_OLD_COMMIT);

    transport.publish(COMMON_NEW, COMMON_NEW_COMMIT, {
      [ALPHA_PATH]: skillMarkdown('alpha', 'alpha-v2.9.4'),
      [BETA_PATH]: skillMarkdown('beta', 'beta-v2.9.4'),
    });
    transport.publish(WORKFLOWS_NEW, WORKFLOWS_NEW_COMMIT, {
      [WORKFLOW_PATH]: workflowMarkdown('workflow-v1.0.2'),
    });
    transport.publish(SPECIALISTS_NEW, SPECIALISTS_NEW_COMMIT, {
      [SPECIALIST_PATH]: specialistMarkdown('specialist-v1.0.1'),
    });
    // Manifests always describe the honest release bytes.
    transport.publishManifest(COMMON_NEW, COMMON_NEW_COMMIT);
    transport.publishManifest(WORKFLOWS_NEW, WORKFLOWS_NEW_COMMIT);
    transport.publishManifest(SPECIALISTS_NEW, SPECIALISTS_NEW_COMMIT);

    if (options.tamperNewRelease) {
      transport.publish(COMMON_NEW, COMMON_NEW_COMMIT, {
        [ALPHA_PATH]: skillMarkdown('alpha', 'tampered-alpha'),
        [BETA_PATH]: skillMarkdown('beta', 'tampered-beta'),
      });
    }
  };

  beforeEach(async () => {
    originalCwd = process.cwd();
    originalHome = process.env.HOME;
    originalUserProfile = process.env.USERPROFILE;
    originalIsTTYDescriptor = Object.getOwnPropertyDescriptor(
      process.stdin,
      'isTTY',
    );
    process.stdin.isTTY = false;
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ags-sync-refresh-'));
    process.chdir(tempDir);
    process.env.HOME = tempDir;
    process.env.USERPROFILE = tempDir;
    transport = new FakeRegistryTransport();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    if (originalHome === undefined) {
      delete process.env.HOME;
    } else {
      process.env.HOME = originalHome;
    }
    if (originalUserProfile === undefined) {
      delete process.env.USERPROFILE;
    } else {
      process.env.USERPROFILE = originalUserProfile;
    }
    if (originalIsTTYDescriptor) {
      Object.defineProperty(process.stdin, 'isTTY', originalIsTTYDescriptor);
    } else {
      Reflect.deleteProperty(process.stdin, 'isTTY');
    }
    await fs.remove(tempDir);
    vi.restoreAllMocks();
  });

  it('applies hand-edited filters at the same pinned ref with an existing lock', async () => {
    publishReleases();
    await writeConfig();
    const ref = 'nestjs-v1.0.0';
    const commit = '1'.repeat(40);
    const security = 'nestjs-security';
    const caching = 'nestjs-caching';
    transport.publish(ref, commit, {
      [`skills/nestjs/${security}/SKILL.md`]: skillMarkdown(security, 'auth'),
      [`skills/nestjs/${caching}/SKILL.md`]: skillMarkdown(caching, 'cache'),
    });
    transport.publishManifest(ref, commit);
    const configPath = path.join(tempDir, '.skillsrc');
    const config = {
      ...((await fs.readJson(configPath)) as SkillConfig),
      skills_mode: undefined,
      skills: { nestjs: { ref, include: [security] } },
    };
    await fs.writeJson(configPath, config);
    await fs.writeJson(path.join(tempDir, 'package.json'), {
      dependencies: { '@nestjs/passport': '1.0.0' },
    });
    const installed = (id: string): string =>
      `.claude/skills/nestjs/${id}/SKILL.md`;
    expect((await runCommand()).status).toBe('success');
    expect(await fs.pathExists(installed(security))).toBe(true);
    const originalLock = await fs.readFile(LOCKFILE_NAME);

    const edited = {
      ...config,
      skills: {
        nestjs: { ref, include: [security, caching], exclude: [security] },
      },
    };
    await fs.writeJson(configPath, edited);
    expect(await runCommand({ dryRun: true })).toMatchObject({
      status: 'dry-run',
      plan: {
        added: expect.arrayContaining([installed(caching)]),
        pruned: expect.arrayContaining([installed(security)]),
      },
    });
    expect(await fs.readFile(LOCKFILE_NAME)).toEqual(originalLock);

    expect((await runCommand()).status).toBe('success');
    expect(await fs.pathExists(installed(security))).toBe(false);
    expect(await fs.readFile(installed(caching), 'utf8')).toContain('cache');
    expect((await fs.readJson(configPath)).skills).toEqual(edited.skills);
    const lock = await fs.readJson(LOCKFILE_NAME);
    expect(lock.entries[installed(security)]).toBeUndefined();
    expect(lock.entries[installed(caching)].source).toBe(
      `skill:nestjs/${caching}@${ref}`,
    );
  });

  it('verifies accepted version updates against the new release manifests and records new provenance', async () => {
    publishReleases();
    transport.metadata = metadataFor({
      common: '2.9.4',
      workflows: '1.0.2',
      specialists: '1.0.1',
    });
    await writeConfig();

    await runCommand({ yes: true });

    expect(console.error).not.toHaveBeenCalledWith(
      expect.stringContaining('Sync failed'),
      expect.anything(),
    );
    expect(
      await fs.readFile(
        path.join(tempDir, '.claude/skills/common/alpha/SKILL.md'),
        'utf8',
      ),
    ).toContain('alpha-v2.9.4');
    expect(
      await fs.readFile(
        path.join(tempDir, '.claude/skills/common/beta/SKILL.md'),
        'utf8',
      ),
    ).toContain('beta-v2.9.4');
    expect(
      await fs.readFile(
        path.join(tempDir, '.agents/workflows/custom-flow.md'),
        'utf8',
      ),
    ).toContain('workflow-v1.0.2');
    expect(
      await fs.readFile(
        path.join(tempDir, '.claude/agents/reviewer.md'),
        'utf8',
      ),
    ).toContain('specialist-v1.0.1');

    const lock = await fs.readJson(path.join(tempDir, LOCKFILE_NAME));
    expect(lock.sources['skills/common']).toEqual({
      ref: COMMON_NEW,
      commit: COMMON_NEW_COMMIT,
    });
    expect(lock.sources.workflows).toEqual({
      ref: WORKFLOWS_NEW,
      commit: WORKFLOWS_NEW_COMMIT,
    });
    expect(lock.sources.specialists).toEqual({
      ref: SPECIALISTS_NEW,
      commit: SPECIALISTS_NEW_COMMIT,
    });

    // The accepted refs were resolved and their manifests fetched, so assembly
    // verified the new release with its own manifest.
    expect(transport.manifestTags).toContain(COMMON_NEW);
    expect(transport.manifestTags).toContain(WORKFLOWS_NEW);
    expect(transport.manifestTags).toContain(SPECIALISTS_NEW);
  });

  it('still rejects tampered new-release bytes before anything is published', async () => {
    publishReleases({ tamperNewRelease: true });
    transport.metadata = metadataFor({
      common: '2.9.4',
      workflows: '1.0.2',
      specialists: '1.0.1',
    });
    await writeConfig();

    await runCommand({ yes: true });

    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('Sync failed'),
      expect.anything(),
    );
    // The refreshed release manifest — not the stale one — is what rejected the
    // bytes: assert the new tag was fetched and that the rejection names the
    // digest mismatch for the tampered file, so this cannot pass vacuously.
    expect(transport.manifestTags).toContain(COMMON_NEW);
    const loggedOutput = vi
      .mocked(console.log)
      .mock.calls.map((call) => call.join(' '))
      .join('\n');
    expect(loggedOutput).toContain(
      'sha256 does not match release MANIFEST.json',
    );
    expect(loggedOutput).toContain('skills/common/alpha/SKILL.md');
    expect(await fs.pathExists(path.join(tempDir, '.claude/skills'))).toBe(
      false,
    );
    expect(await fs.pathExists(path.join(tempDir, '.agents/workflows'))).toBe(
      false,
    );
    expect(await fs.pathExists(path.join(tempDir, LOCKFILE_NAME))).toBe(false);
  });

  it('does not re-resolve when the user declines the update', async () => {
    publishReleases();
    transport.metadata = metadataFor({
      common: '2.9.4',
      workflows: '1.0.2',
      specialists: '1.0.1',
    });
    await writeConfig();

    // Non-interactive without --yes declines version updates.
    await runCommand();

    expect(
      await fs.readFile(
        path.join(tempDir, '.claude/skills/common/alpha/SKILL.md'),
        'utf8',
      ),
    ).toContain('alpha-v2.9.0');
    expect(
      await fs.pathExists(
        path.join(tempDir, '.claude/skills/common/beta/SKILL.md'),
      ),
    ).toBe(false);
    expect(transport.manifestTags).toEqual([
      COMMON_OLD,
      WORKFLOWS_OLD,
      SPECIALISTS_OLD,
    ]);
    const lock = await fs.readJson(path.join(tempDir, LOCKFILE_NAME));
    expect(lock.sources['skills/common']).toEqual({
      ref: COMMON_OLD,
      commit: COMMON_OLD_COMMIT,
    });
  });

  it('does not re-resolve when no update is available', async () => {
    publishReleases();
    transport.metadata = metadataFor({
      common: '2.9.0',
      workflows: '1.0.0',
      specialists: '1.0.0',
    });
    await writeConfig();

    await runCommand({ yes: true });

    expect(
      await fs.readFile(
        path.join(tempDir, '.claude/skills/common/alpha/SKILL.md'),
        'utf8',
      ),
    ).toContain('alpha-v2.9.0');
    expect(transport.manifestTags).toEqual([
      COMMON_OLD,
      WORKFLOWS_OLD,
      SPECIALISTS_OLD,
    ]);
  });

  it('does not re-resolve or write state in dry-run mode', async () => {
    publishReleases();
    transport.metadata = metadataFor({
      common: '2.9.4',
      workflows: '1.0.2',
      specialists: '1.0.1',
    });
    await writeConfig();

    await runCommand({ dryRun: true, yes: true });

    // Dry run never accepts versions, so one resolution is the whole cost.
    expect(transport.manifestTags).toEqual([
      COMMON_OLD,
      WORKFLOWS_OLD,
      SPECIALISTS_OLD,
    ]);
    expect(await fs.pathExists(path.join(tempDir, '.claude'))).toBe(false);
    expect(await fs.pathExists(path.join(tempDir, LOCKFILE_NAME))).toBe(false);
    const config = await fs.readJson(path.join(tempDir, '.skillsrc'));
    expect(config.skills.common.ref).toBe(COMMON_OLD);
    expect(config.workflows_ref).toBe(WORKFLOWS_OLD);
    expect(config.specialists_ref).toBe(SPECIALISTS_OLD);
  });

  describe('preflight, consent, and command outcome contract', () => {
    const ALPHA = skillMarkdown('alpha', 'alpha-v2.9.0');
    const LICENSE_V1 = 'MIT License\n\nversion one\n';
    const LICENSE_V2 = 'MIT License\n\nversion two\n';
    const PACKAGE_LICENSE_PATH = 'skills/common/alpha/LICENSE';

    const publishOutcomeReleases = (): void => {
      transport.publish(COMMON_OLD, COMMON_OLD_COMMIT, {
        'skills/common/alpha/SKILL.md': ALPHA,
        [PACKAGE_LICENSE_PATH]: LICENSE_V1,
      });
      transport.publish(WORKFLOWS_OLD, WORKFLOWS_OLD_COMMIT, {
        'README.md': '# no workflows here\n',
      });
      transport.publish(SPECIALISTS_OLD, SPECIALISTS_OLD_COMMIT, {
        'README.md': '# no specialists here\n',
      });
      transport.publishManifest(COMMON_OLD, COMMON_OLD_COMMIT);
      transport.publishManifest(WORKFLOWS_OLD, WORKFLOWS_OLD_COMMIT);
      transport.publishManifest(SPECIALISTS_OLD, SPECIALISTS_OLD_COMMIT);
    };

    const writeOutcomeConfig = async (
      skillsRef: string = COMMON_OLD,
    ): Promise<void> => {
      await fs.outputFile(
        path.join(tempDir, '.skillsrc'),
        JSON.stringify(
          {
            registry: 'https://github.com/example/repo',
            agents: [Agent.Claude],
            skills: { common: { ref: skillsRef } },
            workflows: false,
            workflows_ref: WORKFLOWS_OLD,
            specialists_ref: SPECIALISTS_OLD,
            custom_overrides: [],
            mcp: { enabled: false, scope: 'disabled', prompted: true },
          },
          null,
          2,
        ),
      );
    };

    const typedError = (
      kind: 'rate-limited' | 'access-denied',
    ): GithubRequestError =>
      new GithubRequestError({
        kind,
        message: `GitHub request failed (${kind})`,
        endpoint: 'https://api.github.com/repos/example/repo/commits/main',
        authenticated: false,
        status: kind === 'rate-limited' ? 429 : 403,
        ...(kind === 'rate-limited'
          ? {
              rateLimitKind: 'primary' as const,
              resetAt: '2030-01-01T00:00:00.000Z',
            }
          : {}),
      });

    /** Narrows a JSON object without trusting an inline shape assertion. */
    const asRecord = (value: unknown): Record<string, unknown> | null =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? // Object values come from JSON.parse of the command's own output.
          (value as Record<string, unknown>)
        : null;

    const parseEnvelope = (
      stdout: string,
    ): {
      schema_version: unknown;
      kind: unknown;
      code: unknown;
      githubKind: unknown;
    } => {
      const envelope = asRecord(JSON.parse(stdout));
      if (!envelope) throw new Error('stdout is not a JSON object');
      const data = asRecord(envelope.data) ?? {};
      const github = asRecord(data.github);
      return {
        schema_version: envelope.schema_version,
        kind: envelope.kind,
        code: data.code,
        githubKind: github?.kind,
      };
    };

    const captureStdout = async <T>(
      fn: () => Promise<T>,
    ): Promise<{ result: T; stdout: string }> => {
      const chunks: string[] = [];
      const spy = vi
        .spyOn(process.stdout, 'write')
        .mockImplementation((chunk: string | Uint8Array) => {
          chunks.push(String(chunk));
          return true;
        });
      try {
        const result = await fn();
        return { result, stdout: chunks.join('') };
      } finally {
        spy.mockRestore();
      }
    };

    const readProject = async (relativePath: string): Promise<Buffer | null> =>
      (await fs.pathExists(path.join(tempDir, relativePath)))
        ? fs.readFile(path.join(tempDir, relativePath))
        : null;

    const snapshotState = async () => ({
      config: await readProject('.skillsrc'),
      lock: await readProject(LOCKFILE_NAME),
      license: await readProject('.claude/skills/common/alpha/LICENSE'),
      skill: await readProject('.claude/skills/common/alpha/SKILL.md'),
    });

    it('fails with one sync.error envelope on a primary rate limit and preserves installed state', async () => {
      publishOutcomeReleases();
      await writeOutcomeConfig();
      expect((await runCommand()).status).toBe('success');
      const before = await snapshotState();

      transport.failOn('resolveCommit', typedError('rate-limited'));
      const { result, stdout } = await captureStdout(() =>
        runCommand({ json: true, yes: true }),
      );

      expect(result.status).toBe('failure');
      expect(stdout.trim().split('\n')).toHaveLength(1);
      const envelope = parseEnvelope(stdout);
      expect(envelope.schema_version).toBe(1);
      expect(envelope.kind).toBe('sync.error');
      expect(envelope.code).toBe('rate-limited');
      expect(envelope.githubKind).toBe('rate-limited');
      expect(await snapshotState()).toEqual(before);
    });

    it('reports ordinary access denial as access-denied, not throttling', async () => {
      publishOutcomeReleases();
      await writeOutcomeConfig();
      expect((await runCommand()).status).toBe('success');
      const before = await snapshotState();

      transport.failOn('resolveCommit', typedError('access-denied'));
      const { result, stdout } = await captureStdout(() =>
        runCommand({ json: true, yes: true }),
      );

      expect(result.status).toBe('failure');
      expect(parseEnvelope(stdout).code).toBe('access-denied');
      expect(await snapshotState()).toEqual(before);
    });

    it('requires separate attribution consent for changed bytes and publishes only when supplied', async () => {
      publishOutcomeReleases();
      await writeOutcomeConfig();
      expect((await runCommand()).status).toBe('success');
      expect(await readProject('.claude/skills/common/alpha/LICENSE')).toEqual(
        Buffer.from(LICENSE_V1),
      );

      // Same tag and commit, changed LICENSE bytes, honest manifest.
      transport.publish(COMMON_OLD, COMMON_OLD_COMMIT, {
        'skills/common/alpha/SKILL.md': ALPHA,
        [PACKAGE_LICENSE_PATH]: LICENSE_V2,
      });
      transport.publishManifest(COMMON_OLD, COMMON_OLD_COMMIT);
      const before = await snapshotState();

      const denied = await captureStdout(() =>
        runCommand({ json: true, yes: true }),
      );
      expect(denied.result.status).toBe('failure');
      const deniedEnvelope = parseEnvelope(denied.stdout);
      expect(deniedEnvelope.kind).toBe('sync.error');
      expect(deniedEnvelope.code).toBe('attribution-consent-required');
      expect(await snapshotState()).toEqual(before);

      const accepted = await captureStdout(() =>
        runCommand({
          json: true,
          yes: true,
          acceptAttributionChanges: true,
        }),
      );
      expect(accepted.result.status).toBe('success');
      expect(parseEnvelope(accepted.stdout).kind).toBe('sync.result');
      expect(await readProject('.claude/skills/common/alpha/LICENSE')).toEqual(
        Buffer.from(LICENSE_V2),
      );
      const lock = await fs.readJson(path.join(tempDir, LOCKFILE_NAME));
      const record = lock.attributionCatalog.packages['common/alpha'];
      expect(record.files[0].sha256).toBe(sha256(LICENSE_V2));
    });

    it('requires consent for a stripped legacy catalog even when bytes are identical', async () => {
      publishOutcomeReleases();
      await writeOutcomeConfig();
      expect((await runCommand()).status).toBe('success');

      const lockPath = path.join(tempDir, LOCKFILE_NAME);
      const lock = await fs.readJson(lockPath);
      expect(lock.attributionCatalog?.version).toBe(1);
      delete lock.attributionCatalog;
      await fs.writeJson(lockPath, lock, { spaces: 2 });
      const before = await snapshotState();

      const denied = await captureStdout(() =>
        runCommand({ json: true, yes: true }),
      );
      expect(denied.result.status).toBe('failure');
      expect(parseEnvelope(denied.stdout).code).toBe(
        'attribution-consent-required',
      );
      expect(await snapshotState()).toEqual(before);

      const accepted = await runCommand({
        yes: true,
        acceptAttributionChanges: true,
      });
      expect(accepted.status).toBe('success');
      const rewritten = await fs.readJson(lockPath);
      expect(rewritten.attributionCatalog?.version).toBe(1);
      expect(
        rewritten.attributionCatalog.packages['common/alpha'],
      ).toBeDefined();
    });

    it('cancels without publishing when the interactive attribution prompt is declined', async () => {
      publishOutcomeReleases();
      await writeOutcomeConfig();
      expect((await runCommand()).status).toBe('success');

      transport.publish(COMMON_OLD, COMMON_OLD_COMMIT, {
        'skills/common/alpha/SKILL.md': ALPHA,
        [PACKAGE_LICENSE_PATH]: LICENSE_V2,
      });
      transport.publishManifest(COMMON_OLD, COMMON_OLD_COMMIT);
      const before = await snapshotState();

      process.stdin.isTTY = true;
      vi.mocked(inquirer.prompt).mockResolvedValue({ accept: false });

      const outcome = await runCommand({ yes: true });

      expect(outcome.status).toBe('cancelled');
      expect(await snapshotState()).toEqual(before);
    });

    it('persists accepted workflow/specialist pins without dropping root extensions', async () => {
      publishOutcomeReleases();
      await fs.outputFile(
        path.join(tempDir, '.skillsrc'),
        JSON.stringify(
          {
            registry: 'https://github.com/example/repo',
            agents: [Agent.Claude],
            skills: { common: { ref: COMMON_OLD } },
            workflows: false,
            custom_overrides: [],
            x_root_extension: { keep: true },
            mcp: {
              enabled: false,
              scope: 'disabled',
              prompted: true,
              vendor_field: 'keep-mcp',
            },
          },
          null,
          2,
        ),
      );
      // No configured workflow/specialist refs: the resolver pins the
      // advertised releases in memory, and those pins must reach the file.
      transport.metadata = metadataFor({
        common: '2.9.0',
        workflows: '1.0.0',
        specialists: '1.0.0',
      });

      const outcome = await runCommand();
      expect(outcome.status).toBe('success');

      const persisted: unknown = yaml.load(
        await fs.readFile(path.join(tempDir, '.skillsrc'), 'utf8'),
      );
      const root = asRecord(persisted);
      expect(root?.workflows_ref).toBe(WORKFLOWS_OLD);
      expect(root?.specialists_ref).toBe(SPECIALISTS_OLD);
      expect(root?.x_root_extension).toEqual({ keep: true });
      expect(asRecord(root?.mcp)?.vendor_field).toBe('keep-mcp');
    });

    it('persists MCP consent over the immutable baseline and keeps MCP extensions', async () => {
      publishOutcomeReleases();
      await fs.outputFile(
        path.join(tempDir, '.skillsrc'),
        JSON.stringify(
          {
            registry: 'https://github.com/example/repo',
            agents: [Agent.Claude],
            skills: { common: { ref: COMMON_OLD } },
            workflows: false,
            workflows_ref: WORKFLOWS_OLD,
            specialists_ref: SPECIALISTS_OLD,
            custom_overrides: [],
            x_root_extension: { keep: true },
            mcp: {
              enabled: false,
              scope: 'disabled',
              prompted: false,
              vendor_field: 'keep-mcp',
            },
          },
          null,
          2,
        ),
      );

      const outcome = await runCommand({ yes: true });
      expect(outcome.status).toBe('success');

      const persisted: unknown = yaml.load(
        await fs.readFile(path.join(tempDir, '.skillsrc'), 'utf8'),
      );
      const root = asRecord(persisted);
      const mcp = asRecord(root?.mcp);
      expect(mcp?.enabled).toBe(true);
      expect(mcp?.scope).toBe('project');
      expect(mcp?.prompted).toBe(true);
      expect(mcp?.vendor_field).toBe('keep-mcp');
      expect(root?.x_root_extension).toEqual({ keep: true });
    });

    it('refuses a no-lock legacy removal of an installed attribution file before publishing', async () => {
      publishOutcomeReleases();
      await writeOutcomeConfig();
      expect((await runCommand()).status).toBe('success');
      await fs.remove(path.join(tempDir, LOCKFILE_NAME));
      const before = await snapshotState();
      expect(before.license).toEqual(Buffer.from(LICENSE_V1));

      // The selected source no longer ships LICENSE at all.
      transport.publish(COMMON_OLD, 'ab'.repeat(20), {
        'skills/common/alpha/SKILL.md': ALPHA,
      });
      transport.publishManifest(COMMON_OLD, 'ab'.repeat(20));

      const denied = await captureStdout(() =>
        runCommand({ json: true, yes: true }),
      );
      expect(denied.result.status).toBe('failure');
      const envelope = asRecord(JSON.parse(denied.stdout));
      const data = asRecord(envelope?.data) ?? {};
      expect(data.code).toBe('attribution-consent-required');
      const details = asRecord(data.details) ?? {};
      const variants = Array.isArray(details.installedOnly)
        ? details.installedOnly
        : [];
      const licenseVariant = asRecord(
        variants.find(
          (variant) =>
            asRecord(variant)?.name === 'LICENSE' &&
            String(asRecord(variant)?.path).endsWith(
              '.claude/skills/common/alpha/LICENSE',
            ),
        ),
      );
      expect(licenseVariant?.sha256).toBe(sha256(LICENSE_V1));
      expect(licenseVariant?.packageId).toBe('common/alpha');
      expect(await snapshotState()).toEqual(before);
      expect(await fs.pathExists(path.join(tempDir, LOCKFILE_NAME))).toBe(
        false,
      );
    });

    it('refuses a no-lock legacy rename and keeps both installed copies explicit', async () => {
      publishOutcomeReleases();
      await writeOutcomeConfig();
      expect((await runCommand()).status).toBe('success');
      await fs.remove(path.join(tempDir, LOCKFILE_NAME));
      const before = await snapshotState();

      // The selected source renames LICENSE to LICENSE.md with identical bytes.
      transport.publish(COMMON_OLD, 'cd'.repeat(20), {
        'skills/common/alpha/SKILL.md': ALPHA,
        'skills/common/alpha/LICENSE.md': LICENSE_V1,
      });
      transport.publishManifest(COMMON_OLD, 'cd'.repeat(20));

      const denied = await captureStdout(() =>
        runCommand({ json: true, yes: true }),
      );
      expect(denied.result.status).toBe('failure');
      const envelope = asRecord(JSON.parse(denied.stdout));
      const data = asRecord(envelope?.data) ?? {};
      expect(data.code).toBe('attribution-consent-required');
      const details = asRecord(data.details) ?? {};
      const variants = Array.isArray(details.installedOnly)
        ? details.installedOnly
        : [];
      expect(
        variants.some((variant) => asRecord(variant)?.name === 'LICENSE'),
      ).toBe(true);
      const packages = Array.isArray(details.packages) ? details.packages : [];
      expect(
        packages.some((item) => asRecord(item)?.packageId === 'common/alpha'),
      ).toBe(true);
      expect(await snapshotState()).toEqual(before);
    });

    it('does not report a preserved override as a removal and keeps its provenance', async () => {
      publishOutcomeReleases();
      await writeOutcomeConfig();
      expect((await runCommand()).status).toBe('success');
      const lockBefore = await fs.readJson(path.join(tempDir, LOCKFILE_NAME));
      expect(
        lockBefore.attributionCatalog.packages['common/alpha'].files[0].name,
      ).toBe('LICENSE');
      const licenseBefore = await readProject(
        '.claude/skills/common/alpha/LICENSE',
      );

      // The user now overrides the installed attribution destination.
      const configPath = path.join(tempDir, '.skillsrc');
      const config = asRecord(
        JSON.parse(await fs.readFile(configPath, 'utf8')),
      );
      await fs.outputFile(
        configPath,
        JSON.stringify(
          {
            ...config,
            custom_overrides: ['.claude/skills/common/alpha/LICENSE'],
          },
          null,
          2,
        ),
      );
      vi.mocked(console.error).mockClear();

      const outcome = await runCommand({ json: true, yes: true });

      expect(outcome.status).toBe('success');
      const stderrText = vi.mocked(console.error).mock.calls.flat().join('\n');
      expect(stderrText).not.toContain('Attribution changes require consent');
      expect(await readProject('.claude/skills/common/alpha/LICENSE')).toEqual(
        licenseBefore,
      );
      const lockAfter = await fs.readJson(path.join(tempDir, LOCKFILE_NAME));
      const record = lockAfter.attributionCatalog.packages['common/alpha'];
      expect(record.files[0].name).toBe('LICENSE');
      expect(record.files[0].sha256).toBe(sha256(LICENSE_V1));
      expect(record.files[0].destinations[0].path).toBe(
        '.claude/skills/common/alpha/LICENSE',
      );
    });

    it('previews both origins and the installed digest for an unqualified legacy file', async () => {
      publishOutcomeReleases();
      await writeOutcomeConfig();
      expect((await runCommand()).status).toBe('success');

      // The installed copy no longer matches its recorded digest, so the
      // previous origin can no longer be qualified; the actual bytes remain
      // evidence and must be shown.
      const editedLicense = `${LICENSE_V1}locally edited\n`;
      await fs.outputFile(
        path.join(tempDir, '.claude/skills/common/alpha/LICENSE'),
        editedLicense,
      );
      vi.mocked(console.error).mockClear();

      const denied = await captureStdout(() =>
        runCommand({ json: true, yes: true }),
      );
      expect(denied.result.status).toBe('failure');

      const stderrText = vi.mocked(console.error).mock.calls.flat().join('\n');
      expect(stderrText).toContain('old: unknown origin');
      expect(stderrText).toContain('unchanged LICENSE');
      expect(stderrText).toContain('installed: claude:');
      expect(stderrText).toContain('sha256=');

      const envelope = asRecord(JSON.parse(denied.stdout));
      const data = asRecord(envelope?.data) ?? {};
      const details = asRecord(data.details) ?? {};
      const packages = Array.isArray(details.packages) ? details.packages : [];
      const alpha = asRecord(
        packages.find((item) => asRecord(item)?.packageId === 'common/alpha'),
      );
      const files = Array.isArray(alpha?.files) ? alpha.files : [];
      const license = asRecord(
        files.find((file) => asRecord(file)?.name === 'LICENSE'),
      );
      expect(license?.previous).toBeNull();
      expect(license?.previousSha256).toBe(sha256(LICENSE_V1));
      expect(asRecord(license?.planned)?.resolvedCommit).toBe(
        COMMON_OLD_COMMIT,
      );
      const installed = Array.isArray(license?.installed)
        ? license.installed
        : [];
      expect(asRecord(installed[0])?.sha256).toBe(sha256(editedLicense));
    });

    it('keeps .skillsrc bytes identical when a run changes no configuration', async () => {
      publishOutcomeReleases();
      await writeOutcomeConfig();
      const configBefore = await readProject('.skillsrc');
      expect((await runCommand()).status).toBe('success');
      expect(await readProject('.skillsrc')).toEqual(configBefore);
    });

    it('preserves unrelated root, category and MCP extension fields on an accepted update', async () => {
      publishOutcomeReleases();
      await fs.outputFile(
        path.join(tempDir, '.skillsrc'),
        JSON.stringify(
          {
            registry: 'https://github.com/example/repo',
            agents: [Agent.Claude],
            skills: {
              common: { ref: COMMON_OLD, custom_category_field: 'keep-me' },
            },
            x_root_extension: { keep: true },
            workflows: false,
            workflows_ref: WORKFLOWS_OLD,
            specialists_ref: SPECIALISTS_OLD,
            custom_overrides: [],
            mcp: {
              enabled: false,
              scope: 'disabled',
              prompted: true,
              vendor_field: 'keep-mcp',
            },
          },
          null,
          2,
        ),
      );
      expect((await runCommand()).status).toBe('success');

      transport.publish(COMMON_NEW, COMMON_NEW_COMMIT, {
        'skills/common/alpha/SKILL.md': skillMarkdown('alpha', 'alpha-v2.9.4'),
        [PACKAGE_LICENSE_PATH]: LICENSE_V1,
      });
      transport.publishManifest(COMMON_NEW, COMMON_NEW_COMMIT);
      transport.metadata = metadataFor({
        common: '2.9.4',
        workflows: '1.0.0',
        specialists: '1.0.0',
      });

      const outcome = await runCommand({
        yes: true,
        acceptAttributionChanges: true,
      });
      expect(outcome.status).toBe('success');

      const persisted = await fs.readFile(
        path.join(tempDir, '.skillsrc'),
        'utf8',
      );
      const parsed: unknown = yaml.load(persisted);
      const root = asRecord(parsed);
      expect(root?.x_root_extension).toEqual({ keep: true });
      expect(asRecord(root?.mcp)?.vendor_field).toBe('keep-mcp');
      const skills = asRecord(root?.skills);
      expect(asRecord(skills?.common)?.custom_category_field).toBe('keep-me');
      expect(asRecord(skills?.common)?.ref).toBe(COMMON_NEW);
    });

    it('refuses an origin-only attribution transition under ordinary --yes and preserves state', async () => {
      publishOutcomeReleases();
      await writeOutcomeConfig();
      expect((await runCommand()).status).toBe('success');
      const licenseBefore = await readProject(
        '.claude/skills/common/alpha/LICENSE',
      );
      expect(licenseBefore).toEqual(Buffer.from(LICENSE_V1));

      // Same LICENSE bytes, new ref and commit: origin-only change.
      transport.publish(COMMON_NEW, COMMON_NEW_COMMIT, {
        'skills/common/alpha/SKILL.md': skillMarkdown('alpha', 'alpha-v2.9.4'),
        [PACKAGE_LICENSE_PATH]: LICENSE_V1,
      });
      transport.publishManifest(COMMON_NEW, COMMON_NEW_COMMIT);
      transport.metadata = metadataFor({
        common: '2.9.4',
        workflows: '1.0.0',
        specialists: '1.0.0',
      });
      const before = await snapshotState();

      const denied = await captureStdout(() =>
        runCommand({ json: true, yes: true }),
      );
      expect(denied.result.status).toBe('failure');
      expect(parseEnvelope(denied.stdout).code).toBe(
        'attribution-consent-required',
      );
      expect(await snapshotState()).toEqual(before);

      const accepted = await runCommand({
        yes: true,
        acceptAttributionChanges: true,
      });
      expect(accepted.status).toBe('success');
      expect(await readProject('.claude/skills/common/alpha/LICENSE')).toEqual(
        Buffer.from(LICENSE_V1),
      );
      const lock = await fs.readJson(path.join(tempDir, LOCKFILE_NAME));
      expect(lock.sources['skills/common']).toEqual({
        ref: COMMON_NEW,
        commit: COMMON_NEW_COMMIT,
      });
      expect(
        lock.attributionCatalog.packages['common/alpha'].requestedRef,
      ).toBe(COMMON_NEW);
      expect(
        lock.attributionCatalog.packages['common/alpha'].resolvedCommit,
      ).toBe(COMMON_NEW_COMMIT);
    });

    it('refuses publication when .skillsrc changes during preflight, before any managed write', async () => {
      publishOutcomeReleases();
      await writeOutcomeConfig();
      const configPath = path.join(tempDir, '.skillsrc');

      transport.onGetRepoTree = async () => {
        const current: unknown = JSON.parse(
          await fs.readFile(configPath, 'utf8'),
        );
        const record = asRecord(current) ?? {};
        await fs.outputFile(
          configPath,
          JSON.stringify({ ...record, edited_during_sync: true }, null, 2),
        );
      };

      const preflightRun = await captureStdout(() =>
        runCommand({ json: true }),
      );
      expect(preflightRun.result.status).toBe('failure');
      expect(parseEnvelope(preflightRun.stdout).code).toBe('config-invalid');

      const editedRaw = await fs.readFile(configPath, 'utf8');
      const edited: unknown = JSON.parse(editedRaw);
      expect(asRecord(edited)?.edited_during_sync).toBe(true);
      expect(await fs.pathExists(path.join(tempDir, '.claude'))).toBe(false);
      expect(await fs.pathExists(path.join(tempDir, LOCKFILE_NAME))).toBe(
        false,
      );
    });
  });
});

describe('SyncCommand category selection — Unity and C#', () => {
  const REPO_ROOT = path.resolve(__dirname, '../../../..');
  const UNITY_SKILLS = [
    'unity-core',
    'unity-lifecycle',
    'unity-performance',
    'unity-serialization-assets',
    'unity-testing-builds',
  ];
  let tempDir: string;
  let originalCwd: string;
  let originalHome: string | undefined;
  let originalUserProfile: string | undefined;
  let originalSkillsProjectRoot: string | undefined;
  let originalIsTTYDescriptor: PropertyDescriptor | undefined;
  let transport: FakeRegistryTransport;
  const registryMetadata = async (): Promise<string> => {
    const raw = JSON.parse(
      await fs.readFile(path.join(REPO_ROOT, 'skills/metadata.json'), 'utf8'),
    ) as {
      categories: Record<string, unknown>;
      releases?: Record<string, unknown>;
    };
    // This fixture selects skill categories only. Remove release pins for
    // specialists and workflows so the run does not fetch unrelated sources
    // or rewrite root pins in .skillsrc.
    delete raw.categories.specialists;
    delete raw.releases;
    return JSON.stringify(raw);
  };

  const refFor = (metadataText: string, category: string): string => {
    const meta = JSON.parse(metadataText) as {
      categories: Record<string, { version: string; tag_prefix: string }>;
    };
    const entry = meta.categories[category];
    return `${entry.tag_prefix}${entry.version}`;
  };

  const readPackageFiles = async (
    category: string,
  ): Promise<Record<string, string>> => {
    const files: Record<string, string> = {};
    const walk = async (dir: string): Promise<void> => {
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(full);
          continue;
        }
        const rel = path.relative(REPO_ROOT, full).split(path.sep).join('/');
        // Match the installable package contract: evals are repository
        // evidence, not mirrored skill resources.
        if (rel.split('/').includes('evals')) continue;
        files[rel] = await fs.readFile(full, 'utf8');
      }
    };
    await walk(path.join(REPO_ROOT, 'skills', category));
    return files;
  };

  const publishCategory = async (
    category: string,
    ref: string,
    commit: string,
  ): Promise<Record<string, string>> => {
    const files = await readPackageFiles(category);
    transport.publish(ref, commit, files);
    transport.publishManifest(ref, commit);
    return files;
  };

  const publishDefaultBranch = (): void => {
    transport.publish('trunk', 'f'.repeat(40), {});
  };

  const writeConfig = async (
    categories: string[],
  ): Promise<Record<string, { ref: string }>> => {
    const metadataText = await registryMetadata();
    const skills = Object.fromEntries(
      categories.map((category) => [
        category,
        { ref: refFor(metadataText, category) },
      ]),
    );
    await fs.outputFile(
      path.join(tempDir, '.skillsrc'),
      JSON.stringify(
        {
          registry: 'https://github.com/example/repo',
          agents: [Agent.Claude],
          skills_mode: 'explicit',
          skills,
          workflows: false,
          mcp: { enabled: false, scope: 'disabled', prompted: true },
          custom_overrides: [],
        },
        null,
        2,
      ),
    );
    await fs.outputFile(
      path.join(tempDir, 'AGENTS.md'),
      '# Consumer\n\n<!-- SKILLS_INDEX_START -->\n\n<!-- SKILLS_INDEX_END -->\n',
    );
    return skills;
  };

  const runCommand = async (): Promise<SyncOutcome> => {
    const command = new SyncCommand(
      new ConfigService(),
      new DetectionService(),
      new SyncService(transport as unknown as GithubService),
    );
    return command.run({ yes: true });
  };

  const assertInstalledBytes = async (
    files: Record<string, string>,
  ): Promise<void> => {
    for (const [rel, content] of Object.entries(files)) {
      const installed = path.join(
        tempDir,
        '.claude/skills',
        rel.replace(/^skills\//, ''),
      );
      expect(await fs.pathExists(installed), rel).toBe(true);
      // A Windows checkout may rewrite text fixtures to CRLF: copied bodies
      // keep that, generated indexes are always LF. Compare EOL-independently.
      const normalizeEol = (text: string) => text.replace(/\r\n/g, '\n');
      expect(normalizeEol(await fs.readFile(installed, 'utf8')), rel).toBe(
        normalizeEol(content),
      );
    }
  };

  const rendered = (result: {
    content: Array<{ type: string; text: string }>;
  }): string => result.content.map((part) => part.text).join('\n');

  /**
   * Resolve the disposable consumer through the MCP's own config resolver and
   * load the installed package with no metadata.json, exactly as an MCP host
   * without a sync-time metadata file would.
   */
  const loadConsumerPackage = async () => {
    const inheritedProjectRoot = process.env.SKILLS_PROJECT_ROOT;
    let resolved: ResolvedConfig;
    try {
      // The MCP host's environment must not redirect this disposable consumer.
      delete process.env.SKILLS_PROJECT_ROOT;
      resolved = await resolveConfig();
    } finally {
      if (inheritedProjectRoot === undefined) {
        delete process.env.SKILLS_PROJECT_ROOT;
      } else {
        process.env.SKILLS_PROJECT_ROOT = inheritedProjectRoot;
      }
    }

    expect(resolved.setup).toEqual({ kind: 'ready' });
    const skillsDir = resolved.skillsDir;
    if (!skillsDir)
      throw new Error('consumer skills directory did not resolve');
    expect(await fs.realpath(skillsDir)).toBe(
      await fs.realpath(path.join(tempDir, '.claude/skills')),
    );
    expect(resolved.metadataPath).toBeUndefined();

    const index = new SkillIndex(skillsDir);
    await index.load();
    const context = {
      projectRoot: resolved.projectRoot,
      index,
      tracker: new SessionTracker(),
      setup: resolved.setup,
      policy: loadPolicyView(resolved.projectRoot),
    };
    return { index, context };
  };
  const restoreEnv = (name: string, value: string | undefined): void => {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  };

  const readConfigSkills = async (): Promise<
    Record<string, { ref: string }>
  > => {
    const parsed: unknown = yaml.load(
      await fs.readFile(path.join(tempDir, '.skillsrc'), 'utf8'),
    );
    if (!parsed || typeof parsed !== 'object' || !('skills' in parsed)) {
      throw new Error('.skillsrc did not contain a skills object');
    }
    return parsed.skills as Record<string, { ref: string }>;
  };
  const assertCategoryConfigAndInstalledBytes = async (
    expectedSkills: Record<string, { ref: string }>,
    priorRef: string,
    priorIds: string[],
    priorBody: Buffer,
  ): Promise<void> => {
    const skillsAfter = await readConfigSkills();
    expect(skillsAfter).toEqual(expectedSkills);
    expect(skillsAfter.typescript?.ref).toBe(priorRef);
    const priorInstalled = path.join(tempDir, '.claude/skills/typescript');
    expect((await fs.readdir(priorInstalled)).sort()).toEqual(priorIds);
    const bodyAfter = await fs.readFile(
      path.join(priorInstalled, 'typescript-language/SKILL.md'),
    );
    expect(bodyAfter.equals(priorBody)).toBe(true);
  };

  beforeEach(async () => {
    originalCwd = process.cwd();
    originalHome = process.env.HOME;
    originalUserProfile = process.env.USERPROFILE;
    originalIsTTYDescriptor = Object.getOwnPropertyDescriptor(
      process.stdin,
      'isTTY',
    );
    process.stdin.isTTY = false;
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ags-sync-unity-'));
    process.chdir(tempDir);
    process.env.HOME = tempDir;
    process.env.USERPROFILE = tempDir;
    originalSkillsProjectRoot = process.env.SKILLS_PROJECT_ROOT;
    transport = new FakeRegistryTransport();
    transport.metadata = await registryMetadata();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    restoreEnv('HOME', originalHome);
    restoreEnv('USERPROFILE', originalUserProfile);
    restoreEnv('SKILLS_PROJECT_ROOT', originalSkillsProjectRoot);
    if (originalIsTTYDescriptor) {
      Object.defineProperty(process.stdin, 'isTTY', originalIsTTYDescriptor);
    } else {
      Reflect.deleteProperty(process.stdin, 'isTTY');
    }
    await fs.remove(tempDir);
    vi.restoreAllMocks();
  });
  it('installs C# bodies and references without installing Unity for a C#-only selection', async () => {
    const metadataText = await registryMetadata();
    const csharpFiles = await publishCategory(
      'csharp',
      refFor(metadataText, 'csharp'),
      '1'.repeat(40),
    );
    publishDefaultBranch();
    const skillsBefore = await writeConfig(['csharp']);

    const outcome = await runCommand();

    expect(outcome.status).toBe('success');
    await assertInstalledBytes(csharpFiles);
    expect(
      await fs.pathExists(path.join(tempDir, '.claude/skills/unity')),
    ).toBe(false);
    for (const skill of UNITY_SKILLS) {
      expect(
        await fs.pathExists(
          path.join(tempDir, '.claude/skills/unity', skill, 'SKILL.md'),
        ),
        skill,
      ).toBe(false);
    }

    const csharpIndex = await fs.readFile(
      path.join(tempDir, '.claude/skills/csharp/_INDEX.md'),
      'utf8',
    );
    expect(csharpIndex).toContain('csharp-language');
    expect(csharpIndex).toContain('`**/*.cs`');

    const agents = await fs.readFile(path.join(tempDir, 'AGENTS.md'), 'utf8');
    const csRow = agents.split('\n').find((line) => line.includes('`*.cs`'));
    expect(csRow).toBeDefined();
    expect(csRow).toContain('<SKILLS>/csharp/_INDEX.md');
    expect(csRow).not.toContain('unity/_INDEX.md');
    expect(agents).not.toContain('unity/_INDEX.md');

    expect(await readConfigSkills()).toEqual(skillsBefore);
    expect(Object.keys(await readConfigSkills())).toEqual(['csharp']);
  });

  it('preserves a synced category when adding C# and Unity selections', async () => {
    const metadataText = await registryMetadata();
    await publishCategory(
      'typescript',
      refFor(metadataText, 'typescript'),
      '3'.repeat(40),
    );
    await publishCategory(
      'csharp',
      refFor(metadataText, 'csharp'),
      '1'.repeat(40),
    );
    await publishCategory(
      'unity',
      refFor(metadataText, 'unity'),
      '2'.repeat(40),
    );
    publishDefaultBranch();

    // Seed and sync an existing category as the working configuration.
    const seededSkills = await writeConfig(['typescript']);
    const seedOutcome = await runCommand();
    expect(seedOutcome.status).toBe('success');
    const persistedSeedSkills = await readConfigSkills();
    expect(persistedSeedSkills).toEqual(seededSkills);

    const priorRef = persistedSeedSkills.typescript.ref;
    const priorInstalled = path.join(tempDir, '.claude/skills/typescript');
    const priorIds = (await fs.readdir(priorInstalled)).sort();
    const priorBody = await fs.readFile(
      path.join(priorInstalled, 'typescript-language/SKILL.md'),
    );

    // Add C#/Unity while keeping the ref that actually persisted after seeding.
    const skillsBefore = await writeConfig(['typescript', 'csharp', 'unity']);
    expect(skillsBefore.typescript).toEqual(persistedSeedSkills.typescript);

    const outcome = await runCommand();

    expect(outcome.status).toBe('success');
    await assertCategoryConfigAndInstalledBytes(
      skillsBefore,
      priorRef,
      priorIds,
      priorBody,
    );
  });

  it('installs and serves a clean C#/Unity selection through the metadata-free consumer', async () => {
    const metadataText = await registryMetadata();
    const csharpFiles = await publishCategory(
      'csharp',
      refFor(metadataText, 'csharp'),
      '1'.repeat(40),
    );
    const unityFiles = await publishCategory(
      'unity',
      refFor(metadataText, 'unity'),
      '2'.repeat(40),
    );
    publishDefaultBranch();
    const skillsBefore = await writeConfig(['csharp', 'unity']);

    const outcome = await runCommand();

    expect(outcome.status).toBe('success');
    await assertInstalledBytes(csharpFiles);
    await assertInstalledBytes(unityFiles);
    expect(await readConfigSkills()).toEqual(skillsBefore);

    const csharpIndex = await fs.readFile(
      path.join(tempDir, '.claude/skills/csharp/_INDEX.md'),
      'utf8',
    );
    expect(csharpIndex).toContain('csharp-language');
    expect(csharpIndex).toContain('`**/*.cs`');

    const unityIndex = await fs.readFile(
      path.join(tempDir, '.claude/skills/unity/_INDEX.md'),
      'utf8',
    );
    expect(unityIndex).toContain('unity-serialization-assets');
    expect(unityIndex).toContain('`**/Assets/**/*.meta`');
    expect(unityIndex).toContain('`**/ProjectSettings/ProjectVersion.txt`');
    expect(unityIndex).toContain('unity-lifecycle');
    expect(unityIndex).not.toContain('.cs`');

    const agents = await fs.readFile(path.join(tempDir, 'AGENTS.md'), 'utf8');
    const csRow = agents.split('\n').find((line) => line.includes('`*.cs`'));
    expect(csRow).toContain('<SKILLS>/csharp/_INDEX.md');
    expect(csRow).not.toContain('unity/_INDEX.md');
    const unityRow = agents
      .split('\n')
      .find((line) => line.includes('unity/_INDEX.md'));
    expect(unityRow).toContain('`*.prefab`');
    expect(unityRow).toContain('`*.asmdef`');

    // An inherited host setting points elsewhere; lookup must still resolve
    // this consumer and restore the effective host environment afterward.
    const hostileRoot = path.join(tempDir, 'hostile-root');
    await fs.ensureDir(hostileRoot);
    process.env.SKILLS_PROJECT_ROOT = hostileRoot;
    const { index, context } = await loadConsumerPackage();
    expect(process.env.SKILLS_PROJECT_ROOT).toBe(hostileRoot);
    expect(index.listCategories().sort()).toEqual(['csharp', 'unity']);
    expect(index.getRouting().cs).toEqual(['csharp']);

    const csOutput = rendered(
      await loadSkillsForFiles({ files: ['src/Service.cs'] }, context),
    );
    expect(csOutput).toContain('<!-- skill: csharp/csharp-language');
    expect(csOutput).toContain('# C# Language Patterns');
    expect(csOutput).not.toContain('<!-- skill: unity/');

    const prefabOutput = rendered(
      await loadSkillsForFiles({ files: ['Assets/Player.prefab'] }, context),
    );
    expect(prefabOutput).toContain(
      '<!-- skill: unity/unity-serialization-assets',
    );
    expect(prefabOutput).toContain('# Unity Serialization and Assets');
    expect(prefabOutput).not.toContain('<!-- skill: csharp/');

    const asmdefOutput = rendered(
      await loadSkillsForFiles({ files: ['Assets/Game.asmdef'] }, context),
    );
    expect(asmdefOutput).toContain('<!-- skill: unity/unity-testing-builds');
    expect(asmdefOutput).toContain('# Unity Testing and Builds');

    const lifecycleOutput = rendered(
      await loadSkillsForKeywords({ keywords: ['Unity lifecycle'] }, context),
    );
    expect(lifecycleOutput).toContain('<!-- skill: unity/unity-lifecycle');
    expect(lifecycleOutput).toContain('# Unity Lifecycle and Session State');

    for (const term of ['testing', 'build', 'profiling']) {
      const genericOutput = rendered(
        await loadSkillsForKeywords({ keywords: [term] }, context),
      );
      expect(genericOutput, term).not.toContain('<!-- skill: unity/');
    }
  });
});

describe('SyncCommand installed keyword routing — MongoDB and object storage', () => {
  const REPO_ROOT = path.resolve(__dirname, '../../../..');
  const DATABASE_CATEGORY = 'database';
  const DATA_ARCHITECTURE_CATEGORY = 'system-design';
  const GO_CATEGORY = 'golang';
  const MONGODB = {
    category: DATABASE_CATEGORY,
    id: 'database-mongodb',
    path: 'skills/database/database-mongodb/SKILL.md',
    key: 'database/database-mongodb',
  } as const;
  const DATA_ARCHITECTURE = {
    category: DATA_ARCHITECTURE_CATEGORY,
    id: 'system-design-data-architecture',
    path: 'skills/system-design/system-design-data-architecture/SKILL.md',
    key: 'system-design/system-design-data-architecture',
  } as const;
  const GO_API_KEY = 'golang/golang-api-server';

  let tempDir: string;
  let originalCwd: string;
  let originalHome: string | undefined;
  let originalUserProfile: string | undefined;
  let originalSkillsProjectRoot: string | undefined;
  let originalIsTTYDescriptor: PropertyDescriptor | undefined;
  let transport: FakeRegistryTransport;

  const registryMetadata = async (): Promise<string> => {
    const raw = JSON.parse(
      await fs.readFile(path.join(REPO_ROOT, 'skills/metadata.json'), 'utf8'),
    ) as {
      categories: Record<string, unknown>;
      releases?: Record<string, unknown>;
    };
    delete raw.categories.specialists;
    delete raw.releases;
    return JSON.stringify(raw);
  };

  const refFor = (metadataText: string, category: string): string => {
    const meta = JSON.parse(metadataText) as {
      categories: Record<string, { version: string; tag_prefix: string }>;
    };
    const entry = meta.categories[category];
    return `${entry.tag_prefix}${entry.version}`;
  };

  const readPackageFiles = async (
    category: string,
  ): Promise<Record<string, string>> => {
    const files: Record<string, string> = {};
    const walk = async (dir: string): Promise<void> => {
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(full);
          continue;
        }
        const rel = path.relative(REPO_ROOT, full).split(path.sep).join('/');
        // Evals are repository evidence, not mirrored skill resources.
        if (rel.split('/').includes('evals')) continue;
        files[rel] = await fs.readFile(full, 'utf8');
      }
    };
    await walk(path.join(REPO_ROOT, 'skills', category));
    return files;
  };

  const publishCategory = async (
    category: string,
    ref: string,
    commit: string,
  ): Promise<Record<string, string>> => {
    const files = await readPackageFiles(category);
    transport.publish(ref, commit, files);
    transport.publishManifest(ref, commit);
    return files;
  };

  const publishDefaultBranch = (): void => {
    transport.publish('trunk', 'f'.repeat(40), {});
  };

  const writeConfig = async (
    categories: string[],
    agents: Agent[] = [Agent.Claude],
  ): Promise<void> => {
    const metadataText = await registryMetadata();
    const skills = Object.fromEntries(
      categories.map((category) => [
        category,
        { ref: refFor(metadataText, category) },
      ]),
    );
    await fs.outputFile(
      path.join(tempDir, '.skillsrc'),
      JSON.stringify(
        {
          registry: 'https://github.com/example/repo',
          agents,
          skills_mode: 'explicit',
          skills,
          workflows: false,
          mcp: { enabled: false, scope: 'disabled', prompted: true },
          custom_overrides: [],
        },
        null,
        2,
      ),
    );
    await fs.outputFile(
      path.join(tempDir, 'AGENTS.md'),
      '# Consumer\n\n<!-- SKILLS_INDEX_START -->\n\n<!-- SKILLS_INDEX_END -->\n',
    );
  };

  const runCommand = async (): Promise<SyncOutcome> => {
    const command = new SyncCommand(
      new ConfigService(),
      new DetectionService(),
      new SyncService(transport as unknown as GithubService),
    );
    return command.run({ yes: true });
  };

  /** Install the routing-relevant categories into a clean temporary consumer. */
  const installFixture = async (
    categories: string[] = [
      DATABASE_CATEGORY,
      DATA_ARCHITECTURE_CATEGORY,
      GO_CATEGORY,
    ],
    agents: Agent[] = [Agent.Claude],
  ): Promise<void> => {
    const metadataText = await registryMetadata();
    for (const [index, category] of categories.entries()) {
      await publishCategory(
        category,
        refFor(metadataText, category),
        String(index + 1).repeat(40),
      );
    }
    publishDefaultBranch();
    await writeConfig(categories, agents);

    const outcome = await runCommand();
    expect(outcome.status).toBe('success');
  };

  /**
   * Resolve the disposable consumer through the MCP's own config resolver and
   * load the installed package with no metadata.json, exactly as an MCP host
   * without a sync-time metadata file would.
   */
  const loadConsumerPackage = async () => {
    const inheritedProjectRoot = process.env.SKILLS_PROJECT_ROOT;
    let resolved: ResolvedConfig;
    try {
      delete process.env.SKILLS_PROJECT_ROOT;
      resolved = await resolveConfig();
    } finally {
      if (inheritedProjectRoot === undefined) {
        delete process.env.SKILLS_PROJECT_ROOT;
      } else {
        process.env.SKILLS_PROJECT_ROOT = inheritedProjectRoot;
      }
    }

    expect(resolved.setup).toEqual({ kind: 'ready' });
    const skillsDir = resolved.skillsDir;
    if (!skillsDir)
      throw new Error('consumer skills directory did not resolve');
    expect(await fs.realpath(skillsDir)).toBe(
      await fs.realpath(path.join(tempDir, '.claude/skills')),
    );
    expect(resolved.metadataPath).toBeUndefined();

    const index = new SkillIndex(skillsDir);
    await index.load();
    const context = {
      projectRoot: resolved.projectRoot,
      index,
      tracker: new SessionTracker(),
      setup: resolved.setup,
      policy: loadPolicyView(resolved.projectRoot),
    };
    return { index, context };
  };

  const rendered = (result: ToolResult): string =>
    result.content.map((part) => part.text).join('\n');

  /** Split rendered skill blocks into canonical id → delivered body. */
  const blocksFrom = (output: string): Map<string, string> => {
    const blocks = new Map<string, string>();
    for (const block of output.split('\n\n---\n\n')) {
      const header = /^<!-- skill: (\S+) \| matched: .* -->\n([\s\S]*)$/.exec(
        block,
      );
      if (header) blocks.set(header[1], header[2]);
    }
    return blocks;
  };

  const lookupBlocks = async (
    context: ToolContext,
    keywords: string[],
  ): Promise<Map<string, string>> => {
    const result = await loadSkillsForKeywords({ keywords }, context);
    return blocksFrom(rendered(result));
  };

  const installedBody = (skill: {
    category: string;
    id: string;
  }): Promise<string> =>
    fs.readFile(
      path.join(
        tempDir,
        '.claude/skills',
        skill.category,
        skill.id,
        'SKILL.md',
      ),
      'utf8',
    );

  const restoreEnv = (name: string, value: string | undefined): void => {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  };

  beforeEach(async () => {
    originalCwd = process.cwd();
    originalHome = process.env.HOME;
    originalUserProfile = process.env.USERPROFILE;
    originalIsTTYDescriptor = Object.getOwnPropertyDescriptor(
      process.stdin,
      'isTTY',
    );
    process.stdin.isTTY = false;
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ags-sync-routing-'));
    process.chdir(tempDir);
    process.env.HOME = tempDir;
    process.env.USERPROFILE = tempDir;
    originalSkillsProjectRoot = process.env.SKILLS_PROJECT_ROOT;
    transport = new FakeRegistryTransport();
    transport.metadata = await registryMetadata();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    restoreEnv('HOME', originalHome);
    restoreEnv('USERPROFILE', originalUserProfile);
    restoreEnv('SKILLS_PROJECT_ROOT', originalSkillsProjectRoot);
    if (originalIsTTYDescriptor) {
      Object.defineProperty(process.stdin, 'isTTY', originalIsTTYDescriptor);
    } else {
      Reflect.deleteProperty(process.stdin, 'isTTY');
    }
    await fs.remove(tempDir);
    vi.restoreAllMocks();
  });

  it('MongoDB installed keyword routing', async () => {
    await installFixture();
    const { context } = await loadConsumerPackage();
    const installed = await installedBody(MONGODB);

    for (const term of ['mongodb', 'MongoDB', 'mongo']) {
      const blocks = await lookupBlocks(context, [term]);
      expect(blocks.get(MONGODB.key), term).toBe(installed);
    }
    for (const term of ['database', 'sql']) {
      const blocks = await lookupBlocks(context, [term]);
      expect(blocks.has(MONGODB.key), term).toBe(false);
    }
    const go = await lookupBlocks(context, ['gin context']);
    expect(go.has(GO_API_KEY)).toBe(true);
    expect(go.has(DATA_ARCHITECTURE.key)).toBe(false);
  });

  it('object storage installed keyword routing', async () => {
    await installFixture();
    const { context } = await loadConsumerPackage();
    const installed = await installedBody(DATA_ARCHITECTURE);

    for (const term of ['s3 lifecycle', 'object storage lifecycle']) {
      const blocks = await lookupBlocks(context, [term]);
      expect(blocks.get(DATA_ARCHITECTURE.key), term).toBe(installed);
    }
    for (const term of ['s3', 'storage', 'cost']) {
      const blocks = await lookupBlocks(context, [term]);
      expect(blocks.has(DATA_ARCHITECTURE.key), term).toBe(false);
    }
    const go = await lookupBlocks(context, ['gin context']);
    expect(go.has(GO_API_KEY)).toBe(true);
    expect(go.has(DATA_ARCHITECTURE.key)).toBe(false);
  });

  describe('repository-aware routing baseline', () => {
    const TYPESCRIPT = {
      key: 'typescript/typescript-language',
    } as const;
    const NESTJS = {
      key: 'nestjs/nestjs-configuration',
    } as const;

    const fileRouting = async (filename: string): Promise<string[]> => {
      const { context } = await loadConsumerPackage();
      const result = await loadSkillsForFiles({ files: [filename] }, context);
      return [...blocksFrom(rendered(result)).keys()];
    };
    const fileRoutingText = async (filename: string): Promise<string> => {
      const { context } = await loadConsumerPackage();
      return rendered(await loadSkillsForFiles({ files: [filename] }, context));
    };
    /**
     * Loads the installed package with a host-supplied metadata.json so
     * multi-dot route keys and composite rules reach the MCP index.
     */
    const fileRoutingWithMetadata = async (
      filename: string,
    ): Promise<string[]> => {
      const resolved = await resolveConfig();
      const skillsDir = resolved.skillsDir;
      if (!skillsDir) throw new Error('consumer skills directory missing');
      const index = new SkillIndex(
        skillsDir,
        path.join(skillsDir, 'metadata.json'),
      );
      await index.load();
      const context: ToolContext = {
        projectRoot: resolved.projectRoot,
        index,
        tracker: new SessionTracker(),
        setup: resolved.setup,
        policy: loadPolicyView(resolved.projectRoot),
      };
      const result = await loadSkillsForFiles({ files: [filename] }, context);
      return [...blocksFrom(rendered(result)).keys()];
    };
    const writeWorkspacePackages = async (
      includeNestApp: boolean,
    ): Promise<void> => {
      await fs.outputFile(
        path.join(tempDir, 'package.json'),
        JSON.stringify({ private: true, workspaces: ['packages/*'] }),
      );
      const packages = [
        {
          name: 'plain-ts-library',
          directory: 'plain-ts',
          dependencies: { typescript: '^5.0.0' },
        },
        ...(includeNestApp
          ? [
              {
                name: 'nestjs-app',
                directory: 'nestjs-app',
                dependencies: {
                  '@nestjs/common': '^10.0.0',
                  typescript: '^5.0.0',
                },
              },
            ]
          : []),
      ];
      for (const workspacePackage of packages) {
        const packageRoot = path.join(
          tempDir,
          'packages',
          workspacePackage.directory,
        );
        await fs.outputFile(
          path.join(packageRoot, 'package.json'),
          JSON.stringify({
            name: workspacePackage.name,
            private: true,
            dependencies: workspacePackage.dependencies,
          }),
        );
        await fs.outputFile(
          path.join(packageRoot, 'src/config.ts'),
          'export const config = {};\n',
        );
      }
    };

    const routerDestinations = (index: string): Map<string, Set<string>> => {
      const routes = new Map<string, Set<string>>();
      for (const row of index.split('\n')) {
        if (!row.startsWith('|') || row.includes('File type')) continue;
        const cells = row.split('|').slice(1, -1);
        const extensions = [...cells[0].matchAll(/\*\.([a-z0-9]+)/g)].map(
          (match) => match[1],
        );
        const categories = [
          ...cells[1].matchAll(/<SKILLS>\/([^/]+)\/_INDEX\.md/g),
        ].map((match) => match[1]);
        for (const extension of extensions) {
          routes.set(extension, new Set(categories));
        }
      }
      return routes;
    };

    const expectIndexedSkillTrigger = async (
      category: string,
      skillId: string,
      trigger: string,
    ): Promise<void> => {
      const index = await fs.readFile(
        path.join(tempDir, '.claude/skills', category, '_INDEX.md'),
        'utf8',
      );
      const skillRow = index.split('\n').find((row) => row.includes(skillId));
      expect(skillRow).toBeDefined();
      expect(skillRow).toContain(trigger);
    };

    it('loads only base TypeScript guidance in a TypeScript-only package', async () => {
      await writeWorkspacePackages(false);
      await installFixture(['typescript']);

      const output = await fs.readFile(path.join(tempDir, 'AGENTS.md'), 'utf8');
      const destinations = routerDestinations(output);
      expect(destinations.get('ts')).toEqual(new Set(['typescript']));
      await expectIndexedSkillTrigger(
        'typescript',
        'typescript-language',
        '**/*.ts',
      );

      const plainPackage = await fileRouting('packages/plain-ts/src/config.ts');
      expect(plainPackage).toContain(TYPESCRIPT.key);
      expect(plainPackage).not.toContain(NESTJS.key);

      const plainSpec = await fileRouting('packages/plain-ts/src/x.spec.ts');
      expect(plainSpec).toContain(TYPESCRIPT.key);
      expect(plainSpec.filter((key) => key.startsWith('nestjs/'))).toEqual([]);
    });
    it('publishes a deterministic shadow manifest from the installed selection', async () => {
      await writeWorkspacePackages(false);
      await installFixture(['typescript']);

      const manifest = await fs.readJson(
        path.join(tempDir, '.ags', 'routing-manifest.json'),
      );
      expect(manifest.schemaVersion).toBe(ROUTING_MANIFEST_SCHEMA);
      expect(manifest.projectId).toMatch(/^[a-f0-9]{64}$/);
      expect(manifest.generation).toMatch(/^[a-f0-9]{64}$/);
      expect(
        manifest.selectedSkills.map(({ id }: { id: string }) => id),
      ).toEqual([
        'typescript-best-practices',
        'typescript-language',
        'typescript-security',
        'typescript-tooling',
      ]);
      expect(manifest.bodies).toContainEqual(
        expect.objectContaining({
          agent: 'claude',
          path: '.claude/skills/typescript/typescript-language/SKILL.md',
          sha256: expect.any(String),
        }),
      );
      expect(manifest.indices).toContainEqual(
        expect.objectContaining({
          agent: 'claude',
          path: '.claude/skills/typescript/_INDEX.md',
          sha256: expect.any(String),
        }),
      );
      const generation = manifest.generation;
      await installFixture(['typescript']);
      const repeated = await fs.readJson(
        path.join(tempDir, '.ags', 'routing-manifest.json'),
      );
      expect(repeated.generation).toBe(generation);
    });
    it('validates the SyncCommand generation through the MCP reader without changing lookups', async () => {
      await writeWorkspacePackages(false);
      await installFixture(['typescript']);
      const manifest = await fs.readJson(
        path.join(tempDir, '.ags', 'routing-manifest.json'),
      );
      const before = await fileRouting('src/config.ts');
      const status = await getRoutingStatus(tempDir);
      const after = await fileRouting('src/config.ts');

      expect(status).toMatchObject({
        state: 'valid',
        projectId: manifest.projectId,
        generation: manifest.generation,
        activation: 'inactive',
      });
      expect(after).toEqual(before);
    });

    it('does not publish a shadow manifest for dry-run sync', async () => {
      await writeWorkspacePackages(false);
      const metadataText = await registryMetadata();
      await publishCategory(
        'typescript',
        refFor(metadataText, 'typescript'),
        '1'.repeat(40),
      );
      publishDefaultBranch();
      await writeConfig(['typescript']);

      const command = new SyncCommand(
        new ConfigService(),
        new DetectionService(),
        new SyncService(transport as unknown as GithubService),
      );
      const outcome = await command.run({ yes: true, dryRun: true });

      expect(outcome.status).toBe('dry-run');
      expect(
        await fs.pathExists(
          path.join(tempDir, '.ags', 'routing-manifest.json'),
        ),
      ).toBe(false);
    });

    it('refuses a shadow candidate that includes a retained excluded skill', async () => {
      await installFixture(['typescript']);
      const manifestPath = path.join(tempDir, '.ags/routing-manifest.json');
      const previousManifest = await fs.readJson(manifestPath);
      const configPath = path.join(tempDir, '.skillsrc');
      const config = yaml.load(await fs.readFile(configPath, 'utf8')) as Record<
        string,
        any
      >;
      config.prune = false;
      config.skills.typescript.exclude = ['typescript-language'];
      await fs.writeFile(configPath, yaml.dump(config));

      expect((await runCommand()).status).toBe('success');
      const index = await fs.readFile(
        path.join(tempDir, '.claude/skills/typescript/_INDEX.md'),
        'utf8',
      );
      expect(index).toContain('typescript-language');
      expect(previousManifest.generation).toMatch(/^[a-f0-9]{64}$/);
      expect(await fs.pathExists(manifestPath)).toBe(false);
      expect(await getRoutingStatus(tempDir)).toMatchObject({
        state: 'absent',
      });
    });

    it('does not rebind edited retained body bytes to a moved release', async () => {
      await installFixture(['typescript']);
      const manifestPath = path.join(tempDir, '.ags/routing-manifest.json');
      const previousManifest = await fs.readJson(manifestPath);
      const metadataText = await registryMetadata();
      const ref = refFor(metadataText, 'typescript');
      const files = await readPackageFiles('typescript');
      const bodyKey = 'skills/typescript/typescript-language/SKILL.md';
      files[bodyKey] = `${files[bodyKey]}\nrelease two\n`;
      transport.publish(ref, '2'.repeat(40), files);
      transport.publishManifest(ref, '2'.repeat(40));
      publishDefaultBranch();
      await fs.appendFile(
        path.join(
          tempDir,
          '.claude/skills/typescript/typescript-language/SKILL.md',
        ),
        '\nlocal edit\n',
      );

      expect((await runCommand()).status).toBe('success');
      expect(previousManifest.generation).toMatch(/^[a-f0-9]{64}$/);
      expect(await fs.pathExists(manifestPath)).toBe(false);
      expect(await getRoutingStatus(tempDir)).toMatchObject({
        state: 'absent',
      });
    });

    it('does not rebind an explicit body override to a moved release', async () => {
      await installFixture(['typescript']);
      const manifestPath = path.join(tempDir, '.ags/routing-manifest.json');
      const previousManifest = await fs.readJson(manifestPath);
      const configPath = path.join(tempDir, '.skillsrc');
      const config = yaml.load(await fs.readFile(configPath, 'utf8')) as Record<
        string,
        any
      >;
      config.custom_overrides = [
        '.claude/skills/typescript/typescript-language/SKILL.md',
      ];
      await fs.writeFile(configPath, yaml.dump(config));
      const metadataText = await registryMetadata();
      const ref = refFor(metadataText, 'typescript');
      const files = await readPackageFiles('typescript');
      const bodyKey = 'skills/typescript/typescript-language/SKILL.md';
      files[bodyKey] = `${files[bodyKey]}\nrelease two\n`;
      transport.publish(ref, '2'.repeat(40), files);
      transport.publishManifest(ref, '2'.repeat(40));
      publishDefaultBranch();

      expect((await runCommand()).status).toBe('success');
      expect(previousManifest.generation).toMatch(/^[a-f0-9]{64}$/);
      expect(await fs.pathExists(manifestPath)).toBe(false);
      expect(await getRoutingStatus(tempDir)).toMatchObject({
        state: 'absent',
      });
    });

    it('serializes cooperating install writers through finalization', async () => {
      await writeConfig(['typescript']);
      const config = await new ConfigService().loadConfig(tempDir);
      if (!config) throw new Error('test config did not load');
      const first = new SyncService(transport as unknown as GithubService);
      const second = new SyncService(transport as unknown as GithubService);
      const begin = { dryRun: false, force: [], projectRoot: tempDir };

      await first.beginInstall(config, begin);
      await expect(first.beginInstall(config, begin)).rejects.toThrow(
        /install is already in progress/i,
      );
      expect(
        await fs.pathExists(path.join(tempDir, '.ags/routing-sync.lock')),
      ).toBe(true);
      await expect(second.beginInstall(config, begin)).rejects.toThrow(
        /install is already in progress/i,
      );
      await first.completeInstall(config, {
        skills: [],
        workflows: [],
        specialistsOk: true,
      });
      await expect(
        fs.pathExists(path.join(tempDir, '.ags/routing-sync.lock')),
      ).resolves.toBe(false);
      await second.beginInstall(config, begin);
      await second.completeInstall(config, {
        skills: [],
        workflows: [],
        specialistsOk: true,
      });
    });

    it('withholds a shadow candidate when an empty selection would retain an excluded common index', async () => {
      await installFixture(['typescript', 'common']);
      const manifestPath = path.join(tempDir, '.ags/routing-manifest.json');
      const previousManifest = await fs.readJson(manifestPath);
      const configPath = path.join(tempDir, '.skillsrc');
      const config = yaml.load(await fs.readFile(configPath, 'utf8')) as Record<
        string,
        any
      >;
      config.prune = false;
      config.skills = {};
      await fs.writeFile(configPath, yaml.dump(config));

      expect((await runCommand()).status).toBe('success');
      // Legacy behaviour is unchanged: the retained index still advertises
      // the common skills nobody selected.
      expect(
        await fs.readFile(
          path.join(tempDir, '.claude/skills/common/_INDEX.md'),
          'utf8',
        ),
      ).toContain('common-best-practices');
      // ...so the previous candidate must be withdrawn, not left readable.
      expect(previousManifest.generation).toMatch(/^[a-f0-9]{64}$/);
      expect(await fs.pathExists(manifestPath)).toBe(false);
      expect(await getRoutingStatus(tempDir)).toMatchObject({
        state: 'absent',
      });
    });

    it('withholds a shadow candidate when the configuration changes after selection', async () => {
      const metadataText = await registryMetadata();
      await publishCategory(
        'typescript',
        refFor(metadataText, 'typescript'),
        '1'.repeat(40),
      );
      publishDefaultBranch();
      await writeConfig(['typescript']);
      const configPath = path.join(tempDir, '.skillsrc');
      const config = await new ConfigService().loadConfig(tempDir);
      if (!config) throw new Error('test config did not load');
      const sync = new SyncService(transport as unknown as GithubService);

      await sync.beginInstall(config, {
        dryRun: false,
        force: [],
        projectRoot: tempDir,
      });
      try {
        const skills = await sync.assembleSkills(
          Object.keys(config.skills),
          config,
        );
        await sync.writeSkills(skills, config);
        // A concurrent editor changes the configuration after selection was
        // resolved but before finalization publishes the candidate.
        const changed = yaml.load(
          await fs.readFile(configPath, 'utf8'),
        ) as Record<string, any>;
        changed.custom_overrides = [
          '.claude/skills/typescript/typescript-language/SKILL.md',
        ];
        await fs.writeFile(configPath, yaml.dump(changed));
        await sync.completeInstall(config, {
          skills,
          workflows: [],
          specialistsOk: true,
          refreshIndices: true,
          completedSkillCategories: Object.keys(config.skills),
        });
      } finally {
        await sync.abortInstall();
      }

      expect(
        await fs.pathExists(path.join(tempDir, '.ags/routing-manifest.json')),
      ).toBe(false);
    });

    it('validates a flattened Kiro body layout published by sync', async () => {
      await installFixture(['typescript'], [Agent.Kiro]);

      expect(
        await fs.pathExists(
          path.join(
            tempDir,
            '.kiro/skills/typescript-typescript-language/SKILL.md',
          ),
        ),
      ).toBe(true);
      expect(await getRoutingStatus(tempDir)).toMatchObject({
        state: 'valid',
        activation: 'inactive',
      });
    });

    it('accepts the legacy scalar exclude shape through sync and MCP status', async () => {
      await installFixture(['typescript']);
      const manifestPath = path.join(tempDir, '.ags/routing-manifest.json');
      const previousManifest = await fs.readJson(manifestPath);
      const configPath = path.join(tempDir, '.skillsrc');
      const config = yaml.load(await fs.readFile(configPath, 'utf8')) as Record<
        string,
        any
      >;
      config.skills.typescript.exclude = 'typescript-language';
      await fs.writeFile(configPath, yaml.dump(config));

      expect((await runCommand()).status).toBe('success');
      expect(
        await fs.pathExists(
          path.join(
            tempDir,
            '.claude/skills/typescript/typescript-language/SKILL.md',
          ),
        ),
      ).toBe(false);
      expect((await fs.readJson(manifestPath)).generation).not.toBe(
        previousManifest.generation,
      );
      expect(await getRoutingStatus(tempDir)).toMatchObject({ state: 'valid' });
    });

    it('names both cooperating writers in lock recovery guidance', async () => {
      await writeConfig(['typescript']);
      const config = await new ConfigService().loadConfig(tempDir);
      if (!config) throw new Error('test config did not load');
      const first = new SyncService(transport as unknown as GithubService);
      const second = new SyncService(transport as unknown as GithubService);
      const begin = { dryRun: false, force: [], projectRoot: tempDir };

      await first.beginInstall(config, begin);
      try {
        await expect(second.beginInstall(config, begin)).rejects.toThrow(
          /ags sync[\s\S]*skill-selection/i,
        );
      } finally {
        await first.abortInstall();
      }
    });

    it('publishes when include and exclude keep the configured order', async () => {
      await installFixture(['typescript']);
      const manifestPath = path.join(tempDir, '.ags/routing-manifest.json');
      const previousManifest = await fs.readJson(manifestPath);
      const configPath = path.join(tempDir, '.skillsrc');
      const config = yaml.load(await fs.readFile(configPath, 'utf8')) as Record<
        string,
        any
      >;
      config.skills.typescript.include = [
        'typescript-tooling',
        'typescript-language',
      ];
      config.skills.typescript.exclude = [
        'typescript-security',
        'typescript-tooling',
      ];
      await fs.writeFile(configPath, yaml.dump(config));

      expect((await runCommand()).status).toBe('success');
      expect((await fs.readJson(manifestPath)).generation).not.toBe(
        previousManifest.generation,
      );
      expect(await getRoutingStatus(tempDir)).toMatchObject({ state: 'valid' });
    });

    it('validates Claude and Kiro targets together', async () => {
      await installFixture(['typescript'], [Agent.Claude, Agent.Kiro]);

      expect(
        await fs.pathExists(
          path.join(tempDir, '.kiro/skills/typescript/_INDEX.md'),
        ),
      ).toBe(false);
      expect(
        await fs.pathExists(
          path.join(tempDir, '.claude/skills/typescript/_INDEX.md'),
        ),
      ).toBe(true);
      expect(await getRoutingStatus(tempDir)).toMatchObject({
        state: 'valid',
        activation: 'inactive',
      });
    });

    it('regenerates the Claude index when Kiro becomes the first agent', async () => {
      await installFixture(['typescript']);
      const manifestPath = path.join(tempDir, '.ags/routing-manifest.json');
      const previousManifest = await fs.readJson(manifestPath);
      const configPath = path.join(tempDir, '.skillsrc');
      const config = yaml.load(await fs.readFile(configPath, 'utf8')) as Record<
        string,
        any
      >;
      config.agents = ['kiro', 'claude'];
      config.skills.typescript.exclude = ['typescript-security'];
      await fs.writeFile(configPath, yaml.dump(config));

      expect((await runCommand()).status).toBe('success');
      // #388 withheld the candidate only because the Kiro-first run produced
      // no Claude index to certify. #396 regenerates it, so a valid publish is
      // now correct; staleness still advances the generation.
      expect(previousManifest.generation).toMatch(/^[a-f0-9]{64}$/);
      const claudeIndex = await fs.readFile(
        path.join(tempDir, '.claude/skills/typescript/_INDEX.md'),
        'utf8',
      );
      expect(claudeIndex).not.toContain('typescript-security');
      expect(
        await fs.pathExists(
          path.join(tempDir, '.kiro/skills/typescript/_INDEX.md'),
        ),
      ).toBe(false);
      expect((await fs.readJson(manifestPath)).generation).not.toBe(
        previousManifest.generation,
      );
      expect(await getRoutingStatus(tempDir)).toMatchObject({
        state: 'valid',
        activation: 'inactive',
      });
    });

    it('removes stale router rows when the project becomes Kiro-only', async () => {
      await installFixture(['typescript'], [Agent.Claude]);
      const routerPath = path.join(tempDir, 'AGENTS.md');
      expect(await fs.readFile(routerPath, 'utf8')).toContain(
        '<SKILLS>/typescript/_INDEX.md',
      );
      const configPath = path.join(tempDir, '.skillsrc');
      const config = yaml.load(await fs.readFile(configPath, 'utf8')) as Record<
        string,
        any
      >;
      config.agents = ['kiro'];
      await fs.writeFile(configPath, yaml.dump(config));

      expect((await runCommand()).status).toBe('success');
      expect(await fs.readFile(routerPath, 'utf8')).not.toContain(
        '/typescript/_INDEX.md',
      );
    });

    it('uses the user agent order to pick the nested index base', async () => {
      await installFixture(['typescript'], [Agent.Cursor, Agent.Claude]);
      expect(
        await fs.pathExists(
          path.join(tempDir, '.cursor/skills/typescript/_INDEX.md'),
        ),
      ).toBe(true);
      expect(
        await fs.pathExists(
          path.join(tempDir, '.claude/skills/typescript/_INDEX.md'),
        ),
      ).toBe(true);

      const index = await fs.readFile(
        path.join(tempDir, '.cursor/skills/typescript/_INDEX.md'),
        'utf8',
      );
      expect(index).toContain('typescript-language');
    });

    it('stays silent about an unowned Kiro index in an unconfigured folder', async () => {
      await installFixture(['typescript'], [Agent.Claude]);
      const strayPath = path.join(tempDir, '.kiro/skills/unknown/_INDEX.md');
      await fs.outputFile(strayPath, '# stray\n');
      const configPath = path.join(tempDir, '.skillsrc');
      const config = yaml.load(await fs.readFile(configPath, 'utf8')) as Record<
        string,
        any
      >;
      config.agents = ['claude', 'kiro'];
      await fs.writeFile(configPath, yaml.dump(config));
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});

      expect((await runCommand()).status).toBe('success');
      expect(await fs.pathExists(strayPath)).toBe(true);
      expect(
        log.mock.calls.some((args) =>
          String(args[0]).match(/Keeping .*unknown\/_INDEX\.md/i),
        ),
      ).toBe(false);
      log.mockRestore();
    });

    it('leaves single-agent index bytes unchanged across runs', async () => {
      await installFixture(['typescript']);
      const indexPath = path.join(
        tempDir,
        '.claude/skills/typescript/_INDEX.md',
      );
      const first = await fs.readFile(indexPath);

      expect((await runCommand()).status).toBe('success');
      expect(await fs.readFile(indexPath)).toEqual(first);
    });

    it('publishes a valid candidate when Kiro is listed before Claude', async () => {
      await installFixture(['typescript'], [Agent.Kiro, Agent.Claude]);

      expect(await getRoutingStatus(tempDir)).toMatchObject({
        state: 'valid',
        activation: 'inactive',
      });
      expect(
        await fs.pathExists(
          path.join(tempDir, '.claude/skills/typescript/_INDEX.md'),
        ),
      ).toBe(true);
      expect(
        await fs.pathExists(
          path.join(tempDir, '.kiro/skills/typescript/_INDEX.md'),
        ),
      ).toBe(false);
    });

    it('prunes a stale Kiro index the ownership lock says this install owns', async () => {
      await installFixture(['typescript'], [Agent.Claude]);
      const stalePath = path.join(tempDir, '.kiro/skills/typescript/_INDEX.md');
      const stale = '# stale kiro index\n';
      await fs.outputFile(stalePath, stale);
      const lockPath = path.join(tempDir, '.skills-lock.json');
      const lock = await fs.readJson(lockPath);
      lock.entries['.kiro/skills/typescript/_INDEX.md'] = {
        owner: 'index',
        source: 'index:typescript',
        agent: 'kiro',
        sha256: sha256(stale),
      };
      await fs.writeJson(lockPath, lock);
      const configPath = path.join(tempDir, '.skillsrc');
      const config = yaml.load(await fs.readFile(configPath, 'utf8')) as Record<
        string,
        any
      >;
      config.agents = ['claude', 'kiro'];
      await fs.writeFile(configPath, yaml.dump(config));

      expect((await runCommand()).status).toBe('success');
      expect(await fs.pathExists(stalePath)).toBe(false);
    });

    it('keeps a stale Kiro index the ownership lock does not own', async () => {
      await installFixture(['typescript'], [Agent.Claude]);
      const stalePath = path.join(tempDir, '.kiro/skills/typescript/_INDEX.md');
      await fs.outputFile(stalePath, '# unowned\n');
      const configPath = path.join(tempDir, '.skillsrc');
      const config = yaml.load(await fs.readFile(configPath, 'utf8')) as Record<
        string,
        any
      >;
      config.agents = ['claude', 'kiro'];
      await fs.writeFile(configPath, yaml.dump(config));
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});

      expect((await runCommand()).status).toBe('success');
      expect(await fs.pathExists(stalePath)).toBe(true);
      expect(
        log.mock.calls.some((args) =>
          String(args[0]).match(/Keeping .*not owned by ags/i),
        ),
      ).toBe(true);
      log.mockRestore();
    });

    it('keeps an edited stale Kiro index and says so', async () => {
      await installFixture(['typescript'], [Agent.Claude]);
      const stalePath = path.join(tempDir, '.kiro/skills/typescript/_INDEX.md');
      await fs.outputFile(stalePath, '# user edited\n');
      const lockPath = path.join(tempDir, '.skills-lock.json');
      const lock = await fs.readJson(lockPath);
      lock.entries['.kiro/skills/typescript/_INDEX.md'] = {
        owner: 'index',
        source: 'index:typescript',
        agent: 'kiro',
        sha256: sha256('# original\n'),
      };
      await fs.writeJson(lockPath, lock);
      const configPath = path.join(tempDir, '.skillsrc');
      const config = yaml.load(await fs.readFile(configPath, 'utf8')) as Record<
        string,
        any
      >;
      config.agents = ['claude', 'kiro'];
      await fs.writeFile(configPath, yaml.dump(config));
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});

      expect((await runCommand()).status).toBe('success');
      expect(await fs.pathExists(stalePath)).toBe(true);
      expect(
        log.mock.calls.some((args) =>
          String(args[0]).match(/typescript\/_INDEX\.md.*edited/i),
        ),
      ).toBe(true);
      // The stale entry is dropped from the lock, so the shadow candidate no
      // longer tries to bind bytes this run did not write.
      const afterLock = await fs.readJson(lockPath);
      expect(
        afterLock.entries['.kiro/skills/typescript/_INDEX.md'],
      ).toBeUndefined();
      expect(
        await fs.pathExists(path.join(tempDir, '.ags/routing-manifest.json')),
      ).toBe(true);
      expect(await getRoutingStatus(tempDir)).toMatchObject({ state: 'valid' });
      log.mockRestore();
    });

    it('reports configuration-unreadable when the configuration cannot be parsed', async () => {
      await fs.outputFile(path.join(tempDir, '.skillsrc'), 'skills: [\n');

      const result = await publishRoutingManifest({
        projectRoot: tempDir,
        config: {
          registry: 'https://github.com/example/repo',
          agents: ['claude'],
          skills: {},
        } as SkillConfig,
        entries: {},
        skills: [],
        targetAgents: ['claude'],
        routing: null,
        writtenIndexPaths: [],
      });

      expect(result).toMatchObject({
        status: 'refused',
        reason: 'configuration-unreadable',
      });
    });

    const itPosix = process.platform === 'win32' ? it.skip : it;
    itPosix(
      'does not follow a non-regular install epoch file',
      { timeout: 3000 },
      async () => {
        await fs.ensureDir(path.join(tempDir, '.ags'));
        const epochPath = path.join(tempDir, '.ags/routing-epoch');
        execFileSync('mkfifo', [epochPath]);

        await expect(acquireRoutingSyncLock(tempDir)).rejects.toThrow(
          /regular file/i,
        );
        expect(
          await fs.pathExists(path.join(tempDir, '.ags/routing-sync.lock')),
        ).toBe(false);
      },
    );

    it('normalizes configuration with the same YAML schema as ConfigService', async () => {
      const metadataText = await registryMetadata();
      await publishCategory(
        'typescript',
        refFor(metadataText, 'typescript'),
        '1'.repeat(40),
      );
      publishDefaultBranch();
      await writeConfig(['typescript']);
      const configPath = path.join(tempDir, '.skillsrc');
      const config = await new ConfigService().loadConfig(tempDir);
      if (!config) throw new Error('test config did not load');
      const sync = new SyncService(transport as unknown as GithubService);

      await sync.beginInstall(config, {
        dryRun: false,
        force: [],
        projectRoot: tempDir,
      });
      try {
        const skills = await sync.assembleSkills(
          Object.keys(config.skills),
          config,
        );
        await sync.writeSkills(skills, config);
        const ref = config.skills.typescript.ref;
        // `0123` is a YAML 1.1 octal integer under the default schema (the
        // schema ConfigService uses), so it is dropped as a non-string include
        // entry. JSON_SCHEMA would instead read it as the string "0123" and
        // refuse an otherwise truthful candidate.
        await fs.writeFile(
          configPath,
          [
            'registry: https://github.com/example/repo',
            'agents:',
            '  - claude',
            'skills_mode: explicit',
            'skills:',
            '  typescript:',
            `    ref: "${String(ref)}"`,
            '    include: [0123]',
            'custom_overrides: []',
            '',
          ].join('\n'),
        );
        await sync.completeInstall(config, {
          skills,
          workflows: [],
          specialistsOk: true,
          refreshIndices: true,
          completedSkillCategories: Object.keys(config.skills),
        });
      } finally {
        await sync.abortInstall();
      }

      expect(
        await fs.pathExists(path.join(tempDir, '.ags/routing-manifest.json')),
      ).toBe(true);
      expect(await getRoutingStatus(tempDir)).toMatchObject({ state: 'valid' });
    });

    it('routes a mixed workspace by nearest package in MCP', async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== 'available') {
        // Package-aware routing needs the packaged native ingress; hosts
        // without it (Windows, musl) get legacy routing.
        context.skip();
        return;
      }
      await writeWorkspacePackages(true);
      await installFixture(['typescript', 'nestjs']);

      const output = await fs.readFile(path.join(tempDir, 'AGENTS.md'), 'utf8');
      const destinations = routerDestinations(output);
      expect(destinations.get('ts')).toEqual(new Set(['nestjs', 'typescript']));
      expect(destinations.get('tsx')).toEqual(new Set(['typescript']));
      await expectIndexedSkillTrigger(
        'typescript',
        'typescript-language',
        '**/*.ts',
      );
      await expectIndexedSkillTrigger(
        'nestjs',
        'nestjs-configuration',
        '**/config.ts',
      );

      const plainPackage = await fileRouting('packages/plain-ts/src/config.ts');
      expect(plainPackage).toContain(TYPESCRIPT.key);
      expect(plainPackage).not.toContain(NESTJS.key);

      const nestPackage = await fileRouting(
        'packages/nestjs-app/src/config.ts',
      );
      expect(nestPackage).toContain(TYPESCRIPT.key);
      expect(nestPackage).toContain(NESTJS.key);
    });

    it('keeps python and iOS guidance in a web package and explains the routing', async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== 'available') {
        // Package-aware routing needs the packaged native ingress; hosts
        // without it (Windows, musl) get legacy routing.
        context.skip();
        return;
      }
      await installFixture(['typescript', 'python', 'ios', 'common']);
      await fs.outputFile(
        path.join(tempDir, 'package.json'),
        JSON.stringify({ dependencies: { '@nestjs/core': '^10.0.0' } }),
      );
      await fs.outputFile(
        path.join(tempDir, 'api/app.py'),
        'def handler():\n  pass\n',
      );
      await fs.outputFile(
        path.join(tempDir, 'ios/AppDelegate.swift'),
        'import UIKit\n',
      );
      const python = await fileRouting('api/app.py');
      expect(python.some((key) => key.startsWith('python/'))).toBe(true);
      const ios = await fileRouting('ios/AppDelegate.swift');
      expect(ios.some((key) => key.startsWith('ios/'))).toBe(true);
      expect(await fileRoutingText('api/app.py')).not.toContain(
        '## Package context',
      );
    });

    it('keeps Angular through peer dependencies and an Nx root', async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== 'available') {
        // Package-aware routing needs the packaged native ingress; hosts
        // without it (Windows, musl) get legacy routing.
        context.skip();
        return;
      }
      await installFixture(['typescript', 'angular', 'common']);
      await fs.outputFile(
        path.join(tempDir, 'libs/ui/package.json'),
        JSON.stringify({ peerDependencies: { '@angular/core': '^17.0.0' } }),
      );
      await fs.outputFile(
        path.join(tempDir, 'libs/ui/src/app.component.ts'),
        'export class AppComponent {}\n',
      );
      const peer = await fileRouting('libs/ui/src/app.component.ts');
      expect(peer.some((key) => key.startsWith('angular/'))).toBe(true);
    });

    it('keeps everything for a hoisted empty member', async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== 'available') {
        // Package-aware routing needs the packaged native ingress; hosts
        // without it (Windows, musl) get legacy routing.
        context.skip();
        return;
      }
      await writeWorkspacePackages(true);
      await installFixture(['typescript', 'nestjs', 'common']);
      await fs.outputFile(
        path.join(tempDir, 'packages/empty/package.json'),
        JSON.stringify({ name: 'empty' }),
      );
      await fs.outputFile(
        path.join(tempDir, 'packages/empty/src/config.ts'),
        'export {};\n',
      );
      const hoisted = await fileRouting('packages/empty/src/config.ts');
      expect(hoisted).toContain(TYPESCRIPT.key);
      expect(hoisted).toContain(NESTJS.key);
    });

    it('applies explicit routing packages over evidence', async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== 'available') {
        // Package-aware routing needs the packaged native ingress; hosts
        // without it (Windows, musl) get legacy routing.
        context.skip();
        return;
      }
      await writeWorkspacePackages(false);
      await installFixture(['typescript', 'nestjs', 'common']);
      await fs.appendFile(
        path.join(tempDir, '.skillsrc'),
        '\nrouting:\n  packages:\n    - path: packages/plain-ts\n      frameworks: [nestjs]\n',
      );
      const plain = await fileRouting('packages/plain-ts/src/config.ts');
      expect(plain).toContain(NESTJS.key);
      expect(
        await fileRoutingText('packages/plain-ts/src/config.ts'),
      ).toContain('(configured)');
    });

    it('keeps the legacy result when package-aware routing is opted out', async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== 'available') {
        // Package-aware routing needs the packaged native ingress; hosts
        // without it (Windows, musl) get legacy routing.
        context.skip();
        return;
      }
      await writeWorkspacePackages(true);
      await installFixture(['typescript', 'nestjs', 'common']);
      await fs.appendFile(
        path.join(tempDir, '.skillsrc'),
        '\nrouting:\n  package_aware: false\n',
      );
      const plain = await fileRouting('packages/plain-ts/src/config.ts');
      expect(plain).toContain(TYPESCRIPT.key);
      expect(plain).toContain(NESTJS.key);
      expect(
        await fileRoutingText('packages/plain-ts/src/config.ts'),
      ).not.toContain('## Package context');
    });

    it('normalizes absolute and Windows-style inputs', async (context) => {
      const ingress = await loadNativeIngress();
      if (ingress.state !== 'available') {
        // Package-aware routing needs the packaged native ingress; hosts
        // without it (Windows, musl) get legacy routing.
        context.skip();
        return;
      }
      await writeWorkspacePackages(false);
      await installFixture(['typescript', 'nestjs', 'common']);
      const absolute = path.join(
        await fs.realpath(tempDir),
        'packages/plain-ts/src/config.ts',
      );
      const windows = `C:\\work\\${path.basename(tempDir)}\\packages\\plain-ts\\src\\config.ts`;
      for (const file of [absolute, windows]) {
        const routed = await fileRouting(file);
        expect(routed, file).toContain(TYPESCRIPT.key);
        expect(routed, file).not.toContain(NESTJS.key);
      }
    });

    it('exposes routing metadata as manifest inputs', async () => {
      await installFixture(['typescript']);
      const manifest = await fs.readJson(
        path.join(tempDir, '.ags/routing-manifest.json'),
      );
      const metadata = JSON.parse(transport.metadata) as {
        file_routing: Record<string, string[]>;
        broad_globs: string[];
        base_language_skills: Record<string, string>;
        foundational_composite_rules: Record<string, string[]>;
      };

      expect(manifest.inputs.routing).toEqual({
        file_routing: metadata.file_routing,
        broad_globs: metadata.broad_globs,
        base_language_skills: metadata.base_language_skills,
        foundational_composite_rules: metadata.foundational_composite_rules,
      });
    });

    it('indexes entity files under database and routes them there in MCP', async () => {
      await installFixture(['typescript', 'common', 'database']);
      const index = await fs.readFile(
        path.join(tempDir, '.claude/skills/database/_INDEX.md'),
        'utf8',
      );
      expect(index).toContain('database-migrations');
      expect(index).toContain('**/*.entity.ts');
      expect(index).not.toContain('typescript-language');

      await fs.outputFile(
        path.join(tempDir, '.claude/skills/metadata.json'),
        transport.metadata,
      );
      // The longest matching `file_routing` key owns the route, matching the
      // generated router table: `entity.ts` selects database, not bare `ts`.
      const routed = await fileRoutingWithMetadata('src/User.entity.ts');
      expect(routed).toContain('database/database-migrations');
      expect(routed).toContain('typescript/typescript-language');
    });

    it('indexes spec files under common and routes them there in MCP', async () => {
      await installFixture(['typescript', 'common', 'database']);
      const index = await fs.readFile(
        path.join(tempDir, '.claude/skills/common/_INDEX.md'),
        'utf8',
      );
      expect(index).toContain('common-tdd');
      expect(index).toContain('**/*.spec.ts');
      expect(index).not.toContain('typescript-language');

      await fs.outputFile(
        path.join(tempDir, '.claude/skills/metadata.json'),
        transport.metadata,
      );
      // `spec.ts` takes precedence over the generic `*.ts` router row, so the
      // MCP must route TDD through common and drop the bare-extension route.
      const routed = await fileRoutingWithMetadata('src/user.spec.ts');
      expect(routed).toContain('common/common-tdd');
      expect(routed).toContain('typescript/typescript-language');
    });

    it('keeps NestJS and common guidance for compound spec files', async () => {
      await installFixture(['typescript', 'nestjs', 'common']);
      await fs.outputFile(
        path.join(tempDir, '.claude/skills/metadata.json'),
        transport.metadata,
      );

      const routed = await fileRoutingWithMetadata('src/users.service.spec.ts');
      expect(routed).toContain('nestjs/nestjs-testing');
      expect(routed).toContain('common/common-tdd');
      expect(routed).toContain('typescript/typescript-language');
    });

    it('keeps NestJS and database guidance for compound entity files', async () => {
      await installFixture(['typescript', 'nestjs', 'database']);
      await fs.outputFile(
        path.join(tempDir, '.claude/skills/metadata.json'),
        transport.metadata,
      );

      const routed = await fileRoutingWithMetadata('src/user.entity.ts');
      expect(routed).toContain('nestjs/nestjs-database');
      expect(routed).toContain('database/database-migrations');
      expect(routed).toContain('typescript/typescript-language');
    });

    it('keeps Angular component guidance for compound component files', async () => {
      await installFixture(['typescript', 'angular']);
      await fs.outputFile(
        path.join(tempDir, '.claude/skills/metadata.json'),
        transport.metadata,
      );

      const routed = await fileRoutingWithMetadata('src/app.component.ts');
      expect(routed).toContain('angular/angular-components');
      expect(routed).toContain('typescript/typescript-language');
    });

    it('exposes explicit and metadata composites at their surfaces', async () => {
      await installFixture(['typescript', 'common']);
      // Category indexes render explicit `+` composite triggers declared in
      // SKILL.md; auto-derived metadata composites are an aggregate-index and
      // MCP concept, not a per-category index row.
      const commonIndex = await fs.readFile(
        path.join(tempDir, '.claude/skills/common/_INDEX.md'),
        'utf8',
      );
      expect(commonIndex).toContain('+common/common-learning-log');

      await fs.outputFile(
        path.join(tempDir, '.claude/skills/metadata.json'),
        transport.metadata,
      );
      const routed = await fileRoutingWithMetadata('src/config.ts');
      expect(routed).toContain('common/common-best-practices');
      expect(routed).not.toContain('database/database-migrations');
    });
  });

  describe('routing policy canonicalization parity', () => {
    const cases: unknown[] = [
      undefined,
      {},
      { package_aware: true, packages: [] },
      { package_aware: false },
      {
        packages: [
          { path: 'apps/Web', frameworks: ['react', 'angular'] },
          { path: 'apps/api', frameworks: ['nestjs'] },
        ],
      },
      {
        packages: [
          { path: 'apps/api', frameworks: ['nestjs'] },
          { path: 'apps/Web', frameworks: ['react', 'angular'] },
        ],
      },
      {
        packages: [
          { path: './apps//api/', frameworks: ['nestjs'] },
          { path: 'apps\\api', frameworks: ['other'] },
          { path: 'apps/api', frameworks: ['nestjs'] },
        ],
      },
      {
        packages: [
          { path: '/abs', frameworks: ['react'] },
          { path: '../escape' },
          { path: 'C:/win', frameworks: ['react'] },
          { path: '\\\\server\\share' },
          { path: 'src/../lib' },
          { path: 'src' },
        ],
      },
      { packages: [{ path: 'a-b', frameworks: [] }, { path: 'a_b' }] },
    ];

    it('canonicalizes identically on the CLI and MCP sides', () => {
      for (const raw of cases) {
        expect(mcpCanonicalRoutingPolicy(raw), JSON.stringify(raw)).toEqual(
          cliCanonicalRoutingPolicy(raw),
        );
      }
    });

    it('keeps the first entry for duplicate normalized paths', () => {
      const duplicate = {
        packages: [
          { path: './apps/api/', frameworks: ['first'] },
          { path: 'apps/api', frameworks: ['second'] },
        ],
      };
      expect(cliCanonicalRoutingPolicy(duplicate)).toEqual({
        package_aware: true,
        packages: [{ path: 'apps/api', frameworks: ['first'] }],
      });
      expect(mcpCanonicalRoutingPolicy(duplicate)).toEqual(
        cliCanonicalRoutingPolicy(duplicate),
      );
      const reordered = {
        packages: [
          { path: 'apps/api', frameworks: ['second'] },
          { path: './apps/api/', frameworks: ['first'] },
        ],
      };
      expect(cliCanonicalRoutingPolicy(reordered)).not.toEqual(
        cliCanonicalRoutingPolicy(duplicate),
      );
    });

    it('matches the runtime package path rules', () => {
      for (const raw of cases) {
        const canonical = cliCanonicalRoutingPolicy(raw);
        if (!canonical) continue;
        const rawPackages =
          raw && typeof raw === 'object'
            ? ((raw as { packages?: { path?: unknown }[] }).packages ?? [])
            : [];
        const expected = rawPackages
          .map((entry) =>
            typeof entry?.path === 'string'
              ? normalizePackagePath(entry.path)
              : null,
          )
          .filter((path): path is string => path !== null);
        const seen: string[] = [];
        for (const path of expected) {
          if (!seen.includes(path)) seen.push(path);
        }
        expect(
          canonical.packages.map((entry) => entry.path),
          JSON.stringify(raw),
        ).toEqual(
          [...seen].sort((left, right) =>
            left < right ? -1 : left > right ? 1 : 0,
          ),
        );
      }
    });
  });

  describe('shadow publication and lock hardening', () => {
    const bodyRelative =
      '.claude/skills/typescript/typescript-language/SKILL.md';

    const directConfig = (
      overrides: Partial<SkillConfig> = {},
    ): SkillConfig => ({
      registry: 'https://github.com/example/repo',
      agents: [Agent.Claude],
      skills: { typescript: { ref: 'typescript-v1' } },
      custom_overrides: [],
      ...overrides,
    });

    const directArgs = async (config: SkillConfig = directConfig()) => {
      const body = 'body\n';
      await fs.outputFile(path.join(tempDir, bodyRelative), body);
      await fs.outputFile(
        path.join(tempDir, '.skillsrc'),
        JSON.stringify(config),
      );
      return {
        projectRoot: tempDir,
        config,
        entries: {
          [bodyRelative]: {
            owner: 'skill' as const,
            source: 'skill:typescript/typescript-language@typescript-v1',
            agent: 'claude',
            sha256: sha256(body),
          },
        },
        skills: [
          {
            category: 'typescript',
            skill: 'typescript-language',
            files: [{ name: 'SKILL.md', content: body }],
          },
        ],
        targetAgents: ['claude'],
        routing: null,
        writtenIndexPaths: [] as string[],
      };
    };

    it('binds routing policy and refuses a configuration changed after selection', async () => {
      const indexRelative = '.claude/skills/typescript/_INDEX.md';
      const indexBody = '# typescript\n';
      await fs.outputFile(path.join(tempDir, indexRelative), indexBody);
      const base = await directArgs();
      const args = {
        ...base,
        entries: {
          ...base.entries,
          [indexRelative]: {
            owner: 'index' as const,
            source: 'index:typescript',
            agent: 'claude',
            sha256: sha256(indexBody),
          },
        },
        writtenIndexPaths: [indexRelative],
      };
      // Absent routing and an explicit `package_aware: true` with no packages
      // are the same runtime policy.
      await fs.outputFile(
        path.join(tempDir, '.skillsrc'),
        JSON.stringify({
          ...directConfig(),
          routing: { package_aware: true, packages: [] },
        }),
      );
      await expect(publishRoutingManifest(args)).resolves.toMatchObject({
        status: 'published',
      });

      await fs.outputFile(
        path.join(tempDir, '.skillsrc'),
        JSON.stringify({
          ...directConfig(),
          routing: { package_aware: false },
        }),
      );
      await expect(publishRoutingManifest(args)).resolves.toEqual({
        status: 'refused',
        reason: 'configuration-mismatch',
      });
    });

    it('refuses malformed routing policy and normalizes dropped entries', async () => {
      const indexRelative = '.claude/skills/typescript/_INDEX.md';
      const indexBody = '# typescript\n';
      await fs.outputFile(path.join(tempDir, indexRelative), indexBody);
      const base = await directArgs();
      const args = {
        ...base,
        entries: {
          ...base.entries,
          [indexRelative]: {
            owner: 'index' as const,
            source: 'index:typescript',
            agent: 'claude',
            sha256: sha256(indexBody),
          },
        },
        writtenIndexPaths: [indexRelative],
      };
      const malformed: unknown[] = [
        'packages',
        { package_aware: 'yes' },
        { packages: 'src' },
        { packages: [null] },
        { packages: [{ frameworks: [] }] },
        { packages: [{ path: 'src', frameworks: 'react' }] },
        { packages: [{ path: 'src', frameworks: [1] }] },
      ];
      for (const routing of malformed) {
        await fs.outputFile(
          path.join(tempDir, '.skillsrc'),
          JSON.stringify({
            ...directConfig(),
            routing,
          }),
        );
        await expect(
          publishRoutingManifest(args),
          JSON.stringify(routing),
        ).resolves.toEqual({
          status: 'refused',
          reason: 'configuration-unreadable',
        });
      }

      // Absolute, parent-escaping, drive-qualified and UNC entries are
      // runtime-ignored, so they must not make the candidate mismatch.
      await fs.outputFile(
        path.join(tempDir, '.skillsrc'),
        JSON.stringify({
          ...directConfig(),
          routing: {
            packages: [
              { path: '/abs' },
              { path: '../escape' },
              { path: 'C:/win' },
              { path: '\\\\server\\share' },
              { path: 'src/../lib' },
            ],
          },
        }),
      );
      await expect(publishRoutingManifest(args)).resolves.toMatchObject({
        status: 'published',
      });
    });

    it('stales on a routing change and republishes on the next sync', async () => {
      await installFixture(['typescript']);
      const configPath = path.join(tempDir, '.skillsrc');
      const editRouting = async (routing: unknown) => {
        const config = yaml.load(
          await fs.readFile(configPath, 'utf8'),
        ) as Record<string, unknown>;
        await fs.writeFile(configPath, yaml.dump({ ...config, routing }));
      };

      await editRouting({ package_aware: false });
      expect(await getRoutingStatus(tempDir)).toMatchObject({
        state: 'stale',
        reason: 'configuration-changed',
      });

      expect((await runCommand()).status).toBe('success');
      expect(await getRoutingStatus(tempDir)).toMatchObject({ state: 'valid' });

      await editRouting({
        package_aware: true,
        packages: [{ path: 'apps/web', frameworks: ['react'] }],
      });
      expect(await getRoutingStatus(tempDir)).toMatchObject({
        state: 'stale',
        reason: 'configuration-changed',
      });
      expect((await runCommand()).status).toBe('success');
      expect(await getRoutingStatus(tempDir)).toMatchObject({ state: 'valid' });
    });

    it('refuses publication without a target agent', async () => {
      const args = await directArgs();
      await expect(
        publishRoutingManifest({ ...args, targetAgents: [] }),
      ).resolves.toEqual({
        status: 'refused',
        reason: 'empty-target-set',
      });
    });

    it('refuses a body the configuration marks as an explicit override', async () => {
      const args = await directArgs(
        directConfig({ custom_overrides: [bodyRelative] }),
      );
      await expect(publishRoutingManifest(args)).resolves.toEqual({
        status: 'refused',
        reason: 'body-overridden',
      });
    });

    it('refuses a body entry outside its agent managed destination', async () => {
      const args = await directArgs();
      const foreign = '.claude/skills/typescript/foreign-id/SKILL.md';
      await fs.outputFile(path.join(tempDir, foreign), 'body\n');
      await expect(
        publishRoutingManifest({
          ...args,
          entries: {
            [foreign]: {
              ...args.entries[bodyRelative],
              sha256: sha256('body\n'),
            },
          },
        }),
      ).resolves.toEqual({
        status: 'refused',
        reason: 'binding-path-invalid',
      });
    });

    it('publishes when a configured category has no selected skills', async () => {
      const args = await directArgs(
        directConfig({
          skills: {
            typescript: { ref: 'typescript-v1' },
            common: { ref: 'common-v1' },
          },
        }),
      );
      const indexPath = '.claude/skills/typescript/_INDEX.md';
      await fs.outputFile(path.join(tempDir, indexPath), 'index\n');

      const result = await publishRoutingManifest({
        ...args,
        writtenIndexPaths: [indexPath],
        entries: {
          ...args.entries,
          [indexPath]: {
            owner: 'index',
            source: 'index:typescript',
            agent: 'claude',
            sha256: sha256('index\n'),
          },
        },
      });
      expect(result).toMatchObject({ status: 'published' });
      // The MCP applies the same rule: only categories with selected skills
      // require an index.
      await expect(getRoutingStatus(tempDir)).resolves.toMatchObject({
        state: 'valid',
        activation: 'inactive',
      });
    });

    it('refuses when a target agent has no category index binding', async () => {
      const args = await directArgs();
      await expect(publishRoutingManifest(args)).resolves.toEqual({
        status: 'refused',
        reason: 'incomplete-index-bindings',
      });
    });

    it('reports the lock holder process and whether it is still running', async () => {
      const release = await acquireRoutingSyncLock(tempDir);
      try {
        await expect(acquireRoutingSyncLock(tempDir)).rejects.toThrow(
          new RegExp(`pid ${process.pid}[\\s\\S]*still running`, 'i'),
        );
        await expect(acquireRoutingSyncLock(tempDir)).rejects.toThrow(
          /started/i,
        );
      } finally {
        await release();
      }

      await fs.outputFile(
        path.join(tempDir, '.ags/routing-sync.lock'),
        `${JSON.stringify({ pid: 999999, startedAt: '2020-01-01T00:00:00.000Z' })}\n`,
      );
      await expect(acquireRoutingSyncLock(tempDir)).rejects.toThrow(
        /no longer running/i,
      );
    });

    it.skipIf(process.platform === 'win32')(
      'withdraws the candidate before releasing on a signal',
      async () => {
        const before = process.listenerCount('SIGTERM');
        const release = await acquireRoutingSyncLock(tempDir);
        const manifestPath = path.join(tempDir, '.ags/routing-manifest.json');
        const lockPath = path.join(tempDir, '.ags/routing-sync.lock');
        await fs.outputFile(manifestPath, '{}\n');
        const events: string[] = [];
        const originalRemove = fs.remove.bind(fs);
        const originalUnlink = fs.unlink.bind(fs);
        const remove = vi.spyOn(fs, 'remove').mockImplementation(((
          target: string,
        ) => {
          if (hasPathSuffix(target, '/.ags/routing-manifest.json'))
            events.push('withdraw');
          return originalRemove(target);
        }) as never);
        const unlink = vi.spyOn(fs, 'unlink').mockImplementation(((
          target: string,
          ...rest: unknown[]
        ) => {
          if (hasPathSuffix(target, '/.ags/routing-sync.lock')) {
            events.push('release');
          }
          return (
            originalUnlink as unknown as (...args: unknown[]) => Promise<void>
          )(target, ...rest);
        }) as never);
        const exit = vi.spyOn(process, 'exit').mockImplementation(((
          code?: number,
        ) => {
          throw new Error(`EXIT ${code}`);
        }) as never);
        const handler = process
          .listeners('SIGTERM')
          .at(-1) as () => Promise<void>;

        try {
          await expect(handler()).rejects.toThrow('EXIT 143');
          expect(events).toEqual(['withdraw', 'release']);
          expect(exit).toHaveBeenCalledWith(143);
          expect(await fs.pathExists(manifestPath)).toBe(false);
          expect(await fs.pathExists(lockPath)).toBe(false);
          expect(process.listenerCount('SIGTERM')).toBe(before);
        } finally {
          remove.mockRestore();
          unlink.mockRestore();
          await release();
        }
      },
    );

    it('leaves the committed repository .ags/.gitignore byte-identical', async () => {
      const repoRoot = path.resolve(__dirname, '../../../..');
      const committed = await fs.readFile(
        path.join(repoRoot, '.ags/.gitignore'),
        'utf8',
      );
      await fs.outputFile(path.join(tempDir, '.ags/.gitignore'), committed);

      const release = await acquireRoutingSyncLock(tempDir);
      await release();
      expect(
        await fs.readFile(path.join(tempDir, '.ags/.gitignore'), 'utf8'),
      ).toBe(committed);
    });

    it('moves user lines out of the managed block instead of dropping them', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const gitignorePath = path.join(tempDir, '.ags/.gitignore');
      const known = [...AGS_GITIGNORE_LINES].sort();
      await fs.outputFile(
        gitignorePath,
        [
          'custom-before',
          '# >>> ags managed',
          '# do not edit inside; delete a line to opt out',
          `# ags-managed-known: ${known.join(',')}`,
          ...known,
          '# user-comment',
          'user-rule.md',
          '# <<< ags managed',
          'custom-after',
          '',
        ].join('\n'),
      );

      const release = await acquireRoutingSyncLock(tempDir);
      await release();
      const lines = (await fs.readFile(gitignorePath, 'utf8')).split('\n');
      const end = lines.indexOf('# <<< ags managed');
      expect(lines.slice(0, end)).not.toContain('# user-comment');
      expect(lines.slice(0, end)).not.toContain('user-rule.md');
      expect(lines.slice(end)).toEqual(
        expect.arrayContaining(['# user-comment', 'user-rule.md']),
      );
      expect(warn.mock.calls.flat().join('\n')).toContain(
        'Moved 2 user line(s) out of the ags managed block',
      );
      warn.mockRestore();
    });

    it('migrates a seven-line pre-block install silently and leaves a trailing newline', async () => {
      const legacy = `${AGS_GITIGNORE_LINES.join('\n')}\n`;
      await fs.outputFile(path.join(tempDir, '.ags/.gitignore'), legacy);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const release = await acquireRoutingSyncLock(tempDir);
      await release();

      const migrated = await fs.readFile(
        path.join(tempDir, '.ags/.gitignore'),
        'utf8',
      );
      expect(migrated).toContain('# >>> ags managed');
      expect(migrated.endsWith('\n')).toBe(true);
      expect(warn).not.toHaveBeenCalled();
    });

    it('warns about deleted markers only when block residue is present', async () => {
      await fs.outputFile(
        path.join(tempDir, '.ags/.gitignore'),
        '# user\n#- routing-epoch\n',
      );
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const release = await acquireRoutingSyncLock(tempDir);
      await release();

      expect(
        warn.mock.calls.some((args) =>
          String(args[0]).match(/markers were deleted/i),
        ),
      ).toBe(true);
    });

    it('does not count blank lines inside the block as moved user lines', async () => {
      await fs.outputFile(
        path.join(tempDir, '.ags/.gitignore'),
        [
          '# >>> ags managed',
          '# ags-managed-known: backups/',
          'backups/',
          '',
          '# my note',
          '# <<< ags managed',
        ].join('\n') + '\n',
      );
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const release = await acquireRoutingSyncLock(tempDir);
      await release();

      const moved = warn.mock.calls
        .map((args) => String(args[0]))
        .find((line) => /Moved \d+ user line/i.test(line));
      expect(moved).toContain('Moved 1 user line');
    });

    it('keeps a CRLF file byte-identical on repeated runs', async () => {
      const release = await acquireRoutingSyncLock(tempDir);
      await release();
      const gitignorePath = path.join(tempDir, '.ags/.gitignore');
      const crlf = (await fs.readFile(gitignorePath, 'utf8')).replace(
        /\r?\n/g,
        '\r\n',
      );
      await fs.writeFile(gitignorePath, crlf);

      const first = await acquireRoutingSyncLock(tempDir);
      await first();
      expect(await fs.readFile(gitignorePath, 'utf8')).toBe(crlf);

      const second = await acquireRoutingSyncLock(tempDir);
      await second();
      expect(await fs.readFile(gitignorePath, 'utf8')).toBe(crlf);
    });

    it('warns and leaves the file untouched for a lone end marker', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const gitignorePath = path.join(tempDir, '.ags/.gitignore');
      const content = 'custom-keep/\n# <<< ags managed\n';
      await fs.outputFile(gitignorePath, content);

      const release = await acquireRoutingSyncLock(tempDir);
      await release();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(await fs.readFile(gitignorePath, 'utf8')).toBe(content);
      warn.mockRestore();
    });

    it('warns once and re-adds the block when both markers were deleted', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const gitignorePath = path.join(tempDir, '.ags/.gitignore');
      await fs.outputFile(
        gitignorePath,
        [
          'custom-keep/',
          '# ags-managed-known: backups/',
          ...AGS_GITIGNORE_LINES,
          '',
        ].join('\n'),
      );

      const release = await acquireRoutingSyncLock(tempDir);
      await release();
      const after = await fs.readFile(gitignorePath, 'utf8');
      expect(after).toContain('# >>> ags managed');
      expect(after).toContain('# <<< ags managed');
      for (const line of AGS_GITIGNORE_LINES) {
        expect(
          after.split('\n').filter((candidate) => candidate === line),
        ).toHaveLength(1);
      }
      expect(warn.mock.calls.flat().join('\n')).toContain(
        'markers were deleted; re-adding the default block',
      );
      warn.mockRestore();
    });

    it('retries transient rename failures for the managed ignore file', async () => {
      // Force an actual rewrite: an up-to-date file would skip the rename.
      await fs.outputFile(
        path.join(tempDir, '.ags/.gitignore'),
        'backups/\npolicy-candidates.json\n',
      );
      const originalRename = fs.rename.bind(fs);
      let calls = 0;
      const retrying = vi.spyOn(fs, 'rename').mockImplementation(((
        from: string,
        to: string,
      ) => {
        if (hasPathSuffix(to, '/.ags/.gitignore') && calls < 3) {
          calls += 1;
          return Promise.reject(
            Object.assign(new Error('busy'), { code: 'EBUSY' }),
          );
        }
        return (
          originalRename as unknown as (...args: unknown[]) => Promise<void>
        )(from, to);
      }) as never);

      try {
        const release = await acquireRoutingSyncLock(tempDir);
        await release();
        expect(calls).toBe(3);
      } finally {
        retrying.mockRestore();
      }
    });

    it('releases the lock when writing the managed ignore file fails', async () => {
      await fs.outputFile(
        path.join(tempDir, '.ags/.gitignore'),
        'backups/\npolicy-candidates.json\n',
      );
      const originalRename = fs.rename.bind(fs);
      const rename = vi.spyOn(fs, 'rename').mockImplementation(((
        from: string,
        to: string,
      ) => {
        if (hasPathSuffix(to, '/.ags/.gitignore')) {
          return Promise.reject(
            Object.assign(new Error('ignore write failed'), { code: 'EIO' }),
          );
        }
        return originalRename(from, to);
      }) as never);

      try {
        await expect(acquireRoutingSyncLock(tempDir)).rejects.toThrow(
          /ignore write failed/,
        );
      } finally {
        rename.mockRestore();
      }

      expect(
        await fs.pathExists(path.join(tempDir, '.ags/routing-sync.lock')),
      ).toBe(false);
      const release = await acquireRoutingSyncLock(tempDir);
      await release();
    });

    it('warns and writes nothing when .ags is a symlink', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'ags-ags-link-'));
      const project = await fs.mkdtemp(
        path.join(os.tmpdir(), 'ags-link-proj-'),
      );
      try {
        await fs.symlink(outside, path.join(project, '.ags'));
        await expect(ensureAgsGitignore(project)).resolves.toBeUndefined();
        expect(warn).toHaveBeenCalledTimes(1);
        expect(await fs.pathExists(path.join(outside, '.gitignore'))).toBe(
          false,
        );
      } finally {
        await fs.remove(outside);
        await fs.remove(project);
      }
      warn.mockRestore();
    });

    it('records a deleted managed line as a tombstone that survives a fresh clone', async () => {
      let release = await acquireRoutingSyncLock(tempDir);
      await release();
      const gitignorePath = path.join(tempDir, '.ags/.gitignore');
      await fs.writeFile(
        gitignorePath,
        (await fs.readFile(gitignorePath, 'utf8'))
          .split('\n')
          .filter((line) => line !== 'routing-sync.lock')
          .join('\n'),
      );

      release = await acquireRoutingSyncLock(tempDir);
      await release();
      const after = await fs.readFile(gitignorePath, 'utf8');
      expect(after.split('\n')).not.toContain('routing-sync.lock');
      expect(after.split('\n')).toContain('#- routing-sync.lock');

      const clone = await fs.mkdtemp(
        path.join(os.tmpdir(), 'ags-ignore-clone-'),
      );
      try {
        await fs.outputFile(path.join(clone, '.ags/.gitignore'), after);
        const cloned = await acquireRoutingSyncLock(clone);
        await cloned();
        const clonedContent = await fs.readFile(
          path.join(clone, '.ags/.gitignore'),
          'utf8',
        );
        expect(clonedContent.split('\n')).not.toContain('routing-sync.lock');
        expect(clonedContent.split('\n')).toContain('#- routing-sync.lock');
      } finally {
        await fs.remove(clone);
      }
    });

    it('adds a newly managed ignore line that never existed in the block', async () => {
      const agsDir = path.join(tempDir, '.ags');
      await fs.ensureDir(agsDir);
      const known = AGS_GITIGNORE_LINES.filter(
        (line) => line !== 'routing-sync.lock',
      );
      await fs.outputFile(
        path.join(agsDir, '.gitignore'),
        [
          '# >>> ags managed',
          `# ags-managed-known: ${known.join(',')}`,
          ...known,
          '# <<< ags managed',
          '',
        ].join('\n'),
      );

      const release = await acquireRoutingSyncLock(tempDir);
      await release();
      const after = await fs.readFile(path.join(agsDir, '.gitignore'), 'utf8');
      expect(after.split('\n')).toContain('routing-sync.lock');
    });

    it('migrates the legacy ledger and deletes it', async () => {
      const agsDir = path.join(tempDir, '.ags');
      await fs.ensureDir(agsDir);
      const observed = AGS_GITIGNORE_LINES.filter(
        (line) => line !== 'routing-epoch',
      );
      await fs.outputFile(
        path.join(agsDir, '.gitignore'),
        `${observed.join('\n')}\n`,
      );
      await fs.outputFile(
        path.join(agsDir, '.gitignore.managed'),
        JSON.stringify({ lines: [...AGS_GITIGNORE_LINES].sort() }),
      );

      const release = await acquireRoutingSyncLock(tempDir);
      await release();
      const after = await fs.readFile(path.join(agsDir, '.gitignore'), 'utf8');
      expect(after.split('\n')).toContain('#- routing-epoch');
      expect(await fs.pathExists(path.join(agsDir, '.gitignore.managed'))).toBe(
        false,
      );
    });

    it('warns and leaves a non-regular ignore target untouched', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      await fs.ensureDir(path.join(tempDir, '.ags/.gitignore'));
      const release = await acquireRoutingSyncLock(tempDir);
      await release();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(
        (await fs.lstat(path.join(tempDir, '.ags/.gitignore'))).isDirectory(),
      ).toBe(true);

      const other = await fs.mkdtemp(path.join(os.tmpdir(), 'ags-ignore-dir-'));
      try {
        await fs.outputFile(
          path.join(other, '.ags/.gitignore'),
          'custom-keep/\n',
        );
        await fs.ensureDir(path.join(other, '.ags/.gitignore.managed'));
        const locked = await acquireRoutingSyncLock(other);
        await locked();
        expect(
          await fs.readFile(path.join(other, '.ags/.gitignore'), 'utf8'),
        ).toBe('custom-keep/\n');
      } finally {
        await fs.remove(other);
      }
      warn.mockRestore();
    });

    it('warns and leaves a corrupted managed block untouched', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const gitignorePath = path.join(tempDir, '.ags/.gitignore');
      await fs.outputFile(
        gitignorePath,
        'custom-keep/\n# >>> ags managed\nrouting-epoch\n',
      );
      const release = await acquireRoutingSyncLock(tempDir);
      await release();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(await fs.readFile(gitignorePath, 'utf8')).toBe(
        'custom-keep/\n# >>> ags managed\nrouting-epoch\n',
      );
      warn.mockRestore();
    });

    it('rebuilds from a corrupt legacy ledger without throwing', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const agsDir = path.join(tempDir, '.ags');
      await fs.ensureDir(agsDir);
      await fs.outputFile(path.join(agsDir, '.gitignore'), 'custom-keep/\n');
      await fs.outputFile(path.join(agsDir, '.gitignore.managed'), '{not json');

      const release = await acquireRoutingSyncLock(tempDir);
      await release();
      const after = await fs.readFile(path.join(agsDir, '.gitignore'), 'utf8');
      expect(after).toContain('custom-keep/');
      expect(after).toContain('# >>> ags managed');
      expect(await fs.pathExists(path.join(agsDir, '.gitignore.managed'))).toBe(
        false,
      );
      // Two warnings: the ledger is unreadable, and its presence is also the
      // residue that proves a managed block existed here.
      expect(warn).toHaveBeenCalledTimes(2);
      warn.mockRestore();
    });

    it('releases the held lock from the signal handler before exiting', async () => {
      const before = process.listenerCount('SIGINT');
      const release = await acquireRoutingSyncLock(tempDir);
      expect(process.listenerCount('SIGINT')).toBe(before + 1);
      const exit = vi.spyOn(process, 'exit').mockImplementation(((
        code?: number,
      ) => {
        throw new Error(`EXIT ${code}`);
      }) as never);
      const handler = process.listeners('SIGINT').at(-1) as () => Promise<void>;

      await expect(handler()).rejects.toThrow('EXIT 130');
      expect(exit).toHaveBeenCalledWith(130);
      expect(
        await fs.pathExists(path.join(tempDir, '.ags/routing-sync.lock')),
      ).toBe(false);
      expect(process.listenerCount('SIGINT')).toBe(before);
      await release();
    });

    it('ignores the routing artifacts from a fresh lock acquisition', async () => {
      const release = await acquireRoutingSyncLock(tempDir);
      try {
        const gitignore = await fs.readFile(
          path.join(tempDir, '.ags/.gitignore'),
          'utf8',
        );
        for (const line of [
          'routing-manifest.json',
          'routing-epoch',
          'routing-sync.lock',
          'routing-epoch.*.tmp',
          '.routing-manifest-*.tmp',
        ]) {
          expect(gitignore.split('\n')).toContain(line);
        }
      } finally {
        await release();
      }
    });

    it('adds missing ignore lines without dropping user lines', async () => {
      await fs.outputFile(
        path.join(tempDir, '.ags/.gitignore'),
        'custom-keep/\nbackups/\n',
      );
      const release = await acquireRoutingSyncLock(tempDir);
      try {
        const lines = (
          await fs.readFile(path.join(tempDir, '.ags/.gitignore'), 'utf8')
        ).split('\n');
        expect(lines).toContain('custom-keep/');
        expect(lines).toContain('backups/');
        expect(lines).toContain('routing-manifest.json');
        expect(lines).toContain('routing-sync.lock');
      } finally {
        await release();
      }
    });

    it('reports a partial release when the epoch cannot advance', async () => {
      const release = await acquireRoutingSyncLock(tempDir);
      const epochPath = path.join(tempDir, '.ags/routing-epoch');
      await fs.remove(epochPath);
      await fs.ensureDir(epochPath);

      await expect(release()).rejects.toThrow(/partial release/i);
      expect(
        await fs.pathExists(path.join(tempDir, '.ags/routing-sync.lock')),
      ).toBe(false);
    });

    it('reports the held lock through SyncCommand without crashing', async () => {
      await writeConfig(['typescript']);
      const metadataText = await registryMetadata();
      await publishCategory(
        'typescript',
        refFor(metadataText, 'typescript'),
        '1'.repeat(40),
      );
      publishDefaultBranch();

      const release = await acquireRoutingSyncLock(tempDir);
      try {
        const outcome = await runCommand();
        expect(outcome.status).toBe('failure');
        if (outcome.status !== 'failure') return;
        expect(outcome.failure.message).toMatch(/already in progress/i);
        expect(outcome.failure.message).toMatch(
          new RegExp(`pid ${process.pid}`),
        );
        const reported = vi
          .mocked(console.error)
          .mock.calls.some((args) =>
            String(args[1]).match(/already in progress/i),
          );
        expect(reported).toBe(true);
      } finally {
        await release();
      }
    });

    it('publishes when Kiro is first and Claude supplies the indexes', async () => {
      await installFixture(['typescript'], [Agent.Kiro, Agent.Claude]);

      const noted = vi
        .mocked(console.log)
        .mock.calls.some((args) =>
          String(args[0]).match(/incomplete-index-bindings/i),
        );
      expect(noted).toBe(false);
      expect(
        await fs.pathExists(path.join(tempDir, '.ags/routing-manifest.json')),
      ).toBe(true);
      expect(await getRoutingStatus(tempDir)).toMatchObject({
        state: 'valid',
        activation: 'inactive',
      });
    });

    it('refuses a body entry whose source ref differs from the selection', async () => {
      const args = await directArgs();
      await expect(
        publishRoutingManifest({
          ...args,
          entries: {
            [bodyRelative]: {
              ...args.entries[bodyRelative],
              source: 'skill:typescript/typescript-language@other-ref',
            },
          },
        }),
      ).resolves.toEqual({
        status: 'refused',
        reason: 'body-provenance-mismatch',
      });
    });

    it('refuses a body whose installed bytes differ from its entry digest', async () => {
      const args = await directArgs();
      await expect(
        publishRoutingManifest({
          ...args,
          entries: {
            [bodyRelative]: {
              ...args.entries[bodyRelative],
              sha256: 'f'.repeat(64),
            },
          },
        }),
      ).resolves.toEqual({
        status: 'refused',
        reason: 'body-provenance-mismatch',
      });
    });

    it('refuses an unknown target agent', async () => {
      const args = await directArgs();
      await expect(
        publishRoutingManifest({
          ...args,
          targetAgents: ['claude', 'unknown-agent'],
        }),
      ).resolves.toEqual({
        status: 'refused',
        reason: 'binding-path-invalid',
      });
    });

    it('refuses an index this run did not write', async () => {
      const args = await directArgs();
      const indexPath = '.claude/skills/typescript/_INDEX.md';
      await fs.outputFile(path.join(tempDir, indexPath), 'index\n');
      await expect(
        publishRoutingManifest({
          ...args,
          entries: {
            ...args.entries,
            [indexPath]: {
              owner: 'index',
              source: 'index:typescript',
              agent: 'claude',
              sha256: sha256('index\n'),
            },
          },
        }),
      ).resolves.toEqual({
        status: 'refused',
        reason: 'index-provenance-mismatch',
      });
    });

    it('refuses an index with a divergent digest or foreign path', async () => {
      const args = await directArgs();
      const indexPath = '.claude/skills/typescript/_INDEX.md';
      await fs.outputFile(path.join(tempDir, indexPath), 'index\n');
      const base = {
        ...args,
        writtenIndexPaths: [indexPath],
        entries: {
          ...args.entries,
          [indexPath]: {
            owner: 'index' as const,
            source: 'index:typescript',
            agent: 'claude',
            sha256: sha256('index\n'),
          },
        },
      };
      await expect(
        publishRoutingManifest({
          ...base,
          entries: {
            ...base.entries,
            [indexPath]: { ...base.entries[indexPath], sha256: 'e'.repeat(64) },
          },
        }),
      ).resolves.toEqual({
        status: 'refused',
        reason: 'index-provenance-mismatch',
      });

      const foreign = '.claude/skills/typescript/foreign/_INDEX.md';
      await fs.outputFile(path.join(tempDir, foreign), 'index\n');
      await expect(
        publishRoutingManifest({
          ...args,
          writtenIndexPaths: [foreign],
          entries: {
            ...args.entries,
            [foreign]: {
              owner: 'index',
              source: 'index:typescript',
              agent: 'claude',
              sha256: sha256('index\n'),
            },
          },
        }),
      ).resolves.toEqual({
        status: 'refused',
        reason: 'binding-path-invalid',
      });
    });

    it.each([
      '[]',
      'registry: x',
      'registry: x\nskills: []',
      'registry: x\nagents: claude\nskills: {}',
      'registry: x\nskills: {}\nagents: []\nskills_mode: 5',
      'registry: x\nskills: {}\nagents: []\ncustom_overrides: nope',
      'registry: 5\nskills: {}\nagents: []',
      'registry: x\nskills: {}\nagents: [5]',
      'registry: x\nskills: {typescript: 5}\nagents: []',
    ])('reports unreadable configuration for %j', async (configuration) => {
      const args = await directArgs();
      await fs.outputFile(path.join(tempDir, '.skillsrc'), configuration);
      await expect(publishRoutingManifest(args)).resolves.toEqual({
        status: 'refused',
        reason: 'configuration-unreadable',
      });
    });

    it('does not trust a malformed lock holder record', async () => {
      await fs.outputFile(
        path.join(tempDir, '.ags/routing-sync.lock'),
        '{"pid":',
      );
      await expect(acquireRoutingSyncLock(tempDir)).rejects.toThrow(
        /holder process and start time are unknown/i,
      );
      await fs.outputFile(
        path.join(tempDir, '.ags/routing-sync.lock'),
        JSON.stringify({ pid: '1234', startedAt: 5 }),
      );
      await expect(acquireRoutingSyncLock(tempDir)).rejects.toThrow(
        /holder process and start time are unknown/i,
      );
      await fs.outputFile(
        path.join(tempDir, '.ags/routing-sync.lock'),
        JSON.stringify([{ pid: process.pid }]),
      );
      await expect(acquireRoutingSyncLock(tempDir)).rejects.toThrow(
        /holder process and start time are unknown/i,
      );
      await fs.outputFile(
        path.join(tempDir, '.ags/routing-sync.lock'),
        JSON.stringify({ pid: 0, startedAt: '2020-01-01T00:00:00.000Z' }),
      );
      await expect(acquireRoutingSyncLock(tempDir)).rejects.toThrow(
        /holder process and start time are unknown/i,
      );
    });

    it('leaves a lock that another writer replaced, and tolerates a removed lock', async () => {
      const replaced = await acquireRoutingSyncLock(tempDir);
      const lockPath = path.join(tempDir, '.ags/routing-sync.lock');
      await fs.remove(lockPath);
      await fs.outputFile(lockPath, 'other-writer\n');
      await replaced();
      expect(await fs.readFile(lockPath, 'utf8')).toBe('other-writer\n');

      await fs.remove(lockPath);
      const removed = await acquireRoutingSyncLock(tempDir);
      await fs.remove(lockPath);
      await expect(removed()).resolves.toBeUndefined();
    });

    it('does not withdraw a non-regular manifest target', async () => {
      await fs.ensureDir(path.join(tempDir, '.ags/routing-manifest.json'));
      await expect(withdrawRoutingManifest(tempDir)).resolves.toBeUndefined();
      expect(
        await fs.pathExists(path.join(tempDir, '.ags/routing-manifest.json')),
      ).toBe(true);
    });

    it('withdraws nothing when no candidate exists', async () => {
      await expect(withdrawRoutingManifest(tempDir)).resolves.toBeUndefined();
    });

    it('fails closed when the lock path or epoch path is not a regular file', async () => {
      await fs.ensureDir(path.join(tempDir, '.ags/routing-sync.lock'));
      await expect(acquireRoutingSyncLock(tempDir)).rejects.toThrow();
      await fs.remove(path.join(tempDir, '.ags/routing-sync.lock'));

      await fs.ensureDir(path.join(tempDir, '.ags/routing-epoch'));
      await expect(acquireRoutingSyncLock(tempDir)).rejects.toThrow(
        /not a regular file/i,
      );
      expect(
        await fs.pathExists(path.join(tempDir, '.ags/routing-sync.lock')),
      ).toBe(false);
    });

    it('reports unreadable configuration when .skillsrc is a symlink or directory', async () => {
      const args = await directArgs();
      const target = path.join(tempDir, 'outside.skillsrc');
      await fs.outputFile(target, JSON.stringify(args.config));
      await fs.remove(path.join(tempDir, '.skillsrc'));
      await fs.symlink(target, path.join(tempDir, '.skillsrc'));
      await expect(publishRoutingManifest(args)).resolves.toEqual({
        status: 'refused',
        reason: 'configuration-unreadable',
      });

      await fs.remove(path.join(tempDir, '.skillsrc'));
      await fs.ensureDir(path.join(tempDir, '.skillsrc'));
      await expect(publishRoutingManifest(args)).resolves.toEqual({
        status: 'refused',
        reason: 'configuration-unreadable',
      });
    });

    it('refuses to publish when .ags is a symlink and ignores unrelated entries', async () => {
      const args = await directArgs();
      const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'ags-outside-'));
      await fs.symlink(outside, path.join(tempDir, '.ags'));
      await expect(publishRoutingManifest(args)).rejects.toThrow(
        /not a real project directory/i,
      );
      await fs.remove(path.join(tempDir, '.ags'));

      const indexPath = '.claude/skills/typescript/_INDEX.md';
      await fs.outputFile(path.join(tempDir, indexPath), 'index\n');
      await fs.outputFile(
        path.join(
          tempDir,
          '.claude/skills/typescript/ts-core/references/guide.md',
        ),
        'guide',
      );
      await expect(
        publishRoutingManifest({
          ...args,
          writtenIndexPaths: [indexPath],
          entries: {
            ...args.entries,
            [indexPath]: {
              owner: 'index',
              source: 'index:typescript',
              agent: 'claude',
              sha256: sha256('index\n'),
            },
            '.claude/commands/foo.md': {
              owner: 'workflow',
              source: 'workflow:foo',
              agent: 'claude',
              sha256: sha256('workflow'),
            },
            '.claude/skills/typescript/ts-core/references/guide.md': {
              owner: 'skill',
              source: 'skill:typescript/typescript-language@typescript-v1',
              agent: 'claude',
              sha256: sha256('guide'),
            },
            '.claude/skills/typescript/other/SKILL.md': {
              owner: 'skill',
              source: 'other-source',
              agent: 'claude',
              sha256: sha256('other'),
            },
            '.claude/skills/typescript/extra/_INDEX.md': {
              owner: 'skill',
              source: 'other-source',
              agent: 'claude',
              sha256: sha256('other'),
            },
            '.claude/skills/typescript/note.md': {
              owner: 'index',
              source: 'index:typescript',
              agent: 'claude',
              sha256: sha256('note'),
            },
            '.claude/skills/typescript/unknown/_INDEX.md': {
              owner: 'index',
              source: 'index:unknown',
              agent: 'claude',
              sha256: sha256('unknown'),
            },
          },
        }),
      ).resolves.toMatchObject({ status: 'published' });
    });

    it.each([
      'registry: https://github.com/example/repo\nagents: [claude]\nskills:\n  typescript:\n    ref: null\ncustom_overrides: []',
      'registry: https://github.com/example/repo\nagents: [claude]\nskills:\n  typescript:\n    ref: typescript-v1\n    include: [typescript-language]\ncustom_overrides: []',
      'registry: https://github.com/example/repo\nagents: [claude]\nskills:\n  typescript:\n    ref: typescript-v1\n    exclude: [typescript-language]\ncustom_overrides: []',
      'registry: https://github.com/example/repo\nagents: [claude]\nskills:\n  typescript:\ncustom_overrides: []',
      'registry: https://github.com/example/repo\nagents: [claude]\nskills:\n  typescript:\n    ref: typescript-v1\n    exclude: "- typescript-language - typescript-tooling"\ncustom_overrides: []',
      'registry: https://github.com/example/repo\nagents: [claude]\nskills:\n  typescript:\n    ref: typescript-v1\n    exclude: "[typescript-language,typescript-tooling]"\ncustom_overrides: []',
      'registry: https://github.com/example/repo\nagents: [claude]\nskills:\n  typescript:\n    ref: typescript-v1\n    exclude: typescript-language, typescript-tooling\ncustom_overrides: []',
    ])('reports a configuration mismatch for %j', async (configuration) => {
      const args = await directArgs();
      await fs.outputFile(path.join(tempDir, '.skillsrc'), configuration);
      await expect(publishRoutingManifest(args)).resolves.toEqual({
        status: 'refused',
        reason: 'configuration-mismatch',
      });
    });

    it('publishes with optional configuration fields omitted', async () => {
      const config = {
        registry: 'https://github.com/example/repo',
        // Legacy alias: the publisher normalizes openai to the codex agent.
        agents: ['openai' as unknown as Agent],
        skills: { typescript: { ref: 'typescript-v1' } },
      } as SkillConfig;
      const args = await directArgs(config);
      const indexPath = '.claude/skills/typescript/_INDEX.md';
      await fs.outputFile(path.join(tempDir, indexPath), 'index\n');

      await expect(
        publishRoutingManifest({
          ...args,
          writtenIndexPaths: [indexPath],
          entries: {
            ...args.entries,
            [indexPath]: {
              owner: 'index',
              source: 'index:typescript',
              agent: 'claude',
              sha256: sha256('index\n'),
            },
          },
        }),
      ).resolves.toMatchObject({ status: 'published' });
    });

    it('accepts an empty legacy exclude list and requires a generated index', async () => {
      const args = await directArgs();
      await fs.outputFile(
        path.join(tempDir, '.skillsrc'),
        'registry: https://github.com/example/repo\nagents: [claude]\nskills:\n  typescript:\n    ref: typescript-v1\n    exclude: ""\ncustom_overrides: []',
      );
      await expect(publishRoutingManifest(args)).resolves.toEqual({
        status: 'refused',
        reason: 'incomplete-index-bindings',
      });
    });

    it('falls back to the default ref for a category missing from the configuration', async () => {
      const args = await directArgs();
      const relative = '.claude/skills/common/common-tdd/SKILL.md';
      await fs.outputFile(path.join(tempDir, relative), 'body\n');
      await expect(
        publishRoutingManifest({
          ...args,
          skills: [
            ...args.skills,
            {
              category: 'common',
              skill: 'common-tdd',
              files: [{ name: 'SKILL.md', content: 'body\n' }],
            },
          ],
          entries: {
            ...args.entries,
            [relative]: {
              owner: 'skill',
              source: 'skill:common/common-tdd@main',
              agent: 'claude',
              sha256: sha256('body\n'),
            },
          },
        }),
      ).resolves.toEqual({
        status: 'refused',
        reason: 'incomplete-index-bindings',
      });
    });

    it('retries transient epoch rename failures and fails fast on others', async () => {
      const originalRename = fs.rename.bind(fs) as (
        from: string,
        to: string,
      ) => Promise<void>;
      let calls = 0;
      const transient = vi.spyOn(fs, 'rename').mockImplementation(((
        from: string,
        to: string,
      ) => {
        if (to.endsWith('routing-epoch') && calls < 3) {
          calls += 1;
          return Promise.reject(
            Object.assign(new Error('busy'), { code: 'EBUSY' }),
          );
        }
        return originalRename(from, to);
      }) as never);
      const release = await acquireRoutingSyncLock(tempDir);
      expect(calls).toBe(3);
      await release();
      transient.mockRestore();

      const originalRenameAgain = fs.rename.bind(fs);
      const permanent = vi.spyOn(fs, 'rename').mockImplementation(((
        from: string,
        to: string,
      ) => {
        if (to.endsWith('routing-epoch')) {
          return Promise.reject(
            Object.assign(new Error('denied'), { code: 'EISDIR' }),
          );
        }
        return (
          originalRenameAgain as unknown as (
            ...args: unknown[]
          ) => Promise<void>
        )(from, to);
      }) as never);
      await expect(acquireRoutingSyncLock(tempDir)).rejects.toThrow(/denied/);
      permanent.mockRestore();
    });

    it('reports an acquisition error when .ags cannot be used as a directory', async () => {
      // Deterministic on every OS: a regular file where the directory belongs
      // makes ensureDir/open fail without relying on POSIX permission bits.
      await fs.outputFile(path.join(tempDir, '.ags'), 'not a directory\n');

      await expect(acquireRoutingSyncLock(tempDir)).rejects.toThrow(
        /Routing manifest directory is not a real project directory\./,
      );
    });

    const itPosixHere = process.platform === 'win32' ? it.skip : it;
    itPosixHere(
      'reports an acquisition error when the lock directory is unwritable',
      async () => {
        if (process.getuid?.() === 0) return;
        await fs.ensureDir(path.join(tempDir, '.ags'));
        await fs.chmod(path.join(tempDir, '.ags'), 0o500);
        try {
          await expect(acquireRoutingSyncLock(tempDir)).rejects.toThrow(
            /EACCES|EPERM/,
          );
        } finally {
          await fs.chmod(path.join(tempDir, '.ags'), 0o700);
        }
      },
    );

    it('refuses an index bound to a non-target agent', async () => {
      const args = await directArgs();
      const indexPath = '.kiro/skills/typescript/_INDEX.md';
      await fs.outputFile(path.join(tempDir, indexPath), 'index\n');
      await expect(
        publishRoutingManifest({
          ...args,
          writtenIndexPaths: [indexPath],
          entries: {
            ...args.entries,
            [indexPath]: {
              owner: 'index',
              source: 'index:typescript',
              agent: 'kiro',
              sha256: sha256('index\n'),
            },
          },
        }),
      ).resolves.toEqual({
        status: 'refused',
        reason: 'index-provenance-mismatch',
      });
    });

    it('refuses to replace a non-regular candidate target', async () => {
      const args = await directArgs();
      const indexPath = '.claude/skills/typescript/_INDEX.md';
      await fs.outputFile(path.join(tempDir, indexPath), 'index\n');
      await fs.ensureDir(path.join(tempDir, '.ags/routing-manifest.json'));
      await expect(
        publishRoutingManifest({
          ...args,
          writtenIndexPaths: [indexPath],
          entries: {
            ...args.entries,
            [indexPath]: {
              owner: 'index',
              source: 'index:typescript',
              agent: 'claude',
              sha256: sha256('index\n'),
            },
          },
        }),
      ).rejects.toThrow(/not a regular project file/i);
    });

    it('warns instead of throwing when .ags/.gitignore is not a regular file', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      await fs.ensureDir(path.join(tempDir, '.ags/.gitignore'));
      const release = await acquireRoutingSyncLock(tempDir);
      await release();
      expect(warn).toHaveBeenCalled();
      expect(
        (await fs.lstat(path.join(tempDir, '.ags/.gitignore'))).isDirectory(),
      ).toBe(true);
    });

    it('notes a skipped candidate for a legacy config filename', async () => {
      await installFixture(['typescript']);
      await fs.move(
        path.join(tempDir, '.skillsrc'),
        path.join(tempDir, '.skillsrc.yaml'),
      );

      expect((await runCommand()).status).toBe('success');
      const noted = vi
        .mocked(console.log)
        .mock.calls.some((args) =>
          String(args[0]).match(/routing manifest not written/i),
        );
      expect(noted).toBe(true);
    });
  });
});
