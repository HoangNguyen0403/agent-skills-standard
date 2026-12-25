import { describe, expect, it } from 'vitest';
import {
  hasTomlMcpServer,
  readTomlMcpServer,
  removeTomlMcpServer,
  renderTomlMcpServer,
  sameMcpLaunch,
  satisfiesMcpEntry,
  upsertTomlMcpServer,
} from '../codexTomlMcp';

const N = 'agent-skills-standard';
const E = { command: 'npx', args: ['-y', 'agent-skills-standard-mcp@1.2.3'] };
const TABLE =
  '[mcp_servers.agent-skills-standard]\ncommand = "npx"\nargs = ["-y", "agent-skills-standard-mcp@1.2.3"]\n';
const WITH_ENV = { command: 'ags-mcp', args: [], env_vars: ['PASEO_AGENT_ID'] };
const ENV_TABLE =
  '[mcp_servers.agent-skills-standard]\ncommand = "ags-mcp"\nargs = []\nenv_vars = ["PASEO_AGENT_ID"]\n';

describe('codexTomlMcp', () => {
  it('renders the table', () => {
    expect(renderTomlMcpServer(N, E)).toBe(TABLE);
  });
  it('renders env_vars after args', () => {
    expect(renderTomlMcpServer(N, WITH_ENV)).toBe(ENV_TABLE);
  });
  it('reads env_vars back', () => {
    expect(readTomlMcpServer(ENV_TABLE, N)).toEqual(WITH_ENV);
  });
  it('stops at the bracket that closes env_vars, so a comment does not hide it', () => {
    const table =
      '[mcp_servers.agent-skills-standard]\ncommand = "ags-mcp"\nargs = []\nenv_vars = ["PASEO_AGENT_ID"] # see [docs]\n';
    expect(readTomlMcpServer(table, N)).toEqual(WITH_ENV);
  });
  it('reads the launch line when env_vars holds only tables', () => {
    const table =
      '[mcp_servers.agent-skills-standard]\ncommand = "ags-mcp"\nargs = []\nenv_vars = [{ name = "FOO", source = "local" }]\n';
    expect(readTomlMcpServer(table, N)).toEqual({ command: 'ags-mcp', args: [] });
  });
  it('keeps the plain names in env_vars next to a table', () => {
    const table =
      '[mcp_servers.agent-skills-standard]\ncommand = "ags-mcp"\nargs = []\nenv_vars = [{ name = "FOO", source = "local" }, "PASEO_AGENT_ID"]\n';
    expect(readTomlMcpServer(table, N)).toEqual(WITH_ENV);
  });
  it('reads the launch line when env_vars holds a table that names our variable', () => {
    const table =
      '[mcp_servers.agent-skills-standard]\ncommand = "ags-mcp"\nargs = []\nenv_vars = [{ name = "PASEO_AGENT_ID", source = "local" }]\n';
    expect(readTomlMcpServer(table, N)).toEqual({ command: 'ags-mcp', args: [] });
  });
  it('compares the launch line and ignores env additions', () => {
    expect(sameMcpLaunch(E, { ...E })).toBe(true);
    expect(sameMcpLaunch(E, { ...E, env_vars: ['PASEO_AGENT_ID'] })).toBe(true);
    expect(sameMcpLaunch(E, { ...E, args: ['-y', 'other'] })).toBe(false);
    expect(sameMcpLaunch(E, { ...E, command: 'other' })).toBe(false);
  });
  it('requires every expected addition and allows extra ones', () => {
    const expected = {
      ...E,
      env: { A: '1', B: '2' },
      env_vars: ['V1', 'V2'],
    };
    // Key and name order do not matter.
    expect(
      satisfiesMcpEntry(
        { ...E, env: { B: '2', A: '1' }, env_vars: ['V2', 'V1'] },
        expected,
      ),
    ).toBe(true);
    // Missing and empty additions are the same thing.
    expect(satisfiesMcpEntry({ ...E, env: {}, env_vars: [] }, E)).toBe(true);
    // Extra variables a person added are fine.
    expect(
      satisfiesMcpEntry(
        {
          ...expected,
          env: { ...expected.env, EXTRA: 'x' },
          env_vars: [...expected.env_vars, 'V3'],
        },
        expected,
      ),
    ).toBe(true);
    // Every expected variable must be present with its expected value.
    expect(satisfiesMcpEntry(E, expected)).toBe(false);
    expect(satisfiesMcpEntry({ ...expected, env: { A: '1' } }, expected)).toBe(
      false,
    );
    expect(
      satisfiesMcpEntry({ ...expected, env: { A: '1', B: '3' } }, expected),
    ).toBe(false);
    expect(satisfiesMcpEntry({ ...expected, env_vars: ['V1'] }, expected)).toBe(
      false,
    );
    // The launch line still has to match.
    expect(satisfiesMcpEntry({ ...expected, args: ['-y'] }, expected)).toBe(
      false,
    );
  });
  it('adds to an empty file', () => {
    expect(upsertTomlMcpServer('', N, E)).toEqual({
      content: TABLE,
      action: 'added',
    });
  });
  it('appends after foreign content, preserving it byte-for-byte', () => {
    const foreign =
      'sandbox_mode = "workspace-write"\n# keep me\n[mcp_servers.other]\ncommand = "x"\n';
    const r = upsertTomlMcpServer(foreign, N, E);
    expect(r.action).toBe('added');
    expect(r.content).toBe(foreign + '\n' + TABLE);
  });
  it('is idempotent', () => {
    const first = upsertTomlMcpServer('a = 1\n', N, E).content;
    expect(upsertTomlMcpServer(first, N, E)).toEqual({
      content: first,
      action: 'skipped-existing',
    });
  });
  it('replaces a stale table and its subtables, keeping foreign tables', () => {
    const stale =
      'a = 1\n\n[mcp_servers.agent-skills-standard]\ncommand = "old"\n\n[mcp_servers.agent-skills-standard.env]\nX = "1"\n\n[mcp_servers.other]\ncommand = "x"\n';
    const r = upsertTomlMcpServer(stale, N, E);
    expect(r.action).toBe('updated');
    expect(r.content).toContain('[mcp_servers.other]\ncommand = "x"\n');
    expect(r.content).not.toContain('command = "old"');
    expect(r.content).not.toContain('.env]');
    expect(r.content.endsWith(TABLE)).toBe(true);
  });
  it('recognizes a quoted table key', () => {
    expect(
      hasTomlMcpServer(
        '[mcp_servers."agent-skills-standard"]\ncommand = "x"\n',
        N,
      ),
    ).toBe(true);
  });
  it('removes only our tables', () => {
    const r = removeTomlMcpServer('a = 1\n' + TABLE + '[b]\nc = 2\n', N);
    expect(r).toEqual({ content: 'a = 1\n[b]\nc = 2\n', removed: true });
    expect(removeTomlMcpServer('a = 1\n', N)).toEqual({
      content: 'a = 1\n',
      removed: false,
    });
  });
  it('escapes quotes and backslashes in args', () => {
    expect(
      renderTomlMcpServer(N, { command: 'n"px', args: ['a\\b'] }),
    ).toContain('command = "n\\"px"\nargs = ["a\\\\b"]');
  });
  it('reads back exactly what it renders', () => {
    expect(readTomlMcpServer(TABLE, N)).toEqual(E);
    const escaped = { command: 'n"px', args: ['a\\b', 'plain'] };
    expect(readTomlMcpServer(renderTomlMcpServer(N, escaped), N)).toEqual(
      escaped,
    );
  });
  it('ignores unrelated tables and subtables', () => {
    const content =
      '[mcp_servers.other]\ncommand = "x"\nargs = ["y"]\n\n' +
      TABLE +
      '\n[mcp_servers.agent-skills-standard.env]\nX = "1"\n';
    expect(readTomlMcpServer(content, N)).toEqual(E);
    expect(readTomlMcpServer(content, 'other')).toEqual({
      command: 'x',
      args: ['y'],
    });
  });
  it('returns null when the table or either key is absent', () => {
    expect(readTomlMcpServer('', N)).toBeNull();
    expect(
      readTomlMcpServer(
        '[mcp_servers.agent-skills-standard]\ncommand = "x"\n',
        N,
      ),
    ).toBeNull();
    expect(
      readTomlMcpServer('[mcp_servers.agent-skills-standard]\nargs = []\n', N),
    ).toBeNull();
  });
  it('parses single-quoted args as literal strings', () => {
    expect(
      readTomlMcpServer(
        "[mcp_servers.agent-skills-standard]\ncommand = 'ags-mcp'\nargs = ['a', 'b']\n",
        N,
      ),
    ).toEqual({ command: 'ags-mcp', args: ['a', 'b'] });
  });
  it('returns null for unquoted or malformed values', () => {
    expect(
      readTomlMcpServer(
        '[mcp_servers.agent-skills-standard]\ncommand = npx\nargs = ["-y"]\n',
        N,
      ),
    ).toBeNull();
    expect(
      readTomlMcpServer(
        '[mcp_servers.agent-skills-standard]\ncommand = "npx"\nargs = [-y]\n',
        N,
      ),
    ).toBeNull();
  });
});
