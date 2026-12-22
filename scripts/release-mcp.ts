import { execFileSync } from 'child_process';
import fs from 'fs-extra';
import inquirer from 'inquirer';
import path from 'path';
import pc from 'picocolors';
import {
  loadReleaseChangeNotes,
  writeReleaseChangeNotes,
} from './release/changes';
import { getGitLogs, getSmartChangelog } from './release-utils';

const ROOT_DIR = path.resolve(__dirname, '..');
const MCP_DIR = path.join(ROOT_DIR, 'mcp');
const PACKAGE_JSON_PATH = path.join(MCP_DIR, 'package.json');
const CLI_MCP_CONSTANTS_PATH = path.join(
  ROOT_DIR,
  'cli',
  'src',
  'constants',
  'mcp.ts',
);
const CHANGELOG_PATH = path.join(ROOT_DIR, 'CHANGELOG.md');

const isDryRun = process.argv.includes('--dry-run');
const noEdit = process.argv.includes('--no-edit');

/**
 * Keep the CLI's default MCP pin in lockstep with the shipped server version.
 * Rewrites that single const and nothing else in the constants module.
 */
async function syncCliCompatibleVersion(finalVersion: string): Promise<void> {
  const source = await fs.readFile(CLI_MCP_CONSTANTS_PATH, 'utf8');
  const pattern = /(export const MCP_COMPATIBLE_VERSION = )'[^']*'/;
  if (!pattern.test(source)) {
    throw new Error(
      `Could not find "export const MCP_COMPATIBLE_VERSION = '<version>'" in ${CLI_MCP_CONSTANTS_PATH}.`,
    );
  }
  await fs.writeFile(
    CLI_MCP_CONSTANTS_PATH,
    source.replace(pattern, `$1'${finalVersion}'`),
  );
}

