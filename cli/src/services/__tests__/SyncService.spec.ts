import fs from 'fs-extra';
import type * as FsExtraModule from 'fs-extra';
import type { Stats } from 'node:fs';
import os from 'os';
import path from 'path';
import { createHash } from 'node:crypto';
import { sha256 } from '../LockfileService';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Agent } from '../../constants';
import { SkillConfig } from '../../models/config';
import type {
  GitHubTreeItem,
  GitHubTreeResponse,
  RegistryMetadata,
} from '../../models/types';
import type { GithubService } from '../GithubService';
import { AgentBridgeService } from '../AgentBridgeService';
import { DetectionService } from '../DetectionService';
import { IndexGeneratorServiceImpl } from '../IndexGeneratorServiceImpl';
import { SyncService } from '../SyncService';
import { MarkdownUtils } from '../utils/MarkdownUtils';

// Mock dependencies at the top level
vi.mock('fs-extra');
vi.mock('../IndexGeneratorServiceImpl');
vi.mock('../DetectionService');
vi.mock('../AgentBridgeService');
vi.mock('../SkillSyncService');
vi.mock('../WorkflowSyncService');
vi.mock('../LockfileService');
vi.mock('../utils/MarkdownUtils');
vi.mock('../ConfigService');
vi.mock('../RoutingManifestService', () => ({
  acquireRoutingSyncLock: vi.fn(async () => async () => {}),
  publishRoutingManifest: vi.fn(async () => ({
    status: 'refused',
    reason: 'empty-target-set',
  })),
}));

// ---------- typed mock helpers (no `any`) ----------

/**
 * Vitest invokes mocked class constructors with `new`, so we can't use arrow
 * functions as the implementation — `this` wouldn't bind. We use regular
 * function expressions with a typed `this` parameter, then cast the function
 * to a constructor signature at the seam (one `as unknown as` boundary).
 */
type FakeIndexGenerator = {
  withMetadata: ReturnType<typeof vi.fn>;
  generate: ReturnType<typeof vi.fn>;
  assembleIndex: ReturnType<typeof vi.fn>;
  generateAllCategoryIndices: ReturnType<typeof vi.fn>;
  assembleRouterIndex: ReturnType<typeof vi.fn>;
};
type FakeDetection = {
  detectAgents: ReturnType<typeof vi.fn>;
  getProjectDeps: ReturnType<typeof vi.fn>;
};
type FakeAgentBridge = { bridge: ReturnType<typeof vi.fn> };

function asCtor<T>(fn: (this: T) => void): () => T {
  return fn as unknown as () => T;
}

function defaultIndexGeneratorCtor(this: FakeIndexGenerator): void {
  this.withMetadata = vi.fn().mockReturnThis();
  this.generate = vi.fn().mockResolvedValue('index content');
  this.assembleIndex = vi.fn().mockReturnValue('index content');
  this.generateAllCategoryIndices = vi.fn().mockResolvedValue({});
  this.assembleRouterIndex = vi.fn().mockResolvedValue('router content');
}
function defaultDetectionCtor(this: FakeDetection): void {
  this.detectAgents = vi.fn().mockResolvedValue({ [Agent.Cursor]: true });
  this.getProjectDeps = vi.fn().mockResolvedValue(new Set(['dep1']));
}
function defaultAgentBridgeCtor(this: FakeAgentBridge): void {
  this.bridge = vi.fn().mockResolvedValue(undefined);
}

function makeConfig(overrides: Partial<SkillConfig> = {}): SkillConfig {
  return {
    registry: 'https://example.com',
    agents: [],
    skills: {},
    ...overrides,
  };
}

// Test-only access to private SyncService fields. Documents the seam without
// scattering `as any` through the file.
type SyncServicePrivates = {
  skillSyncService: {
    assembleSkills: ReturnType<typeof vi.fn>;
    writeSkills: ReturnType<typeof vi.fn>;
  };
  workflowSyncService: {
    reconcileWorkflows: ReturnType<typeof vi.fn>;
    assembleWorkflows: ReturnType<typeof vi.fn>;
    writeWorkflows: ReturnType<typeof vi.fn>;
  };
  githubService: {
    getRepoInfo: ReturnType<typeof vi.fn>;
    getRawFile: ReturnType<typeof vi.fn>;
    resolveCommit: ReturnType<typeof vi.fn>;
    getReleaseManifest: ReturnType<typeof vi.fn>;
    getTagNames: ReturnType<typeof vi.fn>;
  };
  lockfileService: {
    load: ReturnType<typeof vi.fn>;
    write: ReturnType<typeof vi.fn>;
    readDisclosed: ReturnType<typeof vi.fn>;
    writeDisclosed: ReturnType<typeof vi.fn>;
    verifyEntries: ReturnType<typeof vi.fn>;
    verifyInstallation: ReturnType<typeof vi.fn>;
  };
  configService: {
    reconcileDependencies: ReturnType<typeof vi.fn>;
  };
  specialistSyncService: {
    acquireSpecialists: ReturnType<typeof vi.fn>;
    readLocalSpecialists: ReturnType<typeof vi.fn>;
    writeSpecialists: ReturnType<typeof vi.fn>;
  };
};
function privatesOf(s: SyncService): SyncServicePrivates {
  return s as unknown as SyncServicePrivates;
}

