import { randomUUID } from 'node:crypto';
import type { Stats } from 'node:fs';
import fs from 'fs-extra';
import path from 'path';
import { renameWithRetry } from './renameWithRetry';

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
  start: number;
  end: number;
  active: string[];
  tombstones: string[];
  known: string[];
  userLines: string[];
}

type BlockParse =
  | { kind: 'block'; block: ParsedBlock }
  | { kind: 'malformed' }
  | { kind: 'none' };

function parseBlock(lines: string[]): BlockParse {
  let start = -1;
  let end = -1;
  let sawMarker = false;
  for (let index = 0; index < lines.length; index += 1) {
    const trimmed = lines[index].trim();
    if (trimmed === BLOCK_START) {
      sawMarker = true;
      if (start >= 0) return { kind: 'malformed' };
      start = index;
    } else if (trimmed === BLOCK_END) {
      sawMarker = true;
      if (start < 0 || end >= 0) return { kind: 'malformed' };
      end = index;
    }
  }
  if (!sawMarker) return { kind: 'none' };
  if (start < 0 || end < 0) return { kind: 'malformed' };

  const active: string[] = [];
  const tombstones: string[] = [];
  const userLines: string[] = [];
  let known: string[] = [];
  for (const line of lines.slice(start + 1, end)) {
    const trimmed = line.trim();
    if (trimmed === BLOCK_HINT) continue;
    // Blank lines carry no meaning inside the block; ignore them silently.
    if (trimmed === '') continue;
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
    if ((AGS_GITIGNORE_LINES as readonly string[]).includes(trimmed)) {
      active.push(trimmed);
      continue;
    }
    // Anything else was added by the user (including comments); it must not be
    // lost when the block is rendered.
    userLines.push(line);
  }
  return {
    kind: 'block',
    block: { start, end, active, tombstones, known, userLines },
  };
}

function renderBlock(
  active: string[],
  tombstones: string[],
  known: string[],
  eol: string,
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
  return body.join(eol);
}

function renderFile(
  before: string[],
  block: string,
  after: string[],
  eol: string,
): string {
  let out = '';
  if (before.length > 0) out += `${before.join(eol)}${eol}`;
  out += block;
  if (after.length > 0) out += `${eol}${after.join(eol)}`;
  return out;
}

