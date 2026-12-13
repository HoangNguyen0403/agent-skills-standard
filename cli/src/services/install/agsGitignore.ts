import fs from 'fs-extra';
import path from 'path';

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

const LEGACY_DEFAULT = 'backups/\npolicy-candidates.json\n';
const BLOCK_START = '# >>> ags managed';
const BLOCK_HINT = '# do not edit inside; delete a line to opt out';
const BLOCK_END = '# <<< ags managed';
const KNOWN_PREFIX = '# ags-managed-known: ';
const LEDGER_NAME = '.gitignore.managed';
const LOCKFILE_PATH = '.ags/.gitignore';
const warned = new Set<string>();

function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(message);
}

interface ParsedBlock {
  before: string[];
  active: string[];
  tombstones: string[];
  known: string[];
  after: string[];
}

function parseBlock(lines: string[]): ParsedBlock | null {
  let start = -1;
  let end = -1;
  for (let index = 0; index < lines.length; index += 1) {
    const trimmed = lines[index].trim();
    if (trimmed === BLOCK_START) {
      if (start >= 0) return null;
      start = index;
    } else if (trimmed === BLOCK_END) {
      if (start < 0 || end >= 0) return null;
      end = index;
    }
  }
  if (start < 0 || end < 0) return null;
  const active: string[] = [];
  const tombstones: string[] = [];
  let known: string[] = [];
  for (const line of lines.slice(start + 1, end)) {
    const trimmed = line.trim();
    if (trimmed.startsWith(KNOWN_PREFIX)) {
      known = trimmed
        .slice(KNOWN_PREFIX.length)
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
      continue;
    }
    if (trimmed.startsWith('#- ')) {
      tombstones.push(trimmed.slice(3).trim());
      continue;
    }
    if (trimmed && !trimmed.startsWith('#')) active.push(trimmed);
  }
  return {
    before: lines.slice(0, start),
    active,
    tombstones,
    known,
    after: lines.slice(end + 1),
  };
}

function renderBlock(
  active: string[],
  tombstones: string[],
  known: string[],
): string {
  const body = [
    BLOCK_START,
    BLOCK_HINT,
    `${KNOWN_PREFIX}${[...new Set(known)].sort().join(',')}`,
    ...AGS_GITIGNORE_LINES.filter((line) => active.includes(line)),
    ...tombstones
      .filter((line) => !active.includes(line))
      .sort()
      .map((line) => `#- ${line}`),
    BLOCK_END,
  ];
  return body.join('\n');
}

function joinFile(prefix: string[], block: string, suffix: string[]): string {
  const head = prefix.filter((line) => line.trim() !== '');
  const tail = suffix.filter((line) => line.trim() !== '');
  const parts = [head.join('\n'), block, tail.join('\n')].filter(Boolean);
  return `${parts.join('\n')}\n`;
}

async function readRegularFile(
  filePath: string,
): Promise<
  | { status: 'missing' }
  | { status: 'regular'; content: string }
  | { status: 'irregular' }
> {
  try {
    const stat = await fs.lstat(filePath);
    if (!stat.isFile()) return { status: 'irregular' };
    return { status: 'regular', content: await fs.readFile(filePath, 'utf8') };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      return { status: 'missing' };
    return { status: 'irregular' };
  }
}

function parseLedger(content: string): string[] | null {
  try {
    const parsed: unknown = JSON.parse(content);
    const lines = Array.isArray(parsed)
      ? parsed
      : (parsed as { lines?: unknown } | null)?.lines;
    if (!Array.isArray(lines)) return null;
    return lines.filter((line): line is string => typeof line === 'string');
  } catch {
    return null;
  }
}

/**
 * Maintains `.ags/.gitignore` with a committed, marked managed block.
 *
 * Guarantees:
 * - The full managed set is written only when the file is created or still the
 *   historic `*`/default content; otherwise user lines are preserved.
 * - A managed line removed by the user becomes a `#- line` tombstone inside the
 *   block, so the opt-out is committed and survives fresh clones and CI.
 * - A managed line that was never recorded in the block (a new release) is
 *   added once.
 * - A non-regular `.gitignore` or legacy ledger is never rewritten: the caller
 *   gets one warning and continues. Never throws for that case.
 */
