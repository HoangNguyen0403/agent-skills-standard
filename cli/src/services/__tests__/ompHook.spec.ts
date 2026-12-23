import { createRequire } from 'node:module';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { renderOmpHook } from '../hooks/ompHook';

type HookModule = ((pi: unknown) => void) & {
  checkPassed: (check: string, run: unknown, pkg: unknown) => boolean;

  checked: (
    rule: unknown,
    edits: unknown[],
    runs: unknown[],
    pkg: unknown,
  ) => boolean;
  isRuleLoaded: (branch: unknown[]) => boolean;
  records: (
    branch: unknown[],
    root: string,
  ) => {
    edits: Array<{ at: number; path: string }>;
    runs: Array<{ at: number; command: string; result: unknown }>;
  };
  matches: (pattern: string, file: string) => boolean;
  changedPaths: (
    details: unknown,
    root: string,
    toolName: string,
    isError?: boolean,
    skip?: boolean,
  ) => string[];
  hasNotVerified: (text: string, command: string) => boolean;
};
const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(
    temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function loadHook(): Promise<HookModule> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ags-omp-hook-'));
  temporary.push(dir);
  const file = path.join(dir, 'ags.js');
  await writeFile(file, renderOmpHook('1.0.0', 'test'));
  return createRequire(file)(file) as HookModule;
}

