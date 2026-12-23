import fs from 'fs-extra';
import inquirer from 'inquirer';
import os from 'node:os';
import path from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  Mocked,
  type Mock,
  vi,
} from 'vitest';
import { ConfigService } from '../../services/ConfigService';
import type { ConfigSnapshot } from '../../services/ConfigService';
import { DetectionService } from '../../services/DetectionService';
import type { SkillConfig } from '../../models/config';
import { SyncService } from '../../services/SyncService';
import { HookService } from '../../services/HookService';
import { SyncCommand } from '../sync';
import { Agent } from '../../constants';

vi.mock('inquirer', () => ({
  default: {
    prompt: vi.fn(),
  },
}));

vi.mock('picocolors', () => ({
  default: {
    green: vi.fn((t) => t),
    cyan: vi.fn((t) => t),
    gray: vi.fn((t) => t),
    bold: vi.fn((t) => t),
    yellow: vi.fn((t) => t),
    blue: vi.fn((t) => t),
    red: vi.fn((t) => t),
  },
}));

describe('SyncCommand', () => {
  let command: SyncCommand;
  let mockSyncService: Mocked<SyncService>;
  let acquireWorkflowsMock: Mock;
  let mockConfigService: Mocked<ConfigService>;
  let mockDetectionService: Mocked<DetectionService>;
  let mockHookService: Mocked<HookService>;

  beforeEach(() => {
    vi.clearAllMocks();
    acquireWorkflowsMock = vi.fn().mockResolvedValue({
      status: 'complete',
      workflows: [],
      failures: [],
    });
    mockSyncService = {
      reconcileConfig: vi.fn().mockResolvedValue(false),
      assembleSkills: vi.fn().mockResolvedValue([]),
      writeSkills: vi.fn(),
      applyIndices: vi.fn(),
      checkForUpdates: vi.fn().mockResolvedValue(null),
      acquireWorkflows: acquireWorkflowsMock,
      writeWorkflows: vi.fn(),
      reconcileWorkflows: vi.fn().mockResolvedValue(false),
      resolvePins: vi.fn().mockResolvedValue({
        workflows: { ref: 'main', commit: null, pinned: false },
        specialists: { ref: 'main', commit: null, pinned: false },
        skills: {},
        newPins: {},
        warnings: [],
      }),
      acquireSpecialists: vi.fn().mockResolvedValue({
        status: 'complete',
        specialists: [],
        failures: [],
      }),
      writeSpecialists: vi.fn().mockResolvedValue(true),
      rateLimitFailure: null,
      planAttribution: vi.fn().mockResolvedValue({
        planned: {},
        installed: {},
        installedOnly: [],
        comparison: {
          firstInstall: true,
          requiresConsent: false,
          packages: [],
          legacyUnqualified: [],
          disclosures: [],
        },
      }),
      discloseCapabilities: vi.fn().mockResolvedValue(undefined),
      beginInstall: vi.fn().mockResolvedValue(undefined),
      abortInstall: vi.fn().mockResolvedValue(undefined),
      completeInstall: vi.fn().mockResolvedValue({
        added: [],
        updated: [],
        unchanged: [],
        kept: [],
        unknown: [],
        pruned: [],
        keptOrphans: [],
        backupId: null,
      }),
    } as unknown as Mocked<SyncService>;
    // The command reads a write-free snapshot. Tests seed the config through
    // this mock; readSnapshot derives the snapshot shape so each test only
    // declares the configuration it cares about.
    const loadConfig = vi.fn().mockResolvedValue({
      registry: 'url',
      skills: {
        common: { ref: 'v1.0.0' },
      },
      agents: [Agent.Antigravity],
      // Mark MCP as already-prompted-and-disabled so Phase 7 fast-returns.
      // Tests that exercise the MCP path should override this.
      mcp: { enabled: false, scope: 'disabled', prompted: true },
    });
    mockConfigService = {
      loadConfig,
      readSnapshot: vi.fn(async () => {
        const config = await loadConfig();
        if (!config) return null;
        return {
          config,
          raw: {},
          sourcePath: '.skillsrc',
          fingerprint: 'f'.repeat(64),
        };
      }),
      saveConfig: vi.fn(),
      saveReviewedConfig: vi.fn(
        async (snapshot: ConfigSnapshot, next: SkillConfig) => ({
          ...snapshot,
          config: next,
          fingerprint: 'e'.repeat(64),
        }),
      ),
    } as unknown as Mocked<ConfigService>;
    mockDetectionService = {
      getProjectDeps: vi.fn().mockResolvedValue(new Set()),
    } as unknown as Mocked<DetectionService>;
    mockHookService = {
      install: vi.fn().mockResolvedValue({ writes: [], unsupported: [] }),
      uninstall: vi.fn().mockResolvedValue({ removed: [], kept: [] }),
      status: vi.fn().mockResolvedValue([]),
    } as unknown as Mocked<HookService>;

    // Explicitly pass undefined to cover constructor branches 16-18
    command = new SyncCommand(undefined, undefined, undefined);

    // Patch the instances after constructor runs to use our mocks
    // @ts-expect-error - testing private instance patching
    command.configService = mockConfigService;
    // @ts-expect-error - testing private instance patching
    command.detectionService = mockDetectionService;
    // @ts-expect-error - testing private instance patching
    command.syncService = mockSyncService;
    // @ts-expect-error - testing private instance patching
    command.hookService = mockHookService;

    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  it('keeps an unmarked OMP hook when MCP integration is disabled', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ags-sync-hook-'));
    const hookPath = path.join(root, '.omp/hooks/pre/ags.js');
    const userBytes = '// user-owned hook\nmodule.exports = {}\n';
    await fs.outputFile(hookPath, userBytes);
    const hookService = new HookService();
    const realCommand = new SyncCommand(
      undefined,
      undefined,
      undefined,
      undefined,
      hookService,
    );
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root);
    try {
      await (
        realCommand as unknown as {
          runHookPhase(config: SkillConfig): Promise<void>;
        }
      ).runHookPhase({
        agents: [Agent.Omp],
        mcp: { enabled: false, scope: 'disabled' },
      } as SkillConfig);
      expect(await fs.readFile(hookPath, 'utf8')).toBe(userBytes);
    } finally {
      cwd.mockRestore();
      await fs.remove(root);
    }
  });

  it('should finalize sync with a post-prune index refresh', async () => {
    await command.run();
    expect(mockConfigService.readSnapshot).toHaveBeenCalled();
    expect(console.log).toHaveBeenCalledWith(
      expect.stringContaining('Syncing skills'),
    );
    expect(console.log).toHaveBeenCalledWith(
      expect.stringContaining('All skills synced successfully'),
    );
    expect(mockSyncService.applyIndices).not.toHaveBeenCalled();
    expect(mockSyncService.completeInstall).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        skills: [],
        workflows: [],
        specialistsOk: true,
        refreshIndices: true,
      }),
    );
  });
  describe('--dry-run and --force options', () => {
    it('dry-run never calls saveConfig, runMcpPhase, HookService.install, or discloseCapabilities', async () => {
      mockSyncService.reconcileConfig.mockResolvedValue(true);
      await command.run({ dryRun: true });

      expect(mockConfigService.saveReviewedConfig).not.toHaveBeenCalled();
      expect(mockHookService.install).not.toHaveBeenCalled();
      expect(mockSyncService.discloseCapabilities).not.toHaveBeenCalled();
    });

    it('--json prints parseable sync.plan and no extra output', async () => {
      const plan = {
        added: ['a.md'],
        updated: [],
        unchanged: [],
        kept: [],
        unknown: [],
        pruned: [],
        keptOrphans: [],
        backupId: null,
      };
      mockSyncService.completeInstall.mockResolvedValue(plan);
      const stdout: string[] = [];
      const writeSpy = vi
        .spyOn(process.stdout, 'write')
        .mockImplementation((chunk: string | Uint8Array) => {
          stdout.push(String(chunk));
          return true;
        });

      await command.run({ dryRun: true, json: true });

      writeSpy.mockRestore();
      expect(stdout).toEqual([
        `${JSON.stringify({
          schema_version: 1,
          kind: 'sync.plan',
          data: plan,
        })}\n`,
      ]);
    });

    it('force paths are passed to beginInstall', async () => {
      await command.run({ force: ['a/b.md', './c/d.md'] });

      const snapshot = await mockConfigService.readSnapshot();
      if (!snapshot) throw new Error('snapshot missing');
      expect(mockSyncService.beginInstall).toHaveBeenCalledWith(
        expect.anything(),
        {
          dryRun: false,
          force: ['a/b.md', './c/d.md'],
          projectRoot: path.dirname(snapshot.sourcePath),
        },
      );
    });

    it('summary line shows counts from a stubbed plan', async () => {
      const plan = {
        added: ['a.md'],
        updated: ['b.md'],
        unchanged: ['c.md'],
        kept: [],
        unknown: ['u.md'],
        pruned: ['p.md'],
        keptOrphans: [],
        backupId: '20260927-120000',
      };
      mockSyncService.completeInstall.mockResolvedValue(plan);

      await command.run();

      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining(
          '📦 Install: 1 added, 1 updated, 1 unchanged, 0 kept (your edits), 1 pruned',
        ),
      );
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining(
          'Left 1 existing file(s) ags does not own: u.md',
        ),
      );
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('Backup: .ags/backups/20260927-120000'),
      );
    });

    it('kept-edits line appears only when kept is non-empty', async () => {
      // 1. empty kept
      mockSyncService.completeInstall.mockResolvedValue({
        added: [],
        updated: [],
        unchanged: [],
        kept: [],
        unknown: [],
        pruned: [],
        keptOrphans: [],
        backupId: null,
      });
      await command.run();
      expect(console.log).not.toHaveBeenCalledWith(
        expect.stringContaining('Kept your edits:'),
      );

      // 2. non-empty kept
      vi.clearAllMocks();
      mockSyncService.completeInstall.mockResolvedValue({
        added: [],
        updated: [],
        unchanged: [],
        kept: ['k1.md', 'k2.md'],
        unknown: [],
        pruned: [],
        keptOrphans: [],
        backupId: null,
      });
      await command.run();
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining(
          'Kept your edits: k1.md, k2.md — overwrite with ags sync --force <path>',
        ),
      );
    });
  });

  // Test intent: a retained package fetch failure is non-success and must stop
  // before writeSkills can replace the lockfile with an incomplete selection.
  it('reports assembly failure without writing skills or claiming success', async () => {
    mockSyncService.assembleSkills.mockRejectedValue(
      new Error('Failed to assemble cybersecurity/cyber-evidence'),
    );

    await command.run();

    expect(mockSyncService.writeSkills).not.toHaveBeenCalled();
    expect(console.log).not.toHaveBeenCalledWith(
      expect.stringContaining('All skills synced successfully'),
    );
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('Sync failed'),
      'Failed to assemble cybersecurity/cyber-evidence',
    );
  });

  it('should save config when new workflows are discovered during reconciliation', async () => {
    mockSyncService.reconcileWorkflows.mockResolvedValue(true);
    await command.run();
    expect(mockSyncService.reconcileWorkflows).toHaveBeenCalled();
    expect(mockConfigService.saveReviewedConfig).toHaveBeenCalled();
  });

  it('should write newPins to config and saveConfig when not dry-run', async () => {
    mockSyncService.resolvePins.mockResolvedValue({
      workflows: { ref: 'workflows-v1.0.0', commit: 'abc', pinned: true },
      specialists: { ref: 'specialists-v2.0.0', commit: 'def', pinned: true },
      skills: {},
      newPins: {
        workflows_ref: 'workflows-v1.0.0',
        specialists_ref: 'specialists-v2.0.0',
      },
      warnings: [],
    });

    await command.run();

    expect(mockConfigService.saveReviewedConfig).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        workflows_ref: 'workflows-v1.0.0',
        specialists_ref: 'specialists-v2.0.0',
      }),
    );
    expect(console.log).toHaveBeenCalledWith(
      expect.stringContaining(
        '📌 Pinned workflows-v1.0.0, specialists-v2.0.0 in .skillsrc',
      ),
    );
  });

  it('should not saveConfig or write newPins in dry-run mode', async () => {
    mockSyncService.resolvePins.mockResolvedValue({
      workflows: { ref: 'workflows-v1.0.0', commit: 'abc', pinned: true },
      specialists: { ref: 'specialists-v2.0.0', commit: 'def', pinned: true },
      skills: {},
      newPins: {
        workflows_ref: 'workflows-v1.0.0',
        specialists_ref: 'specialists-v2.0.0',
      },
      warnings: [],
    });

    await command.run({ dryRun: true });

    expect(mockConfigService.saveReviewedConfig).not.toHaveBeenCalled();
    expect(console.log).toHaveBeenCalledWith(
      expect.stringContaining(
        '(dry-run) would pin workflows-v1.0.0, specialists-v2.0.0 in .skillsrc',
      ),
    );
  });

  it('should not rewrite pins or print pin message when newPins is empty', async () => {
    mockSyncService.resolvePins.mockResolvedValue({
      workflows: { ref: 'workflows-v1.0.0', commit: 'abc', pinned: true },
      specialists: { ref: 'specialists-v2.0.0', commit: 'def', pinned: true },
      skills: {},
      newPins: {},
      warnings: [],
    });

    await command.run();

    expect(console.log).not.toHaveBeenCalledWith(
      expect.stringContaining('📌 Pinned'),
    );
  });

  it('should handle Error instances in catch block', async () => {
    mockConfigService.loadConfig.mockRejectedValue(new Error('Load error'));
    await command.run();
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('Sync failed'),
      'Load error',
    );
  });

  it('should handle non-Error throws in catch block', async () => {
    mockConfigService.loadConfig.mockRejectedValue('String error');
    await command.run();
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('Sync failed'),
      'String error',
    );
  });

  it('should report a missing config as a failure', async () => {
    mockConfigService.loadConfig.mockResolvedValue(null);
    const outcome = await command.run();
    expect(outcome.status).toBe('failure');
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('Sync failed'),
      expect.stringContaining('not found'),
    );
  });

  describe('Update Flows', () => {
    let originalIsTTY: boolean | undefined;

    beforeEach(() => {
      mockSyncService.checkForUpdates.mockReset();
      originalIsTTY = process.stdin.isTTY;
      process.stdin.isTTY = true;
    });

    afterEach(() => {
      if (originalIsTTY !== undefined) {
        process.stdin.isTTY = originalIsTTY;
      }
    });

    it('should prompt user and update config when updates are found', async () => {
      mockSyncService.checkForUpdates.mockResolvedValue({
        common: 'v1.1.0',
      });
      vi.mocked(inquirer.prompt).mockResolvedValue({ update: true });

      await command.run();

      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('New skill versions detected'),
      );
      expect(inquirer.prompt).toHaveBeenCalled();
      expect(mockConfigService.saveReviewedConfig).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          skills: {
            common: { ref: 'v1.1.0' },
          },
        }),
      );
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('.skillsrc updated'),
      );
    });

    it('should not update config if user rejects updates', async () => {
      mockSyncService.checkForUpdates.mockResolvedValue({
        common: 'v1.1.0',
      });
      // Mocking false for update, and false for the MCP re-prompt if it happens
      vi.mocked(inquirer.prompt).mockResolvedValue({
        update: false,
        enabled: false,
      });

      await command.run();

      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('New skill versions detected'),
      );
      expect(inquirer.prompt).toHaveBeenCalled();
      // It might be called for MCP now, so we can't just check not.toHaveBeenCalled
      // Instead we check it was NOT called for versions
      const saveCalls = vi.mocked(mockConfigService.saveReviewedConfig).mock
        .calls;
      const versionUpdateCall = saveCalls.find(
        (call) => call[1].skills?.common?.ref === 'v1.1.0',
      );
      expect(versionUpdateCall).toBeUndefined();

      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('Skipping version updates'),
      );
    });

    it('should auto-update config when --yes flag is provided', async () => {
      mockSyncService.checkForUpdates.mockResolvedValue({
        common: 'v1.1.0',
      });

      await command.run({ yes: true });

      expect(inquirer.prompt).not.toHaveBeenCalled();
      expect(mockConfigService.saveReviewedConfig).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          skills: {
            common: { ref: 'v1.1.0' },
          },
        }),
      );
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('.skillsrc updated'),
      );
    });

    it('should skip updates in non-interactive environment', async () => {
      process.stdin.isTTY = false;
      mockSyncService.checkForUpdates.mockResolvedValue({
        common: 'v1.1.0',
      });

      await command.run();

      expect(inquirer.prompt).not.toHaveBeenCalled();
      expect(mockConfigService.saveReviewedConfig).not.toHaveBeenCalled();
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('Non-interactive environment detected'),
      );
    });

    it('skips the version prompt in --json mode even on a TTY', async () => {
      process.stdin.isTTY = true;
      mockSyncService.checkForUpdates.mockResolvedValue({
        common: 'v1.1.0',
      });

      await command.run({ json: true });

      expect(inquirer.prompt).not.toHaveBeenCalled();
      expect(mockConfigService.saveReviewedConfig).not.toHaveBeenCalled();
      expect(console.error).toHaveBeenCalledWith(
        expect.stringContaining('Non-interactive environment detected'),
      );
    });
  });

  describe('Phase 7 — MCP Integration', () => {
    let mockMcpService: any;
    let originalIsTTY: boolean | undefined;

    beforeEach(() => {
      mockMcpService = {
        install: vi.fn().mockResolvedValue({
          projectWrites: [],
          userWrites: [],
          declined: [],
          snippets: [],
          unsupported: [],
        }),
      };
      // @ts-expect-error - testing private instance patching
      command.mcpService = mockMcpService;
      originalIsTTY = process.stdin.isTTY;
      process.stdin.isTTY = true;
    });

    afterEach(() => {
      if (originalIsTTY !== undefined) {
        process.stdin.isTTY = originalIsTTY;
      }
    });

    it('should prompt for consent if not yet prompted (TTY)', async () => {
      mockConfigService.loadConfig.mockResolvedValue({
        registry: 'url',
        skills: {},
        mcp: { enabled: false, scope: 'disabled', prompted: false },
      } as any);

      vi.mocked(inquirer.prompt).mockResolvedValue({
        enabled: true,
        scope: 'project',
      });

      await command.run();

      expect(inquirer.prompt).toHaveBeenCalled();
      expect(mockConfigService.saveReviewedConfig).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          mcp: expect.objectContaining({ enabled: true, prompted: true }),
        }),
      );
    });

    it('should skip consent prompt if not yet prompted (non-TTY)', async () => {
      process.stdin.isTTY = false;
      mockConfigService.loadConfig.mockResolvedValue({
        registry: 'url',
        skills: {},
        mcp: { enabled: false, scope: 'disabled', prompted: false },
      } as any);

      await command.run();

      expect(inquirer.prompt).not.toHaveBeenCalled();
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('MCP integration not yet configured'),
      );
    });

    it('should execute install if MCP is enabled', async () => {
      mockConfigService.loadConfig.mockResolvedValue({
        registry: 'url',
        skills: {},
        mcp: { enabled: true, scope: 'project', prompted: true },
      } as any);

      await command.run();

      expect(mockMcpService.install).toHaveBeenCalled();
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('Wiring MCP server'),
      );
    });

    it('should use conservative default for --yes during consent', async () => {
      mockConfigService.loadConfig.mockResolvedValue({
        registry: 'url',
        skills: {},
        mcp: { enabled: false, scope: 'disabled', prompted: false },
      } as any);

      await command.run({ yes: true });

      expect(inquirer.prompt).not.toHaveBeenCalled();
      expect(mockConfigService.saveReviewedConfig).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          mcp: expect.objectContaining({
            enabled: true,
            scope: 'project',
            prompted: true,
          }),
        }),
      );
    });

    it('should handle different MCP install report outcomes', async () => {
      mockConfigService.loadConfig.mockResolvedValue({
        registry: 'url',
        skills: {},
        mcp: { enabled: true, scope: 'project', prompted: true },
      } as any);

      mockMcpService.install.mockResolvedValue({
        projectWrites: [
          { agent: 'claude', file: 'f1', action: 'added' },
          { agent: 'cursor', file: 'f2', action: 'updated' },
          { agent: 'trae', file: 'f3', action: 'up-to-date' },
        ],
        userWrites: [{ agent: 'claude', file: 'u1', action: 'added' }],
        declined: [{ agent: 'cursor', file: 'u2' }],
        snippets: [{ agent: 'claude', file: 's1' }],
        unsupported: ['copilot'],
      });

      await command.run();

      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('+ added'),
      );
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('~ updated'),
      );
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('= up-to-date'),
      );
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('+ wrote'),
      );
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('(declined)'),
      );
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('snippet(s) written'),
      );
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('no MCP support yet'),
      );
    });

    it('should handle user declining MCP consent', async () => {
      mockConfigService.loadConfig.mockResolvedValue({
        registry: 'url',
        skills: {},
        mcp: { enabled: false, scope: 'disabled', prompted: false },
      } as any);

      vi.mocked(inquirer.prompt).mockResolvedValue({ enabled: false });

      await command.run();

      expect(mockConfigService.saveReviewedConfig).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          mcp: expect.objectContaining({
            enabled: false,
            scope: 'disabled',
            prompted: true,
          }),
        }),
      );
      expect(mockMcpService.install).not.toHaveBeenCalled();
    });

    it('publishes MCP consent on top of the snapshot returned by the initial publication', async () => {
      mockSyncService.reconcileWorkflows.mockResolvedValue(true);
      mockConfigService.loadConfig.mockResolvedValue({
        registry: 'url',
        skills: {},
        mcp: { enabled: false, scope: 'disabled', prompted: false },
      } as any);

      await command.run({ yes: true });

      const calls = vi.mocked(mockConfigService.saveReviewedConfig).mock.calls;
      expect(calls).toHaveLength(2);
      const firstPersisted = await vi.mocked(
        mockConfigService.saveReviewedConfig,
      ).mock.results[0]?.value;
      expect(calls[1]?.[0]).toBe(firstPersisted);
      expect(calls[1]?.[1]?.mcp).toEqual(
        expect.objectContaining({ enabled: true, prompted: true }),
      );
    });

    it('should fast-return if MCP is disabled after prompting', async () => {
      mockConfigService.loadConfig.mockResolvedValue({
        registry: 'url',
        skills: {},
        mcp: { enabled: false, scope: 'disabled', prompted: true },
      } as any);

      await command.run();
      expect(mockMcpService.install).not.toHaveBeenCalled();
    });

    it('should generate snippets even when MCP is disabled if --snippets is set', async () => {
      mockConfigService.loadConfig.mockResolvedValue({
        registry: 'url',
        skills: {},
        mcp: { enabled: false, scope: 'disabled', prompted: false },
      } as any);

      await command.run({ snippets: true });

      expect(inquirer.prompt).not.toHaveBeenCalled();
      expect(mockMcpService.install).toHaveBeenCalled();
      expect(mockConfigService.saveReviewedConfig).not.toHaveBeenCalled();
    });

    it('should cover options.snippets branch when mcp is enabled', async () => {
      mockConfigService.loadConfig.mockResolvedValue({
        registry: 'url',
        skills: {},
        mcp: { enabled: true, scope: 'project', prompted: true },
      } as any);

      await command.run({ snippets: true });

      expect(mockMcpService.install).toHaveBeenCalledWith(
        expect.objectContaining({
          mcp: expect.objectContaining({ snippets: true }),
        }),
      );
    });

    it('should cover userScopePrompt yes/no branches', async () => {
      mockConfigService.loadConfig.mockResolvedValue({
        registry: 'url',
        skills: {},
        mcp: { enabled: true, scope: 'project', prompted: true },
      } as any);

      // 1. Check options.yes = true branch
      await command.run({ yes: true });
      const installCallYes = mockMcpService.install.mock.calls[0][0];
      const resultYes = await installCallYes.userScopePrompt(
        'claude',
        'some/file',
      );
      expect(resultYes).toBe(true);

      // 2. Check options.yes = false branch
      vi.mocked(inquirer.prompt).mockResolvedValueOnce({ ok: true });
      await command.run({ yes: false });
      // The second run is the second call to install
      const installCallNo = mockMcpService.install.mock.calls[1][0];
      const resultNo = await installCallNo.userScopePrompt(
        'claude',
        'some/file',
      );
      expect(resultNo).toBe(true);
    });

    it('declines user-scope MCP writes without prompting in --json mode', async () => {
      mockConfigService.loadConfig.mockResolvedValue({
        registry: 'url',
        skills: {},
        mcp: { enabled: true, scope: 'project', prompted: true },
      } as any);

      await command.run({ json: true });

      expect(inquirer.prompt).not.toHaveBeenCalled();
      const installArgs = mockMcpService.install.mock.calls[0][0];
      await expect(
        installArgs.userScopePrompt('claude', 'some/file'),
      ).resolves.toBe(false);
    });
  });

  describe('Phase 8 — Hook Integration', () => {
    it('should report hook updates during sync when MCP is enabled', async () => {
      mockConfigService.loadConfig.mockResolvedValue({
        registry: 'url',
        skills: { common: { ref: 'v1.0.0' } },
        agents: ['claude' as any],
        mcp: { enabled: true, scope: 'project', prompted: true },
      } as any);

      mockHookService.install.mockResolvedValue({
        writes: [
          { agent: 'claude' as any, file: 'f1', action: 'added' },
          { agent: 'kiro' as any, file: 'f2', action: 'updated' },
          { agent: 'claude' as any, file: 'f3', action: 'skipped-existing' },
        ],
        unsupported: [],
      });

      await command.run();

      expect(mockHookService.install).toHaveBeenCalled();
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('Updating skill-loader hooks'),
      );
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('+ added'),
      );
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('~ updated'),
      );
      // skipped-existing should NOT be printed
      expect(console.log).not.toHaveBeenCalledWith(
        expect.stringContaining('skipped-existing'),
      );
    });

    it('should uninstall hooks and skip install when MCP is disabled', async () => {
      mockConfigService.loadConfig.mockResolvedValue({
        registry: 'url',
        skills: { common: { ref: 'v1.0.0' } },
        agents: ['claude' as any],
        mcp: { enabled: false, scope: 'disabled', prompted: true },
      } as any);

      await command.run();

      expect(mockHookService.uninstall).toHaveBeenCalledWith(
        expect.objectContaining({ agents: ['claude'] }),
      );
      expect(mockHookService.install).not.toHaveBeenCalled();
    });

    it('should skip hook reporting if no writes occurred', async () => {
      mockConfigService.loadConfig.mockResolvedValue({
        registry: 'url',
        skills: { common: { ref: 'v1.0.0' } },
        agents: ['claude' as any],
        mcp: { enabled: true, scope: 'project', prompted: true },
      } as any);

      mockHookService.install.mockResolvedValue({
        writes: [
          { agent: 'claude' as any, file: 'f1', action: 'skipped-existing' },
        ],
        unsupported: [],
      });

      await command.run();

      expect(console.log).not.toHaveBeenCalledWith(
        expect.stringContaining('Updating skill-loader hooks'),
      );
    });

    it('should skip hook integration if no agents configured', async () => {
      mockConfigService.loadConfig.mockResolvedValue({
        registry: 'url',
        skills: {},
        agents: [],
      } as any);

      await command.run();

      expect(mockHookService.install).not.toHaveBeenCalled();
    });

    it('should pass a promptPermission callback that auto-approves under --yes', async () => {
      mockConfigService.loadConfig.mockResolvedValue({
        registry: 'url',
        skills: { common: { ref: 'v1.0.0' } },
        agents: ['claude' as any],
        mcp: { enabled: true, scope: 'project', prompted: true },
      } as any);

      await command.run({ yes: true });

      const installArgs = mockHookService.install.mock.calls[0][0];
      expect(installArgs.promptPermission).toBeInstanceOf(Function);
      await expect(
        installArgs.promptPermission!('claude' as any),
      ).resolves.toBe(true);
      expect(inquirer.prompt).not.toHaveBeenCalled();
    });

    it('should pass a promptPermission callback that declines without prompting in a non-TTY, non --yes run', async () => {
      mockConfigService.loadConfig.mockResolvedValue({
        registry: 'url',
        skills: { common: { ref: 'v1.0.0' } },
        agents: ['claude' as any],
        mcp: { enabled: true, scope: 'project', prompted: true },
      } as any);
      const originalIsTTY = process.stdin.isTTY;
      process.stdin.isTTY = false;

      await command.run();

      const installArgs = mockHookService.install.mock.calls[0][0];
      await expect(
        installArgs.promptPermission!('claude' as any),
      ).resolves.toBe(false);
      expect(inquirer.prompt).not.toHaveBeenCalled();

      process.stdin.isTTY = originalIsTTY;
    });

    it('should ask via inquirer when interactive and not --yes', async () => {
      mockConfigService.loadConfig.mockResolvedValue({
        registry: 'url',
        skills: { common: { ref: 'v1.0.0' } },
        agents: ['claude' as any],
        mcp: { enabled: true, scope: 'project', prompted: true },
      } as any);
      const originalIsTTY = process.stdin.isTTY;
      process.stdin.isTTY = true;
      vi.mocked(inquirer.prompt).mockResolvedValueOnce({ ok: true });

      await command.run();

      const installArgs = mockHookService.install.mock.calls[0][0];
      await expect(
        installArgs.promptPermission!('claude' as any),
      ).resolves.toBe(true);
      expect(inquirer.prompt).toHaveBeenCalled();

      process.stdin.isTTY = originalIsTTY;
    });
  });

  describe('promptMcpConsent Logic', () => {
    it('should cover the when callback in promptMcpConsent', async () => {
      mockConfigService.loadConfig.mockResolvedValue({
        registry: 'url',
        skills: {},
        mcp: { enabled: false, scope: 'disabled', prompted: false },
      } as any);

      await command.run();

      const promptCall = vi
        .mocked(inquirer.prompt)
        .mock.calls.find((call: any) => call[0][0].name === 'enabled');
      expect(promptCall).toBeDefined();
      const questions = promptCall![0] as any[];
      const scopeQuestion = questions.find((q: any) => q.name === 'scope');
      expect(scopeQuestion).toBeDefined();

      // Manually trigger the 'when' callback to cover the arrow function
      expect(scopeQuestion.when({ enabled: true })).toBe(true);
      expect(scopeQuestion.when({ enabled: false })).toBe(false);
    });
  });

  describe('workflow acquisition results', () => {
    function output(): string {
      return [
        ...vi.mocked(console.log).mock.calls,
        ...vi.mocked(console.error).mock.calls,
      ]
        .flat()
        .join('\n');
    }

    it('aborts publication when workflow acquisition is incomplete', async () => {
      acquireWorkflowsMock.mockResolvedValue({
        status: 'incomplete',
        workflows: [],
        failures: [
          {
            path: '.agents/workflows/plan-feature.md',
            reason: 'download failed',
          },
        ],
      });

      const outcome = await command.run();

      expect(outcome.status).toBe('failure');
      if (outcome.status === 'failure') {
        expect(outcome.failure.details?.workflowFailures).toEqual([
          {
            path: '.agents/workflows/plan-feature.md',
            reason: 'download failed',
          },
        ]);
      }
      expect(output()).toContain('.agents/workflows/plan-feature.md');
      expect(output()).toContain('download failed');
      expect(output()).not.toContain('All skills synced successfully');
      // Nothing may be published or finalized from an incomplete selection.
      expect(mockSyncService.writeSkills).not.toHaveBeenCalled();
      expect(mockSyncService.completeInstall).not.toHaveBeenCalled();
    });

    it('aborts publication when specialist acquisition is incomplete', async () => {
      mockSyncService.acquireSpecialists.mockResolvedValue({
        status: 'incomplete',
        specialists: [],
        failures: [
          {
            path: 'skills/specialists/reviewer/SKILL.md',
            reason: 'download failed',
          },
        ],
      });

      const outcome = await command.run();

      expect(outcome.status).toBe('failure');
      expect(mockSyncService.writeSkills).not.toHaveBeenCalled();
      expect(mockSyncService.completeInstall).not.toHaveBeenCalled();
    });
  });
});
