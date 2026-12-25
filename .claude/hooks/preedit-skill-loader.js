#!/usr/bin/env node
// ags-hook-version: 2.13.0+native-pointer.3
/**
 * PreToolUse hook: require load_skills_for_files() before any code edit.
 * Installed by agent-skills-standard (ags sync). Remove via: ags hooks uninstall
 * Advisory by default (exits 0). With AGS_HOOK_ENFORCE=1 (opt-in via
 * `ags hooks install --enforce`) it exits 2 when any of:
 *   1. the target file matches the fixed identity/secret deny-list below,
 *   2. the session transcript has no load_skills_for_files() call covering
 *      this file, or
 *   3. that call returned a "delivery: native-skill <name>" pointer for this
 *      file and no later-or-equal Skill tool_use invoked <name>.
 * Enforcement reads Claude Code's `transcript_path` from hook stdin; hosts
 * that do not send it fail open with a warning.
 */
const fs = require('fs');
const path = require('path');

const REPO_ROOT = process.env.CLAUDE_PROJECT_DIR || path.resolve(__dirname, '../../');
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const SKIP_DIRS = [
  path.resolve(REPO_ROOT, '.claude'),
  path.resolve(REPO_ROOT, '.gemini'),
  path.resolve(REPO_ROOT, '.codex'),
  path.resolve(REPO_ROOT, '.github'),
  path.resolve(REPO_ROOT, '.cursor'),
  path.resolve(REPO_ROOT, '.roo'),
  path.resolve(REPO_ROOT, '.trae'),
  path.resolve(REPO_ROOT, '.opencode'),
  path.resolve(REPO_ROOT, '.kiro'),
  path.resolve(REPO_ROOT, '.windsurf'),
  path.resolve(REPO_ROOT, '.agents'),
  path.resolve(REPO_ROOT, '.vscode'),
];
const SKIP_FILES = [
  path.resolve(REPO_ROOT, 'AGENTS.md'),
  path.resolve(REPO_ROOT, 'CLAUDE.md'),
];

function shouldSkip(filePath) {
  try {
    const real = path.resolve(filePath);
    // Boundary-aware: '.github-extra' must not match '.github'.
    if (SKIP_DIRS.some(d => real === d || real.startsWith(d + path.sep))) return true;
    if (SKIP_FILES.includes(real)) return true;
    return false;
  } catch {
    return false;
  }
}

const ENFORCE = process.env.AGS_HOOK_ENFORCE === '1';
const DENY_BASENAMES = new Set(['SOUL.md', 'MEMORY.md']);
const DENY_PATTERNS = [
  /(^|[\\/])\.env(\.[^\\/]*)?$/i,
  /(^|[\\/])\.ssh([\\/]|$)/i,
  /credentials[^\\/]*\.(json|ya?ml)$/i,
];

function isDenied(filePath) {
  if (DENY_BASENAMES.has(path.basename(filePath))) return true;
  return DENY_PATTERNS.some(re => re.test(filePath));
}
// Mirrors match.ts
function normalizePath(p) {
  let norm = p.split('\\').join('/');
  while (norm.startsWith('./')) norm = norm.slice(2);
  return norm;
}

function matchesPattern(pattern, relPath) {
  const normPat = normalizePath(pattern);
  const normPath = normalizePath(relPath);
  if (normPat === '**') return true;
  if (!normPat.includes('/')) {
    const base = normPath.includes('/') ? normPath.slice(normPath.lastIndexOf('/') + 1) : normPath;
    let segRe = '^';
    for (let i = 0; i < normPat.length; i++) {
      const c = normPat[i];
      if (c === '*') segRe += '[^/]*';
      else if (c === '?') segRe += '[^/]';
      else segRe += '-\\^$*+?.()|[]{}'.indexOf(c) !== -1 ? '\\' + c : c;
    }
    segRe += '$';
    return new RegExp(segRe).test(base);
  }
  let reStr = '^';
  let i = 0;
  while (i < normPat.length) {
    if (normPat.startsWith('/**/', i)) {
      reStr += '(?:/.+)?/';
      i += 4;
    } else if (i === 0 && normPat.startsWith('**/', i)) {
      reStr += '(?:.+/)?';
      i += 3;
    } else if (normPat.startsWith('/**', i) && i + 3 === normPat.length) {
      reStr += '(?:/.*)?';
      i += 3;
    } else {
      const c = normPat[i];
      if (c === '*') reStr += '[^/]*';
      else if (c === '?') reStr += '[^/]';
      else reStr += '-\\^$*+?.()|[]{}'.indexOf(c) !== -1 ? '\\' + c : c;
      i++;
    }
  }
  reStr += '$';
  return new RegExp(reStr).test(normPath);
}

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { input += chunk; });

