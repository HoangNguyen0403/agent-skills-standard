/**
 * OMP extension for the skill reminder and finish checks.
 * Keep this CommonJS source dependency-free: HookService installs it verbatim.
 */
export const OMP_HOOK_JS = String.raw`// ags-hook-version: {{version}}
const fs = require('node:fs');
const path = require('node:path');

const SKIP_DIRS = ['.omp', '.agents', '.claude', '.codex', '.cursor', '.gemini', '.github', '.kiro', '.opencode', '.roo', '.trae', '.windsurf', '.vscode'];
const SKIP_FILES = new Set(['AGENTS.md', 'CLAUDE.md']);
const LOADERS = ['load_skills_for_files', 'load_skills_for_keywords', 'get_skill'];
const warnedSessions = new WeakSet();

function normalize(p) {
  return String(p).replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
}
function escapeRegexChar(c) {
  return '-\\^$*+?.()|[]{}'.includes(c) ? '\\' + c : c;
}
function matches(pattern, file) {
  const p = normalize(pattern), f = normalize(file);
  if (p === '**') return true;
  if (!p.includes('/')) {
    let r = '^';
    for (const c of p) r += c === '*' ? '[^/]*' : c === '?' ? '[^/]' : escapeRegexChar(c);
    return new RegExp(r + '$').test(f.split('/').pop());
  }
  let r = '^';
  for (let i = 0; i < p.length;) {
    if (i === 0 && p.startsWith('**/')) { r += '(?:.+/)?'; i += 3; }
    else if (p.startsWith('/**/', i)) { r += '(?:/.+)?/'; i += 4; }
    else if (p.startsWith('/**', i) && i + 3 === p.length) { r += '(?:/.*)?'; i += 3; }
    else { const c = p[i++]; r += c === '*' ? '[^/]*' : c === '?' ? '[^/]' : escapeRegexChar(c); }
  }
  return new RegExp(r + '$').test(f);
}
function isLoaderName(name) {
  return typeof name === 'string' && LOADERS.some(loader => name === loader || name.startsWith('mcp__') && name.endsWith('_' + loader));
}
function codeCallsLoader(code) {
  let clean = '', quote = '', lineComment = false, blockComment = false, escaped = false;
  for (let i = 0; i < code.length; i++) {
    const c = code[i], next = code[i + 1];
    if (lineComment) { if (c === '\n') { lineComment = false; clean += '\n'; } else clean += ' '; continue; }
    if (blockComment) { if (c === '*' && next === '/') { blockComment = false; clean += '  '; i++; } else clean += c === '\n' ? '\n' : ' '; continue; }
    if (quote) { if (escaped) escaped = false; else if (c === '\\') escaped = true; else if (c === quote) quote = ''; clean += c === '\n' ? '\n' : ' '; continue; }
    if (c === '/' && next === '/') { lineComment = true; clean += '  '; i++; continue; }
    if (c === '/' && next === '*') { blockComment = true; clean += '  '; i++; continue; }
    if (c === "'" || c === '"' || c === '\x60') { quote = c; clean += ' '; continue; }
    clean += c;
  }
  if (/\bagent_skills_standard\.(?:load_skills_for_files|load_skills_for_keywords|get_skill)\s*\(/.test(clean)) return true;
  for (const match of clean.matchAll(/\bmcp__[A-Za-z0-9_]+\s*\(/g)) if (isLoaderName(match[0].slice(0, -1).trim())) return true;
  return false;
}
function isRuleLoaded(branch) {
  const calls = toolCalls(branch);
  return branch.some(entry => {
    if (entry.type !== 'message' || entry.message?.role !== 'toolResult' || entry.message.isError || entry.message.details?.async) return false;
    const call = calls.get(entry.message.toolCallId);
    if (!call) return false;
    if (isLoaderName(call.name)) return true;
    if (call.name === 'eval' && typeof call.args.code === 'string' && codeCallsLoader(call.args.code)) return true;
    if (call.name === 'bash') {
      const parts = commandParts(call.args.command) || [];
      if (parts.some(({ words }) => !words.includes('--help') && (isLoaderName(words[0]) || words[0] === 'mcp-agent_skills_standard' && isLoaderName(words[1])))) return true;
    }
    if (call.name !== 'read') return false;
    const target = call.args.path || call.args.file;
    return typeof target === 'string' && /(?:SKILL\.md|skill:\/\/)/i.test(target);
  });
}
function relFile(root, target) {
  try { root = fs.realpathSync(root); } catch {}
  const abs = path.resolve(root, target);
  let resolved = abs;
  try { resolved = fs.realpathSync(abs); }
  catch {
    let parent = path.dirname(abs), tail = path.basename(abs);
    while (true) {
      try { resolved = path.join(fs.realpathSync(parent), tail); break; }
      catch {
        const next = path.dirname(parent);
        if (next === parent) break;
        tail = path.join(path.basename(parent), tail);
        parent = next;
      }
    }
  }
  const rel = normalize(path.relative(root, resolved));
  if (rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) return null;
  return rel;
}
function tokenize(input) {
  if (/[\r\n]/.test(input)) return null;
  const words = [];
  let word = '', quote = '';
  for (const c of input) {
    if (c === '\\' && quote !== "'") return null;
    if (quote) { if (c === quote) quote = ''; else word += c; continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (/\s/.test(c)) { if (word) { words.push(word); word = ''; } continue; }
    if ('|;&'.includes(c) || c === '\x60' || c === '$') return null;
    word += c;
  }
  if (quote) return null;
  if (word) words.push(word);
  return words;
}
function stripRedirects(command) {
  let text = command.trim(), previous;
  do {
    previous = text;
    text = text.replace(/\s+(?:2>&1|>&2)\s*$/, '').replace(/(?:^|\s*)>\s*(?:"[^"]*"|'[^']*'|[^\s|;&<>]+)\s*$/, '');
  } while (text !== previous);
  return text;
}
function normalizeWords(input) {
  let words = tokenize(stripRedirects(input));
  if (!words) return null;
  while (words.length) {
    if (words[0] === 'time' && words[1] === '-p') words.splice(0, 2);
    else if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0]) || words[0] === 'rtk' || words[0] === 'time' || words[0] === 'command' || words[0] === 'builtin') words.shift();
    else if (words[0] === 'timeout' && /^\d/.test(words[1])) words.splice(0, 2);
    else break;
  }
  const firstWord = words.find(word => word !== '!');
  if (firstWord && ['exit', 'exec', 'eval', 'trap', 'hash', 'pushd', 'popd'].includes(firstWord)) return null;
  return words.length ? words : null;
}
function stripShellComment(command) {
  let quote = '';
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === '#' && (i === 0 || /\s/.test(command[i - 1]))) {
      const newline = command.indexOf('\n', i);
      if (newline !== -1 && command.slice(newline + 1).trim()) return null;
      return command.slice(0, i);
    }
  }
  return command;
}
function commandParts(command) {
  if (typeof command !== 'string') return null;
  const uncommented = stripShellComment(command);
  if (uncommented === null) return null;
  const normalized = uncommented.replace(/\\\n/g, '').trim();
  if (/[\r\n]/.test(normalized)) return null;
  const chunks = normalized.split(/\s*&&\s*/);
  if (!chunks.length) return null;
  const parts = chunks.map(raw => ({ raw, words: normalizeWords(raw) }));
  return parts.some(part => !part.words) ? null : parts;
}
// Cuts a call into its parts at ; | & and line ends, but not inside quotes: a filter can hold a |, and a commit message the command.
// Comments and text after << are left out, because they can hold the command, too.
function callParts(command) {
  const parts = [''];
  let quote = '';
  for (let i = 0; i < command.length; i++) {
    let c = command[i];
    if (c === '\\' && quote !== "'") c += command[++i] || '';
    else if (quote) { if (c === quote) quote = ''; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === '<' && command[i + 1] === '<') break;
    else if (c === '#' && (i === 0 || /[\s;|&]/.test(command[i - 1]))) {
      const lineEnd = command.indexOf('\n', i);
      if (lineEnd === -1) break;
      i = lineEnd - 1;
      continue;
    } else if (';|&\r\n'.includes(c)) { parts.push(''); continue; }
    parts[parts.length - 1] += c;
  }
  return parts;
}
function runsCommand(declared, actual, root) {
  if (commandMatches(declared, actual, root)) return true;
  const expected = normalizeWords(declared);
  if (!expected || typeof actual !== 'string') return false;
  return callParts(actual).some(part => {
    if (!part.includes(expected[0])) return false;
    const words = normalizeWords(part);
    return !!words && expected.every((word, i) => words[i] === word);
  });
}
function isProjectFolder(folder, root) {
  if (folder === root) return true;
  try { return fs.realpathSync(folder) === root; } catch { return false; }
}
const PREVIEW_LONG_ARGS = new Set(['--dry-run', '--help', '--version']);
const MAKE_PREVIEW_LONG_NAMES = ['dry-run', 'just-print', 'recon', 'question', 'touch', 'help', 'version'];
// GNU make accepts unambiguous long-option prefixes (--dry, --just-p) and -h/-v/-r aliases.
const MAKE_PREVIEW_LONG_ALIASES = ['h', 'v', 'r'];
const DEFAULT_RUNNER = { long: [], short: '', valueOptions: '', longValues: [] };
const MAKE_RUNNER = {
  long: ['--dry-run', '--just-print', '--recon', '--question', '--touch'],
  short: 'nqthv',
  valueOptions: 'CfIoWjlO',
  // Required-value options only: -j/--jobs, -l/--load-average, --max-load, --output-sync and
  // --debug take an optional value, and GNU make never reads the next word for those.
  longValues: ['--directory', '--file', '--makefile', '--include-dir', '--old-file', '--assume-old', '--new-file', '--assume-new', '--eval'],
};
const RUNNERS = {
  make: MAKE_RUNNER,
  gmake: MAKE_RUNNER,
  pytest: {
    long: ['--collect-only'],
    short: '',
    valueOptions: 'kmoncpW',
    longValues: ['--deselect', '--ignore', '--ignore-glob', '--maxfail', '--tb', '--rootdir', '--confcutdir', '--junitxml', '--junit-prefix'],
  },
  cargo: {
    long: ['--no-run'],
    short: '',
    valueOptions: 'pj',
    longValues: ['--package', '--jobs', '--target', '--target-dir', '--features', '--config', '--manifest-path', '--profile', '--test', '--bench', '--bin', '--example'],
  },
  grep: {
    long: [],
    short: '',
    valueOptions: 'efmABCD',
    longValues: ['--regexp', '--file', '--max-count', '--after-context', '--before-context', '--context', '--include', '--exclude', '--exclude-dir', '--label'],
  },
};
// An argument that only previews, prints, or skips execution: the check did not really run.
function previewArgument(word, runner) {
  if (typeof word !== 'string' || !word.startsWith('-') || word === '-') return false;
  if (word.startsWith('--')) {
    const flag = word.split('=', 1)[0], name = flag.slice(2);
    if (PREVIEW_LONG_ARGS.has(flag) || runner.long.includes(flag)) return true;
    if (runner === RUNNERS.pytest && name.length > 1 && runner.long.some(option => option.slice(2).startsWith(name))) return true;
    return runner === MAKE_RUNNER && (MAKE_PREVIEW_LONG_NAMES.some(option => option === name || name.length > 1 && option.startsWith(name)) || MAKE_PREVIEW_LONG_ALIASES.includes(name));
  }
  for (const c of word.slice(1)) {
    if (runner.short.includes(c)) return true;
    if (runner.valueOptions.includes(c)) return false;
  }
  return false;
}
// Whether the word consumes the next word: a lone value option, or -j followed by a job count.
function takesValue(word, runner, nextWord) {
  if (typeof word !== 'string' || !word.startsWith('-') || word === '-' || word === '--') return false;
  if (word.startsWith('--')) {
    if (word.includes('=')) return false;
    return runner.longValues.includes(word) || (runner === MAKE_RUNNER && abbreviatedLongValue(word, runner));
  }
  return shortValueAtEnd(word.slice(1), runner, nextWord);
}
// GNU make accepts unambiguous long-option prefixes (--include-d means --include-dir), and then
// the next word is that option's value, not a flag.
function abbreviatedLongValue(word, runner) {
  const options = [...runner.longValues, ...MAKE_PREVIEW_LONG_NAMES.map(name => '--' + name)]
    .filter(option => option.startsWith(word));
  return options.length === 1 && runner.longValues.includes(options[0]);
}
// In a short cluster the first value-taking letter swallows the rest of the word; only a
// trailing one reads the next word.
function shortValueAtEnd(options, runner, nextWord) {
  for (let i = 0; i < options.length; i++) {
    if (runner === MAKE_RUNNER && options[i] === 'j') {
      return i + 1 === options.length && /^\d+$/.test(nextWord || '');
    }
    if (runner.valueOptions.includes(options[i])) return i + 1 === options.length;
  }
  return false;
}
function extraPreview(words, runner) {
  let literal = false, value = false, filters = false;
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (literal) {
      if (runner !== RUNNERS.cargo || filters) continue;
      // libtest reads args after its own -- as name filters: only --list and --help report,
      // and those lose their meaning behind -- or as the value of --skip.
      if (word === '--') { filters = true; continue; }
      if (value) { value = false; continue; }
      if (word === '--list' || word === '--help') return true;
      value = word === '--skip';
      continue;
    }
    if (value) { value = false; continue; }
    if (word === '--') { literal = true; continue; }
    if (previewArgument(word, runner)) return true;
    value = takesValue(word, runner, words[i + 1]);
  }
  return false;
}
// make splits MAKEFLAGS on whitespace, where a backslash quotes the next character.
function makeEnvWords(value) {
  const words = [];
  let word = '', escaped = false;
  for (const c of value) {
    if (escaped) { word += c; escaped = false; }
    else if (c === '\\') escaped = true;
    else if (/\s/.test(c)) { if (word) { words.push(word); word = ''; } }
    else word += c;
  }
  if (escaped) word += '\\';
  if (word) words.push(word);
  return words;
}
function makeEnvPreview(command) {
  const words = tokenize(stripRedirects(command)) || [];
  for (const word of words) {
    if (RUNNERS[path.basename(word)] === MAKE_RUNNER) break;
    const match = /^(?:GNUMAKEFLAGS|MAKEFLAGS)=(.*)$/.exec(word);
    if (!match) continue;
    const flags = makeEnvWords(match[1]);
    for (let i = 0; i < flags.length; i++) {
      const flag = flags[i];
      if (flag === '--') break; // make reads the remaining words as variable definitions
      const option = flag.startsWith('-') ? flag : i === 0 && !flag.includes('=') ? '-' + flag : '';
      if (!option) continue; // every other word without a dash is a variable assignment
      if (previewArgument(option, MAKE_RUNNER)) return true;
      if (takesValue(option, MAKE_RUNNER, flags[i + 1])) i++;
    }
  }
  return false;
}
// The declared command, word for word, in the project folder. Extra arguments are fine unless they only preview the run.
function commandMatches(declared, actual, root) {
  if (typeof actual !== 'string') return false;
  if (declared.trim() === actual.trim()) return true;
  const expected = normalizeWords(declared), parts = commandParts(actual);
  if (!expected || !parts) return false;
  const runner = RUNNERS[path.basename(expected[0])] || DEFAULT_RUNNER, make = runner === MAKE_RUNNER;
  const declaredPreview = expected.some(word => previewArgument(word, runner));
  let folder = root; // null: unknown
  for (const { words, raw } of parts) {
    if (words[0] === 'cd') {
      const target = words.length === 2 && !/^[-~]/.test(words[1]) ? words[1] : '';
      folder = target && (folder || path.isAbsolute(target)) ? path.resolve(folder || root, target) : null;
    } else if (isProjectFolder(folder, root) && expected.every((word, i) => words[i] === word)) {
      if (!extraPreview(words.slice(expected.length), runner) && !(make && !declaredPreview && makeEnvPreview(raw))) return true;
    }
  }
  return false;
}
function checkPassed(command, result, root) {
  if (!result || result.isError || result.async) return false;
  if (result.status !== undefined && result.status !== 'completed') return false;
  return commandMatches(command, result.command, root);
}
function toolCalls(branch) {
  const calls = new Map();
  for (let i = 0; i < branch.length; i++) {
    const entry = branch[i];
    const message = entry.message;
    if (entry.type !== 'message' || message?.role !== 'assistant' || !Array.isArray(message.content)) continue;
    for (const block of message.content) if (block?.type === 'toolCall') calls.set(block.id, { name: block.name, args: block.arguments || {}, at: i });
  }
  return calls;
}
function changedPaths(details, root, toolName, isError = false) {
  const paths = [];
  if (!isError && typeof details?.path === 'string') paths.push(details.path);
  if (!isError && toolName === 'write' && typeof details?.resolvedPath === 'string') paths.push(details.resolvedPath);
  for (const result of details?.perFileResults || []) if (typeof result?.path === 'string') paths.push(result.path);
  return [...new Set(paths.map(target => relFile(root, target)).filter(Boolean))];
}
function records(branch, root) {
  const calls = toolCalls(branch), edits = [], runs = [], pending = new Map();
  for (let i = 0; i < branch.length; i++) {
    const entry = branch[i];
    if (entry.type === 'message' && entry.message?.role === 'toolResult') {
      const call = calls.get(entry.message.toolCallId);
      if (!call) continue;
      if (call.name === 'edit' || call.name === 'write') {
        for (const rel of changedPaths(entry.message.details, root, call.name, entry.message.isError)) edits.push({ at: i, path: rel });
      } else if (call.name === 'bash') {
        const details = entry.message.details || {};
        if (details.async?.state === 'running') pending.set(details.async.jobId, { at: call.at, command: call.args.command });
        else runs.push({ at: call.at, command: call.args.command, result: { isError: entry.message.isError, ...details } });
      } else if (call.name === 'wait') {
        const jobs = entry.message.details?.jobs;
        if (Array.isArray(jobs)) for (const job of jobs) {
          const pendingRun = pending.get(job.id);
          if (pendingRun) runs.push({ ...pendingRun, result: job });
        }
      }
    }
    if (entry.customType === 'async-result') {
      const jobs = entry.details?.jobs || entry.data?.details?.jobs || entry.data?.jobs || [];
      for (const job of jobs) {
        const pendingRun = pending.get(job.jobId);
        if (pendingRun) runs.push({ ...pendingRun, result: job });
      }
    }
  }
  return { edits, runs };
}
function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}
function projectPolicy(ctx) {
  let root = ctx.cwd;
  try { root = fs.realpathSync(root); } catch {}
  const file = path.join(root, '.ags/policy.json');
  if (!fs.existsSync(file)) return { root, policy: null, error: null };
  const policy = readJson(file);
  if (!policy || policy.schema_version !== 1 || !Array.isArray(policy.rules)) {
    return { root, policy: null, error: new Error('invalid .ags/policy.json') };
  }
  return { root, policy, error: null };
}
function reasonOf(rule) {
  return typeof rule.reason === 'string' && rule.reason ? ' ' + rule.reason : '';
}
function covers(rule, file) {
  return rule.when_changed.some(pattern => matches(pattern, file));
}
function matchingRules(doc, edits) {
  const ids = new Set();
  return (doc?.rules || []).filter(rule => {
    try {
      if (rule?.kind !== 'required_check') return false;
      if (typeof rule.id !== 'string' || ids.has(rule.id)) throw new Error('id must be a name that no other rule has');
      ids.add(rule.id);
      if (!Array.isArray(rule.when_changed) || !rule.when_changed.every(pattern => typeof pattern === 'string')) throw new Error('when_changed must be an array of patterns');
      if (!Array.isArray(rule.checks) || !rule.checks.every(command => typeof command === 'string')) throw new Error('checks must be an array of commands');
      if (rule.action !== undefined && !['block', 'warn'].includes(rule.action)) throw new Error('action must be block or warn');
      return edits.some(edit => covers(rule, edit.path));
    } catch (error) {
      throw new Error('.ags/policy.json rule ' + (rule?.id || '<unknown>') + ': ' + (error?.message || String(error)));
    }
  });
}
function lastEditAt(rules, edits) {
  return edits.findLast(edit => rules.some(rule => covers(rule, edit.path)))?.at ?? -1;
}
function lastRunAfter(editAt, runs, predicate) {
  return runs.filter(run => run.at > editAt && predicate(run.command)).reduce((found, run) => !found || run.at >= found.at ? run : found, null);
}
function checkPassedAfter(rule, command, edits, runs, root) {
  const latest = lastRunAfter(lastEditAt([rule], edits), runs, text => commandMatches(command, text, root));
  return !!latest && checkPassed(command, { ...latest.result, command: latest.command }, root);
}
// How things stand after this finish. Nothing new since the last record: no new record.
function appendRecord(pi, branch, editAt, result, rules) {
  const ids = [...new Set(rules.map(rule => rule.id))];
  const last = branch.slice(editAt + 1).findLast(e => e.customType === 'ags-finish-check' && e.data?.v === 1)?.data;
  if (result !== 'reminded' && last?.result === result && JSON.stringify(last.rules) === JSON.stringify(ids)) return;
  pi.appendEntry('ags-finish-check', { v: 1, result, rules: ids });
}
// An earlier finish was accepted while this check was missing, so it already has its label.
function isLabelled(branch, rule, command, edits, runs, root) {
  const editAt = lastEditAt([rule], edits);
  return branch.some((e, i) => i > editAt && e.customType === 'ags-finish-check' && e.data?.result === 'not_verified' && e.data.rules?.includes(rule.id)
    && !checkPassedAfter(rule, command, edits, runs.filter(run => run.at < i), root));
}
function lastAssistantMessage(branch) {
  for (let i = branch.length - 1; i >= 0; i--) if (branch[i].message?.role === 'assistant') return branch[i].message;
  return null;
}
function lastAssistantText(branch, after = -1) {
  for (let i = branch.length - 1; i > after; i--) {
    const message = branch[i].message;
    if (message?.role === 'assistant' && !message.content?.some(c => c.type === 'toolCall')) return (message.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n');
  }
  return '';
}
function hasNotVerified(text, command) {
  const clean = value => value.replace(/[*_]/g, '').split('\x60').join('').trim();
  const expected = clean(command);
  return text.split('\n').some(line => {
    const normalized = clean(line).replace(/^\s*(?:(?:[-+*]|\d+[.)])\s+|>\s*)?/, '');
    const match = normalized.match(/^NOT VERIFIED:\s*(.*)$/i);
    if (!match) return false;
    const actual = clean(match[1]);
    return actual === expected || actual.startsWith(expected + ',') || actual.startsWith(expected + ' because ') || actual.startsWith(expected + ' (');
  });
}
function hook(pi) {
  pi.on('tool_result', async (event, ctx) => {
    try {
      if (!['edit', 'write'].includes(event.toolName)) return;
      const { root, policy, error } = projectPolicy(ctx);
      if (error) await warn(pi, error);
      const branch = ctx.sessionManager.getBranch();
      const changed = changedPaths(event.details, root, event.toolName, event.isError);
      if (!changed.length) return;
      const context = [];
      if (!/^(?:1|true)$/i.test(process.env.AGS_POLICY_BYPASS || '') && policy) {
        try {
          const rules = matchingRules(policy, changed.map(file => ({ path: file })));
          const alreadyHinted = new Set(branch.filter(e => e.customType === 'ags-check-hint').flatMap(e => e.data?.rules || []));
          const fresh = rules.filter(rule => !alreadyHinted.has(rule.id));
          if (fresh.length) {
            pi.appendEntry('ags-check-hint', { v: 1, rules: fresh.map(rule => rule.id) });
            for (const rule of fresh) for (const command of rule.checks) {
              context.push('When you are done, run ' + '\x60' + command + '\x60' + ' alone in one call before you finish: a \x60;\x60, \x60|\x60 or \x60&\x60 after it can hide its result, and then the run does not count.' + reasonOf(rule));
            }
          }
        } catch (error) { await warn(pi, error); }
      }
      const files = changed.filter(file => !SKIP_FILES.has(path.basename(file)) && !SKIP_DIRS.some(dir => file === dir || file.startsWith(dir + '/')));
      if (files.length && !branch.some(e => e.customType === 'ags-reminder-shown') && !isRuleLoaded(branch)) {
        pi.appendEntry('ags-reminder-shown', { v: 1 });
        context.unshift("Load this project's rules before you go on: call load_skills_for_files(files=" + JSON.stringify(files) + ") on the agent-skills-standard MCP server. Without that server, follow the skills index in AGENTS.md.");
      }
      return context.length ? { additionalContext: context.join('\n') } : undefined;
    } catch (error) { await warn(pi, error); }
  });
  pi.on('session_stop', async (_event, ctx) => {
    try {
      const { root, policy, error } = projectPolicy(ctx);
      if (error) { await warn(pi, error); return; }
      if (!policy || /^(?:1|true)$/i.test(process.env.AGS_POLICY_BYPASS || '')) return;
      const branch = ctx.sessionManager.getBranch();
      const { edits, runs } = records(branch, root);
      const rules = matchingRules(policy, edits);
      if (!rules.length) return;
      const last = lastAssistantMessage(branch);
      if (last?.stopReason === 'aborted' || last?.stopReason === 'error') return;
      const missing = rules.flatMap(rule => rule.checks
        .filter(command => !checkPassedAfter(rule, command, edits, runs, root))
        .map(command => ({ rule, command })));
      const editAt = lastEditAt(rules, edits);
      if (!missing.length) { appendRecord(pi, branch, editAt, 'passed', rules); return; }
      const missingEditAt = lastEditAt(missing.map(({ rule }) => rule), edits);
      const answer = lastAssistantText(branch, missingEditAt);
      const open = missing.filter(({ rule, command }) => !isLabelled(branch, rule, command, edits, runs, root) && !hasNotVerified(answer, command));
      const blocked = open.filter(({ rule }) => rule.action === 'block');
      const reminders = branch.slice(missingEditAt + 1).filter(e => e.customType === 'ags-finish-check' && e.data?.result === 'reminded').length;
      if (blocked.length && reminders < 2) {
        const lines = blocked.map(({ rule, command }) => {
          const ruleEditAt = lastEditAt([rule], edits);
          const file = edits.findLast(edit => covers(rule, edit.path)).path;
          const last = lastRunAfter(ruleEditAt, runs, text => runsCommand(command, text, root));
          let line;
          if (!last) line = command + ' has not passed since you changed ' + file + '. Run exactly this command, alone in one call.';
          else if (!commandMatches(command, last.command, root)) line = 'You ran ' + command + ' after you changed ' + file + ', but that run does not count: AGS cannot tell from that call whether it passed. A \x60;\x60, \x60|\x60 or \x60&\x60 after it can hide its result, and a \x60cd\x60 its folder. Run exactly this command, alone in one call.';
          else if (last.result?.status === 'running') line = command + ' has no result yet: it was still running. Wait for it before you finish.';
          else line = command + ' did not pass after you changed ' + file + '.';
          return line + reasonOf(rule) + ' If you cannot, end with NOT VERIFIED: ' + command + ', because <reason>.';
        });
        appendRecord(pi, branch, editAt, 'reminded', blocked.map(({ rule }) => rule));
        return { continue: true, additionalContext: lines.join('\n') };
      }
      if (open.length) await pi.sendMessage({ customType: 'ags-finish-check', content: open.map(({ command }) => 'NOT VERIFIED: ' + command).join('\n'), display: true, excludeFromContext: true });
      appendRecord(pi, branch, editAt, 'not_verified', missing.map(({ rule }) => rule));
    } catch (error) { await warn(pi, error); }
  });
}
async function warn(pi, error) {
  if (warnedSessions.has(pi)) return;
  warnedSessions.add(pi);
  const message = '[AGS OMP hook] ' + (error?.message || String(error));
  try {
    pi.logger?.warn?.(message);
    await pi.sendMessage({ customType: 'ags-hook-warning', content: message, display: true, excludeFromContext: true });
  } catch {}
}
module.exports = hook;
module.exports.checkPassed = checkPassed;
module.exports.matches = matches;
module.exports.checkPassedAfter = checkPassedAfter;
module.exports.changedPaths = changedPaths;
module.exports.records = records;
module.exports.isRuleLoaded = isRuleLoaded;
module.exports.hasNotVerified = hasNotVerified;
`;

export function renderOmpHook(version: string, revision: string): string {
  return OMP_HOOK_JS.replace('{{version}}', version + '+' + revision);
}