describe('SyncService', () => {
  let syncService: SyncService;
  let mockGithubService: SyncServicePrivates['githubService'];
  let mockSkillSyncService: SyncServicePrivates['skillSyncService'];
  let mockWorkflowSyncService: SyncServicePrivates['workflowSyncService'];
  let mockConfigService: SyncServicePrivates['configService'];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fs.lstat as (path: string) => Promise<Stats>).mockResolvedValue({
      isFile: () => true,
      isDirectory: () => true,
      isSymbolicLink: () => false,
    } as Stats);

    vi.mocked(IndexGeneratorServiceImpl).mockImplementation(
      asCtor<FakeIndexGenerator>(defaultIndexGeneratorCtor),
    );
    vi.mocked(DetectionService).mockImplementation(
      asCtor<FakeDetection>(defaultDetectionCtor),
    );
    vi.mocked(AgentBridgeService).mockImplementation(
      asCtor<FakeAgentBridge>(defaultAgentBridgeCtor),
    );

    vi.mocked(MarkdownUtils.injectIndex).mockResolvedValue(['AGENTS.md']);
    vi.mocked(fs.remove).mockResolvedValue(undefined as never);
    vi.mocked(fs.writeJson).mockResolvedValue(undefined as never);
    vi.mocked(fs.copy).mockResolvedValue(undefined as never);
    vi.mocked(fs.ensureDir).mockResolvedValue(undefined as never);

    syncService = new SyncService();

    // Access the mocked services sub-instances via the typed privates seam
    const p = privatesOf(syncService);
    mockSkillSyncService = p.skillSyncService;
    mockWorkflowSyncService = p.workflowSyncService;
    mockGithubService = p.githubService;
    mockConfigService = p.configService;

    // Properly mock GithubService methods
    mockGithubService.getRepoInfo = vi
      .fn()
      .mockResolvedValue({ default_branch: 'main' });
    mockGithubService.getRawFile = vi.fn().mockResolvedValue('{}');

    mockGithubService.resolveCommit = vi
      .fn()
      .mockResolvedValue('1111111111111111111111111111111111111111');
    mockGithubService.getReleaseManifest = vi.fn().mockResolvedValue(null);
    mockGithubService.getTagNames = vi.fn().mockResolvedValue(null);
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  describe('reconcileConfig', () => {
    it('should return true if dependencies were reconciled', async () => {
      const config = makeConfig();
      const projectDeps = new Set(['react']);
      mockConfigService.reconcileDependencies.mockReturnValue(['react']);

      const result = await syncService.reconcileConfig(config, projectDeps);

      expect(result).toBe(true);
      expect(mockConfigService.reconcileDependencies).toHaveBeenCalledWith(
        config,
        projectDeps,
      );
    });

    it('should return false if no changes', async () => {
      const config = makeConfig();
      const projectDeps = new Set<string>();
      mockConfigService.reconcileDependencies.mockReturnValue([]);

      const result = await syncService.reconcileConfig(config, projectDeps);

      expect(result).toBe(false);
    });
  });

  describe('reconcileWorkflows', () => {
    it('should delegate to workflowSyncService if Antigravity is enabled', async () => {
      const config = makeConfig({ agents: [Agent.Antigravity] });
      mockWorkflowSyncService.reconcileWorkflows.mockResolvedValue(true);

      const result = await syncService.reconcileWorkflows(config);

      expect(result).toBe(true);
      expect(mockWorkflowSyncService.reconcileWorkflows).toHaveBeenCalledWith(
        config,
        'main',
      );
    });

    it('should delegate to workflowSyncService for any agent', async () => {
      const config = makeConfig({ agents: [Agent.Cursor] });
      mockWorkflowSyncService.reconcileWorkflows.mockResolvedValue(false);

      await syncService.reconcileWorkflows(config);

      expect(mockWorkflowSyncService.reconcileWorkflows).toHaveBeenCalledWith(
        config,
        'main',
      );
    });
  });

  describe('assembleSkills', () => {
    it('propagates an assembly failure before any write can replace lock coverage', async () => {
      const config = makeConfig({ skills: { cybersecurity: {} } });
      const failure = new Error(
        'Failed to assemble cybersecurity/cyber-evidence',
      );
      mockSkillSyncService.assembleSkills.mockRejectedValue(failure);

      await expect(
        syncService.assembleSkills(['cybersecurity'], config),
      ).rejects.toBe(failure);

      expect(
        privatesOf(syncService).lockfileService.write,
      ).not.toHaveBeenCalled();
    });
  });

  describe('writeSkills', () => {
    it('should delegate to skillSyncService with resolved agents', async () => {
      const config = makeConfig({ agents: [Agent.Cursor] });
      const skills: Parameters<typeof syncService.writeSkills>[0] = [];

      await syncService.writeSkills(skills, config);

      expect(mockSkillSyncService.writeSkills).toHaveBeenCalledWith(
        skills,
        config,
        [Agent.Cursor],
        expect.anything(),
        process.cwd(),
        {},
      );
    });
  });

  describe('verifyInstall', () => {
    it('returns found:false with an empty result when no lockfile exists', async () => {
      const config = makeConfig({ agents: [Agent.Claude] });
      const p = privatesOf(syncService);
      vi.mocked(p.lockfileService.load).mockResolvedValue({
        lock: null,
        migratedFromV1: false,
      });

      const result = await syncService.verifyInstall(config);
      expect(result.found).toBe(false);
      expect(result.checked).toBe(0);
      expect(result.result.ok).toBe(false);
    });

    it('verifies entries and native mirrors across all agents when no agent is specified', async () => {
      const config = makeConfig({ agents: [Agent.Claude, Agent.Cursor] });
      const p = privatesOf(syncService);
      const entries = {
        '.claude/skills/ts/SKILL.md': {
          owner: 'skill' as const,
          source: 's',
          agent: 'claude',
          sha256: 'h1',
        },
        '.cursor/skills/ts/SKILL.md': {
          owner: 'skill' as const,
          source: 's',
          agent: 'cursor',
          sha256: 'h2',
        },
      };
      vi.mocked(p.lockfileService.load).mockResolvedValue({
        lock: {
          version: 2,
          registry: 'r',
          generatedAt: 't',
          sources: {},
          entries,
        },
        migratedFromV1: false,
      });
      vi.mocked(p.lockfileService.verifyInstallation).mockResolvedValue({
        ok: true,
        mismatches: [],
        missing: [],
        checked: 2,
      });

      const result = await syncService.verifyInstall(config);

      expect(result.found).toBe(true);
      expect(result.checked).toBe(2);
      expect(p.lockfileService.verifyInstallation).toHaveBeenCalledWith(
        process.cwd(),
        entries,
        undefined,
        undefined,
      );
    });

    it('passes the agent and reports the filtered checked count', async () => {
      const config = makeConfig({ agents: [Agent.Claude, Agent.Cursor] });
      const p = privatesOf(syncService);
      const entries = {
        '.claude/skills/ts/SKILL.md': {
          owner: 'skill' as const,
          source: 's',
          agent: 'claude',
          sha256: 'h1',
        },
        '.cursor/skills/ts/SKILL.md': {
          owner: 'skill' as const,
          source: 's',
          agent: 'cursor',
          sha256: 'h2',
        },
      };
      vi.mocked(p.lockfileService.load).mockResolvedValue({
        lock: {
          version: 2,
          registry: 'r',
          generatedAt: 't',
          sources: {},
          entries,
        },
        migratedFromV1: false,
      });
      vi.mocked(p.lockfileService.verifyInstallation).mockResolvedValue({
        ok: true,
        mismatches: [],
        missing: [],
        checked: 1,
      });

      const result = await syncService.verifyInstall(config, Agent.Cursor);

      expect(result.found).toBe(true);
      expect(result.checked).toBe(1);
      expect(p.lockfileService.verifyInstallation).toHaveBeenCalledWith(
        process.cwd(),
        entries,
        undefined,
        Agent.Cursor,
      );
    });
  });

  describe('assembleWorkflows', () => {
    it('should delegate to workflowSyncService for any agent', async () => {
      const config = makeConfig({ agents: [Agent.Cursor] });
      mockWorkflowSyncService.assembleWorkflows.mockResolvedValue([
        { skill: 'wf' },
      ]);
      const result = await syncService.assembleWorkflows(config);
      expect(result).toHaveLength(1);
      expect(mockWorkflowSyncService.assembleWorkflows).toHaveBeenCalled();
    });
  });

  describe('writeWorkflows', () => {
    it('should delegate with resolved agents', async () => {
      const config = makeConfig({ agents: [Agent.Cursor] });
      // Cast through unknown — test only asserts SyncService delegates the
      // input to WorkflowSyncService unchanged; the actual workflow shape is
      // irrelevant to this delegation test.
      const workflows = [{ skill: 'wf' }] as unknown as Parameters<
        typeof syncService.writeWorkflows
      >[0];
      await syncService.writeWorkflows(workflows, config);
      expect(mockWorkflowSyncService.writeWorkflows).toHaveBeenCalledWith(
        [{ skill: 'wf' }],
        config,
        [Agent.Cursor],
        expect.anything(),
      );
    });
  });

  describe('applyIndices', () => {
    it('should update index correctly', async () => {
      const config = makeConfig({ agents: [Agent.Cursor] });
      vi.mocked(fs.pathExists).mockResolvedValue(true as never);

      await syncService.applyIndices(config, [Agent.Cursor]);

      expect(MarkdownUtils.injectIndex).toHaveBeenCalled();
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('router index updated'),
      );
    });

    it('should log warning for unsupported agent ID', async () => {
      // Cast a synthetic id through Agent — the test's whole point is that
      // SyncService gracefully handles an id not in SUPPORTED_AGENTS.
      const fakeAgent = 'unsupported-id' as unknown as Agent;
      const config = makeConfig({ agents: [fakeAgent] });
      await syncService.applyIndices(config, [fakeAgent]);
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('Agent definition not found'),
      );
    });

    // ---------- MCP-aware AGENTS.md generation ----------

    /**
     * Captures the third arg passed to assembleRouterIndex (the mcp flag).
     * Uses the module-scope FakeIndexGenerator type + asCtor helper.
     */
    function fakeGeneratorCapturingMcp(): { captured: { mcpFlag?: boolean } } {
      const captured: { mcpFlag?: boolean } = {};
      function CapturingCtor(this: FakeIndexGenerator): void {
        this.withMetadata = vi.fn().mockReturnThis();
        this.generate = vi.fn().mockResolvedValue('index content');
        this.assembleIndex = vi.fn().mockReturnValue('index content');
        this.generateAllCategoryIndices = vi.fn().mockResolvedValue({});
        this.assembleRouterIndex = vi.fn(
          async (
            _baseDir: string,
            _allowedCategories: string[] | undefined,
            mcpFlag: boolean,
          ): Promise<string> => {
            captured.mcpFlag = mcpFlag;
            return 'router content';
          },
        );
      }
      vi.mocked(IndexGeneratorServiceImpl).mockImplementationOnce(
        asCtor<FakeIndexGenerator>(CapturingCtor),
      );
      return { captured };
    }

    it('passes mcp.enabled=true through to assembleRouterIndex', async () => {
      const { captured } = fakeGeneratorCapturingMcp();

      const config: SkillConfig = {
        registry: 'https://example.com',
        agents: [Agent.Cursor],
        skills: {},
        mcp: { enabled: true, scope: 'project', prompted: true },
      };
      vi.mocked(fs.pathExists).mockResolvedValue(true as never);

      await syncService.applyIndices(config, [Agent.Cursor]);
      expect(captured.mcpFlag).toBe(true);
    });

    it('passes mcp.enabled=false through to assembleRouterIndex', async () => {
      const { captured } = fakeGeneratorCapturingMcp();

      const config: SkillConfig = {
        registry: 'https://example.com',
        agents: [Agent.Cursor],
        skills: {},
        mcp: { enabled: false, scope: 'snippets-only', prompted: true },
      };
      vi.mocked(fs.pathExists).mockResolvedValue(true as never);

      await syncService.applyIndices(config, [Agent.Cursor]);
      expect(captured.mcpFlag).toBe(false);
    });

    it('defaults mcp flag to false when .skillsrc has no mcp block', async () => {
      const { captured } = fakeGeneratorCapturingMcp();

      const config: SkillConfig = {
        registry: 'https://example.com',
        agents: [Agent.Cursor],
        skills: {},
      }; // no .mcp block
      vi.mocked(fs.pathExists).mockResolvedValue(true as never);

      await syncService.applyIndices(config, [Agent.Cursor]);
      expect(captured.mcpFlag).toBe(false);
    });

    it('should handle index generation failure', async () => {
      const config = makeConfig({ agents: [Agent.Cursor] });
      function FailingGenCtor(this: FakeIndexGenerator): void {
        this.withMetadata = vi.fn().mockReturnThis();
        this.generate = vi.fn().mockResolvedValue('');
        this.assembleIndex = vi.fn().mockReturnValue('');
        this.generateAllCategoryIndices = vi
          .fn()
          .mockRejectedValue(new Error('Gen failed'));
        this.assembleRouterIndex = vi.fn().mockResolvedValue('');
      }
      vi.mocked(IndexGeneratorServiceImpl).mockImplementationOnce(
        asCtor<FakeIndexGenerator>(FailingGenCtor),
      );

      await syncService.applyIndices(config);
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('Failed to update index'),
      );
    });

    it('should inject index into server/AGENTS.md if it exists', async () => {
      const config = makeConfig({ agents: [Agent.Cursor] });
      vi.mocked(fs.pathExists).mockImplementation(async (p) =>
        p.toString().endsWith('server'),
      );

      await syncService.applyIndices(config, [Agent.Cursor]);

      expect(MarkdownUtils.injectIndex).toHaveBeenCalledWith(
        expect.stringContaining('server'),
        ['AGENTS.md'],
        expect.any(String),
      );
    });

    it('should log warning when injectIndex returns empty list for root AGENTS.md and server/AGENTS.md', async () => {
      const config = makeConfig({ agents: [Agent.Cursor] });
      vi.mocked(fs.pathExists).mockResolvedValue(true as never);
      vi.mocked(MarkdownUtils.injectIndex).mockResolvedValue([]);

      await syncService.applyIndices(config, [Agent.Cursor]);

      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('Skipped AGENTS.md update: index markers'),
      );
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining(
          'Skipped server/AGENTS.md update: index markers',
        ),
      );
    });

    it('fetches metadata from registry main branch and injects it into the generator', async () => {
      const remoteMetadata = {
        file_routing: { go: ['golang'], ts: ['typescript'] },
        broad_globs: ['**/*.go', '**/*.ts'],
        base_language_skills: { golang: 'golang-language' },
      };

      mockGithubService.getRepoInfo.mockResolvedValue({
        default_branch: 'main',
      });
      mockGithubService.getRawFile.mockResolvedValue(
        JSON.stringify(remoteMetadata),
      );

      let capturedWithMetadata: unknown;
      function CaptureMetadataCtor(this: FakeIndexGenerator): void {
        this.withMetadata = vi.fn().mockImplementation(function (
          this: FakeIndexGenerator,
          m: unknown,
        ) {
          capturedWithMetadata = m;
          return this;
        });
        this.generate = vi.fn().mockResolvedValue('');
        this.assembleIndex = vi.fn().mockReturnValue('');
        this.generateAllCategoryIndices = vi.fn().mockResolvedValue({});
        this.assembleRouterIndex = vi.fn().mockResolvedValue('router');
      }
      vi.mocked(IndexGeneratorServiceImpl).mockImplementationOnce(
        asCtor<FakeIndexGenerator>(CaptureMetadataCtor),
      );

      const config = makeConfig({
        registry: 'https://github.com/o/r',
        agents: [Agent.Cursor],
        skills: { golang: { ref: 'v1' }, typescript: { ref: 'v1' } },
      });

      await syncService.applyIndices(config, [Agent.Cursor]);

      // getRawFile must be called for skills/metadata.json (not checkForUpdates path)
      expect(mockGithubService.getRawFile).toHaveBeenCalledWith(
        'o',
        'r',
        'main',
        'skills/metadata.json',
      );
      // withMetadata must receive the parsed remote metadata
      expect(capturedWithMetadata).toEqual(remoteMetadata);
    });

    it('does NOT write metadata.json to disk', async () => {
      mockGithubService.getRepoInfo.mockResolvedValue({
        default_branch: 'main',
      });
      mockGithubService.getRawFile.mockResolvedValue(
        JSON.stringify({ file_routing: { go: ['golang'] } }),
      );

      const config = makeConfig({
        registry: 'https://github.com/o/r',
        agents: [Agent.Cursor],
        skills: { golang: { ref: 'v1' } },
      });

      await syncService.applyIndices(config, [Agent.Cursor]);

      // fs.outputFile must never be called with metadata.json
      const outputFileCalls = vi
        .mocked(fs.outputFile)
        .mock.calls.filter((args) => String(args[0]).includes('metadata.json'));
      expect(outputFileCalls).toHaveLength(0);
    });

    it('continues gracefully when registry metadata fetch returns null', async () => {
      mockGithubService.getRepoInfo.mockResolvedValue({
        default_branch: 'main',
      });
      mockGithubService.getRawFile.mockResolvedValue(null);

      let withMetadataCalled = false;
      function NoMetadataCtor(this: FakeIndexGenerator): void {
        this.withMetadata = vi.fn().mockImplementation(function (
          this: FakeIndexGenerator,
        ) {
          withMetadataCalled = true;
          return this;
        });
        this.generate = vi.fn().mockResolvedValue('');
        this.assembleIndex = vi.fn().mockReturnValue('');
        this.generateAllCategoryIndices = vi.fn().mockResolvedValue({});
        this.assembleRouterIndex = vi.fn().mockResolvedValue('router');
      }
      vi.mocked(IndexGeneratorServiceImpl).mockImplementationOnce(
        asCtor<FakeIndexGenerator>(NoMetadataCtor),
      );

      const config = makeConfig({
        registry: 'https://github.com/o/r',
        agents: [Agent.Cursor],
      });

      await syncService.applyIndices(config, [Agent.Cursor]);

      // withMetadata should NOT have been called — no metadata to inject
      expect(withMetadataCalled).toBe(false);
      // But index generation still proceeds
      expect(MarkdownUtils.injectIndex).toHaveBeenCalled();
    });

    it('continues gracefully when registry URL is invalid (no github match)', async () => {
      const config = makeConfig({
        registry: 'not-a-github-url',
        agents: [Agent.Cursor],
      });

      // Should not throw and should still produce an index
      await syncService.applyIndices(config, [Agent.Cursor]);

      expect(MarkdownUtils.injectIndex).toHaveBeenCalled();
      expect(mockGithubService.getRawFile).not.toHaveBeenCalled();
    });

    it('continues gracefully when registry metadata JSON is malformed', async () => {
      mockGithubService.getRepoInfo.mockResolvedValue({
        default_branch: 'main',
      });
      mockGithubService.getRawFile.mockResolvedValue('{ invalid json %%%');

      let withMetadataCalled = false;
      function NoMetadataCtor(this: FakeIndexGenerator): void {
        this.withMetadata = vi.fn().mockImplementation(function (
          this: FakeIndexGenerator,
        ) {
          withMetadataCalled = true;
          return this;
        });
        this.generate = vi.fn().mockResolvedValue('');
        this.assembleIndex = vi.fn().mockReturnValue('');
        this.generateAllCategoryIndices = vi.fn().mockResolvedValue({});
        this.assembleRouterIndex = vi.fn().mockResolvedValue('router');
      }
      vi.mocked(IndexGeneratorServiceImpl).mockImplementationOnce(
        asCtor<FakeIndexGenerator>(NoMetadataCtor),
      );

      const config = makeConfig({
        registry: 'https://github.com/o/r',
        agents: [Agent.Cursor],
      });

      await syncService.applyIndices(config, [Agent.Cursor]);

      // Malformed JSON → withMetadata skipped, but sync continues
      expect(withMetadataCalled).toBe(false);
      expect(MarkdownUtils.injectIndex).toHaveBeenCalled();
    });
  });

  describe('discloseCapabilities', () => {
    it('persists unsupported-surface notices and suppresses repeats', async () => {
      const lockfileService = privatesOf(syncService).lockfileService;
      let disclosed: Record<string, string[]> | undefined;
      lockfileService.readDisclosed = vi.fn(async () => disclosed);
      lockfileService.writeDisclosed = vi.fn(
        async (_root: string, next: Record<string, string[]>) => {
          disclosed = next;
        },
      );
      const log = vi.spyOn(console, 'log');
      const config = makeConfig({ agents: [Agent.Trae] });

      await syncService.discloseCapabilities(config);

      expect(disclosed).toEqual({
        [Agent.Trae]: ['specialists', 'hooks'],
      });
      expect(log.mock.calls.flat().join('\n')).toContain(
        'Trae: specialists, hooks not supported',
      );
      log.mockClear();

      await syncService.discloseCapabilities(config);

      expect(log).not.toHaveBeenCalled();
    });
  });

  describe('checkForUpdates', () => {
    it('should check remote registry for updates', async () => {
      const config = makeConfig({
        registry: 'https://github.com/o/r',
        skills: { ts: { ref: 'v1.0.0' } },
      });

      mockGithubService.getRepoInfo.mockResolvedValue({
        default_branch: 'main',
      });
      mockGithubService.getRawFile.mockResolvedValue(
        JSON.stringify({
          categories: { ts: { version: '2.0.0', tag_prefix: 'v' } },
        }),
      );

      const updates = await syncService.checkForUpdates(config);
      expect(updates).toEqual({ ts: 'v2.0.0' });
    });

    it('never offers a lower, equal, prerelease, or incomparable advertised ref', async () => {
      const advertised = ['1.0.0', '1.2.3', '2.0.0-beta.1', 'nightly'];
      for (const version of advertised) {
        mockGithubService.getRawFile.mockResolvedValue(
          JSON.stringify({
            categories: { ts: { version, tag_prefix: 'v' } },
          }),
        );
        const updates = await syncService.checkForUpdates(
          makeConfig({
            registry: 'https://github.com/o/r',
            skills: { ts: { ref: 'v1.2.3' } },
          }),
        );
        expect(updates).toEqual({});
      }
    });

    it('should not offer updates if candidate tag does not exist on remote repository', async () => {
      const config = makeConfig({
        registry: 'https://github.com/o/r',
        skills: { ts: { ref: 'v1.0.0' } },
      });

      mockGithubService.getRepoInfo.mockResolvedValue({
        default_branch: 'main',
      });
      mockGithubService.getRawFile.mockResolvedValue(
        JSON.stringify({
          categories: { ts: { version: '2.0.0', tag_prefix: 'v' } },
        }),
      );
      mockGithubService.resolveCommit.mockResolvedValue(null);

      const updates = await syncService.checkForUpdates(config);
      expect(updates).toEqual({});
    });

    it('should return empty updates if registry URL is invalid', async () => {
      const config = makeConfig({ registry: 'not-github' });
      const updates = await syncService.checkForUpdates(config);
      expect(updates).toEqual({});
    });

    it('should return empty updates if remote metadata is missing', async () => {
      const config = makeConfig({
        registry: 'https://github.com/o/r',
        skills: { ts: { ref: 'v1' } },
      });
      mockGithubService.getRawFile.mockResolvedValue(null);
      const updates = await syncService.checkForUpdates(config);
      expect(updates).toEqual({});
    });

    it('should warn when an installed ref matches a revocation entry', async () => {
      const config = makeConfig({
        registry: 'https://github.com/o/r',
        skills: { ts: { ref: 'ts-v1.0.0' } },
      });
      mockGithubService.getRepoInfo.mockResolvedValue({
        default_branch: 'main',
      });
      mockGithubService.getRawFile.mockResolvedValue(
        JSON.stringify({
          categories: { ts: { version: '1.0.0', tag_prefix: 'ts-v' } },
          revocations: [
            {
              category: 'ts',
              refs: ['ts-v1.0.0'],
              reason: 'contained a leaked-credential example',
              advisory: 'https://example.com/advisory/1',
              date: '2026-08-01',
            },
          ],
        }),
      );
      const logSpy = vi.spyOn(console, 'log');

      await syncService.checkForUpdates(config);

      const logged = logSpy.mock.calls.flat().join('\n');
      expect(logged).toContain('ts@ts-v1.0.0 has been revoked');
      expect(logged).toContain('contained a leaked-credential example');
      expect(logged).toContain('https://example.com/advisory/1');
    });

    it('should not warn for a category/ref not in the revocation list', async () => {
      const config = makeConfig({
        registry: 'https://github.com/o/r',
        skills: { ts: { ref: 'ts-v2.0.0' } },
      });
      mockGithubService.getRepoInfo.mockResolvedValue({
        default_branch: 'main',
      });
      mockGithubService.getRawFile.mockResolvedValue(
        JSON.stringify({
          categories: { ts: { version: '2.0.0', tag_prefix: 'ts-v' } },
          revocations: [
            {
              category: 'ts',
              refs: ['ts-v1.0.0'],
              reason: 'old issue',
              date: '2026-08-01',
            },
          ],
        }),
      );
      const logSpy = vi.spyOn(console, 'log');

      await syncService.checkForUpdates(config);

      const logged = logSpy.mock.calls.flat().join('\n');
      expect(logged).not.toContain('has been revoked');
    });
  });

  describe('resolveTargetAgents fallback', () => {
    it('should fallback to default agents if none detected and none in config', async () => {
      const config = makeConfig({ agents: [] });
      const p = privatesOf(syncService);
      // @ts-expect-error - accessing private service
      vi.mocked(p.detectionService.detectAgents).mockResolvedValue({});

      await syncService.writeSkills([], config);

      expect(mockSkillSyncService.writeSkills).toHaveBeenCalledWith(
        [],
        config,
        [],
        expect.anything(),
        process.cwd(),
        {},
      );
    });

    it('should use detected agents if config.agents is empty', async () => {
      const config = makeConfig({ agents: [] });
      const p = privatesOf(syncService);
      // @ts-expect-error - accessing private service
      vi.mocked(p.detectionService.detectAgents).mockResolvedValue({
        [Agent.Claude]: true,
      });

      await syncService.writeSkills([], config);

      expect(mockSkillSyncService.writeSkills).toHaveBeenCalledWith(
        [],
        config,
        [Agent.Claude],
        expect.anything(),
        process.cwd(),
        {},
      );
    });

    it('writeSpecialists returns true early when no agents are configured', async () => {
      const config = makeConfig({ agents: [] });
      const p = privatesOf(syncService);
      // @ts-expect-error - accessing private service
      vi.mocked(p.detectionService.detectAgents).mockResolvedValue({});

      await expect(
        syncService.writeSpecialists(
          { status: 'complete', specialists: [], failures: [] },
          config,
        ),
      ).resolves.toBe(true);
    });

    it('acquireSpecialists reports remote acquisition through the resolved source', async () => {
      const config = makeConfig({
        registry: 'https://github.com/owner/repo',
        agents: [Agent.Claude],
        specialists_ref: 'specialists-v1.0.0',
      });
      mockGithubService.getRepoInfo.mockResolvedValue({
        default_branch: 'main',
      });
      mockGithubService.getRawFile.mockResolvedValue(
        JSON.stringify({
          categories: {
            specialists: { version: '1.0.0', tag_prefix: 'specialists-v' },
          },
        }),
      );
      await syncService.resolvePins(config);
      vi.mocked(fs.pathExists).mockResolvedValue(false as never);
      const p = privatesOf(syncService);
      const acquireSpy = vi
        .spyOn(p.specialistSyncService, 'acquireSpecialists')
        .mockResolvedValue({
          status: 'complete',
          specialists: [],
          failures: [],
        });

      const acquired = await syncService.acquireSpecialists(config);

      expect(acquired.status).toBe('complete');
      expect(acquireSpy).toHaveBeenCalledWith(
        config,
        'specialists-v1.0.0',
        expect.anything(),
        '1111111111111111111111111111111111111111',
      );
    });
  });

  describe('applyIndices fast path', () => {
    it('should return early if no agents are resolved', async () => {
      const config = makeConfig({ agents: [] });
      const p = privatesOf(syncService);
      // @ts-expect-error - accessing private service
      vi.mocked(p.detectionService.detectAgents).mockResolvedValue({});

      // Override resolveTargetAgents to return empty for this specific test
      // Actually, resolveTargetAgents falls back to defaults.
      // So I need to force it to return empty by mocking resolveTargetAgents directly if I could,
      // but it's private. I'll just check line 82 coverage by making agents empty.

      await syncService.applyIndices(config, []);
      expect(IndexGeneratorServiceImpl).not.toHaveBeenCalled();
    });
  });

  describe('checkForUpdates detailed branches', () => {
    it('handles missing remote version', async () => {
      const config = makeConfig({
        registry: 'https://github.com/o/r',
        skills: { ts: { ref: 'v1' } },
      });
      mockGithubService.getRawFile.mockResolvedValue(
        JSON.stringify({
          categories: { ts: {} }, // missing version
        }),
      );
      const updates = await syncService.checkForUpdates(config);
      expect(updates).toEqual({});
    });

    it('uses tag_prefix if present', async () => {
      const config = makeConfig({
        registry: 'https://github.com/o/r',
        skills: { ts: { ref: 'v1.0.0' } },
      });
      mockGithubService.getRawFile.mockResolvedValue(
        JSON.stringify({
          categories: { ts: { version: '1.2.0', tag_prefix: 'v' } },
        }),
      );
      const updates = await syncService.checkForUpdates(config);
      expect(updates).toEqual({ ts: 'v1.2.0' });
    });

    it('uses "main" as default branch if info has none', async () => {
      const config = makeConfig({ registry: 'https://github.com/o/r' });
      mockGithubService.getRepoInfo.mockResolvedValue({}); // no default_branch
      mockGithubService.getRawFile.mockResolvedValue(null);
      await syncService.checkForUpdates(config);
      expect(mockGithubService.getRawFile).toHaveBeenCalledWith(
        'o',
        'r',
        'main',
        'skills/metadata.json',
      );
    });
  });

  describe('notifyLegacyAgentFolder (legacy .agent preservation)', () => {
    it('leaves an existing .agent folder untouched without copying or removing, and prints a visible notice', async () => {
      vi.mocked(fs.pathExists).mockImplementation(async (p) => {
        const pStr = p.toString();
        if (pStr.endsWith('.agent')) return true;
        if (pStr.endsWith('.agents')) return true;
        return false;
      });
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      await syncService.writeSkills([], makeConfig());

      expect(fs.copy).not.toHaveBeenCalled();
      expect(fs.remove).not.toHaveBeenCalled();
      expect(logSpy).toHaveBeenCalledTimes(1);
      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining('Legacy .agent/ folder found'),
      );
      expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('manually'));
    });

    it('prints the notice without DEBUG enabled', async () => {
      const originalDebug = process.env.DEBUG;
      delete process.env.DEBUG;
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      vi.mocked(fs.pathExists).mockImplementation(async (p) => {
        if (p.toString().endsWith('.agent')) return true;
        return false;
      });

      await syncService.writeSkills([], makeConfig());

      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining('Legacy .agent/ folder found'),
      );

      process.env.DEBUG = originalDebug;
    });

    it('does nothing when .agent does not exist', async () => {
      vi.mocked(fs.pathExists).mockImplementation(async () => false);
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      await syncService.writeSkills([], makeConfig());

      expect(logSpy).not.toHaveBeenCalled();
      expect(fs.copy).not.toHaveBeenCalled();
      expect(fs.remove).not.toHaveBeenCalled();
    });
  });

  describe('warnIfSyncingFromSameRepo (Lines 78-83)', () => {
    it('should warn when local git remote matches the registry URL', async () => {
      const { GitService } = await import('../GitService.js');
      const gitRemoteSpy = vi
        .spyOn(GitService.prototype, 'getRemoteUrl')
        .mockReturnValue('https://github.com/owner/repo');

      const logSpy = vi.spyOn(console, 'log');

      const config = makeConfig({ registry: 'https://github.com/owner/repo' });
      mockSkillSyncService.assembleSkills.mockResolvedValue([]);

      await syncService.assembleSkills(['typescript'], config);

      expect(gitRemoteSpy).toHaveBeenCalled();
      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining(
          'You are syncing from the registry repository itself',
        ),
      );

      gitRemoteSpy.mockRestore();
    });
  });

  describe('specialist publication', () => {
    it('keeps OMP specialist pruning authorized for the bundled prover on an empty complete acquisition', async () => {
      const config = makeConfig({ agents: [Agent.Omp] });
      const p = privatesOf(syncService);
      const writeSpy = vi
        .spyOn(p.specialistSyncService, 'writeSpecialists')
        .mockResolvedValue(1);

      await expect(
        syncService.writeSpecialists(
          { status: 'complete', specialists: [], failures: [] },
          config,
        ),
      ).resolves.toBe(true);
      expect(writeSpy).toHaveBeenCalledWith(
        process.cwd(),
        [Agent.Omp],
        [],
        expect.anything(),
      );
    });

    it('does not let the bundled OMP prover authorize pruning of another host specialists', async () => {
      const config = makeConfig({ agents: [Agent.Claude, Agent.Omp] });
      const p = privatesOf(syncService);
      vi.spyOn(p.specialistSyncService, 'writeSpecialists').mockResolvedValue(1);

      await expect(
        syncService.writeSpecialists(
          { status: 'complete', specialists: [], failures: [] },
          config,
        ),
      ).resolves.toBe(false);
    });

    it('does not authorize specialist pruning after incomplete acquisition', async () => {
      const config = makeConfig({ agents: [Agent.Omp] });
      const p = privatesOf(syncService);
      const writeSpy = vi.spyOn(p.specialistSyncService, 'writeSpecialists');

      await expect(
        syncService.writeSpecialists(
          {
            status: 'incomplete',
            specialists: [],
            failures: [{ path: 'x', reason: 'fetch failed' }],
          },
          config,
        ),
      ).resolves.toBe(false);
      expect(writeSpy).not.toHaveBeenCalled();
    });

    it('should write the acquired specialists through the ownership writer', async () => {
      const config = makeConfig({ agents: [Agent.Claude] });
      const p = privatesOf(syncService);
      const writeSpy = vi
        .spyOn(p.specialistSyncService, 'writeSpecialists')
        .mockResolvedValue(1);
      const specialists = [
        {
          category: 'specialists',
          skill: 'reviewer',
          files: [{ name: 'SKILL.md', content: 'content' }],
        },
      ];

      const ok = await syncService.writeSpecialists(
        { status: 'complete', specialists, failures: [] },
        config,
      );

      expect(ok).toBe(true);
      expect(writeSpy).toHaveBeenCalledWith(
        process.cwd(),
        [Agent.Claude],
        specialists,
        expect.anything(),
      );
    });
  });

  describe('resolvePins, lock sources, and moved-tag warnings', () => {
    it('resolves pins, fetches manifests for pinned sources, and returns ResolvedRefs', async () => {
      const config = makeConfig({
        registry: 'https://github.com/owner/repo',
        skills: { common: { ref: 'v1.0.0' } },
      });
      const meta = JSON.stringify({
        global: { author: 'test', repository: 'https://github.com/owner/repo' },
        categories: {
          common: { version: '1.0.0', tag_prefix: 'common-v' },
          specialists: { version: '2.0.0', tag_prefix: 'specialists-v' },
        },
        releases: {
          workflows: { version: '1.0.0', tag_prefix: 'workflows-v' },
        },
      });
      mockGithubService.getRawFile.mockResolvedValue(meta);
      mockGithubService.resolveCommit.mockResolvedValue(
        '1111111111111111111111111111111111111111',
      );
      mockGithubService.getReleaseManifest.mockResolvedValue({
        schema_version: 1,
        tag: 'workflows-v1.0.0',
        commit: '1111111111111111111111111111111111111111',
        files: {},
      });

      const resolved = await syncService.resolvePins(config);

      expect(resolved.workflows.ref).toBe('workflows-v1.0.0');
      expect(resolved.workflows.pinned).toBe(true);
      expect(resolved.specialists.ref).toBe('specialists-v2.0.0');
      expect(resolved.specialists.pinned).toBe(true);
      expect(resolved.newPins).toEqual({
        workflows_ref: 'workflows-v1.0.0',
        specialists_ref: 'specialists-v2.0.0',
      });
      expect(mockGithubService.getReleaseManifest).toHaveBeenCalledWith(
        'owner',
        'repo',
        'workflows-v1.0.0',
      );
    });

    it('prints moved-tag warning when lock commit differs from current resolved commit', async () => {
      const config = makeConfig({
        registry: 'https://github.com/owner/repo',
        workflows_ref: 'workflows-v1.0.0',
      });
      const p = privatesOf(syncService);
      p.lockfileService.load.mockResolvedValue({
        lock: {
          version: 2,
          registry: 'https://github.com/owner/repo',
          generatedAt: '2026-01-01',
          sources: {
            workflows: {
              ref: 'workflows-v1.0.0',
              commit: '1111111111111111111111111111111111111111',
            },
          },
          entries: {},
        },
        migratedFromV1: false,
      });
      mockGithubService.resolveCommit.mockResolvedValue(
        '2222222222222222222222222222222222222222',
      );

      const logSpy = vi.spyOn(console, 'log');
      await syncService.resolvePins(config);

      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining(
          'workflows@workflows-v1.0.0 moved: 1111111 → 2222222',
        ),
      );
    });

    it('does NOT print moved-tag warning when commits are equal or null', async () => {
      const config = makeConfig({
        registry: 'https://github.com/owner/repo',
        workflows_ref: 'workflows-v1.0.0',
      });
      const p = privatesOf(syncService);
      p.lockfileService.load.mockResolvedValue({
        lock: {
          version: 2,
          registry: 'https://github.com/owner/repo',
          generatedAt: '2026-01-01',
          sources: {
            workflows: {
              ref: 'workflows-v1.0.0',
              commit: '1111111111111111111111111111111111111111',
            },
          },
          entries: {},
        },
        migratedFromV1: false,
      });
      mockGithubService.resolveCommit.mockResolvedValue(
        '1111111111111111111111111111111111111111',
      );

      const logSpy = vi.spyOn(console, 'log');
      await syncService.resolvePins(config);

      expect(logSpy).not.toHaveBeenCalledWith(
        expect.stringContaining('moved:'),
      );
    });

    it('completeInstall records resolved commits in lock sources', async () => {
      const config = makeConfig({
        registry: 'https://github.com/owner/repo',
        workflows_ref: 'workflows-v1.0.0',
        skills: { common: { ref: 'common-v1.0.0' } },
      });
      mockGithubService.resolveCommit.mockResolvedValue(
        '3333333333333333333333333333333333333333',
      );
      const p = privatesOf(syncService);
      p.lockfileService.load.mockResolvedValue({
        lock: null,
        migratedFromV1: false,
      });

      await syncService.resolvePins(config);
      await syncService.beginInstall(config, {
        dryRun: false,
        force: [],
        projectRoot: process.cwd(),
      });
      await syncService.completeInstall(config, {
        skills: [],
        workflows: [],
        specialistsOk: true,
      });

      expect(p.lockfileService.write).toHaveBeenCalledWith(
        process.cwd(),
        expect.objectContaining({
          sources: expect.objectContaining({
            'skills/common': {
              ref: 'common-v1.0.0',
              commit: '3333333333333333333333333333333333333333',
            },
            workflows: {
              ref: 'workflows-v1.0.0',
              commit: '3333333333333333333333333333333333333333',
            },
          }),
        }),
      );
    });

    it('completeInstall awaits requested index refresh with local metadata before writing the lock', async () => {
      const config = makeConfig({ agents: [Agent.Cursor] });
      const localMetadata = {
        global: { author: 'test', repository: 'local' },
        categories: {},
      };
      const p = privatesOf(syncService);
      p.lockfileService.load.mockResolvedValue({
        lock: null,
        migratedFromV1: false,
      });
      let signalRefreshStarted!: () => void;
      const refreshStarted = new Promise<void>((resolve) => {
        signalRefreshStarted = resolve;
      });
      let finishRefresh!: () => void;
      const refreshFinished = new Promise<void>((resolve) => {
        finishRefresh = resolve;
      });
      const refreshIndices = vi
        .spyOn(syncService, 'applyIndices')
        .mockImplementation(async () => {
          signalRefreshStarted();
          await refreshFinished;
        });

      await syncService.beginInstall(config, {
        dryRun: false,
        force: [],
        projectRoot: process.cwd(),
      });
      const completion = syncService.completeInstall(config, {
        skills: [],
        workflows: [],
        specialistsOk: true,
        refreshIndices: true,
        localMetadata,
      });
      await refreshStarted;

      expect(p.lockfileService.write).not.toHaveBeenCalled();
      finishRefresh();
      await completion;

      expect(refreshIndices).toHaveBeenCalledWith(
        config,
        [Agent.Cursor],
        localMetadata,
      );
      expect(p.lockfileService.write).toHaveBeenCalled();
    });

    it('assembleWorkflows uses the resolved tag from resolvePins', async () => {
      const config = makeConfig({
        registry: 'https://github.com/owner/repo',
        workflows: true,
      });
      const meta = JSON.stringify({
        global: { author: 'test', repository: 'https://github.com/owner/repo' },
        categories: {},
        releases: {
          workflows: { version: '2.5.0', tag_prefix: 'workflows-v' },
        },
      });
      mockGithubService.getRawFile.mockResolvedValue(meta);
      mockGithubService.resolveCommit.mockResolvedValue(
        '1111111111111111111111111111111111111111',
      );

      await syncService.resolvePins(config);
      await syncService.assembleWorkflows(config);

      expect(mockWorkflowSyncService.assembleWorkflows).toHaveBeenCalledWith(
        config,
        'workflows-v2.5.0',
        expect.anything(),
        '1111111111111111111111111111111111111111',
      );
    });

    it('checkForUpdates offers workflows and specialists when pin differs from latest', async () => {
      const config = makeConfig({
        registry: 'https://github.com/owner/repo',
        workflows_ref: 'workflows-v1.0.0',
        specialists_ref: 'specialists-v1.0.0',
        skills: {},
      });
      const meta = JSON.stringify({
        global: { author: 'test', repository: 'https://github.com/owner/repo' },
        categories: {
          specialists: { version: '2.0.0', tag_prefix: 'specialists-v' },
        },
        releases: {
          workflows: { version: '2.0.0', tag_prefix: 'workflows-v' },
        },
      });
      mockGithubService.getRawFile.mockResolvedValue(meta);

      const updates = await syncService.checkForUpdates(config);

      expect(updates).toEqual({
        workflows: 'workflows-v2.0.0',
        specialists: 'specialists-v2.0.0',
      });
    });

    // Test intent: formats update refs without prefix when tag_prefix is omitted
    it('formats update refs without prefix when tag_prefix is omitted', async () => {
      const config = makeConfig({
        registry: 'https://github.com/owner/repo',
        workflows_ref: '1.0.0',
        specialists_ref: '1.0.0',
        skills: {},
      });
      const meta = JSON.stringify({
        global: { author: 'test', repository: 'https://github.com/owner/repo' },
        categories: {
          specialists: { version: '2.0.0' },
        },
        releases: {
          workflows: { version: '2.0.0' },
        },
      });
      mockGithubService.getRawFile.mockResolvedValue(meta);

      const updates = await syncService.checkForUpdates(config);

      expect(updates).toEqual({
        workflows: '2.0.0',
        specialists: '2.0.0',
      });
    });

    // Test intent: returns fallback unpinned refs when registry URL is not GitHub
    it('returns fallback unpinned refs when registry URL is not GitHub', async () => {
      const resolved = await syncService.resolvePins(
        makeConfig({ registry: 'https://gitlab.com/other/repo' }),
      );
      expect(resolved.workflows.pinned).toBe(false);
      expect(resolved.specialists.pinned).toBe(false);
      expect(resolved.skills).toEqual({});
    });
  });

  describe('source commits, attestations, and install lifecycle', () => {
    // Test intent: returns empty array when registry is not a valid GitHub URL
    it('checkSourceCommits returns empty array for non-GitHub registry', async () => {
      const res = await syncService.checkSourceCommits(
        makeConfig({ registry: 'https://gitlab.com/owner/repo' }),
      );
      expect(res).toEqual([]);
    });

    // Test intent: returns empty array when lockfile has no sources
    it('checkSourceCommits returns empty array when lockfile contains no sources', async () => {
      privatesOf(syncService).lockfileService.load.mockResolvedValue({
        lock: null,
        migratedFromV1: false,
      });
      const res = await syncService.checkSourceCommits(
        makeConfig({ registry: 'https://github.com/owner/repo' }),
      );
      expect(res).toEqual([]);
    });

    // Test intent: returns differences when remote commits differ from locked commits
    it('checkSourceCommits returns differences when remote commits differ from locked commits', async () => {
      privatesOf(syncService).lockfileService.load.mockResolvedValue({
        lock: {
          version: 2,
          sources: {
            'skills/common': { ref: 'v1.0.0', commit: 'old-commit' },
            workflows: { ref: 'v2.0.0', commit: 'same-commit' },
          },
        },
        migratedFromV1: false,
      });
      mockGithubService.resolveCommit.mockImplementation((_o, _r, ref) =>
        Promise.resolve(ref === 'v1.0.0' ? 'new-commit' : 'same-commit'),
      );

      const res = await syncService.checkSourceCommits(
        makeConfig({ registry: 'https://github.com/owner/repo' }),
      );
      expect(res).toEqual([
        {
          key: 'skills/common',
          ref: 'v1.0.0',
          locked: 'old-commit',
          current: 'new-commit',
        },
      ]);
    });

    // Test intent: returns empty array when registry is not a GitHub URL for attestations
    it('verifyAttestations returns empty array for non-GitHub registry', async () => {
      const res = await syncService.verifyAttestations(
        makeConfig({ registry: 'https://gitlab.com/owner/repo' }),
      );
      expect(res).toEqual([]);
    });

    // Test intent: returns empty array when lockfile contains no sources for attestations
    it('verifyAttestations returns empty array when lockfile has no sources', async () => {
      privatesOf(syncService).lockfileService.load.mockResolvedValue({
        lock: null,
        migratedFromV1: false,
      });
      const res = await syncService.verifyAttestations(
        makeConfig({ registry: 'https://github.com/owner/repo' }),
      );
      expect(res).toEqual([]);
    });

    // Test intent: skips unpinned refs (main, master, default-branch) and reports missing manifest
    it('verifyAttestations skips unpinned refs and flags missing manifest', async () => {
      privatesOf(syncService).lockfileService.load.mockResolvedValue({
        lock: {
          version: 2,
          sources: {
            'skills/unpinned': { ref: 'main', commit: '111' },
            'skills/pinned': { ref: 'v1.0.0', commit: '222' },
          },
        },
        migratedFromV1: false,
      });
      mockGithubService.getReleaseManifest.mockResolvedValue(null);

      const res = await syncService.verifyAttestations(
        makeConfig({ registry: 'https://github.com/owner/repo' }),
      );
      expect(res).toEqual([
        {
          key: 'skills/pinned',
          ref: 'v1.0.0',
          ok: false,
          detail: 'no MANIFEST.json for this release',
        },
      ]);
    });

    it('reports unavailable manifests and continues checking other pinned sources', async () => {
      privatesOf(syncService).lockfileService.load.mockResolvedValue({
        lock: {
          version: 2,
          sources: {
            'skills/first': { ref: 'first-v1', commit: '111' },
            'skills/second': { ref: 'second-v1', commit: '222' },
          },
        },
        migratedFromV1: false,
      });
      mockGithubService.getReleaseManifest
        .mockRejectedValueOnce(new Error('registry offline'))
        .mockRejectedValueOnce('request timed out');

      const results = await syncService.verifyAttestations(
        makeConfig({ registry: 'https://github.com/owner/repo' }),
      );

      expect(results).toEqual([
        {
          key: 'skills/first',
          ref: 'first-v1',
          ok: false,
          detail: 'MANIFEST unavailable: registry offline',
        },
        {
          key: 'skills/second',
          ref: 'second-v1',
          ok: false,
          detail: 'MANIFEST unavailable: request timed out',
        },
      ]);
    });

    // Test intent: verifies attestations with custom exec returning code 0
    it('verifyAttestations verifies attestations successfully when gh command succeeds', async () => {
      privatesOf(syncService).lockfileService.load.mockResolvedValue({
        lock: {
          version: 2,
          sources: {
            'skills/pinned': { ref: 'v1.0.0', commit: '222' },
          },
        },
        migratedFromV1: false,
      });
      mockGithubService.getReleaseManifest.mockResolvedValue({
        version: 1,
        schema: 'manifest',
      });
      const mockExec = vi.fn().mockResolvedValue({ code: 0, stderr: '' });

      const res = await syncService.verifyAttestations(
        makeConfig({ registry: 'https://github.com/owner/repo' }),
        mockExec,
      );
      expect(res).toEqual([
        {
          key: 'skills/pinned',
          ref: 'v1.0.0',
          ok: true,
          detail: 'attestation verified',
        },
      ]);
    });

    // Test intent: reports failure detail when gh command exits non-zero with stderr
    it('verifyAttestations reports failure when gh verification fails with stderr', async () => {
      privatesOf(syncService).lockfileService.load.mockResolvedValue({
        lock: {
          version: 2,
          sources: {
            'skills/pinned': { ref: 'v1.0.0', commit: '222' },
          },
        },
        migratedFromV1: false,
      });
      mockGithubService.getReleaseManifest.mockResolvedValue({
        version: 1,
        schema: 'manifest',
      });
      const mockExecFail = vi
        .fn()
        .mockResolvedValue({ code: 1, stderr: 'signature check failed' });

      const res = await syncService.verifyAttestations(
        makeConfig({ registry: 'https://github.com/owner/repo' }),
        mockExecFail,
      );
      expect(res).toEqual([
        {
          key: 'skills/pinned',
          ref: 'v1.0.0',
          ok: false,
          detail: 'signature check failed',
        },
      ]);
    });

    // Test intent: reports default failure message when gh verification fails without stderr
    it('verifyAttestations reports exit code when gh fails with empty stderr', async () => {
      privatesOf(syncService).lockfileService.load.mockResolvedValue({
        lock: {
          version: 2,
          sources: {
            'skills/pinned': { ref: 'v1.0.0', commit: '222' },
          },
        },
        migratedFromV1: false,
      });
      mockGithubService.getReleaseManifest.mockResolvedValue({
        version: 1,
        schema: 'manifest',
      });
      const mockExecEmptyStderr = vi
        .fn()
        .mockResolvedValue({ code: 3, stderr: '' });

      const res = await syncService.verifyAttestations(
        makeConfig({ registry: 'https://github.com/owner/repo' }),
        mockExecEmptyStderr,
      );
      expect(res).toEqual([
        {
          key: 'skills/pinned',
          ref: 'v1.0.0',
          ok: false,
          detail: 'verification failed with exit code 3',
        },
      ]);
    });

    // Test intent: throws informative error when gh CLI is missing (ENOENT)
    it('verifyAttestations throws when gh CLI executable is missing', async () => {
      privatesOf(syncService).lockfileService.load.mockResolvedValue({
        lock: {
          version: 2,
          sources: {
            'skills/pinned': { ref: 'v1.0.0', commit: '222' },
          },
        },
        migratedFromV1: false,
      });
      mockGithubService.getReleaseManifest.mockResolvedValue({
        version: 1,
        schema: 'manifest',
      });
      const mockExecEnoent = vi
        .fn()
        .mockRejectedValue({ code: 'ENOENT', message: 'spawn gh ENOENT' });

      await expect(
        syncService.verifyAttestations(
          makeConfig({ registry: 'https://github.com/owner/repo' }),
          mockExecEnoent,
        ),
      ).rejects.toThrow(
        'gh CLI not found; install GitHub CLI to verify attestations',
      );
    });

    // Test intent: records failure detail when execution throws generic error
    it('verifyAttestations records error message when exec throws generic error', async () => {
      privatesOf(syncService).lockfileService.load.mockResolvedValue({
        lock: {
          version: 2,
          sources: {
            'skills/pinned': { ref: 'v1.0.0', commit: '222' },
          },
        },
        migratedFromV1: false,
      });
      mockGithubService.getReleaseManifest.mockResolvedValue({
        version: 1,
        schema: 'manifest',
      });
      const mockExecGeneric = vi
        .fn()
        .mockRejectedValue(new Error('network connection lost'));

      const res = await syncService.verifyAttestations(
        makeConfig({ registry: 'https://github.com/owner/repo' }),
        mockExecGeneric,
      );
      expect(res).toEqual([
        {
          key: 'skills/pinned',
          ref: 'v1.0.0',
          ok: false,
          detail: 'network connection lost',
        },
      ]);
    });

    // Test intent: throws error when completeInstall is called before beginInstall
    it('completeInstall throws when called before beginInstall', async () => {
      await expect(
        syncService.completeInstall(makeConfig(), {
          skills: [],
          workflows: [],
          specialistsOk: true,
        }),
      ).rejects.toThrow('beginInstall() must run before completeInstall()');
    });

    // Test intent: handles specialist, bridge, and unknown agent pruning rules during finalize
    it('completeInstall evaluates specialist, bridge, and agent pruning rules during finalize', async () => {
      vi.mocked(sha256).mockImplementation((c) =>
        createHash('sha256').update(c).digest('hex'),
      );
      const specContent = 'spec content';
      const bridgeContent = 'bridge content';
      const orphanContent = 'orphan content';
      const unfetchedContent = 'unfetched content';

      const specSha = createHash('sha256').update(specContent).digest('hex');
      const bridgeSha = createHash('sha256')
        .update(bridgeContent)
        .digest('hex');
      const orphanSha = createHash('sha256')
        .update(orphanContent)
        .digest('hex');
      const unfetchedSha = createHash('sha256')
        .update(unfetchedContent)
        .digest('hex');

      const prevEntries = {
        'agent1/spec.md': {
          owner: 'specialist' as const,
          agent: 'cursor',
          source: 'specialist:s1',
          sha256: specSha,
        },
        'agent1/bridge.md': {
          owner: 'bridge' as const,
          agent: 'cursor',
          source: 'bridge:b1',
          sha256: bridgeSha,
        },
        'agent2/orphan.md': {
          owner: 'skill' as const,
          agent: 'other-agent',
          source: 'skill:common/s2',
          sha256: orphanSha,
        },
        'agent1/unfetched.md': {
          owner: 'skill' as const,
          agent: 'cursor',
          source: 'skill:common/s3',
          sha256: unfetchedSha,
        },
      };

      privatesOf(syncService).lockfileService.load.mockResolvedValue({
        lock: {
          version: 2,
          entries: prevEntries,
        },
        migratedFromV1: false,
      });

      vi.mocked(fs.pathExists).mockImplementation(async (p) =>
        p.toString().endsWith('.md'),
      );
      vi.mocked(
        fs.readdir as unknown as (path: string) => Promise<string[]>,
      ).mockResolvedValue(['sibling-file.md']);
      vi.mocked(fs.readFile).mockImplementation(async (p) => {
        const pStr = p.toString();
        if (pStr.includes('spec.md')) return specContent;
        if (pStr.includes('bridge.md')) return bridgeContent;
        if (pStr.includes('orphan.md')) return 'user-edited-orphan-content';
        if (pStr.includes('unfetched.md')) return unfetchedContent;
        return '';
      });

      const config = makeConfig({ prune: true, skills: { common: {} } });
      await syncService.beginInstall(config, {
        dryRun: false,
        force: [],
        projectRoot: process.cwd(),
      });
      const plan = await syncService.completeInstall(config, {
        skills: [],
        workflows: [],
        specialistsOk: true,
      });

      // Completed groups with unchanged files are pruned
      expect(plan.pruned).toEqual(['agent1/bridge.md', 'agent1/spec.md']);
      // Unconfigured agent whose file was edited by user is kept as orphan
      expect(plan.keptOrphans).toEqual(['agent2/orphan.md']);
      // Unfetched group/category files are retained in lockfile entries
      expect(
        privatesOf(syncService).lockfileService.write,
      ).toHaveBeenCalledWith(
        process.cwd(),
        expect.objectContaining({
          entries: {
            'agent1/unfetched.md': prevEntries['agent1/unfetched.md'],
          },
        }),
      );
    });

    // Test intent: preserves entries when pruning is disabled in configuration
    it('completeInstall retains entries when prune is explicitly disabled', async () => {
      const prevEntry = {
        owner: 'specialist' as const,
        agent: 'cursor',
        source: 'specialist:s1',
        sha256: 'abc',
      };
      privatesOf(syncService).lockfileService.load.mockResolvedValue({
        lock: {
          version: 2,
          entries: {
            'agent1/spec.md': prevEntry,
          },
        },
        migratedFromV1: false,
      });
      const config = makeConfig({ prune: false });
      await syncService.beginInstall(config, {
        dryRun: false,
        force: [],
        projectRoot: process.cwd(),
      });
      const plan = await syncService.completeInstall(config, {
        skills: [],
        workflows: [],
        specialistsOk: true,
      });
      expect(plan.pruned).toEqual([]);
      expect(plan.keptOrphans).toEqual([]);
      expect(
        privatesOf(syncService).lockfileService.write,
      ).toHaveBeenCalledWith(
        process.cwd(),
        expect.objectContaining({
          entries: {
            'agent1/spec.md': prevEntry,
          },
        }),
      );
    });

    // Test intent: does not write lockfile during dryRun completeInstall
    it('completeInstall does not write lockfile when dryRun is true', async () => {
      privatesOf(syncService).lockfileService.load.mockResolvedValue({
        lock: null,
        migratedFromV1: false,
      });
      const config = makeConfig();
      await syncService.beginInstall(config, { dryRun: true, force: [] });
      await syncService.completeInstall(config, {
        skills: [],
        workflows: [],
        specialistsOk: true,
      });
      expect(
        privatesOf(syncService).lockfileService.write,
      ).not.toHaveBeenCalled();
    });

    // Test intent: builds sources using default refs when resolvedRefs is not set
    it('completeInstall builds sources using default refs when resolvedRefs is absent', async () => {
      privatesOf(syncService).lockfileService.load.mockResolvedValue({
        lock: null,
        migratedFromV1: false,
      });
      const config = makeConfig({
        registry: 'https://github.com/owner/repo',
        skills: { custom: { ref: 'feature-branch' } },
      });
      await syncService.beginInstall(config, {
        dryRun: false,
        force: [],
        projectRoot: process.cwd(),
      });
      await syncService.completeInstall(config, {
        skills: [],
        workflows: [],
        specialistsOk: true,
      });
      expect(
        privatesOf(syncService).lockfileService.write,
      ).toHaveBeenCalledWith(
        process.cwd(),
        expect.objectContaining({
          sources: expect.objectContaining({
            'skills/custom': { ref: 'feature-branch', commit: null },
            workflows: { ref: 'default-branch', commit: null },
            specialists: { ref: 'default-branch', commit: null },
          }),
        }),
      );
    });

    // Test intent: reuses cached registry metadata across multiple calls
    it('caches registry metadata across multiple fetch calls', async () => {
      const config = makeConfig({ registry: 'https://github.com/owner/repo' });
      mockGithubService.getRawFile.mockResolvedValue(
        JSON.stringify({ global: {}, categories: {}, releases: {} }),
      );
      await syncService.resolvePins(config);
      await syncService.checkForUpdates(config);
      expect(mockGithubService.getRawFile).toHaveBeenCalledTimes(1);
    });

    // Test intent: logs dry-run message when applying indices in dry-run mode
    it('logs dry-run message when applyIndices runs in dryRun mode', async () => {
      privatesOf(syncService).lockfileService.load.mockResolvedValue({
        lock: null,
        migratedFromV1: false,
      });
      const consoleSpy = vi.spyOn(console, 'log');
      const config = makeConfig({ agents: [Agent.Cursor] });
      await syncService.beginInstall(config, { dryRun: true, force: [] });
      await syncService.applyIndices(config, [Agent.Cursor]);
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('(dry-run) would update AGENTS.md'),
      );
    });
  });
});

