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
  '.gitignore.managed',
] as const;

const DEFAULT_CONTENT = `${AGS_GITIGNORE_LINES.join('\n')}\n`;

interface ManagedLedger {
  lines: string[];
}

function splitLines(content: string): string[] {
  return content
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * Creates or extends `.ags/.gitignore` without dropping user lines.
 *
 * Rule: the full managed set is written only when the file is created (or is
 * still the historic `*` placeholder). Otherwise only managed lines that never
 * existed in this file are added, using `.ags/.gitignore.managed` as the
 * history of lines this tool has written. A line the user deleted on purpose
 * stays deleted; a newly shipped managed line is added once because it was
 * never recorded.
 */
export async function ensureAgsGitignore(rootDir: string): Promise<void> {
  const agsDir = path.join(rootDir, '.ags');
  await assertNoSymlinksUnderRoot(rootDir, agsDir);
  await fs.ensureDir(agsDir);
  const gitignorePath = path.join(agsDir, '.gitignore');
  const ledgerPath = path.join(agsDir, '.gitignore.managed');
  await assertNoSymlinksUnderRoot(rootDir, gitignorePath);
  await assertNoSymlinksUnderRoot(rootDir, ledgerPath);

  let existing = '';
  try {
    existing = await fs.readFile(gitignorePath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }

  if (!existing || existing.trim() === '*') {
    await fs.writeFile(gitignorePath, DEFAULT_CONTENT, 'utf8');
    await writeLedger(ledgerPath, AGS_GITIGNORE_LINES);
    return;
  }

  const present = new Set(splitLines(existing));
  const tracked = new Set(await readLedger(ledgerPath));
  const missing = AGS_GITIGNORE_LINES.filter(
    (line) => !present.has(line) && !tracked.has(line),
  );
  if (missing.length > 0) {
    const prefix = existing.endsWith('\n') ? '' : '\n';
    await fs.writeFile(
      gitignorePath,
      `${existing}${prefix}${missing.join('\n')}\n`,
      'utf8',
    );
  }
  await writeLedger(ledgerPath, [
    ...tracked,
    ...AGS_GITIGNORE_LINES.filter(
      (line) => present.has(line) || missing.includes(line),
    ),
  ]);
}

async function readLedger(ledgerPath: string): Promise<string[]> {
  try {
    const stat = await fs.lstat(ledgerPath);
    if (!stat.isFile()) return [];
    const parsed: unknown = JSON.parse(await fs.readFile(ledgerPath, 'utf8'));
    const lines = Array.isArray(parsed)
      ? parsed
      : (parsed as ManagedLedger | null)?.lines;
    if (!Array.isArray(lines)) return [];
    return lines.filter((line): line is string => typeof line === 'string');
  } catch {
    return [];
  }
}

async function writeLedger(
  ledgerPath: string,
  lines: readonly string[],
): Promise<void> {
  const managed: ManagedLedger = {
    lines: [...new Set(lines)].sort(),
  };
  await fs.writeFile(ledgerPath, `${JSON.stringify(managed)}\n`, 'utf8');
}