// ── Enforce mode: transcript verification ────────────────────────────────────
// Claude Code sends `transcript_path` (session JSONL) on hook stdin. A target
// file is covered when an assistant tool_use named *load_skills_for_files*
// listed a file that either equals the target's normalized project-relative
// path or shares its extension. Extension matching is deliberately lenient:
// loading rules for one *.ts file covers sibling *.ts edits. Only the last
// 5 MB is read, keeping the 5s hook timeout safe.
const TRANSCRIPT_MAX_BYTES = 5 * 1024 * 1024;

function readTranscriptTail(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - TRANSCRIPT_MAX_BYTES);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    return buf.toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function toRelPath(p, projectDir) {
  // Resolve first so 'src/../Makefile' and 'Makefile' compare equal.
  return normalizePath(path.relative(projectDir, path.resolve(projectDir, p)));
}

function fileExtension(p) {
  const base = p.slice(p.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot).toLowerCase() : '';
}

function toolUseBlocks(entry) {
  const blocks = [];
  if (entry && entry.message && Array.isArray(entry.message.content)) {
    blocks.push(...entry.message.content);
  }
  if (entry && Array.isArray(entry.content)) blocks.push(...entry.content);
  return blocks;
}

// `mcp.context_reuse: native` lets load_skills_for_files return a pointer
// instead of the body: "<!-- skill: <cat>/<id> | matched: <why>; delivery:
// native-skill <category>-<skill> -->". The host only puts those rules into
// context when the Skill tool is invoked for that name, so an edit is only
// accepted when a Skill tool_use for the same name appears at or after the
// pointer. A pointer is only attributed to this edit when its own "matched"
// reason covers the edited file; a call that listed several files must not
// demand another language's skill. No pointer => the old behaviour exactly.
const SKILL_MARKER_RE =
  /<!-- skill: (\S+) \| matched: ([^\n]*?)(?:; delivery: native-skill ([A-Za-z0-9._-]+))? -->/g;

function blockText(value) {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return '';
  let out = '';
  for (let i = 0; i < value.length; i++) {
    const part = value[i];
    if (part && part.type === 'text' && typeof part.text === 'string') {
      out += part.text + '\n';
    }
  }
  return out;
}

// One entry per delivered skill: body markers carry no delivery name.
function skillMarkers(text) {
  const found = [];
  SKILL_MARKER_RE.lastIndex = 0;
  let match;
  while ((match = SKILL_MARKER_RE.exec(text)) !== null) {
    found.push({
      query: match[1],
      why: match[2],
      name: match[3] || null,
    });
  }
  return found;
}

/**
 * Expands `{a,b}` alternation the way minimatch does (the MCP's matcher).
 * Returns null when the pattern uses syntax this expansion cannot decide.
 */
function expandBraces(pattern) {
  const open = pattern.indexOf('{');
  if (open === -1) return [pattern];
  let depth = 0;
  let close = -1;
  for (let i = open; i < pattern.length; i++) {
    if (pattern[i] === '{') depth++;
    else if (pattern[i] === '}') {
      depth--;
      if (depth === 0) {
        close = i;
        break;
      }
    }
  }
  if (close === -1) return null;
  const body = pattern.slice(open + 1, close);
  if (body.indexOf('{') !== -1) return null;
  const parts = body.split(',');
  // minimatch leaves a comma-less `{a}` literal; the matcher escapes it too.
  if (parts.length < 2) return [pattern];
  const head = pattern.slice(0, open);
  const tail = pattern.slice(close + 1);
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const rest = expandBraces(head + parts[i] + tail);
    if (rest === null) return null;
    for (let j = 0; j < rest.length; j++) out.push(rest[j]);
  }
  return out;
}