// ---------------------------------------------------------------------------
// Real-filesystem opt-in installation. This block deliberately runs after the
// mocked unit suites: it resets the module graph so the opt-in path exercises
// the real SyncService, SkillSyncService, lockfile, and index generator.
// ---------------------------------------------------------------------------

const REPOSITORY_ROOT = path.resolve(__dirname, '../../../..');

describe('C# category opt-in sync (real filesystem)', () => {
  let realFs: typeof FsExtraModule;
  let RealSyncService: typeof SyncService;

  beforeAll(async () => {
    vi.resetModules();
    for (const id of [
      'fs-extra',
      '../IndexGeneratorServiceImpl',
      '../DetectionService',
      '../AgentBridgeService',
      '../SkillSyncService',
      '../WorkflowSyncService',
      '../LockfileService',
      '../utils/MarkdownUtils',
      '../ConfigService',
    ]) {
      vi.doUnmock(id);
    }
    realFs = await vi.importActual<typeof FsExtraModule>('fs-extra');
    const module = await import('../SyncService');
    RealSyncService = module.SyncService;
  });

  const metadata = async (): Promise<RegistryMetadata> =>
    (await realFs.readJson(
      path.join(REPOSITORY_ROOT, 'skills', 'metadata.json'),
    )) as RegistryMetadata;

  const LOCAL_PIN = 'csharp-reviewed-pin';
  const LOCAL_COMMIT = '1'.repeat(40);
  const DEFAULT_BRANCH = 'main';
  const COMMON_SKILL_CONTENT = [
    '---',
    'name: common-minimal',
    'description: Minimal common control skill',
    'metadata:',
    '  triggers:',
    '    files: []',
    '    keywords: []',
    '---',
    '## **Priority: P1**',
    '',
  ].join('\n');

  interface LocalRegistry {
    github: GithubService;
    calls: { treeRefs: string[]; rawPaths: string[] };
  }

  const gitBlobSha = (bytes: Buffer): string =>
    createHash('sha1')
      .update(`blob ${bytes.length}\0`)
      .update(bytes)
      .digest('hex');

  async function listInstallableFiles(root: string): Promise<string[]> {
    const collected: string[] = [];
    const walk = async (dir: string): Promise<void> => {
      const entries = await realFs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(full);
          continue;
        }
        if (!entry.isFile()) continue;
        const rel = path.relative(root, full).replace(/\\/g, '/');
        const [skillDir, ...innerParts] = rel.split('/');
        const inner = innerParts.join('/');
        if (!skillDir || !inner || skillDir === '_INDEX.md') continue;
        if (
          inner === 'SKILL.md' ||
          /^(references|scripts|assets)\//.test(inner) ||
          /^(LICENSE|NOTICE)(?:\.(?:md|txt))?$/i.test(inner)
        ) {
          collected.push(rel);
        }
      }
    };
    await walk(root);
    return collected.sort();
  }

  async function makeLocalRegistry(
    routingMetadata: RegistryMetadata,
  ): Promise<LocalRegistry> {
    const files = new Map<string, Buffer>();
    const categoryRoot = path.join(REPOSITORY_ROOT, 'skills', 'csharp');
    const walk = async (dir: string): Promise<void> => {
      const entries = await realFs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(full);
          continue;
        }
        if (!entry.isFile()) continue;
        const rel = path.relative(REPOSITORY_ROOT, full).replace(/\\/g, '/');
        files.set(rel, await realFs.readFile(full));
      }
    };
    await walk(categoryRoot);
    files.set(
      'skills/common/common-minimal/SKILL.md',
      Buffer.from(COMMON_SKILL_CONTENT, 'utf8'),
    );

    const tree: GitHubTreeItem[] = [];
    const directories = new Set<string>();
    for (const filePath of files.keys()) {
      const segments = filePath.split('/');
      for (let index = 1; index < segments.length; index += 1) {
        directories.add(segments.slice(0, index).join('/'));
      }
    }
    for (const dir of [...directories].sort()) {
      tree.push({
        path: dir,
        type: 'tree',
        sha: createHash('sha1').update(`tree:${dir}`).digest('hex'),
        url: `local://${dir}`,
      });
    }
    for (const [filePath, bytes] of [...files.entries()].sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      tree.push({
        path: filePath,
        type: 'blob',
        sha: gitBlobSha(bytes),
        size: bytes.length,
        url: `local://${filePath}`,
      });
    }

    const calls: { treeRefs: string[]; rawPaths: string[] } = {
      treeRefs: [],
      rawPaths: [],
    };
    const github = {
      getRepoInfo: async () => ({ default_branch: DEFAULT_BRANCH }),
      getRepoTree: async (
        _owner: string,
        _repo: string,
        ref: string,
        options?: { commit?: string },
      ): Promise<GitHubTreeResponse> => {
        calls.treeRefs.push(options?.commit ?? ref);
        return {
          sha: createHash('sha1').update('root-tree').digest('hex'),
          url: 'https://local.example/tree',
          tree,
          truncated: false,
        };
      },
      getRawFile: async (
        _owner: string,
        _repo: string,
        ref: string,
        filePath: string,
      ): Promise<string | null> => {
        calls.rawPaths.push(`${ref}:${filePath}`);
        if (ref === DEFAULT_BRANCH && filePath === 'skills/metadata.json') {
          return JSON.stringify(routingMetadata);
        }
        return null;
      },
      getReleaseManifest: async () => null,
      downloadFilesConcurrentBytes: async (
        tasks: Array<{ path: string }>,
      ): Promise<{
        ok: Array<{ path: string; content: Buffer }>;
        failed: Array<{ path: string; reason: string }>;
      }> => {
        const ok: Array<{ path: string; content: Buffer }> = [];
        const failed: Array<{ path: string; reason: string }> = [];
        for (const task of tasks) {
          const content = files.get(task.path);
          if (content) ok.push({ path: task.path, content });
          else failed.push({ path: task.path, reason: 'missing' });
        }
        return { ok, failed };
      },
    } as unknown as GithubService;

    return { github, calls };
  }

  it('acquires a SHA-pinned C# category from a local registry and installs exact bodies, references, index, and router', async () => {
    const localMetadata = await metadata();
    const registry = await makeLocalRegistry(localMetadata);
    const tempDir = await realFs.mkdtemp(
      path.join(os.tmpdir(), 'ags-csharp-sync-'),
    );
    const originalCwd = process.cwd();
    process.chdir(tempDir);

    try {
      const config: SkillConfig = {
        registry: 'https://github.com/acme/local-registry',
        agents: [Agent.Codex],
        skills: { csharp: { ref: LOCAL_PIN } },
        workflows: [],
        custom_overrides: [],
      };
      const sync = new RealSyncService(registry.github);
      const selected = await sync.assembleSkills(
        ['csharp'],
        config,
        undefined,
        { csharp: { ref: LOCAL_PIN, commit: LOCAL_COMMIT } },
        true,
      );
      expect(selected.map((skill) => skill.skill).sort()).toEqual([
        'csharp-async',
        'csharp-language',
        'csharp-testing',
        'csharp-tooling',
      ]);

      await sync.beginInstall(config, {
        dryRun: false,
        force: [],
        scope: 'skills',
        projectRoot: tempDir,
      });
      await sync.writeSkills(selected, config);
      await sync.completeInstall(config, {
        skills: selected,
        workflows: [],
        specialistsOk: true,
        refreshIndices: true,
        completedSkillCategories: ['csharp'],
      });

      expect(registry.calls.treeRefs).toContain(LOCAL_COMMIT);
      expect(registry.calls.rawPaths).toContain(
        `${DEFAULT_BRANCH}:skills/metadata.json`,
      );

      const sourceRoot = path.join(REPOSITORY_ROOT, 'skills', 'csharp');
      const installedRoot = path.join(tempDir, '.codex', 'skills', 'csharp');
      const installable = await listInstallableFiles(sourceRoot);
      expect(installable.length).toBeGreaterThan(0);
      for (const rel of installable) {
        expect(
          await realFs.readFile(path.join(installedRoot, rel)),
          rel,
        ).toEqual(await realFs.readFile(path.join(sourceRoot, rel)));
      }

      const index = await realFs.readFile(
        path.join(installedRoot, '_INDEX.md'),
        'utf8',
      );
      for (const skill of [
        'csharp-language',
        'csharp-tooling',
        'csharp-testing',
        'csharp-async',
      ]) {
        expect(index, skill).toContain(skill);
      }

      const router = await realFs.readFile(
        path.join(tempDir, 'AGENTS.md'),
        'utf8',
      );
      expect(router).toMatch(
        /\| `\*\.cs`, `\*\.csproj` \| `<SKILLS>\/csharp\/_INDEX\.md` \|/,
      );
    } finally {
      process.chdir(originalCwd);
      await realFs.remove(tempDir);
    }
  });

  it('does not install or serve C# for an unselected consumer using the same local registry', async () => {
    const localMetadata = await metadata();
    const registry = await makeLocalRegistry(localMetadata);
    const tempDir = await realFs.mkdtemp(
      path.join(os.tmpdir(), 'ags-no-csharp-sync-'),
    );
    const originalCwd = process.cwd();
    process.chdir(tempDir);

    try {
      const config: SkillConfig = {
        registry: 'https://github.com/acme/local-registry',
        agents: [Agent.Codex],
        skills: { common: { ref: LOCAL_PIN } },
        workflows: [],
        custom_overrides: [],
      };
      const sync = new RealSyncService(registry.github);
      const control = await sync.assembleSkills(
        ['common'],
        config,
        undefined,
        { common: { ref: LOCAL_PIN, commit: LOCAL_COMMIT } },
        true,
      );

      await sync.beginInstall(config, {
        dryRun: false,
        force: [],
        scope: 'skills',
        projectRoot: tempDir,
      });
      await sync.writeSkills(control, config);
      await sync.completeInstall(config, {
        skills: control,
        workflows: [],
        specialistsOk: true,
        refreshIndices: true,
        completedSkillCategories: ['common'],
      });

      expect(
        await realFs.pathExists(
          path.join(tempDir, '.codex', 'skills', 'csharp'),
        ),
      ).toBe(false);
      const router = await realFs.readFile(
        path.join(tempDir, 'AGENTS.md'),
        'utf8',
      );
      expect(router).not.toContain('csharp/_INDEX.md');
      expect(router).not.toContain('*.csproj');
    } finally {
      process.chdir(originalCwd);
      await realFs.remove(tempDir);
    }
  });

  it('does not emit a C# router row when the default branch metadata lacks the routes', async () => {
    const localMetadata = await metadata();
    const stripped = structuredClone(localMetadata);
    delete stripped.file_routing.cs;
    delete stripped.file_routing.csproj;
    delete stripped.base_language_skills.csharp;
    const registry = await makeLocalRegistry(stripped);
    const tempDir = await realFs.mkdtemp(
      path.join(os.tmpdir(), 'ags-csharp-prereq-'),
    );
    const originalCwd = process.cwd();
    process.chdir(tempDir);

    try {
      const config: SkillConfig = {
        registry: 'https://github.com/acme/local-registry',
        agents: [Agent.Codex],
        skills: { csharp: { ref: LOCAL_PIN } },
        workflows: [],
        custom_overrides: [],
      };
      const sync = new RealSyncService(registry.github);
      const selected = await sync.assembleSkills(
        ['csharp'],
        config,
        undefined,
        { csharp: { ref: LOCAL_PIN, commit: LOCAL_COMMIT } },
        true,
      );
      await sync.beginInstall(config, {
        dryRun: false,
        force: [],
        scope: 'skills',
        projectRoot: tempDir,
      });
      await sync.writeSkills(selected, config);
      await sync.completeInstall(config, {
        skills: selected,
        workflows: [],
        specialistsOk: true,
        refreshIndices: true,
        completedSkillCategories: ['csharp'],
      });

      expect(
        await realFs.pathExists(
          path.join(
            tempDir,
            '.codex',
            'skills',
            'csharp',
            'csharp-language',
            'SKILL.md',
          ),
        ),
      ).toBe(true);
      const router = await realFs.readFile(
        path.join(tempDir, 'AGENTS.md'),
        'utf8',
      );
      expect(router).not.toContain('csharp/_INDEX.md');
      expect(router).not.toContain('*.csproj');
    } finally {
      process.chdir(originalCwd);
      await realFs.remove(tempDir);
    }
  });
});
