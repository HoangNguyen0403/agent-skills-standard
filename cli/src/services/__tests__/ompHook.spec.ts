import { createRequire } from 'node:module';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { renderOmpHook } from '../hooks/ompHook';

type HookModule = ((pi: unknown) => void) & {
  checkPassed: (check: string, run: unknown, root: string) => boolean;
  checkPassedAfter: (
    rule: unknown,
    command: string,
    edits: unknown[],
    runs: unknown[],
    root: string,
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

/** One tool call and one tool result, as OMP writes them into a session. */
const toolCall = (id: string, name: string, args: object = {}) => ({
  type: 'message',
  message: {
    role: 'assistant',
    content: [{ type: 'toolCall', id, name, arguments: args }],
  },
});
const toolResult = (toolCallId: string, more: object = {}) => ({
  type: 'message',
  message: { role: 'toolResult', toolCallId, isError: false, ...more },
});
/** A project with these rules and a running session. The hook adds its entries to the session, as in OMP. */
async function policySession(rules: unknown[]) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ags-omp-policy-'));
  temporary.push(root);
  for (const dir of ['.ags', 'src', 'docs']) await mkdir(path.join(root, dir));
  await writeFile(
    path.join(root, '.ags/policy.json'),
    JSON.stringify({ schema_version: 1, rules }),
  );
  type Entry = { type: string; [key: string]: unknown };
  const branch: Entry[] = [];
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  (await loadHook())({
    on: (name: string, handler: (event: unknown, ctx: unknown) => unknown) =>
      handlers.set(name, handler),
    appendEntry: (customType: string, data: unknown) =>
      branch.push({ type: 'custom', customType, data }),
    sendMessage: async (message: object) =>
      branch.push({ type: 'custom_message', ...message }),
  });
  const addTool = (name: string, args: object, result: object) => {
    const id = `call-${branch.length}`;
    branch.push(toolCall(id, name, args), toolResult(id, result));
  };
  return {
    root,
    call: addTool,
    edit: (file: string) =>
      addTool('edit', {}, { details: { path: path.join(root, file) } }),
    run: (command: string, isError = false) =>
      addTool('bash', { command }, { isError }),
    stop: async (text = 'Done.') => {
      const content = [{ type: 'text', text }];
      branch.push({ type: 'message', message: { role: 'assistant', content } });
      const sessionManager = { getBranch: () => branch };
      return (await handlers.get('session_stop')?.(
        {},
        { cwd: root, sessionManager },
      )) as { continue: boolean; additionalContext: string } | undefined;
    },
    records: () =>
      branch
        .filter((entry) => entry.type === 'custom')
        .map((entry) => entry.data),
    messages: () =>
      branch
        .filter((entry) => entry.type === 'custom_message')
        .map((entry) => entry.content),
  };
}
const rule = (
  id: string | undefined,
  checks: string | string[],
  action = 'block',
) => ({
  id,
  kind: 'required_check',
  when_changed: ['src/**'],
  checks: [checks].flat(),
  action,
  reason: 'Add your test files.',
});

describe('OMP hook check matching', () => {
  // prettier-ignore
  it.each([
    ['extra args', 'pnpm --filter ./cli exec vitest run', 'pnpm --filter ./cli exec vitest run HookService', true],
    ['pytest parallel workers still run', 'pytest', 'pytest -n 4', true],
    ['npm extra args still run', 'npm test', 'npm test -- --ci', true],
    ['npm forwarded help is not a preview', 'npm test', 'npm test -- --help', true],
    ['make targets after the terminator are not flags', 'make verify-x', 'make verify-x -- --just-print', true],
    ['make non-preview environment flags still run', 'make verify-x', 'MAKEFLAGS=k make verify-x', true],
    ['grep short option values are not preview flags', 'grep -F -e usage', 'grep -F -e usage -e --help README.md', true],
    ['grep long option values are not preview flags', 'grep --regexp usage', 'grep --regexp usage --regexp --help README.md', true],
    ['cargo test harness args are not preview flags', 'cargo test', 'cargo test -- --nocapture', true],
    ['make job count still runs', 'make verify-x', 'make verify-x -j4', true],
    ['make bare job option does not hide dry run', 'make verify-x', 'make verify-x -j -n', false],
    ['make variable still runs', 'make verify-x', 'make verify-x V=1', true],
    ['make attached file value is not a short flag', 'make verify-x', 'make verify-x -ftnq.mk', true],
    ['make attached directory value is not a short flag', 'make verify-x', 'make verify-x -Cbuild', true],
    ['make long option with value still runs', 'make verify-x', 'make verify-x --file=tnq.mk', true],
    ['gmake attached file value is not a short flag', 'gmake verify-x', 'gmake verify-x -ftnq.mk', true],
    ['declared dry run still matches', 'make -n verify-x', 'make -n verify-x V=1', true],
    ['make dry run does not count', 'make verify-x', 'make verify-x -n', false],
    ['make just print does not count', 'make verify-x', 'make verify-x --just-print', false],
    ['make dry run long option does not count', 'make verify-x', 'make verify-x --dry-run', false],
    ['make recon does not count', 'make verify-x', 'make verify-x --recon', false],
    ['make question does not count', 'make verify-x', 'make verify-x --question', false],
    ['make touch does not count', 'make verify-x', 'make verify-x --touch', false],
    ['make short dry run in a cluster does not count', 'make verify-x', 'make verify-x -sn', false],
    ['make short question in a cluster does not count', 'make verify-x', 'make verify-x -kq', false],
    ['make short touch does not count', 'make verify-x', 'make verify-x -t', false],
    ['gmake dry run does not count', 'gmake verify-x', 'gmake verify-x -n', false],
    ['make dry run from the environment does not count', 'make verify-x', 'MAKEFLAGS=-n make verify-x', false],
    ['make include directory environment value is not a flag', 'make verify-x', "MAKEFLAGS='-I /tmp' make verify-x", true],
    ['make bare flags from the environment do not count', 'make verify-x', 'MAKEFLAGS=n make verify-x', false],
    ['gmake flags from the environment do not count', 'make verify-x', 'GNUMAKEFLAGS=n make verify-x', false],
    ['make help short flag does not count', 'make verify-x', 'make verify-x -h', false],
    ['make version short flag does not count', 'make verify-x', 'make verify-x -v', false],
    ['make abbreviated dry run does not count', 'make verify-x', 'make verify-x --dry', false],
    ['make attached include directory value does not hide the dry run', 'make verify-x', 'make verify-x -I/tmp/f -n', false],
    ['make abbreviated include directory takes the next word as its value', 'make verify-x', 'make verify-x --include-d --help', true],
    ['make job count value does not hide the environment dry run', 'make verify-x', "MAKEFLAGS='-j 4 -n' make verify-x", false],
    ['make words after the environment terminator are not flags', 'make verify-x', "MAKEFLAGS='k -- notify=1' make verify-x", true],
    ['make optional output sync prefix does not hide the dry run', 'make verify-x', 'make verify-x --output-s --dry-run', false],
    ['make escaped whitespace stays inside the environment option value', 'make verify-x', "MAKEFLAGS='-Ifoo\\ -n' make verify-x", true],
    ['make environment flag containing an equals sign is still a flag', 'make verify-x', "MAKEFLAGS='-nIfoo=bar' make verify-x", false],
    ['make environment words after a value option are assignments', 'make verify-x', "MAKEFLAGS='-I include notify' make verify-x", true],
    ['pytest collect only does not count', 'pytest', 'pytest --collect-only', false],
    ['pytest collect abbreviation does not count', 'pytest', 'pytest --co', false],
    ['cargo test compile only does not count', 'cargo test', 'cargo test --no-run', false],
    ['cargo test harness listing does not count', 'cargo test', 'cargo test -- --list', false],
    ['cargo test harness help does not count', 'cargo test', 'cargo test -- --help', false],
    ['cargo test harness skip value is not help', 'cargo test', 'cargo test -- --skip --help', true],
    ['cargo test harness filters after its terminator are not help', 'cargo test', 'cargo test -- -- --help', true],
    ['any command dry run does not count', 'pnpm test', 'pnpm test --dry-run', false],
    ['any command help does not count', 'pnpm validate', 'pnpm validate --help', false],
    ['any command version does not count', 'pnpm validate', 'pnpm validate --version', false],
    ['a later real check still counts', 'make verify-x', 'make verify-x -n && make verify-x', true],
    ['the declared command', 'pnpm validate', 'pnpm validate', true],
    ['leading environment', 'pnpm validate', 'CI=1 pnpm validate', true],
    ['cd outside project does not count check', 'pnpm validate', 'cd cli && rtk pnpm validate', false],
    ['time and timeout', 'pnpm validate', 'time timeout 10 pnpm validate', true],
    ['timeout help never runs the check', 'pnpm validate', 'timeout --help pnpm validate', false],
    ['time portability option preserves check detection', 'pnpm validate', 'time -p pnpm validate', true],
    ['time portability option does not hide exec', 'pnpm validate', 'time -p exec pnpm validate && pnpm validate', false],
    ['command prefix preserves check detection', 'pnpm validate', 'command -v pnpm && pnpm validate', true],
    ['source and set preserve check detection', 'pnpm validate', 'source .venv/bin/activate && set -e && pnpm validate', true],
    ['cd outside project hides later check', 'pnpm validate', 'cd x && test -f a && pnpm validate', false],
    ['exit hides a later check', 'pnpm validate', 'exit 0 && pnpm validate', false],
    ['exec hides a later check', 'pnpm validate', 'exec true && pnpm validate', false],
    ['assignment and exec hide a later check', 'pnpm validate', 'X=1 exec true && pnpm validate', false],
    ['time and exit hide a later check', 'pnpm validate', 'time exit 0 && pnpm validate', false],
    ['eval hides a later check', 'pnpm validate', 'eval "exit 0" && pnpm validate', false],
    ['command and exit hide a later check', 'pnpm validate', 'command exit 0 && pnpm validate', false],
    ['builtin and exit hide a later check', 'pnpm validate', 'builtin exit && pnpm validate', false],
    ['trap hides a later check', 'pnpm validate', 'trap "exit 0" EXIT && pnpm validate', false],
    ['hash hides a later check', 'pnpm validate', 'hash -p /usr/bin/true pnpm && pnpm validate', false],
    ['negated exit hides a later check', 'pnpm validate', '! exit 0 && pnpm validate', false],
    ['doubly negated exit hides a later check', 'pnpm validate', '! ! exit 0 && pnpm validate', false],
    ['quoted exit hides a later check', 'pnpm validate', '"exit" 0 && pnpm validate', false],
    ['negated unrelated command preserves check detection', 'pnpm validate', '! grep x a.ts && pnpm validate', true],
    ['quoted arguments', 'node --import tsx --test', 'node --import tsx --test "scripts/test file.ts"', true],
    ['pipe is unclear', 'pnpm validate', 'pnpm validate | tail', false],
    ['OR is unclear', 'pnpm validate', 'pnpm validate || true', false],
    ['semicolon is unclear', 'pnpm validate', 'pnpm validate; echo done', false],
    ['background is unclear', 'pnpm validate', 'pnpm validate &', false],
    ['failed command', 'pnpm validate', 'pnpm validate', false, true],
    ['same-prefix longer command', 'pnpm validate', 'pnpm validate:all', false],
    ['newline then another command', 'pnpm validate', 'pnpm validate\necho done', false],
    ['negated check', 'pnpm validate', '! pnpm validate', false],
    ['conditional check', 'pnpm validate', 'if pnpm validate; then echo yes; fi', false],
    ['quoted check', 'pnpm validate', 'echo "pnpm validate"', false],
    ['commented check', 'pnpm validate', '# pnpm validate', false],
    ['check hidden after inline comment', 'pnpm validate', 'true # x && pnpm validate', false],
    ['cd in target project', 'pnpm validate', 'cd . && pnpm validate', true],
    ['cd to project root by absolute path', 'pnpm validate', 'cd "/project" && pnpm validate', true],
    ['return to project root', 'pnpm validate', 'cd docs && cd .. && pnpm validate', true],
    ['cd with missing path makes folder unknown', 'pnpm validate', 'cd && cd . && pnpm validate', false],
    ['cd outside project', 'pnpm validate', 'cd docs && pnpm validate', false],
    ['pushd makes command ambiguous', 'pnpm validate', 'pushd docs && pnpm validate', false],
    ['joined line does not add a space', 'node --test', 'node --test\\' + '\n-reporter=spec', false],
    ['joined line keeps existing space', 'node --test', 'node --test \\' + '\n-reporter=spec', true],
    ['CRLF is not a joined line', 'node --test', 'node --test\\' + '\r\n-reporter=spec', false],
    ['declared command can include cd backend', 'cd backend && pytest', 'cd backend && pytest', true],
    ['node reporter is not node test', 'node --test', 'node --test-reporter=tap', false],
    ['pnpm run instead of the declared form', 'pnpm validate', 'pnpm run validate', false],
    ['the text of the script', 'pnpm validate', 'node scripts/validate.js', false],
    ['a pnpm command that has the name of a script', 'node --test', 'pnpm list', false],
  ])('%s', async (_name, check, command, expected, isError = false) => {
    const hook = await loadHook();
    expect(hook.checkPassed(check, { command, isError }, '/project')).toBe(expected);
  });

  // prettier-ignore
  it.each([
    [{ path: '/project/a.ts' }, '/project', 'edit', ['a.ts']],
    [{ perFileResults: [{ path: '/project/a.ts', op: 'edit' }, { path: '/project/b.ts', op: 'write' }] }, '/project', 'edit', ['a.ts', 'b.ts']],
    [{ rejected: ['blocked'], perFileResults: [{ path: '/project/a.ts', op: 'delete' }, { path: '/project/b.ts', op: 'move' }] }, '/project', 'edit', ['a.ts', 'b.ts'], true],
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
        '/project',
      ),
    ).toBe(false);
  });

  it('does not treat an async check result as newer than an intervening edit', async () => {
    const hook = await loadHook();
    const branch = [
      toolCall('bash-1', 'bash', { command: 'node --test' }),
      toolResult('bash-1', {
        details: {
          async: { state: 'running', jobId: 'job-1', type: 'bash' },
        },
      }),
      toolCall('edit-1', 'edit', { input: '' }),
      toolResult('edit-1', { details: { path: '/project/skills/a/SKILL.md' } }),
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
    expect(
      hook.checkPassedAfter(rule, rule.checks[0], edits, runs, '/project'),
    ).toBe(false);
  });

  it('counts only successful loader tool calls as rule loading', async () => {
    const hook = await loadHook();
    const branch = (isError: boolean) => [
      toolCall('load-1', 'get_skill', {
        category: 'common',
        name: 'common-tdd',
      }),
      toolResult('load-1', { isError }),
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
      toolCall('shell-1', 'bash', { command }),
      toolResult('shell-1', { isError }),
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
      toolCall('loader', name),
      toolResult('loader', { isError }),
    ];
    expect(
      hook.isRuleLoaded(toolBranch('mcp__ags_load_skills_for_files')),
    ).toBe(true);
    const shellBranch = (command: string) => [
      toolCall('shell', 'bash', { command }),
      toolResult('shell'),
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
      toolCall('eval', 'eval', { code }),
      toolResult('eval'),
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
    const edits = [{ at: 4, path: 'skills/a/SKILL.md' }];
    expect(
      hook.checkPassedAfter(
        rule,
        rule.checks[0],
        edits,
        [{ at: 2, command: 'pnpm validate', result: { isError: false } }],
        '/project',
      ),
    ).toBe(false);
    expect(
      hook.checkPassedAfter(
        rule,
        rule.checks[0],
        edits,
        [{ at: 5, command: 'pnpm validate', result: { isError: false } }],
        '/project',
      ),
    ).toBe(true);
    expect(
      hook.checkPassedAfter(
        rule,
        rule.checks[0],
        [...edits, { at: 6, path: 'skills/a/SKILL.md' }],
        [{ at: 5, command: 'pnpm validate', result: { isError: false } }],
        '/project',
      ),
    ).toBe(false);
    expect(
      hook.checkPassedAfter(
        rule,
        rule.checks[0],
        edits,
        [
          { at: 5, command: 'pnpm validate', result: { isError: false } },
          { at: 7, command: 'pnpm validate', result: { isError: true } },
        ],
        '/project',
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
      toolCall('edit-1', 'edit'),
      toolResult('edit-1', {
        details: { path: path.join(root, 'skills/a/SKILL.md') },
      }),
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
      'run `pnpm validate` alone in one call before you finish: a `;`, `|` or `&` after it can hide its result, and then the run does not count. Skills must stay valid.',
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
        await mkdir(path.join(root, '.ags'), { recursive: true });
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

  it('records how things stand once, and names only the check that failed since', async () => {
    const session = await policySession([
      rule('tests', 'pnpm test'),
      rule('lint', 'pnpm lint'),
    ]);
    const lintOpen = { v: 1, result: 'not_verified', rules: ['lint'] };
    session.edit('src/a.ts');
    session.run('pnpm test');
    expect(
      await session.stop('NOT VERIFIED: pnpm lint, because it is slow'),
    ).toBeUndefined();
    expect(await session.stop()).toBeUndefined();
    expect(session.records()).toEqual([lintOpen]);

    session.run('pnpm test', true);
    const sentBack = await session.stop();
    expect(sentBack?.continue).toBe(true);
    expect(sentBack?.additionalContext).toContain('pnpm test');
    expect(sentBack?.additionalContext).toContain('Add your test files.');
    expect(sentBack?.additionalContext).not.toContain('pnpm lint');

    session.run('pnpm test');
    expect(await session.stop()).toBeUndefined();
    expect(session.records()).toEqual([
      lintOpen,
      { v: 1, result: 'reminded', rules: ['tests'] },
      lintOpen,
    ]);
    expect(session.messages()).toEqual([]);
  });

  it('names another check of the same rule that fails after the label', async () => {
    const session = await policySession([
      rule('all', ['pnpm test', 'pnpm lint']),
    ]);
    session.edit('src/a.ts');
    session.run('pnpm test');
    await session.stop('NOT VERIFIED: pnpm lint, because it is slow');
    session.run('pnpm lint');
    session.run('pnpm test', true);
    const sentBack = await session.stop();
    expect(sentBack?.additionalContext).toContain(
      'pnpm test did not pass after you changed src/a.ts',
    );
    expect(sentBack?.additionalContext).not.toContain('pnpm lint');
  });

  it('records a passed check once until a covered file changes again', async () => {
    const session = await policySession([rule('tests', 'pnpm test')]);
    const passed = { v: 1, result: 'passed', rules: ['tests'] };
    session.edit('src/a.ts');
    session.run('pnpm test');
    await session.stop();
    session.edit('docs/a.md');
    await session.stop();
    expect(session.records()).toEqual([passed]);

    session.edit('src/a.ts');
    session.run('pnpm test');
    await session.stop();
    expect(session.records()).toEqual([passed, passed]);
  });

  it.each([
    {
      name: 'nothing run yet',
      runs: [] as Array<[string, boolean]>,
      text: 'pnpm test has not passed since you changed src/a.ts. Run exactly this command, alone in one call. Add your test files. If you cannot, end with NOT VERIFIED: pnpm test, because <reason>.',
    },
    {
      name: 'a run that counts and fails',
      runs: [['pnpm test', true]] as Array<[string, boolean]>,
      text: 'pnpm test did not pass after you changed src/a.ts. Add your test files. If you cannot, end with NOT VERIFIED: pnpm test, because <reason>.',
    },
    {
      name: 'a run that does not count',
      runs: [['pnpm test; echo done', false]] as Array<[string, boolean]>,
      text: 'You ran pnpm test after you changed src/a.ts, but that run does not count: AGS cannot tell from that call whether it passed. A `;`, `|` or `&` after it can hide its result, and a `cd` its folder. Run exactly this command, alone in one call. Add your test files. If you cannot, end with NOT VERIFIED: pnpm test, because <reason>.',
    },
  ])('says why a run did not count: $name', async ({ runs, text }) => {
    const session = await policySession([rule('tests', 'pnpm test')]);
    session.edit('src/a.ts');
    for (const [command, isError] of runs) session.run(command, isError);
    expect((await session.stop())?.additionalContext).toBe(text);
  });

  it('says the check has no result yet while it still runs', async () => {
    const session = await policySession([rule('tests', 'node --test')]);
    session.edit('src/a.ts');
    session.call(
      'bash',
      { command: 'node --test' },
      {
        details: { async: { state: 'running', jobId: 'job-1', type: 'bash' } },
      },
    );
    session.call(
      'wait',
      {},
      { details: { jobs: [{ id: 'job-1', status: 'running' }] } },
    );
    expect((await session.stop())?.additionalContext).toBe(
      'node --test has no result yet: it was still running. Wait for it before you finish. Add your test files. If you cannot, end with NOT VERIFIED: node --test, because <reason>.',
    );
  });

  it.each([
    ['pnpm test', 'pnpm test; echo "exit=$?"'],
    ['pnpm test', 'pnpm test 2>&1 | tail -5'],
    ['pnpm test', 'pnpm test & wait'],
    ['pnpm test', 'echo start\npnpm test'],
    ['pnpm test', 'CI=1 rtk pnpm test > out.log 2>&1; cat out.log'],
    ['pnpm test', "pnpm test -t 'a|b' 2>&1 | tail -5"],
    ['pnpm test', 'echo "it\'s"; pnpm test | tail'],
    ['pnpm test', 'pnpm test > a.log; cat <<EOF\nx\nEOF'],
    ['pnpm test', 'cd ~/project && pnpm test'],
    ['pnpm test', 'cd "$PWD" && pnpm test'],
    ['pnpm test', 'cd docs && pnpm test'],
    ['make verify', 'make verify --dry-run'],
    ['pnpm test', 'echo a#b; pnpm test | tail'],
    ['pnpm test', 'ls # list\npnpm test | tail'],
    ['pnpm test', "echo '\\'; pnpm test | tail"],
  ])('says the run does not count: %s — %s', async (check, command) => {
    const session = await policySession([rule('tests', check)]);
    session.edit('src/a.ts');
    session.run(command);
    expect((await session.stop())?.additionalContext).toContain(
      'but that run does not count: AGS cannot tell from that call whether it passed. A `;`, `|` or `&` after it can hide its result, and a `cd` its folder. Run exactly this command, alone in one call.',
    );
  });

  it.each([
    'echo "pnpm test"',
    'pnpm test-all',
    'pnpm run test',
    "cat >> report.md <<'EOF'\npnpm test\nEOF\n",
    'git commit -m "fix: x\n\npnpm test\n\nmore"',
    "gh pr create --title x --body 'Checks:\npnpm test\npnpm lint'",
    "echo '| a | pnpm test | ok |'",
    'ls # then; pnpm test',
    'echo "say \\"hi\\"; pnpm test"',
    'echo "a\\"; pnpm test; echo b"',
  ])('says the command has not run: %s', async (command) => {
    const session = await policySession([rule('tests', 'pnpm test')]);
    session.edit('src/a.ts');
    session.run(command);
    expect((await session.stop())?.additionalContext).toContain(
      'pnpm test has not passed since you changed src/a.ts. Run exactly this command, alone in one call.',
    );
  });

  it('names no sign for a declared command that holds one', async () => {
    const check = 'pnpm lint && pnpm test';
    const session = await policySession([rule('tests', check)]);
    session.edit('src/a.ts');
    expect((await session.stop())?.additionalContext).toBe(
      'pnpm lint && pnpm test has not passed since you changed src/a.ts. Run exactly this command, alone in one call. Add your test files. If you cannot, end with NOT VERIFIED: pnpm lint && pnpm test, because <reason>.',
    );
  });

  it.each([
    {
      name: 'a failing run after a hidden one',
      runs: [
        ['pnpm test; echo done', false],
        ['pnpm test', true],
      ] as Array<[string, boolean]>,
      text: 'pnpm test did not pass after you changed src/a.ts.',
    },
    {
      name: 'a hidden run after a failing one',
      runs: [
        ['pnpm test', true],
        ['pnpm test | tail -5', false],
      ] as Array<[string, boolean]>,
      text: 'but that run does not count: AGS cannot tell',
    },
  ])(
    'reads the last run that runs the command: $name',
    async ({ runs, text }) => {
      const session = await policySession([rule('tests', 'pnpm test')]);
      session.edit('src/a.ts');
      for (const [command, isError] of runs) session.run(command, isError);
      expect((await session.stop())?.additionalContext).toContain(text);
    },
  );

  it('ignores a hidden run from before the last edit', async () => {
    const session = await policySession([rule('tests', 'pnpm test')]);
    session.run('pnpm test; echo done');
    session.edit('src/a.ts');
    expect((await session.stop())?.additionalContext).toContain(
      'pnpm test has not passed since you changed src/a.ts.',
    );
  });

  it('stays quiet when a counting run passed before a hidden one', async () => {
    const session = await policySession([rule('tests', 'pnpm test')]);
    session.edit('src/a.ts');
    session.run('pnpm test');
    session.run('pnpm test; echo done');
    expect(await session.stop()).toBeUndefined();
  });

  it('gives each open check of a rule its own reason', async () => {
    const session = await policySession([
      rule('all', ['pnpm test', 'pnpm lint']),
    ]);
    session.edit('src/a.ts');
    session.run('pnpm test; echo done');
    const text = (await session.stop())?.additionalContext;
    expect(text?.split('\n')).toHaveLength(2);
    expect(text).toContain(
      'You ran pnpm test after you changed src/a.ts, but that run does not count: AGS cannot tell',
    );
    expect(text).toContain(
      'pnpm lint has not passed since you changed src/a.ts. Run exactly this command',
    );
  });

  it('only labels a warn rule', async () => {
    const session = await policySession([rule('lint', 'pnpm lint', 'warn')]);
    session.edit('src/a.ts');
    expect(await session.stop()).toBeUndefined();
    expect(session.messages()).toEqual(['NOT VERIFIED: pnpm lint']);
  });

  it.each([
    ['a wrong action', [rule('r', 'pnpm test', 'blok')]],
    ['no id', [rule(undefined, 'pnpm test')]],
    [
      'the id of another rule',
      [rule('r', 'pnpm test'), rule('r', 'pnpm lint')],
    ],
  ])('warns once about a rule with %s', async (_name, rules) => {
    const session = await policySession(rules);
    session.edit('src/a.ts');
    expect(await session.stop()).toBeUndefined();
    await session.stop();
    expect(session.messages()).toEqual([
      expect.stringContaining('.ags/policy.json'),
    ]);
  });

  it('counts an exact declared command it cannot read as a run that failed', async () => {
    const check = 'pnpm test | tee out.log';
    const session = await policySession([rule('tests', check)]);
    session.edit('src/a.ts');
    session.run(check, true);
    expect((await session.stop())?.additionalContext).toContain(
      'pnpm test | tee out.log did not pass after you changed src/a.ts.',
    );
  });

  it('uses the completed result of one background check', async () => {
    const session = await policySession([rule('tests', 'node --test')]);
    session.edit('src/a.ts');
    session.call(
      'bash',
      { command: 'node --test' },
      {
        details: {
          async: { state: 'running', jobId: 'job-1', type: 'bash' },
        },
      },
    );
    session.call(
      'wait',
      {},
      { details: { jobs: [{ id: 'job-1', status: 'running' }] } },
    );
    session.call(
      'wait',
      {},
      { details: { jobs: [{ id: 'job-1', status: 'completed' }] } },
    );
    expect(await session.stop()).toBeUndefined();
  });

  it('gives each rule its own last edit', async () => {
    const reason = 'Add your test files.';
    const session = await policySession([
      {
        id: 'a',
        kind: 'required_check',
        when_changed: ['src/**'],
        checks: ['pnpm test'],
        action: 'block',
        reason,
      },
      {
        id: 'b',
        kind: 'required_check',
        when_changed: ['docs/**'],
        checks: ['pnpm lint'],
        action: 'block',
        reason,
      },
    ]);
    session.edit('src/a.ts');
    session.run('pnpm test; echo done');
    session.edit('docs/a.md');
    const text = (await session.stop())?.additionalContext;
    expect(text).toContain(
      'You ran pnpm test after you changed src/a.ts, but that run does not count: AGS cannot tell',
    );
    expect(text).toContain(
      'pnpm lint has not passed since you changed docs/a.md.',
    );
  });

  it('names the last changed file that the rule covers', async () => {
    const session = await policySession([rule('tests', 'pnpm test')]);
    session.edit('src/a.ts');
    session.edit('src/b.ts');
    expect((await session.stop())?.additionalContext).toContain(
      'pnpm test has not passed since you changed src/b.ts.',
    );
  });

  it.each([
    ['cd docs/up && cd .. && pnpm test', 'reminded'],
    ['cd link && cd .. && pnpm test', 'passed'],
  ])('follows a link the way the shell does: %s', async (command, result) => {
    const session = await policySession([rule('tests', 'pnpm test')]);
    const at = (name: string) => path.join(session.root, name);
    await symlink(at('src'), at('docs/up'), 'junction');
    await symlink(at('docs'), at('link'), 'junction');
    session.edit('src/a.ts');
    session.run(command);
    await session.stop();
    expect(session.records()).toEqual([{ v: 1, result, rules: ['tests'] }]);
  });
});
