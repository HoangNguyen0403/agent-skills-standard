import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cliRoot = process.cwd();
const repoRoot = path.resolve(cliRoot, '..');
const entrypoint = path.join(cliRoot, 'src', 'index.ts');

/** Resolves the workspace `tsx` runner so the real entrypoint can be spawned. */
function resolveTsxCli(): string {
  const requireFromRepo = createRequire(path.join(repoRoot, 'package.json'));
  return requireFromRepo.resolve('tsx/cli');
}

// Each test starts real Node processes; the default 5 s is too short on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

describe('CLI entrypoint: prepare arguments', () => {
  let tempDir: string;
  let binDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ags-prepare-args-'));
    binDir = path.join(tempDir, 'bin');
    await fs.ensureDir(binDir);
    // A stand-in for npx that prints each argument on its own line.
    const fakeNpx = path.join(binDir, 'npx');
    await fs.writeFile(
      fakeNpx,
      '#!/bin/sh\nfor arg in "$@"; do printf "%s\\n" "$arg"; done\n',
    );
    await fs.chmod(fakeNpx, 0o755);
  });

  afterEach(async () => {
    await fs.remove(tempDir);
  });

  const runEntrypoint = async (
    args: string[],
  ): Promise<{ code: number | null; stdout: string; stderr: string }> => {
    const tsxCli = resolveTsxCli();
    const child = spawn(process.execPath, [tsxCli, entrypoint, ...args], {
      cwd: tempDir,
      env: {
        PATH: `${binDir}${path.delimiter}${process.env.PATH ?? ''}`,
        HOME: tempDir,
        USERPROFILE: tempDir,
        XDG_CACHE_HOME: path.join(tempDir, '.cache'),
        NODE_OPTIONS: '',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk));

    // Kill before the test's own limit, so a hung child still fails as a timeout.
    const timer = setTimeout(() => child.kill('SIGKILL'), 20_000);
    // `once` also rejects when the child emits an error.
    const [code] = (await once(child, 'close').finally(() =>
      clearTimeout(timer),
    )) as [number | null];

    return {
      code,
      stdout: Buffer.concat(stdout).toString('utf8'),
      stderr: Buffer.concat(stderr).toString('utf8'),
    };
  };

  const expectSessionsForwarded = (args: string[]): string[] => [
    '-y',
    '--prefer-offline',
    expect.stringContaining('agent-skills-standard-mcp'),
    'retrospective',
    'prepare',
    ...args,
  ];

  it.runIf(process.platform !== 'win32')(
    'forwards a repeated --session flag once per file, in order',
    async () => {
      const result = await runEntrypoint([
        'retrospective',
        'prepare',
        '--session',
        'a.jsonl',
        '--session',
        'b.jsonl',
      ]);

      expect(result.code).toBe(0);
      expect(result.stdout.trimEnd().split('\n')).toEqual(
        expectSessionsForwarded([
          '--session',
          'a.jsonl',
          '--session',
          'b.jsonl',
        ]),
      );
    },
  );

  it.runIf(process.platform !== 'win32')(
    'forwards several files given after one --session flag, in order',
    async () => {
      const result = await runEntrypoint([
        'retrospective',
        'prepare',
        '--session',
        'a.jsonl',
        'b.jsonl',
      ]);

      expect(result.code).toBe(0);
      expect(result.stdout.trimEnd().split('\n')).toEqual(
        expectSessionsForwarded([
          '--session',
          'a.jsonl',
          '--session',
          'b.jsonl',
        ]),
      );
    },
  );
});