async function main() {
  const changeNotes = await loadReleaseChangeNotes(ROOT_DIR, 'mcp');
  console.log(pc.bold(pc.blue('\n🚀 Agent Skills MCP - Release Manager\n')));

  if (isDryRun) {
    console.log(pc.magenta('🔍 DRY RUN MODE ENABLED'));
  }

  const pkg = await fs.readJson(PACKAGE_JSON_PATH);
  const currentVersion = pkg.version;
  const tagPrefix = 'mcp-v';

  console.log(pc.gray(`\nCurrent MCP version: ${currentVersion}`));

  const [major, minor, patch] = currentVersion.split('.').map(Number);

  const choices = [
    {
      name: `Patch (${major}.${minor}.${patch + 1})`,
      value: `${major}.${minor}.${patch + 1}`,
    },
    {
      name: `Minor (${major}.${minor + 1}.0)`,
      value: `${major}.${minor + 1}.0`,
    },
    { name: `Major (${major + 1}.0.0)`, value: `${major + 1}.0.0` },
    { name: 'Custom Input', value: 'custom' },
  ];

  const { nextVersion } = await inquirer.prompt([
    {
      type: 'rawlist',
      name: 'nextVersion',
      message: 'Select release type:',
      choices,
    },
  ]);

  let finalVersion = nextVersion;
  if (nextVersion === 'custom') {
    const { customVer } = await inquirer.prompt([
      {
        type: 'input',
        name: 'customVer',
        message: 'Enter version (X.Y.Z):',
        default: currentVersion,
        validate: (input) => {
          if (!/^\d+\.\d+\.\d+$/.test(input)) return 'Format must be X.Y.Z';
          return true;
        },
      },
    ]);
    finalVersion = customVer;
  }

  const tagName = `${tagPrefix}${finalVersion}`;

  // Changelog Update Logic
  let notes = '';
  if (fs.existsSync(CHANGELOG_PATH)) {
    const { shouldUpdateChangelog } = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'shouldUpdateChangelog',
        message: 'Update CHANGELOG.md?',
        default: true,
      },
    ]);

    if (shouldUpdateChangelog) {
      let defaultNotes = changeNotes.notes || '### Added\n- ';
      if (!changeNotes.notes) {
        try {
          const prevTag = `${tagPrefix}${currentVersion}`;
          const logs = getGitLogs(prevTag, 'mcp/');
          if (logs) {
            defaultNotes = getSmartChangelog(logs);
          } else {
            defaultNotes = '### Initial Release';
          }
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          console.error(pc.red(`❌ Failed to auto-generate logs: ${msg}`));
        }
      }

      notes = defaultNotes;

      if (!noEdit) {
        const response = await inquirer.prompt([
          {
            type: 'editor',
            name: 'notes',
            message:
              'Enter release notes (markdown supported, close editor to save):',
            default: defaultNotes,
          },
        ]);
        notes = response.notes;
      } else {
        console.log(
          pc.gray('   (Using auto-generated notes due to --no-edit)'),
        );
      }
    }
  }

  // DRY RUN / PLAN PREVIEW
  console.log(pc.bold(pc.yellow('\n👀 Dry Run / Release Plan:')));

  console.log(pc.bold('1. Update Versions:'));
  console.log(pc.dim(`   - mcp/package.json`));
  console.log(pc.dim(`   - cli/src/constants/mcp.ts (MCP_COMPATIBLE_VERSION)`));
  console.log(`   Version: ${currentVersion} -> ${pc.green(finalVersion)}`);

  console.log(pc.bold('\n2. Update Changelog:'));
  if (notes) {
    console.log(pc.dim(`   File: ${CHANGELOG_PATH}`));
    console.log(pc.dim('   --- Preview ---'));
    console.log(
      pc.cyan(`   ## [${tagName}] - ${new Date().toISOString().split('T')[0]}`),
    );
    console.log(pc.cyan(`   **Category**: MCP Server\n`));
    console.log(
      pc.cyan(
        notes
          .split('\n')
          .map((l) => '   ' + l)
          .join('\n'),
      ),
    );
  } else {
    console.log(pc.dim('   (Skipped)'));
  }

  console.log(pc.bold('\n3. Git Operations:'));
  const commands = [
    `git add .`,
    `git commit -m "chore(release): ${tagName}"`,
    `git tag ${tagName}`,
    `git push && git push origin ${tagName}`,
  ];

  commands.forEach((cmd) => console.log(pc.dim(`   $ ${cmd}`)));
  console.log('');

  if (isDryRun) {
    console.log(pc.magenta('\n✨ Dry run complete. No changes were made.'));
    return;
  }

  const { confirm } = await inquirer.prompt([
    {
      type: 'confirm',
      name: 'confirm',
      message: `Execute MCP release for ${pc.green(tagName)}?`,
      default: false,
    },
  ]);

  if (!confirm) {
    console.log(pc.yellow('Cancelled.'));
    return;
  }

  // Execute
  try {
    // 1. Update package.json
    pkg.version = finalVersion;
    await fs.writeJson(PACKAGE_JSON_PATH, pkg, { spaces: 2 });

    // 1b. Keep the CLI's default MCP pin in sync with the released server.
    await syncCliCompatibleVersion(finalVersion);
    console.log(
      pc.gray(
        `Synced MCP_COMPATIBLE_VERSION = '${finalVersion}' into cli/src/constants/mcp.ts`,
      ),
    );

    // 2. Update Changelog
    if (notes) {
      await writeReleaseChangeNotes(
        ROOT_DIR,
        CHANGELOG_PATH,
        tagName,
        'MCP Server',
        notes,
        changeNotes.files,
      );
    }

    console.log(pc.gray('Executing git operations...'));

    const gitRun = (args: string[]) =>
      execFileSync('git', args, { cwd: ROOT_DIR, stdio: 'inherit' });

    gitRun(['add', '.']);

    // Check if there's anything to commit
    const status = execFileSync('git', ['status', '--porcelain'], {
      cwd: ROOT_DIR,
      encoding: 'utf-8',
    });

    if (status.trim().length > 0) {
      gitRun(['commit', '-m', `chore(release): ${tagName}`]);
    } else {
      console.log(pc.yellow('  (No changes to commit)'));
    }

    // Check if tag exists
    try {
      execFileSync('git', ['rev-parse', tagName], {
        stdio: 'ignore',
        cwd: ROOT_DIR,
      });
      console.log(pc.yellow(`  (Tag ${tagName} already exists, skipping tag)`));
    } catch {
      gitRun(['tag', tagName]);
    }

    console.log(pc.cyan('\n⚠️  Pushing to remote...'));
    gitRun(['push']);
    gitRun(['push', 'origin', tagName]);

    console.log(pc.bold(pc.magenta(`\n🎉 MCP Release ${tagName} is live!`)));
  } catch (error) {
    console.error(pc.red(`\n❌ Release operation failed:`));
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