function detectEol(content: string): string {
  const crlf = content.split('\r\n').length - 1;
  const lf = content.split('\n').length - 1;
  return lf > 0 && crlf >= lf - crlf ? '\r\n' : '\n';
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
 *   historic `*`/default content; otherwise user lines outside the block are
 *   preserved byte-for-byte, including blank lines and the dominant line ending.
 * - A managed line removed by the user becomes a `#- line` tombstone inside the
 *   block, so the opt-out is committed and survives fresh clones and CI.
 * - A managed line that was never recorded in the block (a new release) is
 *   added once.
 * - User lines found inside the block are moved after the end marker and warned
 *   about once; nothing a user wrote is dropped.
 * - A non-regular `.gitignore`/ledger, a symlinked `.ags`, or a malformed block
 *   is never rewritten: one warning, then no change. Never throws for that.
 * - Deleting both markers re-adds the default block after one warning.
 */
export async function ensureAgsGitignore(rootDir: string): Promise<void> {
  const agsDir = path.join(rootDir, '.ags');
  const gitignorePath = path.join(agsDir, '.gitignore');
  const ledgerPath = path.join(agsDir, LEDGER_NAME);
  const keyBase = path.resolve(rootDir);

  let agsStat: Stats | null = null;
  try {
    agsStat = await fs.lstat(agsDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      warnOnce(
        `${keyBase}:ags`,
        `Skipping ${LOCKFILE_PATH}: .ags could not be inspected.`,
      );
      return;
    }
  }
  if (agsStat) {
    if (agsStat.isSymbolicLink() || !agsStat.isDirectory()) {
      warnOnce(
        `${keyBase}:ags`,
        `Skipping ${LOCKFILE_PATH}: .ags is not a real directory.`,
      );
      return;
    }
  } else {
    await fs.ensureDir(agsDir);
  }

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

  // The epoch and manifest use the same temp+rename pattern: a crash never
  // leaves a half-written ignore file for the next sync to read.
  const finish = async (nextContent: string): Promise<void> => {
    const temporaryPath = path.join(agsDir, `.gitignore-${randomUUID()}.tmp`);
    try {
      await fs.writeFile(temporaryPath, nextContent, {
        encoding: 'utf8',
        flag: 'wx',
      });
      await renameWithRetry(temporaryPath, gitignorePath);
    } finally {
      await fs.remove(temporaryPath);
    }
    if (ledger.status === 'regular') await fs.remove(ledgerPath);
  };

  const fresh = (eol: string): string =>
    renderFile(
      [],
      renderBlock([...AGS_GITIGNORE_LINES], [], [...AGS_GITIGNORE_LINES], eol),
      [''],
      eol,
    );

  if (existing.status === 'missing') {
    await finish(fresh('\n'));
    return;
  }

  const content = existing.content;
  const eol = detectEol(content);
  if (content.trim() === '*' || content.trim() === LEGACY_DEFAULT.trim()) {
    await finish(fresh(eol));
    return;
  }

  const lines = content.split(/\r?\n/);
  const parsed = parseBlock(lines);
  if (parsed.kind === 'malformed') {
    warnOnce(
      `${keyBase}:block`,
      `Skipping ${LOCKFILE_PATH}: the ags managed block is malformed.`,
    );
    return;
  }

  if (parsed.kind === 'none') {
    const observed = new Set(lines.map((line) => line.trim()));
    // Only warn when the file shows signs a block existed here: a leftover
    // known-lines marker, tombstones, or the legacy ledger. An older install
    // (pre-block managed lines) is a silent upgrade, not a deletion.
    const hasBlockResidue =
      ledger.status === 'regular' ||
      lines.some((line) => {
        const trimmed = line.trim();
        return trimmed.startsWith(KNOWN_PREFIX) || trimmed.startsWith('#- ');
      });
    if (hasBlockResidue) {
      warnOnce(
        `${keyBase}:block-missing`,
        'The ags managed block markers were deleted; re-adding the default block.',
      );
    }
    // Migration: lines outside any block are user content. A readable legacy
    // ledger records which managed lines existed before; missing ones were
    // deleted on purpose and become tombstones. Managed duplicates outside the
    // block are dropped because the block renders them.
    const known = ledgerCorrupt ? [] : ledgerLines;
    const tombstones = known.filter(
      (line) =>
        (AGS_GITIGNORE_LINES as readonly string[]).includes(line) &&
        !observed.has(line),
    );
    const active = (AGS_GITIGNORE_LINES as readonly string[]).filter(
      (line) => !tombstones.includes(line),
    );
    const kept = lines.filter(
      (line) =>
        !(AGS_GITIGNORE_LINES as readonly string[]).includes(line.trim()),
    );
    await finish(
      renderFile(
        kept,
        renderBlock(active, tombstones, [...AGS_GITIGNORE_LINES], eol),
        [''],
        eol,
      ),
    );
    return;
  }

  const block = parsed.block;
  if (block.userLines.length > 0) {
    warnOnce(
      `${keyBase}:userlines`,
      `Moved ${block.userLines.length} user line(s) out of the ags managed block.`,
    );
  }

  // A tombstone that reappears as an active line means the user restored it.
  const restored = new Set(
    block.active.filter((line) => block.tombstones.includes(line)),
  );
  const tombstones = new Set(
    block.tombstones.filter((line) => !restored.has(line)),
  );
  const active = new Set(block.active);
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
  const before = lines.slice(0, block.start);
  const after = [...block.userLines, ...lines.slice(block.end + 1)];
  const next = renderFile(
    before,
    renderBlock([...active], [...tombstones], known, eol),
    after,
    eol,
  );
  if (next !== content) await finish(next);
  else if (ledger.status === 'regular') await fs.remove(ledgerPath);
}
