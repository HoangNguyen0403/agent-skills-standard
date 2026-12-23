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
      if (parts.some(words => !words.includes('--help') && (isLoaderName(words[0]) || words[0] === 'mcp-agent_skills_standard' && isLoaderName(words[1])))) return true;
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
    else if (words[0] === 'timeout' && words.length >= 3) words.splice(0, 2);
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
  const parts = chunks.map(normalizeWords);
  return parts.some(part => !part) ? null : parts;
}
// The words themselves, and for "pnpm <script>" also the one simple command behind it.
function commandForms(words, packageJson) {
  const own = words[0] === 'pnpm' && words[1] === 'run' ? ['pnpm', ...words.slice(2)] : words;
  const script = own[0] === 'pnpm' ? packageJson?.scripts?.[own[1]] : null;
  const body = typeof script === 'string' ? normalizeWords(script) : null;
  return body ? [own, body.concat(own.slice(2))] : [own];
}
function isProjectFolder(folder, root) {
  if (folder === root) return true;
  try { return fs.realpathSync(folder) === root; } catch { return false; }
}
function commandMatches(declared, actual, packageJson, root) {
  if (typeof declared !== 'string' || typeof actual !== 'string') return false;
  if (declared.trim() === actual.trim()) return true;
  const declaredWords = normalizeWords(declared), parts = commandParts(actual);
  if (!declaredWords || !parts) return false;
  const expected = commandForms(declaredWords, packageJson);
  let folder = root; // null: unknown
  for (const words of parts) {
    if (words[0] === 'cd') {
      const target = words.length === 2 && !/^[-~]/.test(words[1]) ? words[1] : '';
      folder = target && (folder || path.isAbsolute(target)) ? path.resolve(folder || root, target) : null;
    } else if (isProjectFolder(folder, root)) {
      const forms = commandForms(words, packageJson);
      if (forms.some(form => expected.some(want => want.every((word, i) => form[i] === word)))) return true;
    }
  }
  return false;
}
function checkPassed(command, result, packageJson, root) {
  if (!result || result.isError || result.async) return false;
  if (result.status !== undefined && result.status !== 'completed') return false;
  return commandMatches(command, result.command, packageJson, root);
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
function checkPassedAfter(rule, command, edits, runs, packageJson, root) {
  const editAt = lastEditAt([rule], edits);
  const latest = runs.filter(run => run.at > editAt && run.command && commandMatches(command, run.command, packageJson, root)).reduce((found, run) => !found || run.at >= found.at ? run : found, null);
  return !!latest && checkPassed(command, { ...latest.result, command: latest.command }, packageJson, root);
}
// How things stand after this finish. Nothing new since the last record: no new record.
function appendRecord(pi, branch, editAt, result, rules) {
  const ids = [...new Set(rules.map(rule => rule.id))];
  const last = branch.slice(editAt + 1).findLast(e => e.customType === 'ags-finish-check' && e.data?.v === 1)?.data;
  if (result !== 'reminded' && last?.result === result && JSON.stringify(last.rules) === JSON.stringify(ids)) return;
  pi.appendEntry('ags-finish-check', { v: 1, result, rules: ids });
}
function isLabelled(branch, editAt, rule) {
  return branch.slice(editAt + 1).some(e => e.customType === 'ags-finish-check' && e.data?.result === 'not_verified' && e.data.rules?.includes(rule.id));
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
              context.push('When you are done, run ' + '\x60' + command + '\x60' + ' without a pipe before you finish.' + reasonOf(rule));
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
      const pkg = readJson(path.join(root, 'package.json'));
      const missing = rules.flatMap(rule => rule.checks
        .filter(command => !checkPassedAfter(rule, command, edits, runs, pkg, root))
        .map(command => ({ rule, command })));
      const editAt = lastEditAt(rules, edits);
      if (!missing.length) { appendRecord(pi, branch, editAt, 'passed', rules); return; }
      const missingEditAt = lastEditAt(missing.map(({ rule }) => rule), edits);
      const answer = lastAssistantText(branch, missingEditAt);
      const open = missing.filter(({ rule, command }) => !isLabelled(branch, lastEditAt([rule], edits), rule) && !hasNotVerified(answer, command));
      const blocked = open.filter(({ rule }) => rule.action === 'block');
      const reminders = branch.slice(missingEditAt + 1).filter(e => e.customType === 'ags-finish-check' && e.data?.result === 'reminded').length;
      if (blocked.length && reminders < 2) {
        const lines = blocked.map(({ rule, command }) => {
          const file = edits.findLast(edit => covers(rule, edit.path)).path;
          return command + ' has not passed since you changed ' + file + '. Run it without a pipe.' + reasonOf(rule) + ' If you cannot, end with NOT VERIFIED: ' + command + ', because <reason>.';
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
