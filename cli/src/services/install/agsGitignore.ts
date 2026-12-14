import fs from 'fs-extra';
import path from 'path';
import { assertNoSymlinksUnderRoot } from './safePath';

/** Routing and backup artifacts under `.ags/` that must never be committed. */
export const AGS_GITIGNORE_LINES = [
  'backups/',
  'policy-candidates.json',
  'routing-manifest.json',
  'routing-epoch',
  'routing-sync.lock',
  'routing-epoch.*.tmp',
  '.routing-manifest-*.tmp',
] as const;

const DEFAULT_CONTENT = `${AGS_GITIGNORE_LINES.join('\n')}\n`;

/**
 * Creates or extends `.ags/.gitignore` without dropping user lines. A bare
 * `*` marker is replaced with the managed defaults, matching the historic
 * BackupService behaviour.
 */
export async function ensureAgsGitignore(rootDir: string): Promise<void> {
  const agsDir = path.join(rootDir, '.ags');
  await assertNoSymlinksUnderRoot(rootDir, agsDir);
  await fs.ensureDir(agsDir);
  const gitignorePath = path.join(agsDir, '.gitignore');
  await assertNoSymlinksUnderRoot(rootDir, gitignorePath);

  let existing = '';
  try {
    existing = await fs.readFile(gitignorePath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }

  if (!existing || existing.trim() === '*') {
    await fs.writeFile(gitignorePath, DEFAULT_CONTENT, 'utf8');
    return;
  }

  const present = new Set(
    existing
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
  );
  const missing = AGS_GITIGNORE_LINES.filter((line) => !present.has(line));
  if (missing.length === 0) return;
  const prefix = existing.endsWith('\n') ? '' : '\n';
  await fs.writeFile(
    gitignorePath,
    `${existing}${prefix}${missing.join('\n')}\n`,
    'utf8',
  );
}
