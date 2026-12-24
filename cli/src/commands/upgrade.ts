import { execSync } from 'child_process';
import path from 'path';
import pc from 'picocolors';
import pkg from '../../package.json';
import { McpCommand } from './mcp';

/**
 * Command for upgrading the `agent-skills-standard` CLI to the latest version.
 * It checks the latest version on npm and performs the upgrade using the detected package manager.
 */
export class UpgradeCommand {
  private currentVersion = pkg.version;

  /**
   * Executes the upgrade flow.
   * `dryRun` checks the CLI version only; `cliOnly` skips the MCP refresh.
   */
  async run(options: { dryRun?: boolean; cliOnly?: boolean }): Promise<void> {
    console.log(pc.cyan('🔍 Checking for updates...'));

    const currentVersion = this.currentVersion;
    let latestVersion: string;

    try {
      latestVersion = execSync('npm view agent-skills-standard version', {
        encoding: 'utf8',
      }).trim();
    } catch {
      console.log(pc.red('❌ Failed to check for updates via npm.'));
      return;
    }

    if (!latestVersion) {
      console.log(pc.red('❌ Could not determine latest version.'));
      return;
    }

    // Validate semver to prevent command injection or unexpected behavior
    const semverRegex = /^\d+\.\d+\.\d+(-[a-zA-Z0-9.]+)?(\+[a-zA-Z0-9.]+)?$/;
    if (!semverRegex.test(latestVersion)) {
      console.log(
        pc.red(`❌ Invalid version received from npm: ${latestVersion}`),
      );
      return;
    }

    console.log(pc.gray(`  Current version: ${currentVersion}`));
    console.log(pc.gray(`  Latest version:  ${latestVersion}`));

    if (currentVersion === latestVersion) {
      console.log(pc.green('✨ You are already using the latest version!'));
      if (!options.cliOnly && !options.dryRun) await this.upgradeMcp(false);
      return;
    }

    if (options.dryRun) {
      console.log(
        pc.yellow(
          `🚀 A new version (${latestVersion}) is available! Run without --dry-run to upgrade.`,
        ),
      );
      return;
    }

    const pm = this.detectPackageManager();
    const upgradeCmd = this.getUpgradeCommand(pm, latestVersion);
    let cliVerified: boolean;

    console.log(pc.yellow(`📦 Upgrading to v${latestVersion} using ${pm}...`));

    try {
      console.log(pc.gray(`  Running: ${upgradeCmd}`));

      try {
        execSync(upgradeCmd, { stdio: 'inherit' });
      } catch {
        console.log(
          pc.yellow(
            `⚠️  Failed to install v${latestVersion}. Retrying with @latest...`,
          ),
        );
        const fallbackCmd = this.getUpgradeCommand(pm, 'latest');
        execSync(fallbackCmd, { stdio: 'inherit' });
      }

      const shellVersion = this.getShellVersion();
      cliVerified = shellVersion === latestVersion;

      if (cliVerified) {
        console.log(pc.green(`✅ Successfully upgraded to v${latestVersion}!`));
        console.log(
          pc.cyan(
            '\nNote: You may need to restart your terminal session for changes to take effect.',
          ),
        );
      } else {
        this.explainShellVersion(pm, shellVersion, latestVersion);
      }
    } catch {
      console.log('\n' + pc.red('❌ Automatic upgrade failed.'));
      this.printManualInstructions(pm, latestVersion);
      process.exitCode = 1;
      return;
    }

    if (!options.cliOnly) {
      if (cliVerified) await this.upgradeMcp(true);
      else this.reportMcpSkipped();
    }
  }

  /**
   * The version that `ags` reports in the shell, or would report if `binDir`
   * came first in PATH. Null if it doesn't start.
   */
  private getShellVersion(binDir?: string): string | null {
    const env = binDir
      ? {
          ...process.env,
          PATH: `${binDir}${path.delimiter}${process.env.PATH ?? ''}`,
        }
      : process.env;
    return this.lastLineOf('ags -V', env);
  }

  private lastLineOf(command: string, env = process.env): string | null {
    try {
      const output = execSync(command, {
        encoding: 'utf8',
        stdio: 'pipe',
        env,
      });
      return output.trim().split('\n').at(-1)?.trim() || null;
    } catch {
      return null;
    }
  }

  private reportMcpSkipped(): void {
    process.exitCode = 1;
    console.log(
      pc.yellow(
        '⚠️ MCP upgrade skipped: could not verify that `ags` runs the new CLI.',
      ),
    );
    this.printMcpRetry();
  }

  private async upgradeMcp(useNewCli: boolean): Promise<void> {
    try {
      if (useNewCli) {
        // The running process still has the old compiled MCP pin.
        execSync('ags mcp upgrade --compatible', { stdio: 'inherit' });
      } else {
        await new McpCommand().run('upgrade', { compatible: 'true' });
      }
      if (process.exitCode !== 1) return;
    } catch (error) {
      process.exitCode = 1;
      if (!useNewCli && error instanceof Error)
        console.log(pc.red(error.message));
    }
    console.log(
      pc.red('❌ MCP upgrade did not complete. The CLI was not rolled back.'),
    );
    this.printMcpRetry();
  }

