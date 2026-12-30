import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Agent } from '../../constants';
import {
  AGENT_CAPABILITIES,
  type AgentDefinition,
} from '../../capabilities/agentCapabilities';
import type { SkillConfig } from '../../models/config';
import { ConfigService } from '../../services/ConfigService';
import { DetectionService } from '../../services/DetectionService';
import { GithubService } from '../../services/GithubService';
import {
  isFlatSkillLayout,
  skillPackagePath,
} from '../../services/SkillSyncService';
import { SyncService } from '../../services/SyncService';
import {
  resolveConfig,
  SKILL_DIR_CANDIDATES,
  type ResolvedConfig,
} from '../../../../mcp/src/config';
import {
  isKiroSkillsDir,
  SkillIndex,
} from '../../../../mcp/src/services/SkillIndex';
import { loadPolicyView } from '../../../../mcp/src/services/PolicyIndex';
import { SessionTracker } from '../../../../mcp/src/services/SessionTracker';
import {
  loadSkillsForFiles,
  type ToolContext,
  type ToolResult,
} from '../../../../mcp/src/tools';
import { SyncCommand, type SyncOutcome } from '../sync';
import { FakeRegistryTransport } from './fixtures/FakeRegistryTransport';

const TYPESCRIPT_CATEGORY = 'typescript';
const TYPESCRIPT_SKILL = 'typescript-language';
const COMMON_CATEGORY = 'common';
const COMMON_SKILL = 'common-alpha';
const WORKFLOW_NAME = 'custom-flow';
const SPECIALIST_NAME = 'specialist-reviewer';

const TYPESCRIPT_REF = 'typescript-v1.0.0';
const COMMON_REF = 'common-v1.0.0';
const WORKFLOWS_REF = 'workflows-v1.0.0';
const SPECIALISTS_REF = 'specialists-v1.0.0';

const AGENTS = Object.values(Agent);

const METADATA = JSON.stringify({
  global: { author: 'test', repository: 'https://github.com/example/repo' },
  categories: {
    typescript: { version: '1.0.0', tag_prefix: 'typescript-v' },
    common: { version: '1.0.0', tag_prefix: 'common-v' },
    specialists: { version: '1.0.0', tag_prefix: 'specialists-v' },
  },
  releases: { workflows: { version: '1.0.0', tag_prefix: 'workflows-v' } },
  file_routing: { ts: [TYPESCRIPT_CATEGORY] },
  broad_globs: ['**/*.ts'],
  base_language_skills: { [TYPESCRIPT_CATEGORY]: TYPESCRIPT_SKILL },
});

const skillMarkdown = (
  name: string,
  body: string,
  triggers: { files: string[]; keywords: string[] },
): string =>
  [
    '---',
    `name: ${name}`,
    `description: ${name} installation-check fixture`,
    'metadata:',
    '  triggers:',
    `    files: [${triggers.files.map((value) => JSON.stringify(value)).join(', ')}]`,
    `    keywords: [${triggers.keywords
      .map((value) => JSON.stringify(value))
      .join(', ')}]`,
    '---',
    '## **Priority: P1**',
    '',
    body,
    '',
  ].join('\n');

const workflowMarkdown = (body: string): string =>
  [
    '---',
    `name: ${WORKFLOW_NAME}`,
    'description: installation-check workflow fixture',
    '---',
    '',
    body,
    '',
  ].join('\n');

const specialistMarkdown = (body: string): string =>
  [
    '---',
    `name: ${SPECIALIST_NAME}`,
    'description: installation-check specialist fixture',
    '---',
    '',
    body,
    '',
  ].join('\n');

