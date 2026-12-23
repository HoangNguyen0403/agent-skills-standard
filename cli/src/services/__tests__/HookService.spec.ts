import { spawnSync } from 'child_process';
import fs from 'fs-extra';
import { createRequire } from 'node:module';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Agent } from '../../constants';
import {
  HookService,
  KIRO_HOOK_MD,
  OMP_HOOK_TEMPLATE_REVISION,
  UNIVERSAL_SKILL_LOADER_JS,
} from '../HookService';
import { matchesPattern as policyMatchesPattern } from '../policy/match';

describe('HookService', () => {
  let service: HookService;
  let root: string;

  beforeEach(async () => {
    service = new HookService();
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'hook-svc-'));
  });

  afterEach(async () => {
    await fs.remove(root);
  });

  describe('OMP hook ownership', () => {
    const hookPath = '.omp/hooks/pre/ags.js';

    it('leaves an unmarked file byte-for-byte intact during install and uninstall', async () => {
      const userBytes = '// user-owned hook\nmodule.exports = {}\n';
      await fs.outputFile(path.join(root, hookPath), userBytes);

      const installed = await service.install({
        rootDir: root,
        agents: [Agent.Omp],
      });
      expect(installed.writes).toContainEqual({
        agent: Agent.Omp,
        file: hookPath,
        action: 'skipped-unrecognized',
      });
      expect(
        (await service.status({ rootDir: root, agents: [Agent.Omp] }))[0],
      ).toMatchObject({
        installed: false,
        note: 'another file is there; ags leaves it alone',
      });

      const result = await service.uninstall({
        rootDir: root,
        agents: [Agent.Omp],
      });
      expect(result.kept).toEqual([{ agent: Agent.Omp, file: hookPath }]);
      expect(await fs.readFile(path.join(root, hookPath), 'utf8')).toBe(
        userBytes,
      );
    });

    it('refreshes and removes an older ags hook', async () => {
      await fs.outputFile(
        path.join(root, hookPath),
        '// ags-hook-version: 0.0.0+omp-session.0\nmodule.exports = {}\n',
      );

      const installed = await service.install({
        rootDir: root,
        agents: [Agent.Omp],
      });
      expect(installed.writes).toContainEqual({
        agent: Agent.Omp,
        file: hookPath,
        action: 'updated',
      });
      expect(await fs.readFile(path.join(root, hookPath), 'utf8')).toContain(
        `+${OMP_HOOK_TEMPLATE_REVISION}`,
      );

      const result = await service.uninstall({
        rootDir: root,
        agents: [Agent.Omp],
      });
      expect(result.removed).toEqual([{ agent: Agent.Omp, file: hookPath }]);
      expect(result.kept).toEqual([]);
      expect(await fs.pathExists(path.join(root, hookPath))).toBe(false);
    });
  });

  describe('embedded hook script sync', () => {
    function findRepoRoot(start: string): string {
      let dir = start;
      for (;;) {
        const hasHook = fs.existsSync(
          path.join(dir, '.github/hooks/preedit-skill-loader.js'),
        );
        if (hasHook && fs.existsSync(path.join(dir, 'cli/package.json'))) {
          return dir;
        }
        const parent = path.dirname(dir);
        if (parent === dir)
          throw new Error(`repo root not found from ${start}`);
        dir = parent;
      }
    }

    it.each([
      '.claude/hooks/preedit-skill-loader.js',
      '.github/hooks/preedit-skill-loader.js',
      '.codex/hooks/preedit-skill-loader.js',
    ])('%s is byte-identical to the embedded script', (rel) => {
      const repoRoot = findRepoRoot(process.cwd());
      const installed = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
      expect(installed).toBe(UNIVERSAL_SKILL_LOADER_JS);
    });
  });

  // ── Claude Code ──────────────────────────────────────────────────────────────

  describe('install — Claude', () => {
    it('writes the JS hook script', async () => {
      await service.install({ rootDir: root, agents: [Agent.Claude] });

      const scriptJsPath = path.join(
        root,
        '.claude/hooks/preedit-skill-loader.js',
      );
      expect(await fs.pathExists(scriptJsPath)).toBe(true);
      expect(await fs.readFile(scriptJsPath, 'utf8')).toBe(
        UNIVERSAL_SKILL_LOADER_JS,
      );
    });

    it('does not overwrite an existing JS hook script', async () => {
      const scriptPath = path.join(
        root,
        '.claude/hooks/preedit-skill-loader.js',
      );
      await fs.ensureDir(path.dirname(scriptPath));
      await fs.writeFile(scriptPath, '# user custom hook\n');

      const report = await service.install({
        rootDir: root,
        agents: [Agent.Claude],
      });

      expect(await fs.readFile(scriptPath, 'utf8')).toBe(
        '# user custom hook\n',
      );
      expect(
        report.writes.find((w) => w.file.endsWith('preedit-skill-loader.js'))
          ?.action,
      ).toBe('skipped-existing');
    });

    it('reports settings.json as added when only the script already exists', async () => {
      const scriptPath = path.join(
        root,
        '.claude/hooks/preedit-skill-loader.js',
      );
      await fs.ensureDir(path.dirname(scriptPath));
      await fs.writeFile(scriptPath, '# user custom hook\n');

      const report = await service.install({
        rootDir: root,
        agents: [Agent.Claude],
      });

      const settingsWrite = report.writes.find(
        (w) => w.file === '.claude/settings.json',
      );
      expect(settingsWrite?.action).toBe('added');
    });

    it('registers the PreToolUse hook entry in settings.json', async () => {
      await service.install({ rootDir: root, agents: [Agent.Claude] });

      const settings = await fs.readJson(
        path.join(root, '.claude/settings.json'),
      );
      expect(settings.hooks?.PreToolUse).toBeDefined();
      const entry = (
        settings.hooks.PreToolUse as Array<Record<string, unknown>>
      )[0];
      expect(entry.matcher).toBe('Edit|Write|MultiEdit|NotebookEdit');
      const cmd = (entry.hooks as Array<Record<string, unknown>>)[0]
        .command as string;
      expect(cmd).toContain('preedit-skill-loader');
    });

    it('adds mcp__agent-skills-standard__* to permissions.allow', async () => {
      await service.install({ rootDir: root, agents: [Agent.Claude] });

      const settings = await fs.readJson(
        path.join(root, '.claude/settings.json'),
      );
      expect(settings.permissions?.allow).toContain(
        'mcp__agent-skills-standard__*',
      );
    });

    it('refreshes a stale (older-marker) script instead of preserving it forever', async () => {
      const scriptPath = path.join(
        root,
        '.claude/hooks/preedit-skill-loader.js',
      );
      await fs.ensureDir(path.dirname(scriptPath));
      const stale = UNIVERSAL_SKILL_LOADER_JS.replace(
        /^\/\/ ags-hook-version: \S+$/m,
        '// ags-hook-version: 0.0.1-older-release',
      );
      await fs.writeFile(scriptPath, stale);

      const report = await service.install({
        rootDir: root,
        agents: [Agent.Claude],
      });

      expect(await fs.readFile(scriptPath, 'utf8')).toBe(
        UNIVERSAL_SKILL_LOADER_JS,
      );
      expect(
        report.writes.find((w) => w.file.endsWith('preedit-skill-loader.js'))
          ?.action,
      ).toBe('updated');
    });

    it('does not rewrite when the installed script already carries the current version marker', async () => {
      const scriptPath = path.join(
        root,
        '.claude/hooks/preedit-skill-loader.js',
      );
      await fs.ensureDir(path.dirname(scriptPath));
      await fs.writeFile(scriptPath, UNIVERSAL_SKILL_LOADER_JS);

      const report = await service.install({
        rootDir: root,
        agents: [Agent.Claude],
      });

      expect(
        report.writes.find((w) => w.file.endsWith('preedit-skill-loader.js'))
          ?.action,
      ).toBe('skipped-existing');
    });

    it('gates the permissions.allow write behind promptPermission and skips it when declined', async () => {
      const promptPermission = vi.fn().mockResolvedValue(false);
      await service.install({
        rootDir: root,
        agents: [Agent.Claude],
        promptPermission,
      });

      expect(promptPermission).toHaveBeenCalledWith(Agent.Claude);
      const settings = await fs.readJson(
        path.join(root, '.claude/settings.json'),
      );
      expect(settings.permissions?.allow ?? []).not.toContain(
        'mcp__agent-skills-standard__*',
      );
    });

    it('writes the permission when promptPermission approves it', async () => {
      const promptPermission = vi.fn().mockResolvedValue(true);
      await service.install({
        rootDir: root,
        agents: [Agent.Claude],
        promptPermission,
      });

      const settings = await fs.readJson(
        path.join(root, '.claude/settings.json'),
      );
      expect(settings.permissions?.allow).toContain(
        'mcp__agent-skills-standard__*',
      );
    });

    it('does not re-prompt once the permission is already granted', async () => {
      await service.install({ rootDir: root, agents: [Agent.Claude] });

      const promptPermission = vi.fn().mockResolvedValue(true);
      await service.install({
        rootDir: root,
        agents: [Agent.Claude],
        promptPermission,
      });

      expect(promptPermission).not.toHaveBeenCalled();
    });

    it('is idempotent — second install does not duplicate entries', async () => {
      await service.install({ rootDir: root, agents: [Agent.Claude] });
      await service.install({ rootDir: root, agents: [Agent.Claude] });

      const settings = await fs.readJson(
        path.join(root, '.claude/settings.json'),
      );
      const allow = settings.permissions?.allow as string[];
      expect(
        allow.filter((p: string) => p === 'mcp__agent-skills-standard__*'),
      ).toHaveLength(1);

      const preToolUse = settings.hooks?.PreToolUse as unknown[];
      const matching = preToolUse.filter((e: unknown) => {
        const entry = e as Record<string, unknown>;
        return (entry.hooks as Array<Record<string, unknown>>).some((h) =>
          (h.command as string).includes('preedit-skill-loader'),
        );
      });
      expect(matching).toHaveLength(1);
    });

    function findHookCommand(settings: Record<string, unknown>): string {
      const preToolUse = (settings.hooks as Record<string, unknown>)
        .PreToolUse as Array<Record<string, unknown>>;
      const entry = preToolUse[0];
      const hooks = entry.hooks as Array<Record<string, unknown>>;
      return hooks[0].command as string;
    }

    it('prefixes the registered command with AGS_HOOK_ENFORCE=1 when enforce is requested', async () => {
      await service.install({
        rootDir: root,
        agents: [Agent.Claude],
        enforce: true,
      });

      const settings = await fs.readJson(
        path.join(root, '.claude/settings.json'),
      );
      expect(findHookCommand(settings)).toMatch(/^AGS_HOOK_ENFORCE=1 node /);
    });

    it('does not prefix the command when enforce is omitted or false', async () => {
      await service.install({ rootDir: root, agents: [Agent.Claude] });

      const settings = await fs.readJson(
        path.join(root, '.claude/settings.json'),
      );
      expect(findHookCommand(settings)).not.toContain('AGS_HOOK_ENFORCE');
    });

    it('updates an already-registered command when enforce is toggled on later', async () => {
      await service.install({ rootDir: root, agents: [Agent.Claude] });
      let settings = await fs.readJson(
        path.join(root, '.claude/settings.json'),
      );
      expect(findHookCommand(settings)).not.toContain('AGS_HOOK_ENFORCE');

      const report = await service.install({
        rootDir: root,
        agents: [Agent.Claude],
        enforce: true,
      });

      settings = await fs.readJson(path.join(root, '.claude/settings.json'));
      expect(findHookCommand(settings)).toMatch(/^AGS_HOOK_ENFORCE=1 node /);
      expect(
        report.writes.find((w) => w.file === '.claude/settings.json')?.action,
      ).toBe('updated');
    });

    it('reverts the command when enforce is toggled back off', async () => {
      await service.install({
        rootDir: root,
        agents: [Agent.Claude],
        enforce: true,
      });
      await service.install({
        rootDir: root,
        agents: [Agent.Claude],
        enforce: false,
      });

      const settings = await fs.readJson(
        path.join(root, '.claude/settings.json'),
      );
      expect(findHookCommand(settings)).not.toContain('AGS_HOOK_ENFORCE');
    });

    it('does not duplicate the PreToolUse entry when enforce toggles the command', async () => {
      await service.install({ rootDir: root, agents: [Agent.Claude] });
      await service.install({
        rootDir: root,
        agents: [Agent.Claude],
        enforce: true,
      });

      const settings = await fs.readJson(
        path.join(root, '.claude/settings.json'),
      );
      const preToolUse = settings.hooks.PreToolUse as unknown[];
      expect(preToolUse).toHaveLength(1);
    });

    it('preserves existing settings.json content', async () => {
      const settingsPath = path.join(root, '.claude/settings.json');
      await fs.ensureDir(path.dirname(settingsPath));
      await fs.writeJson(settingsPath, {
        permissions: { allow: ['some-existing-permission'] },
        hooks: { PostToolUse: [{ matcher: '*', hooks: [] }] },
      });

      await service.install({ rootDir: root, agents: [Agent.Claude] });

      const settings = await fs.readJson(settingsPath);
      expect(settings.permissions.allow).toContain('some-existing-permission');
      expect(settings.hooks.PostToolUse).toBeDefined();
    });

    it('reports action=added on first install', async () => {
      const report = await service.install({
        rootDir: root,
        agents: [Agent.Claude],
      });

      const claudeWrite = report.writes.find((w) => w.agent === Agent.Claude);
      expect(claudeWrite?.action).toBe('added');
    });

    it('reports action=skipped-existing when nothing changed', async () => {
      await service.install({ rootDir: root, agents: [Agent.Claude] });
      const report = await service.install({
        rootDir: root,
        agents: [Agent.Claude],
      });

      const claudeWrite = report.writes.find((w) => w.agent === Agent.Claude);
      expect(claudeWrite?.action).toBe('skipped-existing');
    });
  });

  describe('uninstall — Claude', () => {
    it('preserves the hook script file — only removes the settings.json registration', async () => {
      await service.install({ rootDir: root, agents: [Agent.Claude] });
      await service.uninstall({ rootDir: root, agents: [Agent.Claude] });

      const scriptJsPath = path.join(
        root,
        '.claude/hooks/preedit-skill-loader.js',
      );
      expect(await fs.pathExists(scriptJsPath)).toBe(true);
      expect(
        await fs.pathExists(
          path.join(root, '.claude/hooks/preedit-skill-loader.py'),
        ),
      ).toBe(false);
    });

    it('removes the PreToolUse entry from settings.json', async () => {
      await service.install({ rootDir: root, agents: [Agent.Claude] });
      await service.uninstall({ rootDir: root, agents: [Agent.Claude] });

      const settings = await fs.readJson(
        path.join(root, '.claude/settings.json'),
      );
      const preToolUse = (settings.hooks?.PreToolUse ?? []) as Array<
        Record<string, unknown>
      >;
      const hasEntry = preToolUse.some((e) =>
        (e.hooks as Array<Record<string, unknown>>).some((h) =>
          (h.command as string).includes('preedit-skill-loader'),
        ),
      );
      expect(hasEntry).toBe(false);
    });

    it('removes mcp__agent-skills-standard__* from permissions.allow', async () => {
      await service.install({ rootDir: root, agents: [Agent.Claude] });
      await service.uninstall({ rootDir: root, agents: [Agent.Claude] });

      const settings = await fs.readJson(
        path.join(root, '.claude/settings.json'),
      );
      const allow = (settings.permissions?.allow ?? []) as string[];
      expect(allow).not.toContain('mcp__agent-skills-standard__*');
    });

    it('preserves other settings.json entries during uninstall', async () => {
      const settingsPath = path.join(root, '.claude/settings.json');
      await fs.ensureDir(path.dirname(settingsPath));
      await fs.writeJson(settingsPath, {
        permissions: { allow: ['keep-me'] },
        hooks: { PostToolUse: [{ matcher: '*', hooks: [] }] },
      });

      await service.install({ rootDir: root, agents: [Agent.Claude] });
      await service.uninstall({ rootDir: root, agents: [Agent.Claude] });

      const settings = await fs.readJson(settingsPath);
      expect(settings.permissions.allow).toContain('keep-me');
      expect(settings.hooks.PostToolUse).toBeDefined();
    });

    it('is safe to call when nothing is installed', async () => {
      const result = await service.uninstall({
        rootDir: root,
        agents: [Agent.Claude],
      });
      expect(result.removed).toHaveLength(0);
    });
  });

  describe('status — Claude', () => {
    it('reports not installed when files are absent', async () => {
      const rows = await service.status({
        rootDir: root,
        agents: [Agent.Claude],
      });

      expect(rows).toHaveLength(1);
      expect(rows[0].agent).toBe(Agent.Claude);
      expect(rows[0].installed).toBe(false);
    });

    it('reports installed after successful install', async () => {
      await service.install({ rootDir: root, agents: [Agent.Claude] });
      const rows = await service.status({
        rootDir: root,
        agents: [Agent.Claude],
      });

      expect(rows[0].installed).toBe(true);
    });

    it('reports not installed if script exists but settings entry is missing', async () => {
      const scriptPath = path.join(
        root,
        '.claude/hooks/preedit-skill-loader.js',
      );
      await fs.ensureDir(path.dirname(scriptPath));
      await fs.writeFile(scriptPath, '# stub');

      const rows = await service.status({
        rootDir: root,
        agents: [Agent.Claude],
      });
      expect(rows[0].installed).toBe(false);
    });
  });

  // ── Kiro ─────────────────────────────────────────────────────────────────────

  describe('install — Kiro', () => {
    it('writes the Kiro hook markdown file', async () => {
      await service.install({ rootDir: root, agents: [Agent.Kiro] });

      const hookPath = path.join(root, '.kiro/hooks/ags-skill-loader.md');
      expect(await fs.pathExists(hookPath)).toBe(true);
      const content = await fs.readFile(hookPath, 'utf8');
      expect(content).toContain('ags-skill-loader');
      expect(content).toContain('load_skills_for_files');
    });

    it('reports action=added on first install', async () => {
      const report = await service.install({
        rootDir: root,
        agents: [Agent.Kiro],
      });

      const kiroWrite = report.writes.find((w) => w.agent === Agent.Kiro);
      expect(kiroWrite?.action).toBe('added');
    });

    it('reports action=skipped-existing on subsequent install', async () => {
      await service.install({ rootDir: root, agents: [Agent.Kiro] });
      const report = await service.install({
        rootDir: root,
        agents: [Agent.Kiro],
      });

      const kiroWrite = report.writes.find((w) => w.agent === Agent.Kiro);
      expect(kiroWrite?.action).toBe('skipped-existing');
    });
  });

  describe('uninstall — Kiro', () => {
    it('removes the Kiro hook file', async () => {
      await service.install({ rootDir: root, agents: [Agent.Kiro] });
      await service.uninstall({ rootDir: root, agents: [Agent.Kiro] });

      expect(
        await fs.pathExists(path.join(root, '.kiro/hooks/ags-skill-loader.md')),
      ).toBe(false);
    });

    it('is safe to call when file is absent', async () => {
      const result = await service.uninstall({
        rootDir: root,
        agents: [Agent.Kiro],
      });
      expect(result.removed).toHaveLength(0);
    });
  });

  describe('status — Kiro', () => {
    it('reports not installed before install', async () => {
      const rows = await service.status({
        rootDir: root,
        agents: [Agent.Kiro],
      });
      expect(rows[0].installed).toBe(false);
    });

    it('reports installed after install', async () => {
      await service.install({ rootDir: root, agents: [Agent.Kiro] });
      const rows = await service.status({
        rootDir: root,
        agents: [Agent.Kiro],
      });
      expect(rows[0].installed).toBe(true);
    });
  });

  // ── Unsupported agents ───────────────────────────────────────────────────────

  describe('unsupported agents', () => {
    it('lists unsupported agents in install report', async () => {
      const report = await service.install({
        rootDir: root,
        agents: [Agent.Trae, Agent.Roo],
      });

      expect(report.writes).toHaveLength(0);
      expect(report.unsupported).toContain(Agent.Trae);
      expect(report.unsupported).toContain(Agent.Roo);
    });
  });

  describe('install/uninstall — Codex, Copilot, Cursor, Windsurf, Gemini', () => {
    it('installs Codex hook correctly', async () => {
      const report = await service.install({
        rootDir: root,
        agents: [Agent.Codex],
      });
      expect(report.writes).toHaveLength(2);
      expect(
        await fs.pathExists(
          path.join(root, '.codex/hooks/preedit-skill-loader.js'),
        ),
      ).toBe(true);
      expect(
        await fs.pathExists(
          path.join(root, '.codex/hooks/preedit-skill-loader.py'),
        ),
      ).toBe(false);
      const data = await fs.readJson(path.join(root, '.codex/hooks.json'));
      expect(data.hooks.PreToolUse).toBeDefined();
    });

    it('installs Copilot hook correctly', async () => {
      const report = await service.install({
        rootDir: root,
        agents: [Agent.Copilot],
      });
      expect(report.writes).toHaveLength(2);
      expect(
        await fs.pathExists(
          path.join(root, '.github/hooks/preedit-skill-loader.js'),
        ),
      ).toBe(true);
      expect(
        await fs.pathExists(
          path.join(root, '.github/hooks/preedit-skill-loader.py'),
        ),
      ).toBe(false);
      const data = await fs.readJson(path.join(root, '.github/hooks.json'));
      expect(data.hooks.PreToolUse).toBeDefined();
    });

    it('uninstalls Copilot hook correctly', async () => {
      await service.install({ rootDir: root, agents: [Agent.Copilot] });
      const res = await service.uninstall({
        rootDir: root,
        agents: [Agent.Copilot],
      });
      expect(res.removed).toHaveLength(1);
      const data = await fs.readJson(path.join(root, '.github/hooks.json'));
      expect((data.hooks.PreToolUse ?? []).length).toBe(0);
    });

    it('installs Cursor hook correctly', async () => {
      const report = await service.install({
        rootDir: root,
        agents: [Agent.Cursor],
      });
      expect(report.writes).toHaveLength(2);
      expect(
        await fs.pathExists(
          path.join(root, '.cursor/hooks/preedit-skill-loader.js'),
        ),
      ).toBe(true);
      const data = await fs.readJson(path.join(root, '.cursor/hooks.json'));
      expect(data.hooks.PreToolUse).toBeDefined();
    });

    it('installs Windsurf hook correctly', async () => {
      const report = await service.install({
        rootDir: root,
        agents: [Agent.Windsurf],
      });
      expect(report.writes).toHaveLength(2);
      expect(
        await fs.pathExists(
          path.join(root, '.windsurf/hooks/preedit-skill-loader.js'),
        ),
      ).toBe(true);
      const data = await fs.readJson(path.join(root, '.windsurf/hooks.json'));
      expect(data.hooks.PreToolUse).toBeDefined();
    });

    it('installs Gemini hook correctly', async () => {
      const report = await service.install({
        rootDir: root,
        agents: [Agent.Gemini],
      });
      expect(report.writes).toHaveLength(2);
      expect(
        await fs.pathExists(
          path.join(root, '.gemini/hooks/preedit-skill-loader.js'),
        ),
      ).toBe(true);
      const data = await fs.readJson(path.join(root, '.gemini/hooks.json'));
      expect(data.hooks.PreToolUse).toBeDefined();
    });
  });

  // ── Mixed agents ─────────────────────────────────────────────────────────────

  describe('mixed agents', () => {
    it('installs Claude and Kiro in one call', async () => {
      const report = await service.install({
        rootDir: root,
        agents: [Agent.Claude, Agent.Kiro],
      });

      expect(report.writes).toHaveLength(3);
      expect(report.writes.map((w) => w.agent)).toContain(Agent.Claude);
      expect(report.writes.map((w) => w.agent)).toContain(Agent.Kiro);
    });
  });

  describe('edge cases', () => {
    it('uninstall handles non-supported agents', async () => {
      const result = await service.uninstall({
        rootDir: root,
        agents: [Agent.Trae],
      });
      expect(result.removed).toHaveLength(0);
    });

    it('status handles non-supported agents by skipping them', async () => {
      const rows = await service.status({
        rootDir: root,
        agents: [Agent.Trae],
      });
      expect(rows).toHaveLength(0);
    });

    it('install updates Kiro hook if content is different', async () => {
      const hookPath = path.join(root, '.kiro/hooks/ags-skill-loader.md');
      await fs.ensureDir(path.dirname(hookPath));
      await fs.writeFile(hookPath, 'old content');

      const report = await service.install({
        rootDir: root,
        agents: [Agent.Kiro],
      });

      expect(report.writes.find((w) => w.agent === Agent.Kiro)?.action).toBe(
        'updated',
      );
      expect(await fs.readFile(hookPath, 'utf8')).toBe(KIRO_HOOK_MD);
    });

    it('cleans up legacy Python script and handles removal error gracefully', async () => {
      const scriptPath = path.join(
        root,
        '.claude/hooks/preedit-skill-loader.js',
      );
      const legacyPyPath = path.join(
        root,
        '.claude/hooks/preedit-skill-loader.py',
      );
      await fs.ensureDir(path.dirname(scriptPath));
      await fs.writeFile(legacyPyPath, '# legacy python');

      // First check that it cleans it up successfully
      await service.install({ rootDir: root, agents: [Agent.Claude] });
      expect(await fs.pathExists(legacyPyPath)).toBe(false);

      // Now create it again, mock fs.remove to reject, and check that it doesn't throw
      await fs.writeFile(legacyPyPath, '# legacy python');
      const spy = vi
        .spyOn(fs, 'remove')
        .mockRejectedValueOnce(new Error('simulated delete error') as never);

      await service.install({ rootDir: root, agents: [Agent.Claude] });
      expect(spy).toHaveBeenCalled();
      // even if deletion failed, the installation should still succeed/not throw:
      expect(await fs.pathExists(scriptPath)).toBe(true);

      spy.mockRestore();
    });
  });

  describe('UNIVERSAL_SKILL_LOADER_JS enforce mode (real subprocess)', () => {
    function runHook(
      input: Record<string, unknown>,
      env: Record<string, string | undefined>,
    ): { code: number | null; stdout: string; stderr: string } {
      const result = spawnSync('node', ['-e', UNIVERSAL_SKILL_LOADER_JS], {
        input: JSON.stringify(input),
        env: { ...process.env, ...env },
        encoding: 'utf8',
      });
      return {
        code: result.status,
        stdout: result.stdout,
        stderr: result.stderr,
      };
    }

    it('blocks (exit 2) an edit to SOUL.md when AGS_HOOK_ENFORCE=1', () => {
      const result = runHook(
        { tool_name: 'Edit', tool_input: { file_path: '/tmp/proj/SOUL.md' } },
        { AGS_HOOK_ENFORCE: '1', CLAUDE_PROJECT_DIR: '/tmp/proj' },
      );
      expect(result.code).toBe(2);
      expect(result.stderr).toContain('AGS BLOCKED');
    });

    it('blocks a nested .env file when enforced', () => {
      const result = runHook(
        {
          tool_name: 'Write',
          tool_input: { file_path: '/tmp/proj/config/.env.production' },
        },
        { AGS_HOOK_ENFORCE: '1', CLAUDE_PROJECT_DIR: '/tmp/proj' },
      );
      expect(result.code).toBe(2);
    });

    it('does not block an ordinary source file when enforced', () => {
      const result = runHook(
        { tool_name: 'Edit', tool_input: { file_path: '/tmp/proj/src/x.ts' } },
        { AGS_HOOK_ENFORCE: '1', CLAUDE_PROJECT_DIR: '/tmp/proj' },
      );
      expect(result.code).toBe(0);
      expect(result.stdout).toContain('SKILL TRIGGER');
    });

    it('does not block SOUL.md when AGS_HOOK_ENFORCE is unset (advisory-only)', () => {
      const result = runHook(
        { tool_name: 'Edit', tool_input: { file_path: '/tmp/proj/SOUL.md' } },
        { CLAUDE_PROJECT_DIR: '/tmp/proj' },
      );
      expect(result.code).toBe(0);
    });

    it('proves parity between hook inlined matcher and policy match.ts', () => {
      const matchFnCode = UNIVERSAL_SKILL_LOADER_JS.slice(
        UNIVERSAL_SKILL_LOADER_JS.indexOf('function normalizePath'),
        UNIVERSAL_SKILL_LOADER_JS.indexOf('let input ='),
      );
      const hookMatcher = new Function(
        'pattern',
        'relPath',
        `${matchFnCode}\nreturn matchesPattern(pattern, relPath);`,
      ) as (pattern: string, relPath: string) => boolean;

      const cases: Array<[string, string]> = [
        ['.env*', 'a/b/.env.local'],
        ['.env*', '.env'],
        ['.env*', 'config/.env.production'],
        ['.env*', 'a/b/not-env'],
        ['src/*.ts', 'src/a/b.ts'],
        ['src/*.ts', 'src/b.ts'],
        ['src/**/*.ts', 'src/b.ts'],
        ['src/**/*.ts', 'src/a/b.ts'],
        ['src/**/*.ts', 'src/a/x/b.ts'],
        ['src/**/*.ts', 'other/b.ts'],
        ['**', 'a/b/c.ts'],
        ['**', 'index.ts'],
        ['**', ''],
        ['a/?.ts', 'a/b.ts'],
        ['a/?.ts', 'a/1.ts'],
        ['a/?.ts', 'a/bb.ts'],
        ['a/?.ts', 'a/.ts'],
        ['src/A.ts', 'src/a.ts'],
        ['src/A.ts', 'src/A.ts'],
        ['./src/*.ts', 'src/b.ts'],
        ['src/*.ts', './src/b.ts'],
        ['src\\*.ts', 'src/b.ts'],
        ['src/*.ts', 'src\\b.ts'],
        ['internal/gen/**', 'internal/gen/x.go'],
        ['internal/gen/**', 'internal/gen/a/b/c.go'],
        ['internal/gen/**', 'internal/gen'],
        ['internal/gen/**', 'internal/gen_other'],
        ['**/*.ts', 'b.ts'],
        ['**/*.ts', 'a/b.ts'],
      ];

      for (const [pat, relPath] of cases) {
        expect(hookMatcher(pat, relPath)).toBe(
          policyMatchesPattern(pat, relPath),
        );
      }
    });

    it('warns (exit 0) on matching warn protected_path rule', async () => {
      const projDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hook-proj-'));
      try {
        await fs.ensureDir(path.join(projDir, '.ags'));
        await fs.writeJson(path.join(projDir, '.ags/policy.json'), {
          schema_version: 1,
          rules: [
            {
              id: 'warn-doc',
              kind: 'protected_path',
              paths: ['docs/**'],
              action: 'warn',
              reason: 'Careful with docs',
            },
          ],
        });

        const result = spawnSync('node', ['-e', UNIVERSAL_SKILL_LOADER_JS], {
          input: JSON.stringify({
            tool_name: 'Edit',
            tool_input: { file_path: path.join(projDir, 'docs/readme.md') },
          }),
          env: { ...process.env, CLAUDE_PROJECT_DIR: projDir },
          encoding: 'utf8',
        });

        expect(result.status).toBe(0);
        expect(result.stderr).toContain(
          '[AGS POLICY WARN] warn-doc: Careful with docs',
        );
      } finally {
        await fs.remove(projDir);
      }
    });

    it('warns (exit 0) on block protected_path rule when AGS_HOOK_ENFORCE is NOT set', async () => {
      const projDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hook-proj-'));
      try {
        await fs.ensureDir(path.join(projDir, '.ags'));
        await fs.writeJson(path.join(projDir, '.ags/policy.json'), {
          schema_version: 1,
          rules: [
            {
              id: 'no-gen',
              kind: 'protected_path',
              paths: ['internal/gen/**'],
              action: 'block',
              reason: 'Generated code',
            },
          ],
        });

        const result = spawnSync('node', ['-e', UNIVERSAL_SKILL_LOADER_JS], {
          input: JSON.stringify({
            tool_name: 'Edit',
            tool_input: {
              file_path: path.join(projDir, 'internal/gen/x.go'),
            },
          }),
          env: {
            ...process.env,
            CLAUDE_PROJECT_DIR: projDir,
            AGS_HOOK_ENFORCE: undefined,
          },
          encoding: 'utf8',
        });

        expect(result.status).toBe(0);
        expect(result.stderr).toContain(
          '[AGS POLICY WARN] no-gen: Generated code',
        );
      } finally {
        await fs.remove(projDir);
      }
    });

    it('blocks (exit 2) on block protected_path rule when AGS_HOOK_ENFORCE=1', async () => {
      const projDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hook-proj-'));
      try {
        await fs.ensureDir(path.join(projDir, '.ags'));
        await fs.writeJson(path.join(projDir, '.ags/policy.json'), {
          schema_version: 1,
          rules: [
            {
              id: 'no-gen',
              kind: 'protected_path',
              paths: ['internal/gen/**'],
              action: 'block',
              reason: 'Generated code',
            },
          ],
        });

        const result = spawnSync('node', ['-e', UNIVERSAL_SKILL_LOADER_JS], {
          input: JSON.stringify({
            tool_name: 'Edit',
            tool_input: {
              file_path: path.join(projDir, 'internal/gen/x.go'),
            },
          }),
          env: {
            ...process.env,
            CLAUDE_PROJECT_DIR: projDir,
            AGS_HOOK_ENFORCE: '1',
          },
          encoding: 'utf8',
        });

        expect(result.status).toBe(2);
        expect(result.stderr).toContain('[AGS BLOCKED] no-gen: Generated code');
      } finally {
        await fs.remove(projDir);
      }
    });

    it('waives matched rules and exits 0 when AGS_POLICY_BYPASS=1', async () => {
      const projDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hook-proj-'));
      try {
        await fs.ensureDir(path.join(projDir, '.ags'));
        await fs.writeJson(path.join(projDir, '.ags/policy.json'), {
          schema_version: 1,
          rules: [
            {
              id: 'no-gen',
              kind: 'protected_path',
              paths: ['internal/gen/**'],
              action: 'block',
              reason: 'Generated code',
            },
          ],
        });

        const result = spawnSync('node', ['-e', UNIVERSAL_SKILL_LOADER_JS], {
          input: JSON.stringify({
            tool_name: 'Edit',
            tool_input: {
              file_path: path.join(projDir, 'internal/gen/x.go'),
            },
          }),
          env: {
            ...process.env,
            CLAUDE_PROJECT_DIR: projDir,
            AGS_HOOK_ENFORCE: '1',
            AGS_POLICY_BYPASS: '1',
          },
          encoding: 'utf8',
        });

        expect(result.status).toBe(0);
        expect(result.stderr).toContain(
          '[AGS POLICY] bypass active: waived no-gen',
        );
      } finally {
        await fs.remove(projDir);
      }
    });

    it('prints ignored message and continues (exit 0) when policy has conflicting actions', async () => {
      const projDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hook-proj-'));
      try {
        await fs.ensureDir(path.join(projDir, '.ags'));
        await fs.writeJson(path.join(projDir, '.ags/policy.json'), {
          schema_version: 1,
          rules: [
            {
              id: 'r1',
              kind: 'protected_path',
              paths: ['src/**'],
              action: 'block',
              reason: 'Block',
            },
            {
              id: 'r2',
              kind: 'protected_path',
              paths: ['src/**'],
              action: 'warn',
              reason: 'Warn',
            },
          ],
        });

        const result = spawnSync('node', ['-e', UNIVERSAL_SKILL_LOADER_JS], {
          input: JSON.stringify({
            tool_name: 'Edit',
            tool_input: { file_path: path.join(projDir, 'src/x.ts') },
          }),
          env: {
            ...process.env,
            CLAUDE_PROJECT_DIR: projDir,
            AGS_HOOK_ENFORCE: '1',
          },
          encoding: 'utf8',
        });

        expect(result.status).toBe(0);
        expect(result.stderr).toContain(
          '[AGS POLICY] ignored: conflicting action',
        );
        expect(result.stdout).toContain('SKILL TRIGGER');
      } finally {
        await fs.remove(projDir);
      }
    });

    describe('transcript enforcement', () => {
      let projDir: string;

      beforeEach(async () => {
        projDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hook-transcript-'));
      });

      afterEach(async () => {
        await fs.remove(projDir);
      });

      /** Strings are written verbatim so a test can seed a malformed line. */
      function writeTranscript(entries: unknown[]): string {
        const file = path.join(projDir, 'session.jsonl');
        fs.writeFileSync(
          file,
          entries
            .map((e) => (typeof e === 'string' ? e : JSON.stringify(e)))
            .join('\n') + '\n',
        );
        return file;
      }

      function skillCall(name: string, files: string[]) {
        return {
          type: 'assistant',
          message: {
            role: 'assistant',
            content: [
              { type: 'tool_use', id: 'toolu_1', name, input: { files } },
            ],
          },
        };
      }

      it('allows the edit when the transcript has an exact-path MCP call', () => {
        const target = path.join(projDir, 'src/app.ts');
        const transcript = writeTranscript([
          { type: 'user', message: { role: 'user', content: 'go' } },
          skillCall('mcp__agent-skills-standard__load_skills_for_files', [
            'src/app.ts',
          ]),
        ]);

        const result = runHook(
          {
            tool_name: 'Edit',
            tool_input: { file_path: target },
            transcript_path: transcript,
          },
          { AGS_HOOK_ENFORCE: '1', CLAUDE_PROJECT_DIR: projDir },
        );

        expect(result.code).toBe(0);
        expect(result.stdout).toContain('SKILL TRIGGER');
        expect(result.stderr).not.toContain('AGS BLOCKED');
      });

      it('allows a same-extension edit from a relative transcript path', () => {
        const target = path.join(projDir, 'src/other.ts');
        const transcript = writeTranscript([
          skillCall('load_skills_for_files', ['./src/app.ts']),
        ]);

        const result = runHook(
          {
            tool_name: 'Write',
            tool_input: { file_path: target },
            transcript_path: transcript,
          },
          { AGS_HOOK_ENFORCE: '1', CLAUDE_PROJECT_DIR: projDir },
        );

        expect(result.code).toBe(0);
      });

      it.each(['.github-extra', '.claude-foo'])(
        'does not skip lookalike directory %s in enforce mode',
        (dirName) => {
          const target = path.join(projDir, dirName, 'app.ts');
          const transcript = writeTranscript([{ type: 'user' }]);

          const result = runHook(
            {
              tool_name: 'Edit',
              tool_input: { file_path: target },
              transcript_path: transcript,
            },
            { AGS_HOOK_ENFORCE: '1', CLAUDE_PROJECT_DIR: projDir },
          );

          expect(result.code).toBe(2);
          expect(result.stderr).toContain('[AGS BLOCKED]');
          expect(result.stdout).not.toContain('SKILL TRIGGER');
        },
      );

      it('still applies the transcript gate when AGS_POLICY_BYPASS=1', async () => {
        await fs.ensureDir(path.join(projDir, '.ags'));
        await fs.writeJson(path.join(projDir, '.ags/policy.json'), {
          schema_version: 1,
          rules: [
            {
              id: 'no-gen',
              kind: 'protected_path',
              paths: ['internal/gen/**'],
              action: 'block',
              reason: 'Generated code',
            },
          ],
        });
        const target = path.join(projDir, 'internal/gen/x.ts');
        const transcript = writeTranscript([{ type: 'user' }]);

        const result = runHook(
          {
            tool_name: 'Edit',
            tool_input: { file_path: target },
            transcript_path: transcript,
          },
          {
            AGS_HOOK_ENFORCE: '1',
            AGS_POLICY_BYPASS: '1',
            CLAUDE_PROJECT_DIR: projDir,
          },
        );

        expect(result.code).toBe(2);
        expect(result.stderr).toContain('bypass active: waived no-gen');
        expect(result.stderr).toContain(
          'No load_skills_for_files() call covering internal/gen/x.ts',
        );
      });

      it('allows a bypassed edit once the transcript covers the file', async () => {
        await fs.ensureDir(path.join(projDir, '.ags'));
        await fs.writeJson(path.join(projDir, '.ags/policy.json'), {
          schema_version: 1,
          rules: [
            {
              id: 'no-gen',
              kind: 'protected_path',
              paths: ['internal/gen/**'],
              action: 'block',
              reason: 'Generated code',
            },
          ],
        });
        const target = path.join(projDir, 'internal/gen/x.ts');
        const transcript = writeTranscript([
          skillCall('load_skills_for_files', ['internal/gen/x.ts']),
        ]);

        const result = runHook(
          {
            tool_name: 'Edit',
            tool_input: { file_path: target },
            transcript_path: transcript,
          },
          {
            AGS_HOOK_ENFORCE: '1',
            AGS_POLICY_BYPASS: '1',
            CLAUDE_PROJECT_DIR: projDir,
          },
        );

        expect(result.code).toBe(0);
        expect(result.stdout).toContain('SKILL TRIGGER');
      });

      it('matches dot-segment equivalent paths against a non-extension target', () => {
        const target = path.join(projDir, 'Makefile');
        const transcript = writeTranscript([
          skillCall('load_skills_for_files', ['./build/../Makefile']),
        ]);

        const result = runHook(
          {
            tool_name: 'Edit',
            tool_input: { file_path: target },
            transcript_path: transcript,
          },
          { AGS_HOOK_ENFORCE: '1', CLAUDE_PROJECT_DIR: projDir },
        );

        expect(result.code).toBe(0);
        expect(result.stderr).not.toContain('AGS BLOCKED');
      });

      it('blocks (exit 2) when the transcript has no covering call', () => {
        const target = path.join(projDir, 'src/app.ts');
        const transcript = writeTranscript([
          { type: 'user', message: { role: 'user', content: 'go' } },
          skillCall('mcp__agent-skills-standard__load_skills_for_files', [
            'src/other.md',
          ]),
        ]);

        const result = runHook(
          {
            tool_name: 'Edit',
            tool_input: { file_path: target },
            transcript_path: transcript,
          },
          { AGS_HOOK_ENFORCE: '1', CLAUDE_PROJECT_DIR: projDir },
        );

        expect(result.code).toBe(2);
        expect(result.stderr).toContain('[AGS BLOCKED]');
        expect(result.stderr).toContain(
          'load_skills_for_files(files=[ "src/app.ts" ])',
        );
      });

      it('fails open with a warning when stdin has no transcript_path', () => {
        const result = runHook(
          {
            tool_name: 'Edit',
            tool_input: { file_path: path.join(projDir, 'src/app.ts') },
          },
          {
            AGS_HOOK_ENFORCE: '1',
            CLAUDE_PROJECT_DIR: projDir,
            AGS_POLICY_BYPASS: undefined,
          },
        );

        expect(result.code).toBe(0);
        expect(result.stderr).toContain('fail-open');
        expect(result.stdout).toContain('SKILL TRIGGER');
      });

      it('fails open with a warning when the transcript is unreadable', () => {
        const result = runHook(
          {
            tool_name: 'Edit',
            tool_input: { file_path: path.join(projDir, 'src/app.ts') },
            transcript_path: path.join(projDir, 'missing.jsonl'),
          },
          { AGS_HOOK_ENFORCE: '1', CLAUDE_PROJECT_DIR: projDir },
        );

        expect(result.code).toBe(0);
        expect(result.stderr).toContain('fail-open');
      });

      it('advisory mode ignores transcript state (exit 0, unchanged output)', () => {
        const target = path.join(projDir, 'src/app.ts');
        const transcript = writeTranscript([{ type: 'user' }]);

        const result = runHook(
          {
            tool_name: 'Edit',
            tool_input: { file_path: target },
            transcript_path: transcript,
          },
          {
            AGS_HOOK_ENFORCE: undefined,
            CLAUDE_PROJECT_DIR: projDir,
            AGS_POLICY_BYPASS: undefined,
          },
        );

        expect(result.code).toBe(0);
        expect(result.stdout).toContain('SKILL TRIGGER');
        expect(result.stderr).not.toContain('AGS BLOCKED');
        expect(result.stderr).not.toContain('fail-open');
      });

      describe('native-skill pointers', () => {
        const loadCall = (id: string, files: string[]) => ({
          type: 'assistant',
          message: {
            role: 'assistant',
            content: [
              {
                type: 'tool_use',
                id,
                name: 'mcp__agent-skills-standard__load_skills_for_files',
                input: { files },
              },
            ],
          },
        });
        const loadResult = (id: string, text: string) => ({
          type: 'user',
          message: {
            role: 'user',
            content: [
              {
                type: 'tool_result',
                tool_use_id: id,
                content: [{ type: 'text', text }],
              },
            ],
          },
        });
        const pointerText = (skill: string) =>
          `<!-- skill: typescript/ts-core | matched: file:**/*.ts; delivery: native-skill ${skill} -->`;
        const pointerTextFor = (why: string, skill: string) =>
          `<!-- skill: typescript/ts-core | matched: ${why}; delivery: native-skill ${skill} -->`;
        const skillUse = (skill: string) => ({
          type: 'assistant',
          message: {
            role: 'assistant',
            content: [
              {
                type: 'tool_use',
                id: 'toolu_skill',
                name: 'Skill',
                input: { skill },
              },
            ],
          },
        });
        const editInput = (target: string, transcript: string) => ({
          tool_name: 'Edit',
          tool_input: { file_path: target },
          transcript_path: transcript,
        });

        it('allows the edit when the pointed skill is invoked afterwards', () => {
          const target = path.join(projDir, 'src/app.ts');
          const transcript = writeTranscript([
            loadCall('toolu_load', ['src/app.ts']),
            loadResult('toolu_load', pointerText('typescript-ts-core')),
            skillUse('typescript-ts-core'),
          ]);

          const result = runHook(editInput(target, transcript), {
            AGS_HOOK_ENFORCE: '1',
            CLAUDE_PROJECT_DIR: projDir,
          });

          expect(result.code).toBe(0);
          expect(result.stderr).not.toContain('AGS BLOCKED');
        });

        it('blocks the edit when the pointed skill is never invoked', () => {
          const target = path.join(projDir, 'src/app.ts');
          const transcript = writeTranscript([
            loadCall('toolu_load', ['src/app.ts']),
            loadResult('toolu_load', pointerText('typescript-ts-core')),
          ]);

          const result = runHook(editInput(target, transcript), {
            AGS_HOOK_ENFORCE: '1',
            CLAUDE_PROJECT_DIR: projDir,
          });

          expect(result.code).toBe(2);
          expect(result.stderr).toContain('AGS BLOCKED');
          expect(result.stderr).toContain('typescript-ts-core');
          expect(result.stderr).toContain('Skill tool');
        });

        it('blocks when the invocation precedes the pointer', () => {
          const target = path.join(projDir, 'src/app.ts');
          const transcript = writeTranscript([
            skillUse('typescript-ts-core'),
            loadCall('toolu_load', ['src/app.ts']),
            loadResult('toolu_load', pointerText('typescript-ts-core')),
          ]);

          const result = runHook(editInput(target, transcript), {
            AGS_HOOK_ENFORCE: '1',
            CLAUDE_PROJECT_DIR: projDir,
          });

          expect(result.code).toBe(2);
          expect(result.stderr).toContain('typescript-ts-core');
        });

        it('blocks when a different skill is invoked', () => {
          const target = path.join(projDir, 'src/app.ts');
          const transcript = writeTranscript([
            loadCall('toolu_load', ['src/app.ts']),
            loadResult('toolu_load', pointerText('typescript-ts-core')),
            skillUse('typescript-language'),
          ]);

          const result = runHook(editInput(target, transcript), {
            AGS_HOOK_ENFORCE: '1',
            CLAUDE_PROJECT_DIR: projDir,
          });

          expect(result.code).toBe(2);
          expect(result.stderr).toContain('typescript-ts-core');
        });

        it('ignores a pointer returned by a call that did not cover this file', () => {
          const target = path.join(projDir, 'src/app.ts');
          const transcript = writeTranscript([
            loadCall('toolu_load', ['src/app.ts']),
            loadResult('toolu_load', 'plain rules body'),
            loadCall('toolu_other', ['src/readme.md']),
            loadResult('toolu_other', pointerText('typescript-ts-core')),
          ]);

          const result = runHook(editInput(target, transcript), {
            AGS_HOOK_ENFORCE: '1',
            CLAUDE_PROJECT_DIR: projDir,
          });

          expect(result.code).toBe(0);
          expect(result.stderr).not.toContain('AGS BLOCKED');
        });

        it('attributes each pointer by its own file glob in a two-file call', () => {
          const target = path.join(projDir, 'src/a.ts');
          const transcript = writeTranscript([
            loadCall('toolu_load', ['src/a.ts', 'src/b.dart']),
            loadResult(
              'toolu_load',
              [
                pointerText('typescript-ts-core'),
                '<!-- skill: flutter/ui | matched: file:**/*.dart; delivery: native-skill flutter-ui -->',
              ].join('\n'),
            ),
            skillUse('typescript-ts-core'),
          ]);

          const result = runHook(editInput(target, transcript), {
            AGS_HOOK_ENFORCE: '1',
            CLAUDE_PROJECT_DIR: projDir,
          });

          expect(result.code).toBe(0);
          expect(result.stderr).not.toContain('AGS BLOCKED');
        });

        it('requires only the pointers whose glob covers the edited file', () => {
          const target = path.join(projDir, 'src/a.ts');
          const transcript = writeTranscript([
            loadCall('toolu_load', ['src/a.ts', 'src/b.dart']),
            loadResult(
              'toolu_load',
              [
                pointerText('typescript-ts-core'),
                '<!-- skill: flutter/ui | matched: file:**/*.dart; delivery: native-skill flutter-ui -->',
              ].join('\n'),
            ),
          ]);

          const result = runHook(editInput(target, transcript), {
            AGS_HOOK_ENFORCE: '1',
            CLAUDE_PROJECT_DIR: projDir,
          });

          expect(result.code).toBe(2);
          expect(result.stderr).toContain('typescript-ts-core');
          expect(result.stderr).not.toContain('flutter-ui');
        });

        it('fails closed on a keyword pointer from a same-extension sibling edit', () => {
          const target = path.join(projDir, 'src/a.ts');
          const transcript = writeTranscript([
            loadCall('toolu_load', ['src/b.ts']),
            loadResult(
              'toolu_load',
              '<!-- skill: common/x | matched: keyword:jwt; delivery: native-skill common-x -->',
            ),
          ]);

          const result = runHook(editInput(target, transcript), {
            AGS_HOOK_ENFORCE: '1',
            CLAUDE_PROJECT_DIR: projDir,
          });

          expect(result.code).toBe(2);
          expect(result.stderr).toContain('common-x');
        });

        it('requires the pointer for a brace glob that covers the edited file', () => {
          const target = path.join(projDir, 'src/foo.test.ts');
          for (const why of ['file:**/*.test.{ts,tsx}', 'file:**/*.{ts,tsx}']) {
            const transcript = writeTranscript([
              loadCall('toolu_load', ['src/foo.test.ts']),
              loadResult(
                'toolu_load',
                pointerTextFor(why, 'typescript-ts-core'),
              ),
            ]);

            const result = runHook(editInput(target, transcript), {
              AGS_HOOK_ENFORCE: '1',
              CLAUDE_PROJECT_DIR: projDir,
            });

            expect(result.code, why).toBe(2);
            expect(result.stderr).toContain('typescript-ts-core');
          }
        });

        it('fails closed on a glob syntax the hook cannot evaluate', () => {
          const target = path.join(projDir, 'src/foo.test.ts');
          for (const why of ['file:**/*.[jt]s', 'file:**/*.@(ts|tsx)']) {
            const transcript = writeTranscript([
              loadCall('toolu_load', ['src/foo.test.ts']),
              loadResult(
                'toolu_load',
                pointerTextFor(why, 'typescript-ts-core'),
              ),
            ]);

            const result = runHook(editInput(target, transcript), {
              AGS_HOOK_ENFORCE: '1',
              CLAUDE_PROJECT_DIR: projDir,
            });

            expect(result.code, why).toBe(2);
          }
        });

        it('requires a composite pointer whose trigger covers the edited file', () => {
          const target = path.join(projDir, 'src/foo.test.ts');
          for (const files of [['src/foo.test.ts'], ['src/other.ts']]) {
            const transcript = writeTranscript([
              loadCall('toolu_load', files),
              loadResult(
                'toolu_load',
                [
                  '<!-- skill: typescript/typescript-language | matched: file:**/*.ts -->',
                  '<!-- skill: typescript/compound | matched: composite:via typescript/typescript-language; delivery: native-skill typescript-compound -->',
                ].join('\n'),
              ),
            ]);

            const result = runHook(editInput(target, transcript), {
              AGS_HOOK_ENFORCE: '1',
              CLAUDE_PROJECT_DIR: projDir,
            });

            expect(result.code, files.join(',')).toBe(2);
            expect(result.stderr).toContain('typescript-compound');
          }
        });

        it('requires a composite pointer whose trigger is missing from the result', () => {
          const target = path.join(projDir, 'src/foo.test.ts');
          const transcript = writeTranscript([
            loadCall('toolu_load', ['src/other.ts']),
            loadResult(
              'toolu_load',
              '<!-- skill: typescript/compound | matched: composite:via typescript/typescript-language; delivery: native-skill typescript-compound -->',
            ),
          ]);

          const result = runHook(editInput(target, transcript), {
            AGS_HOOK_ENFORCE: '1',
            CLAUDE_PROJECT_DIR: projDir,
          });

          expect(result.code).toBe(2);
          expect(result.stderr).toContain('typescript-compound');
        });

        it('does not require a composite pointer whose trigger glob misses the file', () => {
          const target = path.join(projDir, 'src/a.ts');
          const transcript = writeTranscript([
            loadCall('toolu_load', ['src/a.ts', 'src/b.dart']),
            loadResult(
              'toolu_load',
              [
                '<!-- skill: dart/base | matched: file:**/*.dart -->',
                '<!-- skill: flutter/ui | matched: composite:via dart/base; delivery: native-skill flutter-ui -->',
              ].join('\n'),
            ),
          ]);

          const result = runHook(editInput(target, transcript), {
            AGS_HOOK_ENFORCE: '1',
            CLAUDE_PROJECT_DIR: projDir,
          });

          expect(result.code).toBe(0);
          expect(result.stderr).not.toContain('AGS BLOCKED');
        });

        it('requires a keyword pointer when the call listed the exact file', () => {
          const target = path.join(projDir, 'src/a.ts');
          const transcript = writeTranscript([
            loadCall('toolu_load', ['src/a.ts']),
            loadResult(
              'toolu_load',
              '<!-- skill: common/x | matched: keyword:jwt; delivery: native-skill common-x -->',
            ),
          ]);

          const result = runHook(editInput(target, transcript), {
            AGS_HOOK_ENFORCE: '1',
            CLAUDE_PROJECT_DIR: projDir,
          });

          expect(result.code).toBe(2);
          expect(result.stderr).toContain('common-x');
        });

        it('fails closed on an unparseable match reason', () => {
          const target = path.join(projDir, 'src/a.ts');
          const transcript = writeTranscript([
            loadCall('toolu_load', ['src/b.ts']),
            loadResult(
              'toolu_load',
              '<!-- skill: common/x | matched: voodoo:x; delivery: native-skill common-x -->',
            ),
          ]);

          const result = runHook(editInput(target, transcript), {
            AGS_HOOK_ENFORCE: '1',
            CLAUDE_PROJECT_DIR: projDir,
          });

          expect(result.code).toBe(2);
          expect(result.stderr).toContain('common-x');
        });

        it('skips a malformed transcript line between the pointer and the invocation', () => {
          const target = path.join(projDir, 'src/app.ts');
          const transcript = writeTranscript([
            loadCall('toolu_load', ['src/app.ts']),
            loadResult('toolu_load', pointerText('typescript-ts-core')),
            '{"type":"assistant","message":',
            skillUse('typescript-ts-core'),
          ]);

          const result = runHook(editInput(target, transcript), {
            AGS_HOOK_ENFORCE: '1',
            CLAUDE_PROJECT_DIR: projDir,
          });

          expect(result.code).toBe(0);
          expect(result.stderr).not.toContain('AGS BLOCKED');
        });

        it('does not accept a truncated invocation line as satisfaction', () => {
          const target = path.join(projDir, 'src/app.ts');
          const transcript = writeTranscript([
            loadCall('toolu_load', ['src/app.ts']),
            loadResult('toolu_load', pointerText('typescript-ts-core')),
            '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Skill","input":{"skill":"typescript-ts-core"}',
          ]);

          const result = runHook(editInput(target, transcript), {
            AGS_HOOK_ENFORCE: '1',
            CLAUDE_PROJECT_DIR: projDir,
          });

          expect(result.code).toBe(2);
          expect(result.stderr).toContain('typescript-ts-core');
        });

        it('ignores pointers in advisory mode', () => {
          const target = path.join(projDir, 'src/app.ts');
          const transcript = writeTranscript([
            loadCall('toolu_load', ['src/app.ts']),
            loadResult('toolu_load', pointerText('typescript-ts-core')),
          ]);

          const result = runHook(editInput(target, transcript), {
            AGS_HOOK_ENFORCE: undefined,
            CLAUDE_PROJECT_DIR: projDir,
            AGS_POLICY_BYPASS: undefined,
          });

          expect(result.code).toBe(0);
          expect(result.stderr).not.toContain('AGS BLOCKED');
        });
      });
    });

    describe('harness path precedence', () => {
      let projDir: string;

      beforeEach(async () => {
        projDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hook-harness-'));
      });

      afterEach(async () => {
        await fs.remove(projDir);
      });

      it('blocks a secret inside a skipped harness dir (.github)', () => {
        const result = runHook(
          {
            tool_name: 'Edit',
            tool_input: {
              file_path: path.join(projDir, '.github/credentials.json'),
            },
          },
          { AGS_HOOK_ENFORCE: '1', CLAUDE_PROJECT_DIR: projDir },
        );

        expect(result.code).toBe(2);
        expect(result.stderr).toContain('[AGS BLOCKED] Refusing to edit');
      });

      it('blocks a .env inside .claude when enforced', () => {
        const result = runHook(
          {
            tool_name: 'Write',
            tool_input: { file_path: path.join(projDir, '.claude/.env') },
          },
          { AGS_HOOK_ENFORCE: '1', CLAUDE_PROJECT_DIR: projDir },
        );

        expect(result.code).toBe(2);
        expect(result.stderr).toContain('[AGS BLOCKED] Refusing to edit');
      });

      it('skips the transcript gate for harness files with no transcript call', () => {
        const result = runHook(
          {
            tool_name: 'Edit',
            tool_input: {
              file_path: path.join(projDir, '.github/workflows/ci.yml'),
            },
          },
          { AGS_HOOK_ENFORCE: '1', CLAUDE_PROJECT_DIR: projDir },
        );

        expect(result.code).toBe(0);
        expect(result.stdout).not.toContain('SKILL TRIGGER');
        expect(result.stderr).not.toContain('fail-open');
        expect(result.stderr).not.toContain('AGS BLOCKED');
      });

      it('lets a policy block rule protect a harness path', async () => {
        await fs.ensureDir(path.join(projDir, '.ags'));
        await fs.writeJson(path.join(projDir, '.ags/policy.json'), {
          schema_version: 1,
          rules: [
            {
              id: 'harness-block',
              kind: 'protected_path',
              paths: ['.github/**'],
              action: 'block',
              reason: 'Harness config is generated',
            },
          ],
        });

        const result = runHook(
          {
            tool_name: 'Edit',
            tool_input: {
              file_path: path.join(projDir, '.github/workflows/ci.yml'),
            },
          },
          { AGS_HOOK_ENFORCE: '1', CLAUDE_PROJECT_DIR: projDir },
        );

        expect(result.code).toBe(2);
        expect(result.stderr).toContain(
          '[AGS BLOCKED] harness-block: Harness config is generated',
        );
      });
    });
  });
});

