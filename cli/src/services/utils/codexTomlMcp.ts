import { escapeTomlString } from './tomlEscape';

export interface McpServerEntry {
  command: string;
  args: string[];
  /** Extra environment for the spawned server (JSON configs). */
  env?: Record<string, string>;
  /** Names of variables the host passes through from its own environment (TOML). */
  env_vars?: string[];
}

/** Structural equality for the launch line only, ignoring env additions. */
export function sameMcpLaunch(a: McpServerEntry, b: McpServerEntry): boolean {
  return (
    a.command === b.command &&
    a.args.length === b.args.length &&
    a.args.every((arg, index) => arg === b.args[index])
  );
}

/**
 * Whether `configured` carries every addition `expected` declares. Extra
 * variables are fine: a person may add their own without breaking the entry.
 */
export function satisfiesMcpEntry(
  configured: McpServerEntry,
  expected: McpServerEntry,
): boolean {
  if (!sameMcpLaunch(configured, expected)) return false;
  const expectedEnv = expected.env ?? {};
  const configuredEnv = configured.env ?? {};
  if (
    !Object.keys(expectedEnv).every(
      (key) => configuredEnv[key] === expectedEnv[key],
    )
  ) {
    return false;
  }
  const configuredVars = new Set(configured.env_vars ?? []);
  return (expected.env_vars ?? []).every((name) => configuredVars.has(name));
}

// Matches `[table]` and `[[array.of.tables]]` header lines.
// Known limit: a header-looking line inside a multi-line string is treated as a header.
const HEADER_RE = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(#.*)?$/;

function normalizeKey(raw: string): string {
  return raw
    .split('.')
    .map((s) =>
      s
        .trim()
        .replace(/^"(.*)"$/, '$1')
        .replace(/^'(.*)'$/, '$1'),
    )
    .join('.');
}

function isOurTable(key: string, name: string): boolean {
  const base = `mcp_servers.${name}`;
  return key === base || key.startsWith(`${base}.`);
}

/** [start, end) line ranges covering our table and its subtables. */
function findOurRanges(lines: string[], name: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let start: number | null = null;
  lines.forEach((line, i) => {
    const m = HEADER_RE.exec(line);
    if (!m) return;
    const ours = isOurTable(normalizeKey(m[1]), name);
    if (start !== null && !ours) {
      ranges.push([start, i]);
      start = null;
    }
    if (start === null && ours) start = i;
  });
  if (start !== null) ranges.push([start, lines.length]);
  return ranges;
}

function dropRanges(
  lines: string[],
  ranges: Array<[number, number]>,
): string[] {
  const out = [...lines];
  for (const [s, e] of [...ranges].reverse()) out.splice(s, e - s);
  return out;
}

export function renderTomlMcpServer(
  name: string,
  entry: McpServerEntry,
): string {
  const args = entry.args.map((a) => `"${escapeTomlString(a)}"`).join(', ');
  const lines = [
    `[mcp_servers.${name}]`,
    `command = "${escapeTomlString(entry.command)}"`,
    `args = [${args}]`,
  ];
  if (entry.env_vars && entry.env_vars.length > 0) {
    const vars = entry.env_vars
      .map((v) => `"${escapeTomlString(v)}"`)
      .join(', ');
    lines.push(`env_vars = [${vars}]`);
  }
  return `${lines.join('\n')}\n`;
}

export function hasTomlMcpServer(content: string, name: string): boolean {
  return findOurRanges(content.split('\n'), name).length > 0;
}

function parseTomlStringLiteral(raw: string): string | null {
  const value = raw.trim();
  if (value.length < 2) return null;
  if (value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1).replace(/\\(["\\])/g, '$1');
  }
  if (value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1);
  }
  return null;
}

const STRING_TOKEN_RE = /("(?:\\.|[^"\\])*"|'[^']*')/g;

/** Parses the inside of a TOML array of string literals; null when malformed. */
function parseStringArray(raw: string): string[] | null {
  const tokens = raw.match(STRING_TOKEN_RE) ?? [];
  const remainder = raw.replace(STRING_TOKEN_RE, '').replace(/[\s,]/g, '');
  if (remainder.length > 0) return null;
  const parsed: string[] = [];
  for (const token of tokens) {
    const value = parseTomlStringLiteral(token);
    if (value === null) return null;
    parsed.push(value);
  }
  return parsed;
}

/**
 * Reads the names a TOML array of `env_vars` still states plainly. Codex also
 * accepts `{ name = "...", source = "..." }` tables there; a table is passed
 * over, so its presence never hides `command` and `args`.
 */
function parseEnvVarNames(raw: string): string[] {
  const names: string[] = [];
  let depth = 0;
  let start = 0;
  let quote: '"' | "'" | null = null;
  const take = (element: string): void => {
    const trimmed = element.trim();
    if (trimmed.startsWith('"') || trimmed.startsWith("'")) {
      const value = parseTomlStringLiteral(trimmed);
      if (value !== null) names.push(value);
    }
  };
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (quote !== null) {
      if (ch === '\\' && quote === '"') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '{' || ch === '[') depth += 1;
    else if (ch === '}' || ch === ']') {
      // The bracket that closes the list ends it; a comment may follow.
      if (depth === 0) {
        take(raw.slice(start, i));
        return names;
      }
      depth -= 1;
    } else if (ch === ',' && depth === 0) {
      take(raw.slice(start, i));
      start = i + 1;
    }
  }
  take(raw.slice(start));
  return names;
}