/**
 * Whether a `file:<glob>` pointer requires a Skill invocation for this edit.
 *
 * True means required. The MCP matches with minimatch (braces, classes,
 * extglobs), so any syntax this hook cannot evaluate exactly is treated as
 * covering: a false "does not cover" would silently bypass enforcement.
 */
function fileGlobRequires(glob, target) {
  const pattern = glob.trim();
  if (pattern === '') return true;
  if (pattern.charAt(0) === '!') return true;
  if (/[\[\]]/.test(pattern)) return true;
  if (/[@+!?*]\(/.test(pattern)) return true;
  const expanded = expandBraces(pattern);
  if (expanded === null) return true;
  for (let i = 0; i < expanded.length; i++) {
    if (/[{}]/.test(expanded[i])) return true;
    if (matchesPattern(expanded[i], target)) return true;
  }
  return false;
}

/**
 * Whether one delivered skill must be invoked before this edit.
 *
 * - `file:<glob>`: required only when the glob covers the target.
 * - `composite:via <cat>/<id>`: required when the skill it was triggered by
 *   is itself required for this edit in the same call result; a missing or
 *   unresolvable trigger is required (fail closed).
 * - `keyword:` / `direct:`: the call already covers this file, so the body is
 *   required (fail closed).
 * - anything unparseable: required.
 */
function markerRequires(entry, byQuery, target, seen) {
  const sep = entry.why.indexOf(':');
  if (sep <= 0) return true;
  const kind = entry.why.slice(0, sep);
  const reason = entry.why.slice(sep + 1).trim();
  if (kind === 'file') return fileGlobRequires(reason, target);
  if (kind === 'composite') {
    const via = /^via (\S+)$/.exec(reason);
    if (!via) return true;
    const trigger = byQuery[via[1]];
    if (!trigger || seen[via[1]]) return true;
    seen[via[1]] = true;
    return markerRequires(trigger, byQuery, target, seen);
  }
  // Defensive: load_skills_for_files results only carry file/composite
  // reasons, so any other kind (keyword, direct, unknown) fails closed.
  return true;
}

// null = unusable transcript, else { covered, missingNativeSkills }.
function inspectTranscript(transcriptPath, filePath, projectDir) {
  if (typeof transcriptPath !== 'string' || transcriptPath === '') return null;
  let text;
  try {
    text = readTranscriptTail(transcriptPath);
  } catch {
    return null;
  }
  const target = toRelPath(filePath, projectDir);
  const targetExt = fileExtension(target);
  const lines = text.split('\n');
  // A call covers the target when it lists it, or a sibling with the same
  // extension. The latter is why per-pointer reasons must narrow attribution.
  const callCovers = function (files) {
    if (!Array.isArray(files)) return false;
    for (let k = 0; k < files.length; k++) {
      if (typeof files[k] !== 'string') continue;
      const candidate = toRelPath(files[k], projectDir);
      if (candidate === target) return true;
      if (targetExt !== '' && fileExtension(candidate) === targetExt) return true;
    }
    return false;
  };

  // Pass 1: which load_skills_for_files tool calls covered this file.
  const coveringCalls = {};
  let covered = false;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].indexOf('load_skills_for_files') === -1) continue;
    let entry;
    try { entry = JSON.parse(lines[i]); } catch { continue; }
    const blocks = toolUseBlocks(entry);
    for (let j = 0; j < blocks.length; j++) {
      const block = blocks[j];
      if (!block || block.type !== 'tool_use') continue;
      const name = typeof block.name === 'string' ? block.name : '';
      if (!name.endsWith('load_skills_for_files')) continue;
      if (!callCovers(block.input && block.input.files)) continue;
      covered = true;
      if (typeof block.id === 'string') coveringCalls[block.id] = true;
    }
  }

  // Pass 2: pointer deliveries and Skill invocations, in transcript order.
  const pointers = [];
  const invocations = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.indexOf('native-skill') === -1 && line.indexOf('"Skill"') === -1) {
      continue;
    }
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    const blocks = toolUseBlocks(entry);
    for (let j = 0; j < blocks.length; j++) {
      const block = blocks[j];
      if (!block) continue;
      if (block.type === 'tool_use') {
        if (
          block.name === 'Skill' &&
          block.input &&
          typeof block.input.skill === 'string'
        ) {
          invocations.push({ at: i, name: block.input.skill });
        }
        continue;
      }
      if (block.type !== 'tool_result') continue;
      if (
        typeof block.tool_use_id !== 'string' ||
        !coveringCalls[block.tool_use_id]
      ) {
        continue;
      }
      const markers = skillMarkers(blockText(block.content));
      // Composite reasons name the skill that triggered them, so resolve
      // against every skill this same call delivered (pointer or body).
      const byQuery = {};
      for (let k = 0; k < markers.length; k++) {
        if (!byQuery[markers[k].query]) byQuery[markers[k].query] = markers[k];
      }
      for (let k = 0; k < markers.length; k++) {
        if (!markers[k].name) continue;
        const seen = {};
        seen[markers[k].query] = true;
        if (!markerRequires(markers[k], byQuery, target, seen)) continue;
        pointers.push({ at: i, name: markers[k].name });
      }
    }
  }

  const missingNativeSkills = [];
  for (let i = 0; i < pointers.length; i++) {
    const pointer = pointers[i];
    if (missingNativeSkills.indexOf(pointer.name) !== -1) continue;
    let satisfied = false;
    for (let j = 0; j < invocations.length; j++) {
      if (
        invocations[j].name === pointer.name &&
        invocations[j].at >= pointer.at
      ) {
        satisfied = true;
        break;
      }
    }
    if (!satisfied) missingNativeSkills.push(pointer.name);
  }

  return { covered: covered, missingNativeSkills: missingNativeSkills };
}