describe('OMP hook check matching', () => {
  it.each([
    [
      'extra args',
      'pnpm --filter ./cli exec vitest run',
      'pnpm --filter ./cli exec vitest run HookService',
      {},
      true,
    ],
    [
      'script one level deep',
      'pnpm validate',
      'pnpm validate',
      { scripts: { validate: 'node scripts/validate.js' } },
      true,
    ],
    [
      'leading environment',
      'pnpm validate',
      'CI=1 pnpm validate',
      { scripts: { validate: 'node scripts/validate.js' } },
      true,
    ],
    [
      'cd and rtk',
      'pnpm validate',
      'cd cli && rtk pnpm validate',
      { scripts: { validate: 'node scripts/validate.js' } },
      true,
    ],
    [
      'time and timeout',
      'pnpm validate',
      'time timeout 10 pnpm validate',
      { scripts: { validate: 'node scripts/validate.js' } },
      true,
    ],
    [
      'time portability option preserves check detection',
      'pnpm validate',
      'time -p pnpm validate',
      {},
      true,
    ],
    [
      'time portability option does not hide exec',
      'pnpm validate',
      'time -p exec pnpm validate && pnpm validate',
      {},
      false,
    ],
    [
      'command prefix preserves check detection',
      'pnpm validate',
      'command -v pnpm && pnpm validate',
      {},
      true,
    ],
    [
      'source and set preserve check detection',
      'pnpm validate',
      'source .venv/bin/activate && set -e && pnpm validate',
      {},
      true,
    ],
    [
      'cd and test preserve check detection',
      'pnpm validate',
      'cd x && test -f a && pnpm validate',
      {},
      true,
    ],
    [
      'exit hides a later check',
      'pnpm validate',
      'exit 0 && pnpm validate',
      {},
      false,
    ],
    [
      'exec hides a later check',
      'pnpm validate',
      'exec true && pnpm validate',
      {},
      false,
    ],
    [
      'assignment and exec hide a later check',
      'pnpm validate',
      'X=1 exec true && pnpm validate',
      {},
      false,
    ],
    [
      'time and exit hide a later check',
      'pnpm validate',
      'time exit 0 && pnpm validate',
      {},
      false,
    ],
    [
      'eval hides a later check',
      'pnpm validate',
      'eval "exit 0" && pnpm validate',
      {},
      false,
    ],
    [
      'command and exit hide a later check',
      'pnpm validate',
      'command exit 0 && pnpm validate',
      {},
      false,
    ],
    [
      'builtin and exit hide a later check',
      'pnpm validate',
      'builtin exit && pnpm validate',
      {},
      false,
    ],
    [
      'trap hides a later check',
      'pnpm validate',
      'trap "exit 0" EXIT && pnpm validate',
      {},
      false,
    ],
    [
      'hash hides a later check',
      'pnpm validate',
      'hash -p /usr/bin/true pnpm && pnpm validate',
      {},
      false,
    ],
    [
      'negated exit hides a later check',
      'pnpm validate',
      '! exit 0 && pnpm validate',
      {},
      false,
    ],
    [
      'doubly negated exit hides a later check',
      'pnpm validate',
      '! ! exit 0 && pnpm validate',
      {},
      false,
    ],
    [
      'quoted exit hides a later check',
      'pnpm validate',
      '"exit" 0 && pnpm validate',
      {},
      false,
    ],
    [
      'negated unrelated command preserves check detection',
      'pnpm validate',
      '! grep x a.ts && pnpm validate',
      {},
      true,
    ],
    [
      'quoted arguments',
      'node --import tsx --test',
      'node --import tsx --test "scripts/test file.ts"',
      {},
      true,
    ],
    ['pipe is unclear', 'pnpm validate', 'pnpm validate | tail', {}, false],
    ['OR is unclear', 'pnpm validate', 'pnpm validate || true', {}, false],
    [
      'semicolon is unclear',
      'pnpm validate',
      'pnpm validate; echo done',
      {},
      false,
    ],
    ['background is unclear', 'pnpm validate', 'pnpm validate &', {}, false],
    ['failed command', 'pnpm validate', 'pnpm validate', {}, false, true],
    [
      'same-prefix longer command',
      'pnpm validate',
      'pnpm validate:all',
      {},
      false,
    ],
    [
      'newline then another command',
      'pnpm validate',
      'pnpm validate\necho done',
      {},
      false,
    ],
    ['negated check', 'pnpm validate', '! pnpm validate', {}, false],
    [
      'conditional check',
      'pnpm validate',
      'if pnpm validate; then echo yes; fi',
      {},
      false,
    ],
    ['quoted check', 'pnpm validate', 'echo "pnpm validate"', {}, false],
    ['commented check', 'pnpm validate', '# pnpm validate', {}, false],
    [
      'check hidden after inline comment',
      'pnpm validate',
      'true # x && pnpm validate',
      {},
      false,
    ],
    [
      'script hides result',
      'pnpm validate',
      'pnpm validate',
      { scripts: { validate: 'vitest run || true' } },
      false,
    ],
    [
      'script pipes result',
      'pnpm validate',
      'pnpm validate',
      { scripts: { validate: 'vitest run | cat' } },
      false,
    ],
    [
      'node reporter is not node test',
      'node --test',
      'node --test-reporter=tap',
      {},
      false,
    ],
  ])('%s', async (_name, check, command, pkg, expected, isError = false) => {
    const hook = await loadHook();
    expect(hook.checkPassed(check, { command, isError }, pkg)).toBe(expected);
  });

  it.each([
    [{ path: '/project/a.ts' }, '/project', 'edit', ['a.ts']],
    [
      {
        perFileResults: [
          { path: '/project/a.ts', op: 'edit' },
          { path: '/project/b.ts', op: 'write' },
        ],
      },
      '/project',
      'edit',
      ['a.ts', 'b.ts'],
    ],
    [
      {
        rejected: ['blocked'],
        perFileResults: [
          { path: '/project/a.ts', op: 'delete' },
          { path: '/project/b.ts', op: 'move' },
        ],
      },
      '/project',
      'edit',
      ['a.ts', 'b.ts'],
      true,
    ],
  ])(
    'collects paths changed by edit results',
    async (details, root, tool, expected, isError = false) => {
      const hook = await loadHook();
      expect(hook.changedPaths(details, root, tool, isError)).toEqual(expected);
    },
  );

  it('does not count a running async check as passed', async () => {
    const hook = await loadHook();
    expect(
      hook.checkPassed(
        'node --test',
        {
          command: 'node --test',
          isError: false,
          async: { state: 'running', jobId: 'job-1', type: 'bash' },
        },
        {},
      ),
    ).toBe(false);
  });

  it('does not treat an async check result as newer than an intervening edit', async () => {
    const hook = await loadHook();
    const branch = [
      {
        type: 'message',
        message: {
          role: 'assistant',
          content: [
            {
              type: 'toolCall',
              id: 'bash-1',
              name: 'bash',
              arguments: { command: 'node --test' },
            },
          ],
        },
      },
      {
        type: 'message',
        message: {
          role: 'toolResult',
          toolCallId: 'bash-1',
          isError: false,
          details: {
            async: { state: 'running', jobId: 'job-1', type: 'bash' },
          },
        },
      },
      {
        type: 'message',
        message: {
          role: 'assistant',
          content: [
            {
              type: 'toolCall',
              id: 'edit-1',
              name: 'edit',
              arguments: { input: '' },
            },
          ],
        },
      },
      {
        type: 'message',
        message: {
          role: 'toolResult',
          toolCallId: 'edit-1',
          isError: false,
          details: { path: '/project/skills/a/SKILL.md' },
        },
      },
      {
        type: 'custom_message',
        customType: 'async-result',
        details: { jobs: [{ jobId: 'job-1', status: 'completed' }] },
      },
    ];
    const { edits, runs } = hook.records(branch, '/project');
    const rule = { checks: ['node --test'], when_changed: ['skills/**'] };
    expect(edits).toEqual([{ at: 3, path: 'skills/a/SKILL.md' }]);
    expect(runs).toEqual([
      {
        at: 0,
        command: 'node --test',
        result: { jobId: 'job-1', status: 'completed' },
      },
    ]);
    expect(hook.checked(rule, edits, runs, {})).toBe(false);
  });

  it('counts only successful loader tool calls as rule loading', async () => {
    const hook = await loadHook();
    const branch = (isError: boolean) => [
      {
        type: 'message',
        message: {
          role: 'assistant',
          content: [
            {
              type: 'toolCall',
              id: 'load-1',
              name: 'get_skill',
              arguments: { category: 'common', name: 'common-tdd' },
            },
          ],
        },
      },
      {
        type: 'message',
        message: { role: 'toolResult', toolCallId: 'load-1', isError },
      },
    ];
    expect(hook.isRuleLoaded(branch(false))).toBe(true);
    expect(hook.isRuleLoaded(branch(true))).toBe(false);
    expect(
      hook.isRuleLoaded([
        {
          type: 'message',
          message: { role: 'user', content: 'load_skills_for_files' },
        },
      ]),
    ).toBe(false);
    const shellBranch = (command: string, isError = false) => [
      {
        type: 'message',
        message: {
          role: 'assistant',
          content: [
            {
              type: 'toolCall',
              id: 'shell-1',
              name: 'bash',
              arguments: { command },
            },
          ],
        },
      },
      {
        type: 'message',
        message: { role: 'toolResult', toolCallId: 'shell-1', isError },
      },
    ];
    expect(
      hook.isRuleLoaded(
        shellBranch(
          'mcp-agent_skills_standard load_skills_for_files --files src/a.ts',
        ),
      ),
    ).toBe(true);
    expect(
      hook.isRuleLoaded(
        shellBranch('echo "mcp-agent_skills_standard load_skills_for_files"'),
      ),
    ).toBe(false);
    expect(
      hook.isRuleLoaded(
        shellBranch(
          'mcp-agent_skills_standard load_skills_for_files --files src/a.ts',
          true,
        ),
      ),
    ).toBe(false);
  });

  it('matches NOT VERIFIED only when its label and markdown command are present', async () => {
    const hook = await loadHook();
    expect(
      hook.hasNotVerified('pnpm validate, all green', 'pnpm validate'),
    ).toBe(false);
    expect(
      hook.hasNotVerified(
        '- **NOT VERIFIED: `pnpm validate`**, because skipped',
        'pnpm validate',
      ),
    ).toBe(true);
    expect(
      hook.hasNotVerified(
        'NOT VERIFIED: `pnpm --filter ./cli exec vitest run`',
        'pnpm --filter ./cli exec vitest run',
      ),
    ).toBe(true);
  });

  it('recognizes successful MCP loader calls across servers, shell forms, and eval code', async () => {
    const hook = await loadHook();
    const toolBranch = (name: string, isError = false) => [
      {
        type: 'message',
        message: {
          role: 'assistant',
          content: [{ type: 'toolCall', id: 'loader', name, arguments: {} }],
        },
      },
      {
        type: 'message',
        message: { role: 'toolResult', toolCallId: 'loader', isError },
      },
    ];
    expect(
      hook.isRuleLoaded(toolBranch('mcp__ags_load_skills_for_files')),
    ).toBe(true);
    const shellBranch = (command: string) => [
      {
        type: 'message',
        message: {
          role: 'assistant',
          content: [
            {
              type: 'toolCall',
              id: 'shell',
              name: 'bash',
              arguments: { command },
            },
          ],
        },
      },
      {
        type: 'message',
        message: { role: 'toolResult', toolCallId: 'shell', isError: false },
      },
    ];
    expect(
      hook.isRuleLoaded(
        shellBranch(
          'mcp__agent_skills_standard_load_skills_for_files --files src/a.ts',
        ),
      ),
    ).toBe(true);
    expect(
      hook.isRuleLoaded(
        shellBranch(
          'cd . && mcp-agent_skills_standard load_skills_for_files --files src/a.ts',
        ),
      ),
    ).toBe(true);
    expect(
      hook.isRuleLoaded(shellBranch('mcp__ags_load_skills_for_files --help')),
    ).toBe(false);
    const evalBranch = (code: string) => [
      {
        type: 'message',
        message: {
          role: 'assistant',
          content: [
            { type: 'toolCall', id: 'eval', name: 'eval', arguments: { code } },
          ],
        },
      },
      {
        type: 'message',
        message: { role: 'toolResult', toolCallId: 'eval', isError: false },
      },
    ];
    expect(
      hook.isRuleLoaded(
        evalBranch(
          'const result = await tool.mcp__ags_load_skills_for_files({});',
        ),
      ),
    ).toBe(true);
    expect(
      hook.isRuleLoaded(
        evalBranch('const result = await agent_skills_standard.get_skill({});'),
      ),
    ).toBe(true);
    expect(
      hook.isRuleLoaded(
        evalBranch('console.log("mcp__ags_load_skills_for_files")'),
      ),
    ).toBe(false);
  });

  it('requires a passing run after the latest matching edit', async () => {
    const hook = await loadHook();
    const rule = { checks: ['pnpm validate'], when_changed: ['skills/**'] };
    const pkg = { scripts: { validate: 'node scripts/validate.js' } };
    const edits = [{ at: 4, path: 'skills/a/SKILL.md' }];
    expect(
      hook.checked(
        rule,
        edits,
        [{ at: 2, command: 'pnpm validate', result: { isError: false } }],
        pkg,
      ),
    ).toBe(false);
    expect(
      hook.checked(
        rule,
        edits,
        [{ at: 5, command: 'pnpm validate', result: { isError: false } }],
        pkg,
      ),
    ).toBe(true);
    expect(
      hook.checked(
        rule,
        [...edits, { at: 6, path: 'skills/a/SKILL.md' }],
        [{ at: 5, command: 'pnpm validate', result: { isError: false } }],
        pkg,
      ),
    ).toBe(false);
    expect(
      hook.checked(
        rule,
        edits,
        [
          { at: 5, command: 'pnpm validate', result: { isError: false } },
          { at: 7, command: 'pnpm validate', result: { isError: true } },
        ],
        pkg,
      ),
    ).toBe(false);
  });

  it('returns the matching rule hint together with the first rule-load reminder', async () => {
    const hook = await loadHook();
    const root = await mkdtemp(path.join(os.tmpdir(), 'ags-omp-hint-'));
    temporary.push(root);
    await (
      await import('node:fs/promises')
    ).mkdir(path.join(root, '.ags'), { recursive: true });
    await writeFile(
      path.join(root, '.ags/policy.json'),
      JSON.stringify({
        schema_version: 1,
        rules: [
          {
            id: 'skill-validate',
            kind: 'required_check',
            when_changed: ['skills/**'],
            checks: ['pnpm validate'],
            action: 'block',
            reason: 'Skills must stay valid.',
          },
        ],
      }),
    );
    const branch: unknown[] = [
      {
        type: 'message',
        message: {
          role: 'assistant',
          content: [
            { type: 'toolCall', id: 'edit-1', name: 'edit', arguments: {} },
          ],
        },
      },
      {
        type: 'message',
        message: {
          role: 'toolResult',
          toolCallId: 'edit-1',
          isError: false,
          details: { path: path.join(root, 'skills/a/SKILL.md') },
        },
      },
    ];
    const handlers = new Map<string, (event: never, ctx: never) => unknown>();
    const messages: unknown[] = [];
    const pi = {
      on(name: string, handler: (event: never, ctx: never) => unknown) {
        handlers.set(name, handler);
      },
      appendEntry(customType: string, data: unknown) {
        branch.push({ customType, data });
      },
      async sendMessage(message: unknown) {
        messages.push(message);
      },
    };
    expect(hook.matches('skills/**', 'skills/a/SKILL.md')).toBe(true);
    expect(
      hook.changedPaths(
        { path: path.join(root, 'skills/a/SKILL.md') },
        root,
        'edit',
        false,
        false,
      ),
    ).toEqual(['skills/a/SKILL.md']);
    expect(hook.isRuleLoaded(branch)).toBe(false);
    hook(pi as never);
    expect(handlers.has('tool_result')).toBe(true);
    const result = (await handlers.get('tool_result')?.(
      {
        toolName: 'edit',
        isError: false,
        details: { path: path.join(root, 'skills/a/SKILL.md') },
      } as never,
      { cwd: root, sessionManager: { getBranch: () => branch } } as never,
    )) as { additionalContext?: string };
    expect(messages).toEqual([]);
    expect(
      branch.filter((entry) =>
        ['ags-check-hint', 'ags-reminder-shown'].includes(
          (entry as { customType?: string }).customType || '',
        ),
      ),
    ).toHaveLength(2);
    expect(result.additionalContext).toContain(
      'call load_skills_for_files(files=["skills/a/SKILL.md"]) on the agent-skills-standard MCP server',
    );
    expect(result.additionalContext).toContain(
      'run `pnpm validate` without a pipe before you finish. Skills must stay valid.',
    );
    expect(
      branch.filter(
        (entry) =>
          (entry as { customType?: string }).customType === 'ags-check-hint',
      ),
    ).toHaveLength(1);
    const repeated = await handlers.get('tool_result')?.(
      {
        toolName: 'edit',
        isError: false,
        details: { path: path.join(root, 'skills/a/SKILL.md') },
      } as never,
      { cwd: root, sessionManager: { getBranch: () => branch } } as never,
    );
    expect(repeated).toBeUndefined();
    expect(
      branch.filter(
        (entry) =>
          (entry as { customType?: string }).customType === 'ags-check-hint',
      ),
    ).toHaveLength(1);
  });

  it('does nothing for missing policy or no matching rule and warns once on invalid policy or a throwing handler', async () => {
    const hook = await loadHook();
    const runStop = async (policy: string | undefined, shouldThrow = false) => {
      const root = await mkdtemp(path.join(os.tmpdir(), 'ags-omp-stop-'));
      temporary.push(root);
      if (policy !== undefined) {
        await (
          await import('node:fs/promises')
        ).mkdir(path.join(root, '.ags'), { recursive: true });
        await writeFile(path.join(root, '.ags/policy.json'), policy);
      }
      const handlers = new Map<string, (event: never, ctx: never) => unknown>();
      const messages: unknown[] = [],
        warnings: string[] = [];
      const pi = {
        on(name: string, handler: (event: never, ctx: never) => unknown) {
          handlers.set(name, handler);
        },
        appendEntry() {},
        async sendMessage(message: unknown) {
          messages.push(message);
        },
        logger: {
          warn(message: string) {
            warnings.push(message);
          },
        },
      };
      hook(pi as never);
      const getBranch = () => {
        if (shouldThrow) throw new Error('branch unavailable');
        return [];
      };
      await handlers.get('session_stop')?.(
        undefined as never,
        { cwd: root, sessionManager: { getBranch } } as never,
      );
      return { messages, warnings };
    };
    expect(await runStop(undefined)).toEqual({ messages: [], warnings: [] });
    expect(
      await runStop(JSON.stringify({ schema_version: 1, rules: [] })),
    ).toEqual({ messages: [], warnings: [] });
    expect((await runStop('{')).warnings).toHaveLength(1);
    expect(
      (await runStop(JSON.stringify({ schema_version: 1, rules: [] }), true))
        .warnings,
    ).toHaveLength(1);
  });
});