/**
 * Reads the `[mcp_servers.<name>]` table emitted by `renderTomlMcpServer`.
 * Returns null when the table is absent or either `command` / `args` is
 * missing or malformed. Only the exact table block is inspected, so
 * unrelated tables (and subtables) are ignored.
 */
export function readTomlMcpServer(
  content: string,
  name: string,
): McpServerEntry | null {
  const lines = content.split('\n');
  const base = `mcp_servers.${name}`;
  let start = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const m = HEADER_RE.exec(lines[i]);
    if (m && normalizeKey(m[1]) === base) {
      start = i;
      break;
    }
  }
  if (start === -1) return null;

  let command: string | null = null;
  let args: string[] | null = null;
  let envVars: string[] = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (HEADER_RE.test(line)) break;
    const commandMatch =
      /^\s*command\s*=\s*((?:"(?:\\.|[^"\\])*")|(?:'[^']*'))\s*(?:#.*)?$/.exec(
        line,
      );
    if (commandMatch) {
      command = parseTomlStringLiteral(commandMatch[1]);
      continue;
    }
    const argsMatch = /^\s*args\s*=\s*\[(.*)\]\s*(?:#.*)?$/.exec(line);
    if (argsMatch) {
      const parsed = parseStringArray(argsMatch[1]);
      if (parsed === null) return null;
      args = parsed;
      continue;
    }
    const envVarsMatch = /^\s*env_vars\s*=\s*\[(.*)\]\s*(?:#.*)?$/.exec(line);
    if (envVarsMatch) {
      envVars = parseEnvVarNames(envVarsMatch[1]);
    }
  }

  if (command === null || args === null) return null;
  return {
    command,
    args,
    ...(envVars.length === 0 ? {} : { env_vars: envVars }),
  };
}

export function removeTomlMcpServer(
  content: string,
  name: string,
): { content: string; removed: boolean } {
  const lines = content.split('\n');
  const ranges = findOurRanges(lines, name);
  if (ranges.length === 0) return { content, removed: false };
  return { content: dropRanges(lines, ranges).join('\n'), removed: true };
}

export function upsertTomlMcpServer(
  content: string,
  name: string,
  entry: McpServerEntry,
): { content: string; action: 'added' | 'updated' | 'skipped-existing' } {
  const rendered = renderTomlMcpServer(name, entry);
  const lines = content.split('\n');
  const ranges = findOurRanges(lines, name);
  if (ranges.length === 1) {
    const [s, e] = ranges[0];
    if (lines.slice(s, e).join('\n').trim() === rendered.trim()) {
      return { content, action: 'skipped-existing' };
    }
  }
  let base = ranges.length ? dropRanges(lines, ranges).join('\n') : content;
  if (base.length > 0 && !base.endsWith('\n')) base += '\n';
  if (base.length > 0 && !base.endsWith('\n\n')) base += '\n';
  return {
    content: base + rendered,
    action: ranges.length ? 'updated' : 'added',
  };
}