process.stdin.on('end', () => {
  try {
    const data = JSON.parse(input);
    if (!EDIT_TOOLS.has(data.tool_name)) process.exit(0);

    const filePath = data.tool_input?.file_path || '';
    if (!filePath) process.exit(0);
    const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
    const policyFile = path.join(projectDir, '.ags/policy.json');
    let policyDoc = null;
    if (fs.existsSync(policyFile)) {
      try {
        const raw = fs.readFileSync(policyFile, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && parsed.schema_version === 1 && Array.isArray(parsed.rules)) {
          let hasConflict = false;
          let invalidShape = false;
          const patternActions = {};
          for (let i = 0; i < parsed.rules.length; i++) {
            const r = parsed.rules[i];
            if (r && r.kind === 'protected_path') {
              if (!Array.isArray(r.paths) || !r.paths.every(function(p) { return typeof p === 'string'; })) {
                invalidShape = true;
                break;
              }
              const act = r.action || 'warn';
              for (let j = 0; j < r.paths.length; j++) {
                const np = normalizePath(r.paths[j]);
                if (patternActions[np] && patternActions[np] !== act) {
                  hasConflict = true;
                  break;
                }
                patternActions[np] = act;
              }
              if (hasConflict) break;
            }
          }
          if (invalidShape) {
            console.error('[AGS POLICY] ignored: invalid protected_path rule shape');
          } else if (hasConflict) {
            console.error('[AGS POLICY] ignored: conflicting action for pattern');
          } else {
            policyDoc = parsed;
          }
        } else {
          console.error('[AGS POLICY] ignored: schema_version must be 1 and rules must be an array');
        }
      } catch (err) {
        console.error('[AGS POLICY] ignored: ' + (err && err.message ? err.message : String(err)));
      }
    }

    if (policyDoc) {
      const relPath = normalizePath(path.isAbsolute(filePath) ? path.relative(projectDir, filePath) : filePath);
      const matched = [];
      for (let i = 0; i < policyDoc.rules.length; i++) {
        const r = policyDoc.rules[i];
        if (r && r.kind === 'protected_path' && Array.isArray(r.paths)) {
          if (r.paths.some(function(p) { return matchesPattern(p, relPath); })) {
            matched.push(r);
          }
        }
      }

      if (matched.length > 0) {
        const BYPASS = process.env.AGS_POLICY_BYPASS === '1' || process.env.AGS_POLICY_BYPASS === 'true';
        if (BYPASS) {
          // Waives policy rules only; deny-list and transcript gates still apply.
          const waived = matched.map(function(m) { return m.id; }).join(', ');
          console.error('[AGS POLICY] bypass active: waived ' + waived);
        } else {
          const blockRule = matched.find(function(m) { return (m.action || 'warn') === 'block'; });
          if (blockRule) {
            if (ENFORCE) {
              console.error('[AGS BLOCKED] ' + blockRule.id + ': ' + blockRule.reason);
              process.exit(2);
            } else {
              console.error('[AGS POLICY WARN] ' + blockRule.id + ': ' + blockRule.reason);
            }
          }

          for (let i = 0; i < matched.length; i++) {
            const m = matched[i];
            if ((m.action || 'warn') === 'warn') {
              console.error('[AGS POLICY WARN] ' + m.id + ': ' + m.reason);
            }
          }
        }
      }
    }

    if (ENFORCE && isDenied(filePath)) {
      console.error(
        '[AGS BLOCKED] Refusing to edit ' + path.basename(filePath) + ': ' +
        'matches the default identity/secret deny-list (SOUL.md, MEMORY.md, .env*, .ssh/, credentials*.json|yaml).\n' +
        'If this edit is intentional, re-run `ags hooks install` (without --enforce) to return to advisory-only mode.'
      );
      process.exit(2);
    }

    // Harness / agent-config paths (.claude, .github, .codex, .agents, AGENTS.md,
    // CLAUDE.md, ...) skip only the skill-loading gate and the reminder below:
    // they are agent configuration, not skill-governed source. Policy rules and
    // the secret deny-list above already ran, so they still protect these paths.
    if (shouldSkip(filePath)) process.exit(0);

    if (ENFORCE) {
      const relTarget = toRelPath(filePath, projectDir);
      const inspection = inspectTranscript(
        data.transcript_path,
        filePath,
        projectDir
      );
      if (inspection === null) {
        console.error(
          '[AGS HOOK] No readable transcript_path on hook stdin; cannot verify ' +
          'load_skills_for_files(). Allowing this edit (fail-open).'
        );
      } else if (inspection.covered === false) {
        console.error(
          '[AGS BLOCKED] No load_skills_for_files() call covering ' + relTarget + ' in this session transcript.\n' +
          '-> Call load_skills_for_files(files=[ "' + relTarget + '" ]) on the agent-skills-standard MCP, then retry.\n' +
          '-> To return to advisory-only mode, re-run `ags hooks install` (without --enforce).'
        );
        process.exit(2);
      } else if (inspection.missingNativeSkills.length > 0) {
        const names = inspection.missingNativeSkills
          .map(function (name) { return '`' + name + '`'; })
          .join(', ');
        console.error(
          '[AGS BLOCKED] ' + relTarget + ' was delivered as a native-skill pointer but the skill was not invoked: ' + names + '.\n' +
          '-> load_skills_for_files returned a pointer instead of the rules, so invoke the Skill tool with ' + names + ' now, then retry.\n' +
          '-> To return to advisory-only mode, re-run `ags hooks install` (without --enforce).'
        );
        process.exit(2);
      }
    }

    const fileName = path.basename(filePath);
    console.log(
      '[SKILL TRIGGER] Editing: ' + fileName + '\n' +
      '-> Call load_skills_for_files(files=[ "' + filePath + '" ]) on the ' +
      'agent-skills-standard MCP. It returns applicable SKILL.md rules, ' +
      'or nothing if no skills match this file type.\n' +
      '-> If this work spans a whole framework or migration, also call ' +
      'get_category_guide(category="...") for the framework-level map.'
    );
    process.exit(0);
  } catch {
    process.exit(0);
  }
});