function publishRegistry(transport: FakeRegistryTransport): void {
  transport.publish(TYPESCRIPT_REF, '1'.repeat(40), {
    [`skills/${TYPESCRIPT_CATEGORY}/${TYPESCRIPT_SKILL}/SKILL.md`]:
      skillMarkdown(TYPESCRIPT_SKILL, 'typescript installation body', {
        files: ['**/*.ts'],
        keywords: [],
      }),
  });
  transport.publish(COMMON_REF, '2'.repeat(40), {
    [`skills/${COMMON_CATEGORY}/${COMMON_SKILL}/SKILL.md`]: skillMarkdown(
      COMMON_SKILL,
      'common installation body',
      { files: [], keywords: ['installation check'] },
    ),
  });
  transport.publish(WORKFLOWS_REF, '3'.repeat(40), {
    [`.agents/workflows/${WORKFLOW_NAME}.md`]: workflowMarkdown(
      'workflow installation body',
    ),
  });
  transport.publish(SPECIALISTS_REF, '4'.repeat(40), {
    [`skills/specialists/${SPECIALIST_NAME}/SKILL.md`]: specialistMarkdown(
      'specialist installation body',
    ),
  });
  transport.publish('trunk', '5'.repeat(40), {});
  for (const ref of [
    TYPESCRIPT_REF,
    COMMON_REF,
    WORKFLOWS_REF,
    SPECIALISTS_REF,
  ]) {
    transport.publishManifest(ref, transport.refs.get(ref)!);
  }
}

function writeConfig(directory: string, agents: Agent[]): Promise<void> {
  return fs.outputFile(
    path.join(directory, '.skillsrc'),
    JSON.stringify(
      {
        registry: 'https://github.com/example/repo',
        agents,
        skills_mode: 'explicit',
        skills: {
          [TYPESCRIPT_CATEGORY]: { ref: TYPESCRIPT_REF },
          [COMMON_CATEGORY]: { ref: COMMON_REF },
        },
        workflows: [WORKFLOW_NAME],
        workflows_ref: WORKFLOWS_REF,
        specialists_ref: SPECIALISTS_REF,
        mcp: { enabled: false, scope: 'disabled', prompted: true },
        custom_overrides: [],
      } satisfies SkillConfig,
      null,
      2,
    ),
  );
}

function skillBodyPath(
  def: AgentDefinition,
  category: string,
  skill: string,
): string {
  return path.join(
    skillPackagePath(def.path, category, skill, def.id),
    'SKILL.md',
  );
}

function workflowOutputPath(def: AgentDefinition, name: string): string | null {
  switch (def.workflowFormat) {
    case 'native':
    case 'command':
      return path.join(def.workflowPath, `${name}.md`);
    case 'toml':
      return path.join(def.workflowPath, `${name}.toml`);
    case 'prompt':
      return path.join(def.workflowPath, `${name}.prompt.md`);
    case 'skill':
      return path.join(def.workflowPath, name, 'SKILL.md');
    case 'none':
      return null;
  }
}

function specialistOutputPath(
  def: AgentDefinition,
  name: string,
): string | null {
  if (!def.specialistFormat || !def.agentPath) return null;
  const base = name.replace(/^specialist-/, '');
  switch (def.specialistFormat) {
    case 'claude-md':
    case 'opencode-md':
    case 'gemini-md':
    case 'kiro-md':
      return path.join(def.agentPath, `${base}.md`);
    case 'cursor-mdc':
      return path.join(def.agentPath, `${name}.mdc`);
    case 'copilot-agent-md':
      return path.join(def.agentPath, `${base}.agent.md`);
    case 'codex-toml':
      return path.join(def.agentPath, `${base}.toml`);
    case 'omp-md':
      return null;
  }
}

function rendered(result: ToolResult): string {
  return result.content.map((part) => part.text).join('\n');
}

/**
 * `resolveConfig` walks up from cwd for AGENTS.md and then probes its ordered
 * candidate list. A host `SKILLS_PROJECT_ROOT` must not redirect the check.
 */
async function resolveConsumer(): Promise<ResolvedConfig> {
  const inherited = process.env.SKILLS_PROJECT_ROOT;
  try {
    delete process.env.SKILLS_PROJECT_ROOT;
    return await resolveConfig();
  } finally {
    if (inherited === undefined) {
      delete process.env.SKILLS_PROJECT_ROOT;
    } else {
      process.env.SKILLS_PROJECT_ROOT = inherited;
    }
  }
}

interface ConsumerSyncFixture {
  tempDir: string;
  outcome: SyncOutcome;
  restore: () => Promise<void>;
}

