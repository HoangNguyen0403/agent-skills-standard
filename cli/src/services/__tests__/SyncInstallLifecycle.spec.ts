import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { Agent } from '../../constants';
import { SkillConfig } from '../../models/config';
import { CollectedSkill, RegistryMetadata } from '../../models/types';
import { GithubService } from '../GithubService';
import { LOCKFILE_NAME, sha256 } from '../LockfileService';
import { SyncService } from '../SyncService';

describe('SyncInstallLifecycle', () => {
  let syncService: SyncService;
  let tempDir: string;
  let originalCwd: string;

  const skillFixture: CollectedSkill = {
    category: 'typescript',
    skill: 'ts-core',
    files: [
      { name: 'SKILL.md', content: 'original-skill' },
      { name: 'references/guide.md', content: 'original-guide' },
    ],
  };

  function makeConfig(overrides: Partial<SkillConfig> = {}): SkillConfig {
    return {
      registry: 'https://github.com/example/repo',
      agents: [Agent.Claude],
      skills: { typescript: { ref: 'v1' } },
      workflows: [],
      custom_overrides: [],
      ...overrides,
    };
  }

  async function runSync(
    config: SkillConfig,
    skills: CollectedSkill[],
    opts: {
      dryRun?: boolean;
      force?: string[];
      workflows?: CollectedSkill[];
      specialistsOk?: boolean;
    } = {},
  ) {
    await syncService.beginInstall(config, {
      dryRun: Boolean(opts.dryRun),
      force: opts.force ?? [],
      projectRoot: tempDir,
    });
    await syncService.writeSkills(skills, config);
    if (opts.workflows && opts.workflows.length > 0) {
      await syncService.writeWorkflows(opts.workflows, config);
    }
    const plan = await syncService.completeInstall(config, {
      skills,
      workflows: opts.workflows ?? [],
      specialistsOk: opts.specialistsOk ?? true,
    });
    return plan;
  }

  beforeEach(async () => {
    originalCwd = process.cwd();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ags-lifecycle-test-'));
    process.chdir(tempDir);
    syncService = new SyncService();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.remove(tempDir);
    vi.restoreAllMocks();
  });

  it('1. first run writes files and a v2 lock with skill entries', async () => {
    const config = makeConfig();
    const plan = await runSync(config, [skillFixture]);

    expect(plan.added.length).toBe(2);
    const skillPath = path.join(
      tempDir,
      '.claude/skills/typescript/ts-core/SKILL.md',
    );
    const guidePath = path.join(
      tempDir,
      '.claude/skills/typescript/ts-core/references/guide.md',
    );

    expect(await fs.pathExists(skillPath)).toBe(true);
    expect(await fs.readFile(skillPath, 'utf8')).toBe('original-skill');
    expect(await fs.pathExists(guidePath)).toBe(true);
    expect(await fs.readFile(guidePath, 'utf8')).toBe('original-guide');

    const lockPath = path.join(tempDir, LOCKFILE_NAME);
    expect(await fs.pathExists(lockPath)).toBe(true);
    const lock = await fs.readJson(lockPath);
    expect(lock.version).toBe(2);
    expect(lock.sources['skills/typescript']).toEqual({
      ref: 'v1',
      commit: null,
    });
    expect(
      lock.entries['.claude/skills/typescript/ts-core/SKILL.md'],
    ).toBeDefined();
    expect(
      lock.entries['.claude/skills/typescript/ts-core/SKILL.md'].owner,
    ).toBe('skill');
  });

  it('2. second run with changed upstream content after user edited one file keeps edit and updates other', async () => {
    const config = makeConfig();
    await runSync(config, [skillFixture]);

    // User edits SKILL.md
    const skillPath = path.join(
      tempDir,
      '.claude/skills/typescript/ts-core/SKILL.md',
    );
    await fs.outputFile(skillPath, 'user-edited-skill');

    // Upstream has new versions for both files
    const updatedSkillFixture: CollectedSkill = {
      category: 'typescript',
      skill: 'ts-core',
      files: [
        { name: 'SKILL.md', content: 'upstream-skill-v2' },
        { name: 'references/guide.md', content: 'upstream-guide-v2' },
      ],
    };

    const plan = await runSync(config, [updatedSkillFixture]);

    expect(plan.kept).toContain('.claude/skills/typescript/ts-core/SKILL.md');
    expect(plan.updated).toContain(
      '.claude/skills/typescript/ts-core/references/guide.md',
    );

    // Disk checks
    expect(await fs.readFile(skillPath, 'utf8')).toBe('user-edited-skill');
    const guidePath = path.join(
      tempDir,
      '.claude/skills/typescript/ts-core/references/guide.md',
    );
    expect(await fs.readFile(guidePath, 'utf8')).toBe('upstream-guide-v2');
  });

  it('3. category removed from config prunes unchanged files and creates backup', async () => {
    const config = makeConfig();
    await runSync(config, [skillFixture]);

    // Remove typescript category
    const emptyConfig = makeConfig({ skills: {} });
    const plan = await runSync(emptyConfig, []);

    expect(plan.pruned.length).toBe(2);
    expect(plan.pruned).toContain('.claude/skills/typescript/ts-core/SKILL.md');
    expect(plan.pruned).toContain(
      '.claude/skills/typescript/ts-core/references/guide.md',
    );
    expect(plan.backupId).toBeTruthy();

    const skillPath = path.join(
      tempDir,
      '.claude/skills/typescript/ts-core/SKILL.md',
    );
    expect(await fs.pathExists(skillPath)).toBe(false);

    const backupDir = path.join(tempDir, '.ags/backups', plan.backupId!);
    expect(await fs.pathExists(backupDir)).toBe(true);
  });
  it('prunes retired members, adds PM, refreshes owned indexes, and keeps them on no-op sync', async () => {
    const skillContent = (skill: string): string =>
      [
        '---',
        `name: ${skill}`,
        `description: ${skill} test skill`,
        'metadata:',
        '  triggers:',
        '    files: []',
        '    keywords: []',
        '---',
        '## **Priority: P1**',
        '',
      ].join('\n');
    const common = (skill: string): CollectedSkill => ({
      category: 'common',
      skill,
      files: [{ name: 'SKILL.md', content: skillContent(skill) }],
    });
    const retiredSkills = [
      common('common-business-requirements'),
      common('common-product-requirements'),
      common('common-product-evidence'),
    ];
    const oldConfig = makeConfig({
      agents: [Agent.Codex],
      skills: { common: { ref: 'common-v2.0.0' } },
    });
    const repoInfoLookup = vi
      .spyOn(GithubService.prototype, 'getRepoInfo')
      .mockResolvedValue(null);
    const rawMetadataLookup = vi
      .spyOn(GithubService.prototype, 'getRawFile')
      .mockResolvedValue(null);
    const localMetadata = (await fs.readJson(
      path.resolve(originalCwd, '..', 'skills', 'metadata.json'),
    )) as RegistryMetadata;
    await syncService.beginInstall(oldConfig, {
      dryRun: false,
      force: [],
      projectRoot: tempDir,
    });
    await syncService.writeSkills(retiredSkills, oldConfig);
    await syncService.completeInstall(oldConfig, {
      skills: retiredSkills,
      workflows: [],
      specialistsOk: true,
      refreshIndices: true,
      localMetadata,
    });
    const bridgeRel = '.codex/rules/agent-skill-standard-rule.md';
    const bridgePath = path.join(tempDir, bridgeRel);
    const originalBridgeBytes = await fs.readFile(bridgePath);
    const originalLock = await fs.readJson(path.join(tempDir, LOCKFILE_NAME));
    expect(originalLock.entries[bridgeRel].sha256).toBe(
      sha256(originalBridgeBytes),
    );
    const customPath = path.join(
      tempDir,
      '.codex/skills/common/custom/private/SKILL.md',
    );
    await fs.outputFile(customPath, 'user-owned content');
    const upgradedConfig = makeConfig({
      agents: [Agent.Codex],
      skills: {
        common: { ref: 'common-v3.0.0' },
        'product-management': { ref: 'product-management-v1.1.0' },
      },
    });
    const productManagement = (skill: string): CollectedSkill => ({
      category: 'product-management',
      skill,
      files: [{ name: 'SKILL.md', content: skillContent(skill) }],
    });

    const upgradedSkills = [
      common('common-retained'),
      productManagement('product-business-requirements'),
      productManagement('product-requirements'),
    ];
    await syncService.beginInstall(upgradedConfig, {
      dryRun: false,
      force: [],
      projectRoot: tempDir,
    });
    await syncService.writeSkills(upgradedSkills, upgradedConfig);
    const plan = await syncService.completeInstall(upgradedConfig, {
      skills: upgradedSkills,
      workflows: [],
      specialistsOk: true,
      refreshIndices: true,
      localMetadata,
    });

    const commonIndexPath = path.join(
      tempDir,
      '.codex/skills/common/_INDEX.md',
    );
    const commonIndex = await fs.readFile(commonIndexPath, 'utf8');
    expect(commonIndex).toContain('common-retained');
    const productManagementIndexPath = path.join(
      tempDir,
      '.codex/skills/product-management/_INDEX.md',
    );
    const productManagementIndex = await fs.readFile(
      productManagementIndexPath,
      'utf8',
    );
    expect(productManagementIndex).toContain('product-business-requirements');
    expect(productManagementIndex).toContain('product-requirements');
    const router = await fs.readFile(path.join(tempDir, 'AGENTS.md'), 'utf8');
    expect(router).toContain(
      '| `*.json`, `*.md` | `<SKILLS>/common/_INDEX.md`, `<SKILLS>/product-management/_INDEX.md` |',
    );
    expect(router).not.toMatch(
      /common-(business-requirements|product-requirements|product-evidence)/,
    );
    const lock = await fs.readJson(path.join(tempDir, LOCKFILE_NAME));
    expect(lock.entries['.codex/skills/common/_INDEX.md'].sha256).toBe(
      sha256(await fs.readFile(commonIndexPath)),
    );
    expect(
      lock.entries['.codex/skills/product-management/_INDEX.md'].sha256,
    ).toBe(sha256(await fs.readFile(productManagementIndexPath)));
    const upgradedBridgeBytes = await fs.readFile(bridgePath);
    expect(upgradedBridgeBytes).toEqual(originalBridgeBytes);
    expect(lock.entries[bridgeRel].sha256).toBe(sha256(upgradedBridgeBytes));
    expect(plan.pruned).not.toContain(bridgeRel);
    expect(plan.added).not.toContain(bridgeRel);
    expect(plan.updated).not.toContain(bridgeRel);
    expect(repoInfoLookup).not.toHaveBeenCalled();
    expect(rawMetadataLookup).not.toHaveBeenCalled();

    for (const retired of [
      'common-business-requirements',
      'common-product-requirements',
      'common-product-evidence',
    ]) {
      expect(commonIndex).not.toContain(retired);
      expect(productManagementIndex).not.toContain(retired);
      expect(
        await fs.pathExists(
          path.join(tempDir, '.codex/skills/common', retired, 'SKILL.md'),
        ),
      ).toBe(false);
    }
    expect(plan.pruned).toHaveLength(3);
    expect(
      await fs.pathExists(
        path.join(
          tempDir,
          '.codex/skills/product-management/product-business-requirements/SKILL.md',
        ),
      ),
    ).toBe(true);
    expect(
      await fs.pathExists(
        path.join(
          tempDir,
          '.codex/skills/product-management/product-requirements/SKILL.md',
        ),
      ),
    ).toBe(true);
    expect(await fs.readFile(customPath, 'utf8')).toBe('user-owned content');
    await syncService.beginInstall(upgradedConfig, {
      dryRun: false,
      force: [],
      projectRoot: tempDir,
    });
    await syncService.writeSkills(upgradedSkills, upgradedConfig);
    const noOpPlan = await syncService.completeInstall(upgradedConfig, {
      skills: upgradedSkills,
      workflows: [],
      specialistsOk: true,
      refreshIndices: true,
      localMetadata,
    });
    const noOpIndexPaths = [
      '.codex/skills/common/_INDEX.md',
      '.codex/skills/product-management/_INDEX.md',
    ];
    for (const indexPath of noOpIndexPaths) {
      expect(noOpPlan.pruned).not.toContain(indexPath);
      expect(noOpPlan.added).not.toContain(indexPath);
      expect(noOpPlan.updated).not.toContain(indexPath);
    }
    expect(noOpPlan.pruned).not.toContain(bridgeRel);
    expect(noOpPlan.added).not.toContain(bridgeRel);
    expect(noOpPlan.updated).not.toContain(bridgeRel);
    const noOpBridgeBytes = await fs.readFile(bridgePath);
    expect(noOpBridgeBytes).toEqual(upgradedBridgeBytes);
    expect(noOpPlan.backupId).toBeNull();
    const noOpLock = await fs.readJson(path.join(tempDir, LOCKFILE_NAME));
    expect(noOpLock.entries[bridgeRel].sha256).toBe(sha256(noOpBridgeBytes));
    expect(noOpLock.entries[noOpIndexPaths[0]].sha256).toBe(
      sha256(await fs.readFile(commonIndexPath)),
    );
    expect(noOpLock.entries[noOpIndexPaths[1]].sha256).toBe(
      sha256(await fs.readFile(productManagementIndexPath)),
    );
  });

  it('4. category still configured but zero skills assembled does not prune', async () => {
    const config = makeConfig();
    await runSync(config, [skillFixture]);

    // Simulated network/fetch failure: typescript category configured but empty skills returned
    const plan = await runSync(config, []);

    expect(plan.pruned.length).toBe(0);
    const skillPath = path.join(
      tempDir,
      '.claude/skills/typescript/ts-core/SKILL.md',
    );
    expect(await fs.pathExists(skillPath)).toBe(true);
  });

  it('5. config.workflows undefined and zero workflows assembled retains existing workflow entries', async () => {
    const config = makeConfig();
    await runSync(config, [skillFixture]);

    // Seed lock with one workflow entry and put the file on disk
    const lockPath = path.join(tempDir, LOCKFILE_NAME);
    const lock = await fs.readJson(lockPath);
    const wfRel = '.claude/commands/sdlc.md';
    const wfContent = '# SDLC Workflow';
    await fs.outputFile(path.join(tempDir, wfRel), wfContent);
    lock.entries[wfRel] = {
      owner: 'workflow',
      source: 'workflow:sdlc',
      agent: 'claude',
      sha256: sha256(wfContent),
    };
    await fs.writeJson(lockPath, lock, { spaces: 2 });

    // config with workflows undefined and zero workflows assembled
    const cfgWithoutWf = makeConfig({ workflows: undefined });
    const plan = await runSync(cfgWithoutWf, [skillFixture], { workflows: [] });

    expect(plan.pruned).not.toContain(wfRel);
    expect(await fs.pathExists(path.join(tempDir, wfRel))).toBe(true);

    const updatedLock = await fs.readJson(lockPath);
    expect(updatedLock.entries[wfRel]).toBeDefined();
  });

  it('6. prune: false leaves files intact when category is removed', async () => {
    const config = makeConfig();
    await runSync(config, [skillFixture]);

    const noPruneConfig = makeConfig({ skills: {}, prune: false });
    const plan = await runSync(noPruneConfig, []);

    expect(plan.pruned.length).toBe(0);
    const skillPath = path.join(
      tempDir,
      '.claude/skills/typescript/ts-core/SKILL.md',
    );
    expect(await fs.pathExists(skillPath)).toBe(true);
  });

  it('7. dry-run of category removal reports same plan.pruned, files still present, lockfile unchanged', async () => {
    const config = makeConfig();
    await runSync(config, [skillFixture]);

    const lockPath = path.join(tempDir, LOCKFILE_NAME);
    const lockContentBefore = await fs.readFile(lockPath, 'utf8');

    const emptyConfig = makeConfig({ skills: {} });
    const plan = await runSync(emptyConfig, [], { dryRun: true });

    expect(plan.pruned.length).toBe(2);
    const skillPath = path.join(
      tempDir,
      '.claude/skills/typescript/ts-core/SKILL.md',
    );
    expect(await fs.pathExists(skillPath)).toBe(true);

    const lockContentAfter = await fs.readFile(lockPath, 'utf8');
    expect(lockContentAfter).toBe(lockContentBefore);
  });

  it('8. v1 lock migration honors skill entries and adopts unknown workflow file', async () => {
    const v1Lock = {
      version: 1,
      registry: 'https://github.com/example/repo',
      generatedAt: '2026-09-27T00:00:00.000Z',
      skills: {
        'typescript/ts-core': {
          ref: 'v1',
          files: {
            'SKILL.md': sha256('original-skill'),
            'references/guide.md': sha256('original-guide'),
          },
          contentHash: 'some-hash',
        },
      },
    };
    await fs.writeJson(path.join(tempDir, LOCKFILE_NAME), v1Lock, {
      spaces: 2,
    });

    // Write edited SKILL.md, matching guide.md
    const skillPath = path.join(
      tempDir,
      '.claude/skills/typescript/ts-core/SKILL.md',
    );
    const guidePath = path.join(
      tempDir,
      '.claude/skills/typescript/ts-core/references/guide.md',
    );
    await fs.outputFile(skillPath, 'user-edited-content');
    await fs.outputFile(guidePath, 'original-guide');

    // Unknown existing workflow file
    const wfRel = '.claude/commands/review.md';
    const wfPath = path.join(tempDir, wfRel);
    await fs.outputFile(wfPath, 'old-review-content');

    const workflowFixture: CollectedSkill = {
      category: 'workflows',
      skill: 'workflows',
      files: [{ name: 'review.md', content: 'new-review-content' }],
    };

    const config = makeConfig({ workflows: ['review'] });
    const plan = await runSync(config, [skillFixture], {
      workflows: [workflowFixture],
    });

    // Edited skill file kept
    expect(plan.kept).toContain('.claude/skills/typescript/ts-core/SKILL.md');
    expect(await fs.readFile(skillPath, 'utf8')).toBe('user-edited-content');

    // Workflow file was adopted and updated
    expect(plan.updated).toContain(wfRel);
    expect(await fs.readFile(wfPath, 'utf8')).toContain('new-review-content');

    // Lock file upgraded to v2
    const lock = await fs.readJson(path.join(tempDir, LOCKFILE_NAME));
    expect(lock.version).toBe(2);
  });

  const indexableSkill = (): CollectedSkill => ({
    category: 'typescript',
    skill: 'ts-core',
    files: [
      {
        name: 'SKILL.md',
        content: [
          '---',
          'name: ts-core',
          'description: typescript core skill',
          'metadata:',
          '  triggers:',
          '    files: []',
          '    keywords: []',
          '---',
          '## **Priority: P1**',
          '',
        ].join('\n'),
      },
    ],
  });

  const loadLocalMetadata = async (): Promise<RegistryMetadata> =>
    fs.readJson(path.resolve(originalCwd, '..', 'skills', 'metadata.json'));

  it('9. completed empty category evidence prunes package and stale index', async () => {
    const localMetadata = await loadLocalMetadata();
    const config = makeConfig();
    const seeded = indexableSkill();
    await syncService.beginInstall(config, {
      dryRun: false,
      force: [],
      projectRoot: tempDir,
    });
    await syncService.writeSkills([seeded], config);
    await syncService.completeInstall(config, {
      skills: [seeded],
      workflows: [],
      specialistsOk: true,
      refreshIndices: true,
      localMetadata,
    });
    const indexPath = path.join(tempDir, '.claude/skills/typescript/_INDEX.md');
    expect(await fs.pathExists(indexPath)).toBe(true);

    const emptyConfig = makeConfig({
      skills: { typescript: { include: [] } },
    });
    await syncService.beginInstall(emptyConfig, {
      dryRun: false,
      force: [],
      projectRoot: tempDir,
    });
    await syncService.writeSkills([], emptyConfig);
    const plan = await syncService.completeInstall(emptyConfig, {
      skills: [],
      workflows: [],
      specialistsOk: true,
      refreshIndices: true,
      localMetadata,
      completedSkillCategories: ['typescript'],
    });

    expect(plan.pruned).toContain('.claude/skills/typescript/ts-core/SKILL.md');
    expect(
      await fs.pathExists(
        path.join(tempDir, '.claude/skills/typescript/ts-core/SKILL.md'),
      ),
    ).toBe(false);
    expect(await fs.pathExists(indexPath)).toBe(false);
    const lock = await fs.readJson(path.join(tempDir, LOCKFILE_NAME));
    expect(lock.entries['.claude/skills/typescript/_INDEX.md']).toBeUndefined();
  });

  it('10. explicit completion evidence replaces package-count inference', async () => {
    const config = makeConfig();
    await runSync(config, [skillFixture]);
    const lockBefore = await fs.readJson(path.join(tempDir, LOCKFILE_NAME));

    await syncService.beginInstall(config, {
      dryRun: false,
      force: [],
      projectRoot: tempDir,
    });
    await syncService.writeSkills([skillFixture], config);
    const plan = await syncService.completeInstall(config, {
      skills: [skillFixture],
      workflows: [],
      specialistsOk: true,
      completedSkillCategories: [],
    });

    expect(plan.pruned).toEqual([]);
    const lockAfter = await fs.readJson(path.join(tempDir, LOCKFILE_NAME));
    expect(
      lockAfter.entries['.claude/skills/typescript/ts-core/SKILL.md'],
    ).toEqual(lockBefore.entries['.claude/skills/typescript/ts-core/SKILL.md']);
  });

  it('11. skills scope preserves workflow and specialist entries and lock provenance', async () => {
    const config = makeConfig();
    await runSync(config, [skillFixture]);
    const lockPath = path.join(tempDir, LOCKFILE_NAME);
    const lock = await fs.readJson(lockPath);
    const workflowRel = '.claude/commands/sdlc.md';
    const workflowBytes = '# SDLC';
    await fs.outputFile(path.join(tempDir, workflowRel), workflowBytes);
    lock.entries[workflowRel] = {
      owner: 'workflow',
      source: 'workflow:sdlc',
      agent: 'claude',
      sha256: sha256(workflowBytes),
    };
    const specialistRel = '.claude/agents/reviewer.md';
    const specialistBytes = '# Reviewer';
    await fs.outputFile(path.join(tempDir, specialistRel), specialistBytes);
    lock.entries[specialistRel] = {
      owner: 'specialist',
      source: 'specialist:reviewer',
      agent: 'claude',
      sha256: sha256(specialistBytes),
    };
    lock.sources['workflows'] = { ref: 'workflows-v1', commit: 'e'.repeat(40) };
    lock.sources['specialists'] = {
      ref: 'specialists-v1',
      commit: 'f'.repeat(40),
    };
    await fs.writeJson(lockPath, lock, { spaces: 2 });

    const scopedConfig = makeConfig({
      skills: { typescript: { ref: 'v2' } },
    });
    await syncService.beginInstall(scopedConfig, {
      dryRun: false,
      force: [],
      projectRoot: tempDir,
      scope: 'skills',
      resolvedRefs: {
        workflows: { ref: '', commit: null, pinned: false },
        specialists: { ref: '', commit: null, pinned: false },
        skills: {
          typescript: { ref: 'v2', commit: 'a'.repeat(40), pinned: true },
        },
        newPins: {},
        warnings: [],
      },
    });
    await syncService.writeSkills([skillFixture], scopedConfig);
    const plan = await syncService.completeInstall(scopedConfig, {
      skills: [skillFixture],
      workflows: [],
      specialistsOk: false,
      completedSkillCategories: ['typescript'],
    });

    expect(plan.pruned).toEqual([]);
    expect(await fs.readFile(path.join(tempDir, workflowRel), 'utf8')).toBe(
      workflowBytes,
    );
    expect(await fs.readFile(path.join(tempDir, specialistRel), 'utf8')).toBe(
      specialistBytes,
    );
    const updated = await fs.readJson(lockPath);
    expect(updated.entries[workflowRel]).toEqual(lock.entries[workflowRel]);
    expect(updated.entries[specialistRel]).toEqual(lock.entries[specialistRel]);
    expect(updated.sources['workflows']).toEqual({
      ref: 'workflows-v1',
      commit: 'e'.repeat(40),
    });
    expect(updated.sources['specialists']).toEqual({
      ref: 'specialists-v1',
      commit: 'f'.repeat(40),
    });
    expect(updated.sources['skills/typescript']).toEqual({
      ref: 'v2',
      commit: 'a'.repeat(40),
    });
  });

  it('12. skills scope does not migrate the legacy .agent folder', async () => {
    await fs.outputFile(
      path.join(tempDir, '.agent/legacy/marker.md'),
      'legacy marker',
    );
    const config = makeConfig();
    await syncService.beginInstall(config, {
      dryRun: false,
      force: [],
      projectRoot: tempDir,
      scope: 'skills',
      resolvedRefs: {
        workflows: { ref: '', commit: null, pinned: false },
        specialists: { ref: '', commit: null, pinned: false },
        skills: {
          typescript: { ref: 'v1', commit: 'a'.repeat(40), pinned: true },
        },
        newPins: {},
        warnings: [],
      },
    });
    await syncService.writeSkills([skillFixture], config);
    await syncService.completeInstall(config, {
      skills: [skillFixture],
      workflows: [],
      specialistsOk: true,
      completedSkillCategories: ['typescript'],
    });

    expect(
      await fs.readFile(path.join(tempDir, '.agent/legacy/marker.md'), 'utf8'),
    ).toBe('legacy marker');
  });

  it('13. skills scope preserves workflow and specialist files of former agents', async () => {
    const config = makeConfig({ agents: [Agent.Claude, Agent.Codex] });
    await runSync(config, [skillFixture]);
    const lockPath = path.join(tempDir, LOCKFILE_NAME);
    const lock = await fs.readJson(lockPath);
    const codexWorkflowRel = '.codex/commands/sdlc.md';
    const codexWorkflowBytes = '# SDLC for codex';
    await fs.outputFile(
      path.join(tempDir, codexWorkflowRel),
      codexWorkflowBytes,
    );
    lock.entries[codexWorkflowRel] = {
      owner: 'workflow',
      source: 'workflow:sdlc',
      agent: 'codex',
      sha256: sha256(codexWorkflowBytes),
    };
    const codexSpecialistRel = '.codex/agents/reviewer.md';
    const codexSpecialistBytes = '# Reviewer for codex';
    await fs.outputFile(
      path.join(tempDir, codexSpecialistRel),
      codexSpecialistBytes,
    );
    lock.entries[codexSpecialistRel] = {
      owner: 'specialist',
      source: 'specialist:reviewer',
      agent: 'codex',
      sha256: sha256(codexSpecialistBytes),
    };
    await fs.writeJson(lockPath, lock, { spaces: 2 });

    const scopedConfig = makeConfig({
      agents: [Agent.Claude],
      skills: { typescript: { ref: 'v2' } },
    });
    await syncService.beginInstall(scopedConfig, {
      dryRun: false,
      force: [],
      projectRoot: tempDir,
      scope: 'skills',
      resolvedRefs: {
        workflows: { ref: '', commit: null, pinned: false },
        specialists: { ref: '', commit: null, pinned: false },
        skills: {
          typescript: { ref: 'v2', commit: 'a'.repeat(40), pinned: true },
        },
        newPins: {},
        warnings: [],
      },
    });
    await syncService.writeSkills([skillFixture], scopedConfig);
    await syncService.completeInstall(scopedConfig, {
      skills: [skillFixture],
      workflows: [],
      specialistsOk: false,
      completedSkillCategories: ['typescript'],
    });

    expect(
      await fs.readFile(path.join(tempDir, codexWorkflowRel), 'utf8'),
    ).toBe(codexWorkflowBytes);
    expect(
      await fs.readFile(path.join(tempDir, codexSpecialistRel), 'utf8'),
    ).toBe(codexSpecialistBytes);
    const updated = await fs.readJson(lockPath);
    expect(updated.entries[codexWorkflowRel]).toEqual(
      lock.entries[codexWorkflowRel],
    );
    expect(updated.entries[codexSpecialistRel]).toEqual(
      lock.entries[codexSpecialistRel],
    );
  });

  it('14. real filesystem preservation: retains .agent unknown/active state (e.g. .agent/sdd, receipts) across install cycles', async () => {
    // Arrange: Create active/unknown state in .agent/
    const sddReportPath = path.join(tempDir, '.agent/sdd/evidence-report.md');
    const sddReceiptPath = path.join(
      tempDir,
      '.agent/receipts/task-1-receipt.json',
    );
    const sddSentinelBytes =
      '# Authoritative SDD Evidence Report\nRetain exact bytes: 0xDEADBEEF\n';
    const receiptBytes = '{"status":"PASS","bytes":1234}\n';

    await fs.outputFile(sddReportPath, sddSentinelBytes);
    await fs.outputFile(sddReceiptPath, receiptBytes);

    // The legacy singular `.agent/` is never migrated. A pre-existing path in
    // `.agents/` must therefore keep its own bytes.
    const legacyConflictPath = path.join(tempDir, '.agent/custom-note.md');
    const legacyConflictBytes = 'Legacy note that must not overwrite .agents\n';
    await fs.outputFile(legacyConflictPath, legacyConflictBytes);

    const customAgentsPath = path.join(tempDir, '.agents/custom-note.md');
    const activeConflictBytes = 'Pre-existing custom notes';
    await fs.outputFile(customAgentsPath, activeConflictBytes);

    const config = makeConfig();
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    // Act 1: Initial install
    await runSync(config, [skillFixture]);

    // Assert 1: .agent files must remain completely intact and untouched,
    // and the user gets exactly one visible legacy notice.
    expect(
      logSpy.mock.calls.filter(([message]) =>
        String(message).includes('Legacy .agent/ folder found'),
      ),
    ).toHaveLength(1);
    expect(await fs.pathExists(sddReportPath)).toBe(true);
    expect(await fs.readFile(sddReportPath, 'utf8')).toBe(sddSentinelBytes);
    expect(await fs.pathExists(sddReceiptPath)).toBe(true);
    expect(await fs.readFile(sddReceiptPath, 'utf8')).toBe(receiptBytes);

    // Destination .agents custom file must also not be overwritten or corrupted
    expect(await fs.readFile(customAgentsPath, 'utf8')).toBe(
      activeConflictBytes,
    );
    expect(await fs.readFile(legacyConflictPath, 'utf8')).toBe(
      legacyConflictBytes,
    );

    // Act 2: Repeat invocation (idempotency and repeat safety)
    await runSync(config, [skillFixture]);

    // Assert 2: All sentinel files still intact, one notice per install run
    expect(
      logSpy.mock.calls.filter(([message]) =>
        String(message).includes('Legacy .agent/ folder found'),
      ),
    ).toHaveLength(2);
    expect(await fs.pathExists(sddReportPath)).toBe(true);
    expect(await fs.readFile(sddReportPath, 'utf8')).toBe(sddSentinelBytes);
    expect(await fs.pathExists(sddReceiptPath)).toBe(true);
    expect(await fs.readFile(sddReceiptPath, 'utf8')).toBe(receiptBytes);
    expect(await fs.readFile(customAgentsPath, 'utf8')).toBe(
      activeConflictBytes,
    );
    expect(await fs.readFile(legacyConflictPath, 'utf8')).toBe(
      legacyConflictBytes,
    );
  });

  it('leaves routing state untouched for a real install without projectRoot', async () => {
    const config = makeConfig();
    await writeRoutingConfig(config);
    await syncService.beginInstall(config, { dryRun: false, force: [] });
    expect(
      await fs.pathExists(path.join(tempDir, '.ags', 'routing-sync.lock')),
    ).toBe(false);
    await syncService.completeInstall(config, {
      skills: [],
      workflows: [],
      specialistsOk: true,
      refreshIndices: true,
    });
    expect(
      await fs.pathExists(path.join(tempDir, '.ags', 'routing-manifest.json')),
    ).toBe(false);
    expect(
      await fs.pathExists(path.join(tempDir, '.ags', 'routing-epoch')),
    ).toBe(false);
  });

  async function writeRoutingConfig(
    config: SkillConfig,
    filename = '.skillsrc',
  ): Promise<void> {
    await fs.outputJson(path.join(tempDir, filename), {
      registry: config.registry,
      agents: config.agents,
      skills: config.skills,
      custom_overrides: [],
    });
  }

  it('keeps legacy index output when a read-back comparison fails', async () => {
    const localMetadata = await fs.readJson(
      path.resolve(originalCwd, '..', 'skills', 'metadata.json'),
    );
    const config = makeConfig();
    const skill = indexableSkill();
    await writeRoutingConfig(config);
    await fs.outputFile(
      path.join(tempDir, 'AGENTS.md'),
      '# Consumer\n\n<!-- SKILLS_INDEX_START -->\n\n<!-- SKILLS_INDEX_END -->\n',
    );
    await syncService.beginInstall(config, {
      dryRun: false,
      force: [],
      projectRoot: tempDir,
    });
    await syncService.writeSkills([skill], config);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const readFile = fs.readFile.bind(fs);
    vi.spyOn(fs, 'readFile').mockImplementation(((
      target: unknown,
      ...rest: unknown[]
    ) => {
      if (String(target).endsWith('_INDEX.md')) {
        return Promise.reject(new Error('read-back failed'));
      }
      return (readFile as unknown as (...args: unknown[]) => Promise<unknown>)(
        target,
        ...rest,
      );
    }) as never);

    await expect(
      syncService.completeInstall(config, {
        skills: [skill],
        workflows: [],
        specialistsOk: true,
        refreshIndices: true,
        localMetadata,
        completedSkillCategories: ['typescript'],
      }),
    ).resolves.toBeDefined();

    const logged = log.mock.calls.map((args) => String(args[0]));
    vi.restoreAllMocks();
    expect(
      await fs.readFile(
        path.join(tempDir, '.claude/skills/typescript/_INDEX.md'),
        'utf8',
      ),
    ).toContain('ts-core');
    expect(
      await fs.readFile(path.join(tempDir, 'AGENTS.md'), 'utf8'),
    ).toContain('<SKILLS>/typescript/_INDEX.md');
    expect(
      logged.some((line) => line.match(/routing manifest not written/i)),
    ).toBe(true);
  });

  it('withholds the candidate when publication throws', async () => {
    const localMetadata = await fs.readJson(
      path.resolve(originalCwd, '..', 'skills', 'metadata.json'),
    );
    const config = makeConfig();
    const skill = indexableSkill();
    await writeRoutingConfig(config);
    await syncService.beginInstall(config, {
      dryRun: false,
      force: [],
      projectRoot: tempDir,
    });
    await syncService.writeSkills([skill], config);
    await fs.remove(
      path.join(tempDir, '.claude/skills/typescript/ts-core/SKILL.md'),
    );
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    await expect(
      syncService.completeInstall(config, {
        skills: [skill],
        workflows: [],
        specialistsOk: true,
        refreshIndices: true,
        localMetadata,
        completedSkillCategories: ['typescript'],
      }),
    ).resolves.toBeDefined();

    expect(
      log.mock.calls.some((args) =>
        String(args[0]).match(
          /routing manifest not written.*publication failed/i,
        ),
      ),
    ).toBe(true);
    expect(
      await fs.pathExists(path.join(tempDir, '.ags/routing-manifest.json')),
    ).toBe(false);
  });

  it('notes a skipped candidate when no .skillsrc exists at the root', async () => {
    const localMetadata = await fs.readJson(
      path.resolve(originalCwd, '..', 'skills', 'metadata.json'),
    );
    const config = makeConfig();
    const skill = indexableSkill();
    await syncService.beginInstall(config, {
      dryRun: false,
      force: [],
      projectRoot: tempDir,
    });
    await syncService.writeSkills([skill], config);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    await syncService.completeInstall(config, {
      skills: [skill],
      workflows: [],
      specialistsOk: true,
      refreshIndices: true,
      localMetadata,
      completedSkillCategories: ['typescript'],
    });

    expect(
      log.mock.calls.some((args) =>
        String(args[0]).match(
          /routing manifest not written: the project has no \.skillsrc/i,
        ),
      ),
    ).toBe(true);
  });

  it('notes a skipped candidate for a legacy config filename', async () => {
    const localMetadata = await fs.readJson(
      path.resolve(originalCwd, '..', 'skills', 'metadata.json'),
    );
    const config = makeConfig();
    const skill = indexableSkill();
    await writeRoutingConfig(config, '.skillsrc.yaml');
    await syncService.beginInstall(config, {
      dryRun: false,
      force: [],
      projectRoot: tempDir,
    });
    await syncService.writeSkills([skill], config);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    await syncService.completeInstall(config, {
      skills: [skill],
      workflows: [],
      specialistsOk: true,
      refreshIndices: true,
      localMetadata,
      completedSkillCategories: ['typescript'],
    });

    expect(
      log.mock.calls.some((args) =>
        String(args[0]).match(
          /routing manifest not written.*\.skillsrc\.yaml/i,
        ),
      ),
    ).toBe(true);
  });

  describe('native context reuse mirrors', () => {
    const nativeMcp = (): NonNullable<SkillConfig['mcp']> => ({
      enabled: true,
      scope: 'project',
      prompted: true,
      context_reuse: 'native',
    });
    const mirrorRel = '.claude/skills/typescript-ts-core';
    const nestedRel = '.claude/skills/typescript/ts-core';

    it('writes an owned, byte-identical flat copy for Claude', async () => {
      const config = makeConfig({ mcp: nativeMcp() });
      const plan = await runSync(config, [skillFixture]);

      for (const rel of ['SKILL.md', 'references/guide.md']) {
        const nestedPath = path.join(tempDir, nestedRel, rel);
        const mirrorPath = path.join(tempDir, mirrorRel, rel);
        expect(await fs.pathExists(mirrorPath)).toBe(true);
        expect(await fs.readFile(mirrorPath)).toEqual(
          await fs.readFile(nestedPath),
        );
        expect(plan.added).toContain(`${mirrorRel}/${rel}`);
      }

      const lock = await fs.readJson(path.join(tempDir, LOCKFILE_NAME));
      const mirrorRecord = lock.nativeMirrors[`${mirrorRel}/SKILL.md`];
      expect(mirrorRecord).toMatchObject({
        source: 'skill:typescript/ts-core@v1',
        agent: 'claude',
      });
      expect(mirrorRecord.sha256).toBe(
        sha256(await fs.readFile(path.join(tempDir, mirrorRel, 'SKILL.md'))),
      );
      // Mirrors are not lock `entries`, and the nested install stays the
      // routing/provenance owner.
      expect(lock.entries[`${mirrorRel}/SKILL.md`]).toBeUndefined();
      expect(lock.entries[`${nestedRel}/SKILL.md`].owner).toBe('skill');
    });

    it('prunes mirrors when the setting goes off and never touches user skills', async () => {
      await runSync(makeConfig({ mcp: nativeMcp() }), [skillFixture]);
      const userSkill = path.join(tempDir, '.claude/skills/my-skill/SKILL.md');
      await fs.outputFile(userSkill, 'user-owned');

      const plan = await runSync(makeConfig(), [skillFixture]);

      expect(plan.pruned).toContain(`${mirrorRel}/SKILL.md`);
      expect(plan.pruned).toContain(`${mirrorRel}/references/guide.md`);
      expect(await fs.pathExists(path.join(tempDir, mirrorRel))).toBe(false);
      expect(
        await fs.pathExists(path.join(tempDir, nestedRel, 'SKILL.md')),
      ).toBe(true);
      expect(await fs.readFile(userSkill, 'utf8')).toBe('user-owned');
      const lock = await fs.readJson(path.join(tempDir, LOCKFILE_NAME));
      expect(lock.nativeMirrors).toBeUndefined();
    });

    it('writes no mirror when Claude is not a target agent', async () => {
      await runSync(makeConfig({ agents: [Agent.Cursor], mcp: nativeMcp() }), [
        skillFixture,
      ]);

      expect(await fs.pathExists(path.join(tempDir, mirrorRel))).toBe(false);
      expect(
        await fs.pathExists(
          path.join(tempDir, '.cursor/skills/typescript/ts-core/SKILL.md'),
        ),
      ).toBe(true);
    });

    it('prunes mirrors when Claude leaves the target agents', async () => {
      await runSync(makeConfig({ mcp: nativeMcp() }), [skillFixture]);
      expect(await fs.pathExists(path.join(tempDir, mirrorRel))).toBe(true);

      const plan = await runSync(
        makeConfig({ agents: [Agent.Cursor], mcp: nativeMcp() }),
        [skillFixture],
      );

      expect(plan.pruned).toContain(`${mirrorRel}/SKILL.md`);
      expect(await fs.pathExists(path.join(tempDir, mirrorRel))).toBe(false);
      const lock = await fs.readJson(path.join(tempDir, LOCKFILE_NAME));
      expect(lock.nativeMirrors).toBeUndefined();
    });

    it('skips both mirrors when two skills share a flat name', async () => {
      const config = makeConfig({
        skills: { a: { ref: 'v1' }, 'a-b': { ref: 'v1' } },
        mcp: nativeMcp(),
      });
      const skills: CollectedSkill[] = [
        {
          category: 'a',
          skill: 'b-c',
          files: [{ name: 'SKILL.md', content: 'first' }],
        },
        {
          category: 'a-b',
          skill: 'c',
          files: [{ name: 'SKILL.md', content: 'second' }],
        },
      ];
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});

      await syncService.beginInstall(config, {
        dryRun: false,
        force: [],
        projectRoot: tempDir,
      });
      await syncService.writeSkills(skills, config);

      expect(
        await fs.pathExists(path.join(tempDir, '.claude/skills/a-b-c')),
      ).toBe(false);
      // The nested packages still install.
      expect(
        await fs.pathExists(
          path.join(tempDir, '.claude/skills/a/b-c/SKILL.md'),
        ),
      ).toBe(true);
      expect(
        await fs.pathExists(
          path.join(tempDir, '.claude/skills/a-b/c/SKILL.md'),
        ),
      ).toBe(true);
      const warnings = log.mock.calls.filter((args) =>
        String(args[0]).includes('collides between installed skills'),
      );
      expect(warnings).toHaveLength(1);
    });

    it('never re-owns a flat mirror dir owned by a different skill', async () => {
      await runSync(makeConfig({ mcp: nativeMcp() }), [skillFixture]);
      const mirrorSkill = path.join(tempDir, mirrorRel, 'SKILL.md');
      const original = await fs.readFile(mirrorSkill);

      // A different skill that flattens to the same `<category>-<skill>`.
      const config = makeConfig({
        skills: { typescript: { ref: 'v1' }, 'typescript-ts': { ref: 'v1' } },
        mcp: nativeMcp(),
      });
      const intruder: CollectedSkill = {
        category: 'typescript-ts',
        skill: 'core',
        files: [{ name: 'SKILL.md', content: 'intruder' }],
      };
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});

      const plan = await runSync(config, [intruder]);

      expect(await fs.readFile(mirrorSkill)).toEqual(original);
      expect(plan.updated).not.toContain(`${mirrorRel}/SKILL.md`);
      expect(
        await fs.pathExists(
          path.join(tempDir, '.claude/skills/typescript-ts/core/SKILL.md'),
        ),
      ).toBe(true);
      const lock = await fs.readJson(path.join(tempDir, LOCKFILE_NAME));
      expect(lock.nativeMirrors[`${mirrorRel}/SKILL.md`].source).toBe(
        'skill:typescript/ts-core@v1',
      );
      expect(
        log.mock.calls.some((args) =>
          String(args[0]).includes('already owned by typescript/ts-core'),
        ),
      ).toBe(true);
    });

    it('writes a lock that the released v2 schema still parses', async () => {
      await runSync(makeConfig({ mcp: nativeMcp() }), [skillFixture]);
      const raw = await fs.readJson(path.join(tempDir, LOCKFILE_NAME));

      // Copied verbatim from origin/develop (CLI 2.10.1) LockfileService:
      // released CLIs parse this schema, so a lock they cannot read bricks
      // `ags sync` for them.
      const releasedLockV2 = z
        .object({
          version: z.literal(2),
          registry: z.string(),
          generatedAt: z.string(),
          sources: z.record(
            z.string(),
            z.object({ ref: z.string(), commit: z.string().nullable() }),
          ),
          entries: z.record(
            z.string(),
            z.object({
              owner: z.enum([
                'skill',
                'workflow',
                'specialist',
                'bridge',
                'index',
              ]),
              source: z.string(),
              agent: z.string(),
              sha256: z.string(),
            }),
          ),
          disclosed: z.record(z.string(), z.array(z.string())).optional(),
          workflowCatalog: z.unknown().optional(),
          attributionCatalog: z.unknown().optional(),
        })
        .passthrough();

      expect(releasedLockV2.safeParse(raw).success).toBe(true);
      expect(raw.nativeMirrors[`${mirrorRel}/SKILL.md`]).toBeDefined();
      expect(raw.entries[`${mirrorRel}/SKILL.md`]).toBeUndefined();
    });

    it('re-adopts byte-identical mirrors when the ownership record is missing', async () => {
      await runSync(makeConfig({ mcp: nativeMcp() }), [skillFixture]);
      const lockPath = path.join(tempDir, LOCKFILE_NAME);
      const stripped = await fs.readJson(lockPath);
      delete stripped.nativeMirrors;
      await fs.writeJson(lockPath, stripped);

      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      const plan = await runSync(makeConfig({ mcp: nativeMcp() }), [
        skillFixture,
      ]);

      expect(plan.unchanged).toContain(`${mirrorRel}/SKILL.md`);
      const lock = await fs.readJson(lockPath);
      expect(lock.nativeMirrors[`${mirrorRel}/SKILL.md`]).toBeDefined();
      expect(lock.entries[`${mirrorRel}/SKILL.md`]).toBeUndefined();
      expect(
        log.mock.calls.some((args) =>
          String(args[0]).includes('Not adopting non-matching native mirror'),
        ),
      ).toBe(false);
    });

    it('leaves a non-matching unowned mirror alone and warns', async () => {
      await runSync(makeConfig({ mcp: nativeMcp() }), [skillFixture]);
      const lockPath = path.join(tempDir, LOCKFILE_NAME);
      const stripped = await fs.readJson(lockPath);
      delete stripped.nativeMirrors;
      await fs.writeJson(lockPath, stripped);
      const mirrorSkill = path.join(tempDir, mirrorRel, 'SKILL.md');
      await fs.outputFile(mirrorSkill, 'tampered');

      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      const plan = await runSync(makeConfig({ mcp: nativeMcp() }), [
        skillFixture,
      ]);

      expect(await fs.readFile(mirrorSkill, 'utf8')).toBe('tampered');
      expect(plan.unknown).toContain(`${mirrorRel}/SKILL.md`);
      const lock = await fs.readJson(lockPath);
      expect(lock.nativeMirrors?.[`${mirrorRel}/SKILL.md`]).toBeUndefined();
      // The matching sibling is still adopted.
      expect(
        lock.nativeMirrors?.[`${mirrorRel}/references/guide.md`],
      ).toBeDefined();
      expect(
        log.mock.calls.some((args) =>
          String(args[0]).includes('Not adopting non-matching native mirror'),
        ),
      ).toBe(true);
    });

    it('never adopts a user folder whose name collides with a mirror', async () => {
      // A v1 lock makes the writer adopt unknown files. Mirrors must still
      // leave a user's own same-named skill folder untouched.
      await fs.outputJson(path.join(tempDir, LOCKFILE_NAME), {
        version: 1,
        registry: 'https://github.com/example/repo',
        generatedAt: '2025-01-01T00:00:00.000Z',
        skills: {},
      });
      const userSkill = path.join(tempDir, mirrorRel, 'SKILL.md');
      await fs.outputFile(userSkill, 'user-owned');

      await runSync(makeConfig({ mcp: nativeMcp() }), [skillFixture]);

      expect(await fs.readFile(userSkill, 'utf8')).toBe('user-owned');
      expect(
        await fs.readFile(path.join(tempDir, nestedRel, 'SKILL.md'), 'utf8'),
      ).toBe('original-skill');
      const lock = await fs.readJson(path.join(tempDir, LOCKFILE_NAME));
      // The colliding file stays the user's; the non-colliding sibling is
      // byte-identical and is adopted.
      expect(lock.nativeMirrors?.[`${mirrorRel}/SKILL.md`]).toBeUndefined();
    });

    it('honours custom_overrides for the mirror and its nested source', async () => {
      await runSync(
        makeConfig({
          mcp: nativeMcp(),
          custom_overrides: [`${nestedRel}/SKILL.md`, mirrorRel],
        }),
        [skillFixture],
      );

      expect(
        await fs.pathExists(path.join(tempDir, mirrorRel, 'SKILL.md')),
      ).toBe(false);
      expect(
        await fs.pathExists(path.join(tempDir, nestedRel, 'SKILL.md')),
      ).toBe(false);
    });

    it('keeps every routing output byte-identical with and without mirrors', async () => {
      const localMetadata = (await fs.readJson(
        path.resolve(originalCwd, '..', 'skills', 'metadata.json'),
      )) as RegistryMetadata;
      const repoInfoLookup = vi
        .spyOn(GithubService.prototype, 'getRepoInfo')
        .mockResolvedValue(null);
      const rawMetadataLookup = vi
        .spyOn(GithubService.prototype, 'getRawFile')
        .mockResolvedValue(null);

      const runIn = async (config: SkillConfig): Promise<void> => {
        await fs.outputJson(path.join(tempDir, '.skillsrc'), {
          registry: config.registry,
          agents: config.agents,
          skills: config.skills,
          custom_overrides: [],
          ...(config.mcp ? { mcp: config.mcp } : {}),
        });
        const service = new SyncService();
        const skill = indexableSkill();
        await service.beginInstall(config, {
          dryRun: false,
          force: [],
          projectRoot: tempDir,
        });
        await service.writeSkills([skill], config);
        await service.completeInstall(config, {
          skills: [skill],
          workflows: [],
          specialistsOk: true,
          refreshIndices: true,
          localMetadata,
          completedSkillCategories: ['typescript'],
        });
      };

      const readTree = async () => {
        const out: Record<string, string> = {};
        const walk = async (dir: string): Promise<void> => {
          for (const name of (await fs.readdir(dir)).sort()) {
            const abs = path.join(dir, name);
            const rel = path.relative(tempDir, abs).split(path.sep).join('/');
            // The lock and .skillsrc legitimately differ: one records the
            // mirrors, the other carries the opt-in key. The epoch is a
            // monotonic generation counter, not generated content. Mirrors are
            // the only added output.
            if (
              rel === LOCKFILE_NAME ||
              rel === '.skillsrc' ||
              rel === '.ags/routing-epoch' ||
              rel.startsWith(`${mirrorRel}/`)
            ) {
              continue;
            }
            const stat = await fs.stat(abs);
            if (stat.isDirectory()) await walk(abs);
            else out[rel] = (await fs.readFile(abs)).toString('base64');
          }
        };
        await walk(tempDir);
        return out;
      };

      // Same MCP block, only the opt-in value differs, so nothing but the
      // mirrors and their lock entries may change.
      await runIn(
        makeConfig({ mcp: { ...nativeMcp(), context_reuse: 'off' } }),
      );
      const offTree = await readTree();
      await runIn(makeConfig({ mcp: nativeMcp() }));
      const nativeTree = await readTree();

      expect(Object.keys(nativeTree)).toContain('.ags/routing-manifest.json');
      expect(Object.keys(nativeTree)).toContain(
        '.claude/skills/typescript/_INDEX.md',
      );
      expect(nativeTree).toEqual(offTree);
      expect(
        await fs.pathExists(path.join(tempDir, mirrorRel, 'SKILL.md')),
      ).toBe(true);
      expect(repoInfoLookup).not.toHaveBeenCalled();
      expect(rawMetadataLookup).not.toHaveBeenCalled();
    });
  });
});