export async function ensureAgsGitignore(rootDir: string): Promise<void> {
  const agsDir = path.join(rootDir, '.ags');
  await fs.ensureDir(agsDir);
  const gitignorePath = path.join(agsDir, '.gitignore');
  const ledgerPath = path.join(agsDir, LEDGER_NAME);
  const keyBase = path.resolve(rootDir);

  const existing = await readRegularFile(gitignorePath);
  if (existing.status === 'irregular') {
    warnOnce(
      `${keyBase}:gitignore`,
      `Skipping ${LOCKFILE_PATH}: it is not a regular file.`,
    );
    return;
  }

  const ledger = await readRegularFile(ledgerPath);
  if (ledger.status === 'irregular') {
    warnOnce(
      `${keyBase}:ledger`,
      `Skipping ${LEDGER_NAME}: it is not a regular file; ${LOCKFILE_PATH} was left unchanged.`,
    );
    return;
  }
  let ledgerLines: string[] = [];
  let ledgerCorrupt = false;
  if (ledger.status === 'regular') {
    const parsed = parseLedger(ledger.content);
    if (parsed === null) {
      ledgerCorrupt = true;
      warnOnce(
        `${keyBase}:ledger-corrupt`,
        `Ignoring unreadable ${LEDGER_NAME}; rebuilding managed ignore state.`,
      );
    } else {
      ledgerLines = parsed;
    }
  }

  const finish = async (nextContent: string): Promise<void> => {
    await fs.writeFile(gitignorePath, nextContent, 'utf8');
    if (ledger.status === 'regular') await fs.remove(ledgerPath);
  };

  if (existing.status === 'missing') {
    await finish(
      joinFile(
        [],
        renderBlock([...AGS_GITIGNORE_LINES], [], [...AGS_GITIGNORE_LINES]),
        [],
      ),
    );
    return;
  }

  const content = existing.content;
  if (content.trim() === '*' || content.trim() === LEGACY_DEFAULT.trim()) {
    await finish(
      joinFile(
        [],
        renderBlock([...AGS_GITIGNORE_LINES], [], [...AGS_GITIGNORE_LINES]),
        [],
      ),
    );
    return;
  }

  const lines = content.split('\n');
  const block = parseBlock(lines);
  if (lines.some((line) => line.trim() === BLOCK_START) && !block) {
    warnOnce(
      `${keyBase}:block`,
      `Skipping ${LOCKFILE_PATH}: the ags managed block is malformed.`,
    );
    return;
  }

  if (!block) {
    // Migration: lines outside any block are user content. The legacy ledger,
    // when readable, records which managed lines existed before; missing ones
    // were deleted on purpose and become tombstones.
    const observed = new Set(lines.map((line) => line.trim()));
    const known = ledgerCorrupt ? [] : ledgerLines;
    const tombstones = known.filter(
      (line) =>
        (AGS_GITIGNORE_LINES as readonly string[]).includes(line) &&
        !observed.has(line),
    );
    const active = (AGS_GITIGNORE_LINES as readonly string[]).filter(
      (line) => !tombstones.includes(line),
    );
    await finish(
      joinFile(
        lines,
        renderBlock(active, tombstones, [...AGS_GITIGNORE_LINES]),
        [],
      ),
    );
    return;
  }

  // A tombstone that reappears as an active line means the user restored it.
  const restored = new Set(
    block.active.filter((line) => block.tombstones.includes(line)),
  );
  const tombstones = new Set(
    block.tombstones.filter((line) => !restored.has(line)),
  );
  const active = new Set(
    block.active.filter((line) =>
      (AGS_GITIGNORE_LINES as readonly string[]).includes(line),
    ),
  );
  for (const line of AGS_GITIGNORE_LINES) {
    if (active.has(line)) continue;
    if (block.known.includes(line) || ledgerLines.includes(line)) {
      // It existed before and is gone now: the user opted out.
      if (!restored.has(line)) tombstones.add(line);
      continue;
    }
    active.add(line);
  }
  const known = [
    ...new Set([...block.known, ...ledgerLines, ...AGS_GITIGNORE_LINES]),
  ];
  const next = joinFile(
    block.before,
    renderBlock([...active], [...tombstones], known),
    block.after,
  );
  if (next !== content) await finish(next);
  else if (ledger.status === 'regular') await fs.remove(ledgerPath);
}