async function runConsumerSync(
  agents: Agent[],
  prefix: string,
): Promise<ConsumerSyncFixture> {
  const originalCwd = process.cwd();
  const originalHome = process.env.HOME;
  const originalUserProfile = process.env.USERPROFILE;
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  process.chdir(tempDir);
  process.env.HOME = tempDir;
  process.env.USERPROFILE = tempDir;
  const transport = new FakeRegistryTransport();
  transport.metadata = METADATA;
  publishRegistry(transport);
  await writeConfig(tempDir, agents);
  for (const agent of agents) {
    await fs.ensureDir(
      path.join(tempDir, AGENT_CAPABILITIES[agent].detectionFiles[0]),
    );
  }
  await fs.outputFile(
    path.join(tempDir, 'AGENTS.md'),
    '# Consumer\n\n<!-- SKILLS_INDEX_START -->\n\n<!-- SKILLS_INDEX_END -->\n',
  );
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const command = new SyncCommand(
    new ConfigService(),
    new DetectionService(),
    new SyncService(transport as unknown as GithubService),
  );
  const outcome = await command.run({ yes: true });
  return {
    tempDir,
    outcome,
    restore: async () => {
      process.chdir(originalCwd);
      if (originalHome === undefined) delete process.env.HOME;
      else process.env.HOME = originalHome;
      if (originalUserProfile === undefined) delete process.env.USERPROFILE;
      else process.env.USERPROFILE = originalUserProfile;
      await fs.remove(tempDir);
      vi.restoreAllMocks();
    },
  };
}

/**
 * Installation checks only. They prove a real `ags sync` writes to the paths
 * each provider definition declares, and that the MCP index scanner reads the
 * same installation. They do not launch an editor or prove live discovery.
 */
describe('MCP skill-dir discovery', () => {
  it('covers every CLI agent skill path without reordering existing candidates', () => {
    for (const agent of AGENTS) {
      expect(SKILL_DIR_CANDIDATES, agent).toContain(
        AGENT_CAPABILITIES[agent].path,
      );
    }
  });

  it('keeps every flat-layout agent path readable by MCP Kiro detection', () => {
    const flatAgents = AGENTS.filter((agent) => isFlatSkillLayout(agent));
    expect(flatAgents).toContain(Agent.Kiro);
    for (const agent of flatAgents) {
      expect(
        isKiroSkillsDir(
          path.resolve('/consumer', AGENT_CAPABILITIES[agent].path),
        ),
        agent,
      ).toBe(true);
    }
  });
});