  private printMcpRetry(): void {
    console.log(
      pc.gray(
        '   Retry with `ags mcp upgrade --compatible` once `ags -V` shows the expected CLI version.',
      ),
    );
  }

  private detectPackageManager(): 'npm' | 'pnpm' | 'yarn' {
    const execPath = process.argv[1] || '';

    // 1. Check if we are running from a pnpm global bin
    if (
      execPath.includes('pnpm') ||
      (process.env.npm_config_user_agent || '').includes('pnpm')
    ) {
      return 'pnpm';
    }

    // 2. Check if we are running from a yarn global bin
    if (
      execPath.includes('yarn') ||
      (process.env.npm_config_user_agent || '').includes('yarn')
    ) {
      return 'yarn';
    }

    // 3. Check for nvm or npm paths
    if (execPath.includes('nvm') || execPath.includes('npm')) {
      return 'npm';
    }

    // Fallback: Check for existing binaries, but default to npm for maximum safety
    try {
      execSync('pnpm --version', { stdio: 'ignore' });
      // Only return pnpm if we're reasonably sure it's configured (avoiding PATH issues)
      if (execPath.includes('pnpm')) return 'pnpm';
    } catch {
      // pnpm not available or not configured for this path
    }

    return 'npm';
  }

  private getUpgradeCommand(
    pm: 'npm' | 'pnpm' | 'yarn',
    version: string,
  ): string {
    switch (pm) {
      case 'pnpm':
        return `pnpm add -g agent-skills-standard@${version}`;
      case 'yarn':
        return `yarn global add agent-skills-standard@${version}`;
      default:
        // Default to npm install -g
        return `npm install -g agent-skills-standard@${version}`;
    }
  }

  /** The folder where the package manager puts global commands. */
  private getGlobalBinDir(pm: 'npm' | 'pnpm' | 'yarn'): string | null {
    if (pm === 'pnpm') return this.lastLineOf('pnpm bin -g');
    if (pm === 'yarn') return this.lastLineOf('yarn global bin');
    const prefix = this.lastLineOf('npm prefix -g');
    return prefix && process.platform !== 'win32'
      ? path.join(prefix, 'bin')
      : prefix;
  }

  /**
   * Called when `ags` in the shell isn't the version that was just installed,
   * usually because another installation comes first in PATH. The advice is
   * tried out before it is given, so it holds for every package manager.
   */
  private explainShellVersion(
    pm: 'npm' | 'pnpm' | 'yarn',
    shellVersion: string | null,
    latestVersion: string,
  ): void {
    const binDir = this.getGlobalBinDir(pm);
    if (!binDir || this.getShellVersion(binDir) !== latestVersion) {
      console.log(
        '\n' +
          pc.red(`❌ ${pm} finished, but v${latestVersion} can't be found.`),
      );
      this.printManualInstructions(pm, latestVersion);
      return;
    }

    const problem = shellVersion
      ? `still reports v${shellVersion}`
      : "doesn't work in your shell";
    console.log(
      '\n' +
        pc.yellow(
          `⚠️  v${latestVersion} is installed, but 'ags -V' ${problem}.`,
        ),
    );
    try {
      const resolvedBinary = execSync('type -a ags', {
        encoding: 'utf8',
        stdio: 'pipe',
      }).trim();
      console.log(pc.gray(`   Resolved binary:\n${resolvedBinary}`));
    } catch {
      /* non-fatal */
    }
    console.log(
      pc.cyan(
        `👉 Put ${pc.bold(binDir)} first in PATH, then open a new terminal and recheck with ${pc.bold('ags -V')}.`,
      ),
    );
  }

  private printManualInstructions(
    pm: 'npm' | 'pnpm' | 'yarn',
    version: string,
  ) {
    const isWindows = process.platform === 'win32';
    const sudoPrefix = isWindows ? '' : 'sudo ';

    console.log(pc.yellow('Possible reasons:'));
    console.log(pc.gray(' - Permission denied (requires sudo/administrator)'));
    console.log(pc.gray(' - Network connectivity issues'));
    console.log(pc.gray(` - ${pm} is not configured for global installs`));

    console.log(
      '\n' + pc.cyan('👉 Please run the following command manually:'),
    );
    console.log(
      pc.white(
        pc.bold(`  ${sudoPrefix}${this.getUpgradeCommand(pm, version)}`),
      ),
    );

    if (pm !== 'npm') {
      console.log(pc.gray('\nAlternative (npm):'));
      console.log(
        pc.gray(
          `  ${sudoPrefix}npm install -g agent-skills-standard@${version}`,
        ),
      );
    }

    console.log(pc.gray('\nOr run via npx (no install required):'));
    console.log(pc.gray(`  npx agent-skills-standard@${version} sync`));
  }
}
