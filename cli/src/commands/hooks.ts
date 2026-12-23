import pc from 'picocolors';
import { Agent } from '../constants';
import { ConfigService } from '../services/ConfigService';
import { HookService, HookWriteReport } from '../services/HookService';

/**
 * `ags hooks <action>` — manage the PreToolUse skill-loader hook for
 * Claude Code (and Kiro advisory hook) without editing files by hand.
 *
 * Sub-actions:
 *   status     Show which hook files are installed for each agent
 *   install    Write hook script + register in .claude/settings.json
 *   uninstall  Deregister from .claude/settings.json (preserves hook script)
 */
export class HooksCommand {
  private configService: ConfigService;
  private hookService: HookService;

  constructor(configService?: ConfigService, hookService?: HookService) {
    this.configService = configService ?? new ConfigService();
    this.hookService = hookService ?? new HookService();
  }

  async run(
    action: string,
    options: { enforce?: boolean } = {},
  ): Promise<void> {
    const config = await this.configService.loadConfig();
    if (!config) {
      console.log(
        pc.red(
          '❌ .skillsrc not found. Run `agent-skills-standard init` first.',
        ),
      );
      return;
    }

    const cwd = process.cwd();
    const agents = config.agents ?? [];

    switch (action) {
      case 'status':
        return this.actionStatus(cwd, agents);
      case 'install':
        return this.actionInstall(cwd, agents, options.enforce ?? false);
      case 'uninstall':
        return this.actionUninstall(cwd, agents);
      default:
        console.log(
          pc.red(`Unknown action: ${action}`),
          '\nValid actions: status, install, uninstall',
        );
    }
  }

  // ---- actions ----

  private async actionStatus(cwd: string, agents: Agent[]): Promise<void> {
    const rows = await this.hookService.status({ rootDir: cwd, agents });

    console.log(pc.bold('\n🪝 Hook installation status\n'));

    if (rows.length === 0) {
      console.log(pc.gray('  (no agents configured)'));
      return;
    }

    for (const row of rows) {
      const badge = row.installed
        ? pc.green('✓ installed')
        : pc.gray('✗ not installed');
      console.log(`  ${row.agent.padEnd(12)} ${badge}`);
      for (const f of row.files) {
        console.log(`               ${pc.gray(f)}`);
      }
      if (row.note) console.log(`               ${pc.yellow(row.note)}`);
      if (row.policy) {
        const value =
          row.policy === 'missing'
            ? pc.gray('no .ags/policy.json, so no finish check')
            : row.policy === 'invalid'
              ? pc.red('invalid .ags/policy.json, run: ags policy validate')
              : pc.gray(
                  `${row.policy.slice('required:'.length)} required checks in .ags/policy.json`,
                );
        console.log(`               ${value}`);
      }
    }
  }

  private async actionInstall(
    cwd: string,
    agents: Agent[],
    enforce: boolean,
  ): Promise<void> {
    console.log(pc.cyan('\n🪝 Installing lifecycle hooks...'));
    if (enforce) {
      console.log(
        pc.yellow(
          '   --enforce: Claude will BLOCK edits to SOUL.md, MEMORY.md, .env*, .ssh/, and credentials*.json|yaml.',
        ),
      );
    }
    const report = await this.hookService.install({
      rootDir: cwd,
      agents,
      enforce,
    });
    this.printReport(report);
  }

  private async actionUninstall(cwd: string, agents: Agent[]): Promise<void> {
    const { removed, kept } = await this.hookService.uninstall({
      rootDir: cwd,
      agents,
    });
    if (removed.length === 0 && kept.length === 0) {
      console.log(pc.gray('Nothing to remove.'));
      return;
    }
    if (removed.length > 0) {
      console.log(pc.green('✅ Removed hook files:'));
      for (const r of removed) {
        console.log(`   - ${pc.cyan(r.agent)} → ${pc.gray(r.file)}`);
      }
    }
    if (kept.length > 0) {
      console.log(
        pc.yellow(
          'Kept files without an ags version marker; ags leaves them alone:',
        ),
      );
      for (const r of kept)
        console.log(`   - ${pc.cyan(r.agent)} → ${pc.gray(r.file)}`);
    }
  }

  // ---- output ----

  private printReport(report: HookWriteReport): void {
    for (const w of report.writes) {
      const tag =
        w.action === 'added'
          ? pc.green('+ added   ')
          : w.action === 'updated'
            ? pc.cyan('~ updated ')
            : w.action === 'skipped-unrecognized'
              ? pc.yellow('! kept    ')
              : pc.gray('= up-to-date');
      const note =
        w.action === 'skipped-unrecognized'
          ? ' — another file is there; ags leaves it alone'
          : '';
      console.log(`  ${tag} ${w.agent.padEnd(12)} ${pc.gray(w.file)}${note}`);
    }
    if (report.unsupported.length > 0) {
      console.log(
        pc.gray(
          `\n(skipped — no hook support: ${report.unsupported.join(', ')})`,
        ),
      );
    }
    const added = report.writes.filter(
      (w) => w.action === 'added' || w.action === 'updated',
    );
    if (added.length > 0) {
      console.log(pc.green('\n✅ Hooks installed.'));
      console.log(
        pc.gray("   Agents are now reminded to load your project's skills."),
      );
      if (report.writes.some((write) => write.agent === Agent.Omp)) {
        console.log(
          pc.gray(
            '   In OMP, the checks in .ags/policy.json must also pass before an agent finishes.',
          ),
        );
      }
    }
  }
}