describe.each(AGENTS)(
  'installation check (sync layout, not live editor discovery): %s',
  (agent) => {
    let tempDir: string;
    let originalCwd: string;
    let originalHome: string | undefined;
    let originalUserProfile: string | undefined;
    let transport: FakeRegistryTransport;
    let outcome: SyncOutcome;

    const def = AGENT_CAPABILITIES[agent];

    beforeAll(async () => {
      originalCwd = process.cwd();
      originalHome = process.env.HOME;
      originalUserProfile = process.env.USERPROFILE;
      tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ags-editor-layout-'));
      process.chdir(tempDir);
      process.env.HOME = tempDir;
      process.env.USERPROFILE = tempDir;
      transport = new FakeRegistryTransport();
      transport.metadata = METADATA;
      publishRegistry(transport);
      await writeConfig(tempDir, [agent]);
      await fs.ensureDir(path.join(tempDir, def.detectionFiles[0]));
      await fs.outputFile(
        path.join(tempDir, 'AGENTS.md'),
        '# Consumer\n\n<!-- SKILLS_INDEX_START -->\n\n<!-- SKILLS_INDEX_END -->\n',
      );
      vi.spyOn(console, 'log').mockImplementation(() => {});
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const command = new SyncCommand(
        new ConfigService(),
        new DetectionService(),
        new SyncService(transport as unknown as GithubService),
      );
      outcome = await command.run({ yes: true });
    });

    afterAll(async () => {
      process.chdir(originalCwd);
      if (originalHome === undefined) delete process.env.HOME;
      else process.env.HOME = originalHome;
      if (originalUserProfile === undefined) delete process.env.USERPROFILE;
      else process.env.USERPROFILE = originalUserProfile;
      await fs.remove(tempDir);
      vi.restoreAllMocks();
    });

    it('installs skill bodies at the documented discovery path and nowhere else', async () => {
      expect(outcome.status).toBe('success');
      for (const [category, skill] of [
        [TYPESCRIPT_CATEGORY, TYPESCRIPT_SKILL],
        [COMMON_CATEGORY, COMMON_SKILL],
      ]) {
        const installed = path.join(
          tempDir,
          skillBodyPath(def, category, skill),
        );
        expect(await fs.readFile(installed, 'utf8'), installed).toContain(
          `${category} installation body`,
        );
      }

      const expectedEntries = new Set<string>();
      if (isFlatSkillLayout(def.id)) {
        expectedEntries.add(`${TYPESCRIPT_CATEGORY}-${TYPESCRIPT_SKILL}`);
        expectedEntries.add(`${COMMON_CATEGORY}-${COMMON_SKILL}`);
      } else {
        expectedEntries.add(TYPESCRIPT_CATEGORY);
        expectedEntries.add(COMMON_CATEGORY);
        if (def.workflowFormat === 'skill') expectedEntries.add(WORKFLOW_NAME);
      }
      expect((await fs.readdir(path.join(tempDir, def.path))).sort()).toEqual(
        [...expectedEntries].sort(),
      );

      for (const other of Object.values(AGENT_CAPABILITIES)) {
        if (other.path === def.path) continue;
        expect(
          await fs.pathExists(path.join(tempDir, other.path)),
          `${other.name} must not receive ${def.name}'s installation`,
        ).toBe(false);
      }
    });

    it('writes the category index or router that this layout supports', async () => {
      const router = await fs.readFile(path.join(tempDir, 'AGENTS.md'), 'utf8');
      if (isFlatSkillLayout(def.id)) {
        // The flattened layout has no `<category>/` directories. The
        // category-index generator only reads `<category>/<skill>/SKILL.md`
        // (SyncService.ts:1525), so a router pointing at nested indexes would
        // be broken here.
        for (const category of [TYPESCRIPT_CATEGORY, COMMON_CATEGORY]) {
          expect(
            await fs.pathExists(
              path.join(tempDir, def.path, category, '_INDEX.md'),
            ),
            `${def.name} has no category directory to index`,
          ).toBe(false);
        }
        expect(router).not.toContain(
          `<SKILLS>/${TYPESCRIPT_CATEGORY}/_INDEX.md`,
        );
        return;
      }

      for (const [category, skill] of [
        [TYPESCRIPT_CATEGORY, TYPESCRIPT_SKILL],
        [COMMON_CATEGORY, COMMON_SKILL],
      ]) {
        const indexPath = path.join(tempDir, def.path, category, '_INDEX.md');
        const content = await fs.readFile(indexPath, 'utf8');
        expect(content, indexPath).toContain(skill);
      }
      expect(router).toContain(`<SKILLS>/${TYPESCRIPT_CATEGORY}/_INDEX.md`);
      expect(router).toContain(`<SKILLS>/${COMMON_CATEGORY}/_INDEX.md`);
    });

    it('writes workflow and specialist outputs where the capability record says', async () => {
      const workflowPath = workflowOutputPath(def, WORKFLOW_NAME);
      if (workflowPath === null) {
        expect(def.workflowFormat).toBe('none');
      } else {
        expect(
          await fs.readFile(path.join(tempDir, workflowPath), 'utf8'),
          workflowPath,
        ).toContain('workflow installation body');
      }

      if (def.id === Agent.Omp) {
        expect(
          await fs.pathExists(
            path.join(tempDir, '.omp/agents/ags-reviewer.md'),
          ),
        ).toBe(false);
        expect(
          await fs.readFile(
            path.join(tempDir, '.omp/agents/ags-prover.md'),
            'utf8',
          ),
        ).toContain('app_build_identifier');
        return;
      }

      const specialistPath = specialistOutputPath(def, SPECIALIST_NAME);
      if (specialistPath === null) {
        expect(def.specialistFormat).toBeNull();
        expect(def.agentPath).toBeUndefined();
        const specialistDirs = Object.values(AGENT_CAPABILITIES)
          .map((entry) => entry.agentPath)
          .filter((entry): entry is string => Boolean(entry));
        for (const directory of specialistDirs) {
          expect(
            await fs.pathExists(path.join(tempDir, directory)),
            `${def.name} must not write a specialist surface`,
          ).toBe(false);
        }
        return;
      }

      expect(
        await fs.readFile(path.join(tempDir, specialistPath), 'utf8'),
        specialistPath,
      ).toContain('specialist installation body');
      for (const other of Object.values(AGENT_CAPABILITIES)) {
        if (!other.agentPath || other.agentPath === def.agentPath) continue;
        expect(
          await fs.pathExists(path.join(tempDir, other.agentPath)),
          `${other.name} must not receive ${def.name}'s specialists`,
        ).toBe(false);
      }
    });

    it('serves the installed TypeScript skill through MCP load_skills_for_files', async () => {
      const resolved = await resolveConsumer();
      // Regression guard for the old Copilot/OpenCode "no-skills-dir" symptom.
      expect(resolved.setup).toEqual({ kind: 'ready' });
      if (!resolved.skillsDir) throw new Error('skills directory unresolved');
      expect(await fs.realpath(resolved.skillsDir)).toBe(
        await fs.realpath(path.join(tempDir, def.path)),
      );
      const index = new SkillIndex(
        resolved.skillsDir,
        resolved.metadataPath,
        undefined,
        resolved.categories,
      );
      await index.load();
      // Regression guard for the old empty Kiro index.
      expect(index.isEmpty()).toBe(false);
      const context: ToolContext = {
        projectRoot: resolved.projectRoot,
        index,
        tracker: new SessionTracker(),
        setup: resolved.setup,
        policy: loadPolicyView(resolved.projectRoot),
      };
      const output = rendered(
        await loadSkillsForFiles({ files: ['src/app.ts'] }, context),
      );
      expect(output).toContain(
        `<!-- skill: ${TYPESCRIPT_CATEGORY}/${TYPESCRIPT_SKILL}`,
      );
    });
  },
);