describe('native-pointer file-glob parity with the MCP matcher', () => {
  const repoRoot = (() => {
    let dir = process.cwd();
    for (let i = 0; i < 6; i++) {
      if (
        fs.existsSync(path.join(dir, 'skills')) &&
        fs.existsSync(path.join(dir, 'mcp'))
      ) {
        return dir;
      }
      dir = path.dirname(dir);
    }
    throw new Error('repository root not found from the test cwd');
  })();

  /**
   * The hook is a dependency-free script, so its helpers are extracted from
   * the embedded source instead of imported. `matchesPattern` and the pointer
   * layer are the two slices the pointer coverage decision uses.
   */
  interface HookPointerHelpers {
    fileGlobRequires: (glob: string, target: string) => boolean;
    markerRequires: (
      entry: { query: string; why: string; name: string | null },
      byQuery: Record<
        string,
        { query: string; why: string; name: string | null }
      >,
      target: string,
      seen: Record<string, boolean>,
    ) => boolean;
  }

  function hookPointerHelpers(): HookPointerHelpers {
    const matcherSource = UNIVERSAL_SKILL_LOADER_JS.slice(
      UNIVERSAL_SKILL_LOADER_JS.indexOf('function normalizePath'),
      UNIVERSAL_SKILL_LOADER_JS.indexOf('let input ='),
    );
    const pointerSource = UNIVERSAL_SKILL_LOADER_JS.slice(
      UNIVERSAL_SKILL_LOADER_JS.indexOf('function skillMarkers'),
      UNIVERSAL_SKILL_LOADER_JS.indexOf('// null = unusable transcript'),
    );
    const factory = new Function(
      `${matcherSource}\n${pointerSource}\nreturn { fileGlobRequires, markerRequires };`,
    );
    return factory() as HookPointerHelpers;
  }

  /** `triggers.files` globs from every shipped SKILL.md frontmatter. */
  function shippedFileGlobs(): string[] {
    const globs = new Set<string>();
    const skillsRoot = path.join(repoRoot, 'skills');
    for (const entry of fs.readdirSync(skillsRoot, { recursive: true })) {
      const name = String(entry);
      if (!name.endsWith('SKILL.md')) continue;
      const text = fs.readFileSync(path.join(skillsRoot, name), 'utf8');
      if (!text.startsWith('---')) continue;
      const end = text.indexOf('\n---', 3);
      if (end === -1) continue;
      const lines = text.slice(3, end).split('\n');
      let inFiles = false;
      for (const line of lines) {
        if (/^\s+files:\s*$/.test(line)) {
          inFiles = true;
          continue;
        }
        if (!inFiles) continue;
        const item = /^\s*-\s+(.+?)\s*$/.exec(line);
        if (!item) {
          inFiles = false;
          continue;
        }
        globs.add(item[1].replace(/^['"]|['"]$/g, ''));
      }
    }
    return [...globs].sort();
  }

  const samplePaths = [
    'src/foo.test.ts',
    'src/foo.test.tsx',
    'src/foo.test.jsx',
    'src/foo.ts',
    'src/foo.tsx',
    'src/a/b/c.test.tsx',
    'steps/checkout.ts',
    'tests/unit/foo.ts',
    'cypress/e2e/login.cy.ts',
    'jest.config.js',
    'jest.config.ts',
    'next.config.mjs',
    'package.json',
    'README.md',
    'docs/readme.md',
    '.eslintrc.json',
    '.github/workflows/ci.yml',
    '.claude/skills/x/SKILL.md',
    'src/.hidden/x.ts',
    'app/page.tsx',
    'app/api/route.ts',
    'public/logo.svg',
    'src/styles/global.css',
    'Makefile',
    'src/data.json',
    'test/foo.spec.ts',
    'src/components/Button.test.tsx',
    'server/index.js',
    'scripts/tool.mjs',
    'src/foo.test.go',
    'internal/gen/x.go',
    'src/foo.d.ts',
  ];

  it('reads the shipped globs including brace alternation', () => {
    const globs = shippedFileGlobs();
    expect(globs.length).toBeGreaterThan(100);
    expect(globs).toContain('**/*.test.{ts,tsx}');
  });

  it('agrees with minimatch(matchBase) and never reports a match as uncovered', () => {
    const requireFromRepo = createRequire(
      path.join(repoRoot, 'mcp/package.json'),
    );
    const { minimatch } = requireFromRepo('minimatch') as {
      minimatch: (
        target: string,
        glob: string,
        opts: { matchBase: boolean },
      ) => boolean;
    };
    const { fileGlobRequires: hookRequires } = hookPointerHelpers();
    const failures: string[] = [];

    for (const glob of shippedFileGlobs()) {
      for (const target of samplePaths) {
        if (!minimatch(target, glob, { matchBase: true })) continue;
        // Fail closed is allowed; "not covering" on a real match is a bypass.
        if (hookRequires(glob, target) !== true) {
          failures.push(`${glob} must cover ${target}`);
        }
      }
    }

    expect(failures).toEqual([]);
  });

  it('does not require a brace or literal glob that misses the edited file', () => {
    const { fileGlobRequires } = hookPointerHelpers();
    // Negative rows: an always-true hook would satisfy the parity test above.
    expect(fileGlobRequires('**/*.dart', 'src/a.ts')).toBe(false);
    expect(fileGlobRequires('**/*.test.{ts,tsx}', 'src/a.ts')).toBe(false);
    expect(fileGlobRequires('**/*.{dart,kt}', 'src/a.ts')).toBe(false);
    expect(fileGlobRequires('**/*.ts', 'src/a.ts')).toBe(true);
  });

  it('does not require a composite pointer whose trigger glob misses the file', () => {
    const { markerRequires } = hookPointerHelpers();
    const trigger = {
      query: 'flutter/flutter-core',
      why: 'file:**/*.dart',
      name: null,
    };
    const composite = {
      query: 'flutter/flutter-ui',
      why: 'composite:via flutter/flutter-core',
      name: 'flutter-flutter-ui',
    };
    const byQuery = {
      'flutter/flutter-core': trigger,
      'flutter/flutter-ui': composite,
    };

    expect(
      markerRequires(composite, byQuery, 'src/a.ts', {
        'flutter/flutter-ui': true,
      }),
    ).toBe(false);
    // The same composite applies when its trigger does cover the file.
    expect(
      markerRequires(composite, byQuery, 'lib/main.dart', {
        'flutter/flutter-ui': true,
      }),
    ).toBe(true);
  });
});
