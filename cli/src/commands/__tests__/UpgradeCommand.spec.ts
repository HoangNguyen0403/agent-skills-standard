import { execSync } from 'child_process';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('child_process', () => ({
  execSync: vi.fn(),
}));

const runMcp = vi.hoisted(() => vi.fn());
vi.mock('../mcp', () => ({
  McpCommand: class {
    run = runMcp;
  },
}));

// Mock package.json version
vi.mock('../../package.json', () => ({
  version: '1.0.0',
}));

describe('UpgradeCommand', () => {
  let UpgradeCommand: any;
  let upgradeCommand: any;
  let consoleLogMock: any;
  let savedExitCode: typeof process.exitCode;
  const output = (): string =>
    stripVTControlCharacters(consoleLogMock.mock.calls.flat().join('\n'));

  beforeEach(async () => {
    savedExitCode = process.exitCode;
    process.exitCode = undefined;
    vi.resetModules();
    // Dynamic: the module must be re-imported after resetModules() so the fs
    // and child_process mocks above apply; a static import would bind earlier.
    const mod = await import('../upgrade.js');
    UpgradeCommand = mod.UpgradeCommand;
    upgradeCommand = new UpgradeCommand();

    // Inject version for test to be absolutely sure
    upgradeCommand.currentVersion = '1.0.0';

    consoleLogMock = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.clearAllMocks();
    runMcp.mockReset();
  });

  afterEach(() => {
    process.exitCode = savedExitCode;
    consoleLogMock.mockRestore();
  });

  it('should handle already using the latest version', async () => {
    vi.mocked(execSync).mockReturnValue('1.0.0\n');

    await upgradeCommand.run({});

    expect(consoleLogMock).toHaveBeenCalledWith(
      expect.stringContaining('You are already using the latest version!'),
    );
    expect(runMcp).toHaveBeenCalledWith('upgrade', { compatible: 'true' });
    expect(execSync).toHaveBeenCalledTimes(1);
  });

  it('should notify when a new version is available in dry-run mode', async () => {
    vi.mocked(execSync).mockReturnValue('2.0.0\n');

    await upgradeCommand.run({ dryRun: true });

    expect(consoleLogMock).toHaveBeenCalledWith(
      expect.stringContaining('A new version (2.0.0) is available!'),
    );
    expect(execSync).toHaveBeenCalledTimes(1);
    expect(runMcp).not.toHaveBeenCalled();
  });

  it.each([{ dryRun: true }, { cliOnly: true }])(
    'leaves MCP untouched when the CLI is current and options are %j',
    async (options) => {
      vi.mocked(execSync).mockReturnValue('1.0.0\n');
      await upgradeCommand.run(options);
      expect(execSync).toHaveBeenCalledTimes(1);
      expect(runMcp).not.toHaveBeenCalled();
    },
  );

  it.each([
    { pm: 'npm', cliOnly: false, shellVersion: '2.0.0', mcpFails: false },
    { pm: 'pnpm', cliOnly: false, shellVersion: '2.0.0', mcpFails: false },
    { pm: 'npm', cliOnly: true, shellVersion: '2.0.0', mcpFails: false },
    { pm: 'npm', cliOnly: false, shellVersion: '12.0.0', mcpFails: false },
    { pm: 'npm', cliOnly: false, shellVersion: '2.0.0', mcpFails: true },
  ])(
    'isolates the upgraded CLI and MCP results (%j)',
    async ({ pm, cliOnly, shellVersion, mcpFails }) => {
      vi.spyOn(upgradeCommand, 'detectPackageManager').mockReturnValue(pm);
      const steps: string[] = [];
      vi.mocked(execSync).mockImplementation((input) => {
        steps.push(input);
        if (input === 'npm view agent-skills-standard version')
          return '2.0.0\n';
        if (input === 'ags -V') return `${shellVersion}\n`;
        if (input === 'ags mcp upgrade --compatible' && mcpFails)
          throw new Error('MCP child failed');
        return '';
      });

      await upgradeCommand.run({ cliOnly });

      const verified = shellVersion === '2.0.0';
      const mcpStep = 'ags mcp upgrade --compatible';
      if (verified && !cliOnly) {
        expect(output()).toContain('Successfully upgraded to v2.0.0!');
        expect(steps.slice(-3)).toEqual([
          upgradeCommand.getUpgradeCommand(pm, '2.0.0'),
          'ags -V',
          mcpStep,
        ]);
      } else {
        expect(steps).not.toContain(mcpStep);
      }
      expect(runMcp).not.toHaveBeenCalled();
      expect(process.exitCode).toBe(!verified || mcpFails ? 1 : undefined);
      if (mcpFails) {
        expect(consoleLogMock).toHaveBeenCalledWith(
          expect.stringContaining('MCP upgrade did not complete'),
        );
        expect(consoleLogMock).not.toHaveBeenCalledWith(
          expect.stringContaining('Automatic upgrade failed'),
        );
      }
    },
  );

  describe('when ags -V does not report the installed version', () => {
    /** Only the `ags` in `bin` is v2.0.0. */
    const upgrade = async (setup: {
      pm: string;
      asks: string;
      gets: string | null;
      bin: string;
      shellVersion: string | null;
    }): Promise<void> => {
      const { pm, asks, gets, bin, shellVersion } = setup;
      vi.spyOn(upgradeCommand, 'detectPackageManager').mockReturnValue(pm);
      vi.mocked(execSync).mockImplementation((input) => {
        if (input === 'npm view agent-skills-standard version')
          return '2.0.0\n';
        if (input === 'type -a ags') return 'ags is /old/ags\n';
        if (input === asks && gets) return `${gets}\n`;
        if (input === `"${path.join(bin, 'ags')}" -V`) return '2.0.0\n';
        if (input === 'ags -V' && shellVersion) return `${shellVersion}\n`;
        if (input === asks || input === 'ags -V') throw new Error('failed');
        return input.endsWith(' -V') ? '1.0.0\n' : '';
      });
      await upgradeCommand.run({});
      expect(execSync).not.toHaveBeenCalledWith(
        'ags mcp upgrade --compatible',
        expect.anything(),
      );
      expect(process.exitCode).toBe(1);
    };

    it.each([
      // pnpm 10 and 11 keep their commands in different folders.
      { pm: 'pnpm', asks: 'pnpm bin -g', gets: '/x/pnpm', bin: '/x/pnpm' },
      {
        pm: 'pnpm',
        asks: 'pnpm bin -g',
        gets: '/x/pnpm/bin',
        bin: '/x/pnpm/bin',
      },
      {
        pm: 'npm',
        asks: 'npm prefix -g',
        gets: '/x/npm',
        bin:
          process.platform === 'win32' ? '/x/npm' : path.join('/x/npm', 'bin'),
      },
      { pm: 'yarn', asks: 'yarn global bin', gets: '/x/yarn', bin: '/x/yarn' },
    ])('recommends $bin, where $pm put it', async (setup) => {
      await upgrade({ ...setup, shellVersion: '1.0.0' });

      expect(output()).toContain(
        "v2.0.0 is installed, but 'ags -V' still reports v1.0.0.",
      );
      expect(output()).toContain('Resolved binary:\nags is /old/ags');
      expect(output()).toContain(`Put ${setup.bin} first in PATH`);
    });

    it('recommends the folder if the shell finds no ags', async () => {
      await upgrade({
        pm: 'pnpm',
        asks: 'pnpm bin -g',
        gets: '/x/pnpm',
        bin: '/x/pnpm',
        shellVersion: null,
      });

      expect(output()).toContain("'ags -V' doesn't work in your shell.");
      expect(output()).toContain('Put /x/pnpm first in PATH');
    });

    it.each([
      {
        why: 'the folder is unknown',
        gets: null,
        says: "v2.0.0 can't be found",
      },
      {
        why: 'that folder has an old version too',
        gets: '/x/other',
        says: 'its `ags` is v1.0.0 instead of v2.0.0',
      },
    ])('gives no PATH advice if $why', async ({ gets, says }) => {
      await upgrade({
        pm: 'pnpm',
        asks: 'pnpm bin -g',
        gets,
        bin: '/x/pnpm',
        shellVersion: '1.0.0',
      });

      expect(output()).toContain(`❌ pnpm finished, but ${says}.`);
      expect(output()).not.toContain('first in PATH');
    });
  });

  it('should handle upgrade failure and print manual instructions', async () => {
    vi.mocked(execSync).mockReturnValueOnce('2.0.0\n'); // version check
    vi.mocked(execSync).mockImplementationOnce(() => {
      throw new Error('Upgrade failed');
    }); // versioned install fails
    vi.mocked(execSync).mockImplementationOnce(() => {
      throw new Error('Fallback failed');
    }); // fallback install fails

    vi.spyOn(upgradeCommand, 'detectPackageManager').mockReturnValue('npm');

    await upgradeCommand.run({});

    expect(consoleLogMock).toHaveBeenCalledWith(
      expect.stringContaining('Automatic upgrade failed.'),
    );
    expect(consoleLogMock).toHaveBeenCalledWith(
      expect.stringContaining('npm install -g agent-skills-standard@2.0.0'),
    );
  });

  it('should retry with @latest if versioned install fails', async () => {
    vi.mocked(execSync).mockReturnValueOnce('2.0.0\n'); // version check
    vi.mocked(execSync).mockImplementationOnce(() => {
      throw new Error('Version not found');
    }); // versioned install fails
    vi.mocked(execSync).mockReturnValueOnce('success\n'); // retry with @latest succeeds
    vi.mocked(execSync).mockReturnValueOnce('2.0.0\n'); // verification succeeds

    vi.spyOn(upgradeCommand, 'detectPackageManager').mockReturnValue('npm');

    await upgradeCommand.run({});

    expect(execSync).toHaveBeenCalledWith(
      expect.stringContaining('npm install -g agent-skills-standard@latest'),
      expect.anything(),
    );
    expect(consoleLogMock).toHaveBeenCalledWith(
      expect.stringContaining(
        'Failed to install v2.0.0. Retrying with @latest...',
      ),
    );
  });

  it('should handle npm check failure', async () => {
    vi.mocked(execSync).mockImplementationOnce(() => {
      throw new Error('Network error');
    });

    await upgradeCommand.run({});

    expect(consoleLogMock).toHaveBeenCalledWith(
      expect.stringContaining('Failed to check for updates via npm.'),
    );
  });

  it('should handle empty latest version', async () => {
    vi.mocked(execSync).mockReturnValueOnce(' \n');

    await upgradeCommand.run({});

    expect(consoleLogMock).toHaveBeenCalledWith(
      expect.stringContaining('Could not determine latest version.'),
    );
  });

  it('should handle invalid version format from npm', async () => {
    vi.mocked(execSync).mockReturnValueOnce('not-a-version\n');

    await upgradeCommand.run({});

    expect(consoleLogMock).toHaveBeenCalledWith(
      expect.stringContaining(
        'Invalid version received from npm: not-a-version',
      ),
    );
  });

  describe('detectPackageManager', () => {
    const originalArgv = process.argv;

    afterEach(() => {
      delete (process as any).argv;
      process.argv = originalArgv;
    });

    it('should detect pnpm from user agent', () => {
      process.env.npm_config_user_agent = 'pnpm/1.0.0';
      process.argv = ['node', 'ags'];
      expect(upgradeCommand.detectPackageManager()).toBe('pnpm');
    });

    it('should detect yarn from user agent', () => {
      process.env.npm_config_user_agent = 'yarn/1.0.0';
      process.argv = ['node', 'ags'];
      expect(upgradeCommand.detectPackageManager()).toBe('yarn');
    });

    it('should detect pnpm if execution path contains it', () => {
      delete process.env.npm_config_user_agent;
      process.argv = ['node', '/path/to/pnpm/bin/ags'];
      expect(upgradeCommand.detectPackageManager()).toBe('pnpm');
    });

    it('should fallback to npm if path is generic', () => {
      delete process.env.npm_config_user_agent;
      process.argv = ['node', '/usr/local/bin/ags'];
      vi.mocked(execSync).mockImplementation(() => {
        throw new Error('none');
      });
      expect(upgradeCommand.detectPackageManager()).toBe('npm');
    });

    it('should detect npm if path contains nvm', () => {
      delete process.env.npm_config_user_agent;
      process.argv = ['node', '/Users/test/.nvm/versions/node/v18.0.0/bin/ags'];
      expect(upgradeCommand.detectPackageManager()).toBe('npm');
    });

    it('should detect npm if path contains npm', () => {
      delete process.env.npm_config_user_agent;
      process.argv = ['node', '/usr/local/lib/node_modules/npm/bin/ags-cli'];
      expect(upgradeCommand.detectPackageManager()).toBe('npm');
    });

    it('should handle falsy process.argv[1] by defaulting to empty string and returning npm', () => {
      delete process.env.npm_config_user_agent;
      process.argv = ['node'];
      expect(upgradeCommand.detectPackageManager()).toBe('npm');
    });

    it('should fallback to npm even if pnpm version check succeeds but path is not pnpm', () => {
      delete process.env.npm_config_user_agent;
      process.argv = ['node', '/usr/local/bin/ags'];
      vi.mocked(execSync).mockImplementationOnce(() => '8.0.0\n' as any);
      expect(upgradeCommand.detectPackageManager()).toBe('npm');
    });

    it('should return pnpm in fallback if pnpm version check succeeds and path is pnpm', () => {
      delete process.env.npm_config_user_agent;
      const execPathMock = new String('/usr/local/bin/ags');
      let includesCallCount = 0;
      (
        execPathMock as unknown as {
          includes: (searchString: string) => boolean;
        }
      ).includes = function (searchString: string) {
        if (searchString === 'pnpm') {
          includesCallCount++;
          return includesCallCount > 1;
        }
        return '/usr/local/bin/ags'.includes(searchString);
      };
      process.argv = ['node', execPathMock as unknown as string];
      vi.mocked(execSync).mockImplementationOnce(() => '8.0.0\n' as any);
      expect(upgradeCommand.detectPackageManager()).toBe('pnpm');
    });
  });

  describe('getUpgradeCommand', () => {
    it('should return correct commands for different PMs', () => {
      expect(upgradeCommand.getUpgradeCommand('pnpm', '2.0.0')).toBe(
        'pnpm add -g agent-skills-standard@2.0.0',
      );
      expect(upgradeCommand.getUpgradeCommand('yarn', '2.0.0')).toBe(
        'yarn global add agent-skills-standard@2.0.0',
      );
      expect(upgradeCommand.getUpgradeCommand('npm', '2.0.0')).toBe(
        'npm install -g agent-skills-standard@2.0.0',
      );
    });
  });

  describe('printManualInstructions', () => {
    it('should show sudo prefix on non-windows, except for pnpm', () => {
      const originalPlatform = process.platform;
      Object.defineProperty(process, 'platform', { value: 'linux' });

      upgradeCommand.printManualInstructions('npm', '2.0.0');
      expect(consoleLogMock).toHaveBeenCalledWith(
        expect.stringContaining('sudo npm install -g'),
      );
      upgradeCommand.printManualInstructions('pnpm', '2.0.0');
      expect(output()).toContain('  pnpm add -g agent-skills-standard@2.0.0');
      expect(output()).not.toContain('sudo pnpm');

      Object.defineProperty(process, 'platform', { value: originalPlatform });
    });

    it('should NOT show sudo prefix on windows', () => {
      const originalPlatform = process.platform;
      Object.defineProperty(process, 'platform', { value: 'win32' });

      upgradeCommand.printManualInstructions('pnpm', '2.0.0');
      expect(consoleLogMock).toHaveBeenCalledWith(
        expect.stringContaining('  pnpm add -g'),
      );
      expect(consoleLogMock).not.toHaveBeenCalledWith(
        expect.stringContaining('sudo pnpm'),
      );

      // This also covers the Alternative (npm) branch if pm !== npm
      expect(consoleLogMock).toHaveBeenCalledWith(
        expect.stringContaining('Alternative (npm):'),
      );

      Object.defineProperty(process, 'platform', { value: originalPlatform });
    });
  });

  describe('Additional upgrade command verification and check updates error cases', () => {
    it('should print error and return if npm view throws an exception', async () => {
      vi.mocked(execSync).mockImplementation((cmd: unknown) => {
        if (String(cmd).includes('npm view')) {
          throw new Error('npm offline');
        }
        return '' as any;
      });

      await upgradeCommand.run({});

      expect(consoleLogMock).toHaveBeenCalledWith(
        expect.stringContaining('Failed to check for updates via npm.'),
      );
    });
  });
});