describe('two-agent installation check: Claude + Kiro', () => {
  let tempDir: string;
  let originalCwd: string;
  let originalHome: string | undefined;
  let originalUserProfile: string | undefined;
  let outcome: SyncOutcome;

  beforeAll(async () => {
    originalCwd = process.cwd();
    originalHome = process.env.HOME;
    originalUserProfile = process.env.USERPROFILE;
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ags-editor-pair-'));
    process.chdir(tempDir);
    process.env.HOME = tempDir;
    process.env.USERPROFILE = tempDir;
    const transport = new FakeRegistryTransport();
    transport.metadata = METADATA;
    publishRegistry(transport);
    await writeConfig(tempDir, [Agent.Claude, Agent.Kiro]);
    await fs.ensureDir(path.join(tempDir, '.claude'));
    await fs.ensureDir(path.join(tempDir, '.kiro'));
    await fs.outputFile(
      path.join(tempDir, 'AGENTS.md'),
      '# Consumer\n\n<!-- SKILLS_INDEX_START -->\n\n<!-- SKILLS_INDEX_END -->\n',
    );
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const command = new SyncCommand(
      new ConfigService(),
      new DetectionService(),
      new SyncService(transport as unknown as GithubService),
    );
    outcome = await command.run({ yes: true });
  });

  afterAll(async () => {
    process.chdir(originalCwd);
    if (originalHome === undefined) delete process.env.HOME;
    else process.env.HOME = originalHome;
    if (originalUserProfile === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = originalUserProfile;
    await fs.remove(tempDir);
    vi.restoreAllMocks();
  });

  it('keeps each skill body on its own agent layout', async () => {
    expect(outcome.status).toBe('success');
    expect(
      await fs.readFile(
        path.join(
          tempDir,
          '.claude/skills/typescript/typescript-language/SKILL.md',
        ),
        'utf8',
      ),
    ).toContain('typescript installation body');
    expect(
      await fs.readFile(
        path.join(
          tempDir,
          '.kiro/skills/typescript-typescript-language/SKILL.md',
        ),
        'utf8',
      ),
    ).toContain('typescript installation body');

    expect(
      (await fs.readdir(path.join(tempDir, '.claude/skills'))).sort(),
    ).toEqual(['common', 'typescript']);
    expect(
      await fs.pathExists(
        path.join(tempDir, '.kiro/skills/common/common-alpha'),
      ),
    ).toBe(false);
    expect(
      await fs.pathExists(
        path.join(tempDir, '.claude/skills/typescript-typescript-language'),
      ),
    ).toBe(false);
    expect(
      await fs.pathExists(
        path.join(tempDir, '.kiro/skills/typescript/typescript-language'),
      ),
    ).toBe(false);
  });

  it('keeps workflow and specialist outputs in each agent surface', async () => {
    expect(
      await fs.readFile(
        path.join(tempDir, '.claude/commands/custom-flow.md'),
        'utf8',
      ),
    ).toContain('workflow installation body');
    expect(
      await fs.readFile(
        path.join(tempDir, '.agents/workflows/custom-flow.md'),
        'utf8',
      ),
    ).toContain('workflow installation body');
    expect(
      await fs.readFile(
        path.join(tempDir, '.claude/agents/reviewer.md'),
        'utf8',
      ),
    ).toContain('specialist installation body');
    expect(
      await fs.readFile(path.join(tempDir, '.kiro/agents/reviewer.md'), 'utf8'),
    ).toContain('specialist installation body');
  });

  it('does not copy Claude category indexes into Kiro flattened layout', async () => {
    expect(
      await fs.pathExists(
        path.join(tempDir, '.kiro/skills/typescript/_INDEX.md'),
      ),
    ).toBe(false);
  });
});

describe('two-agent installation check: Kiro + Claude (Kiro first)', () => {
  let pair: ConsumerSyncFixture;

  beforeAll(async () => {
    pair = await runConsumerSync(
      [Agent.Kiro, Agent.Claude],
      'ags-editor-kiro-first-',
    );
  });

  afterAll(async () => {
    await pair.restore();
  });

  it('writes Claude category indexes and router rows when Kiro is listed first', async () => {
    const router = await fs.readFile(
      path.join(pair.tempDir, 'AGENTS.md'),
      'utf8',
    );
    expect(router).toContain(`<SKILLS>/${TYPESCRIPT_CATEGORY}/_INDEX.md`);
    expect(
      await fs.pathExists(
        path.join(pair.tempDir, '.claude/skills/typescript/_INDEX.md'),
      ),
    ).toBe(true);
  });
});

describe('two-agent installation check: Claude + Antigravity', () => {
  let pair: ConsumerSyncFixture;

  beforeAll(async () => {
    pair = await runConsumerSync(
      [Agent.Claude, Agent.Antigravity],
      'ags-editor-candidate-order-',
    );
  });

  afterAll(async () => {
    await pair.restore();
  });

  it('serves MCP from the first matching candidate (.agents/skills) when both are installed', async () => {
    expect(pair.outcome.status).toBe('success');
    const resolved = await resolveConsumer();
    expect(resolved.setup).toEqual({ kind: 'ready' });
    expect(resolved.skillsDir).not.toBeNull();
    expect(await fs.realpath(resolved.skillsDir!)).toBe(
      await fs.realpath(path.join(pair.tempDir, '.agents/skills')),
    );

    const index = new SkillIndex(resolved.skillsDir, resolved.metadataPath);
    await index.load();
    const context: ToolContext = {
      projectRoot: resolved.projectRoot,
      index,
      tracker: new SessionTracker(),
      setup: resolved.setup,
      policy: loadPolicyView(resolved.projectRoot),
    };
    const output = rendered(
      await loadSkillsForFiles({ files: ['src/app.ts'] }, context),
    );
    expect(output).toContain(
      `<!-- skill: ${TYPESCRIPT_CATEGORY}/${TYPESCRIPT_SKILL}`,
    );
  });
});
