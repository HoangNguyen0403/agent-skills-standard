import assert from "node:assert/strict";
import fs from "fs-extra";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  COHORTS,
  buildBlocks,
  capDecision,
  cohortStats,
  estimateCostUsd,
  extractAgsUsage,
  extractSessionId,
  extractSkillReadPaths,
  hasTurnCompleted,
  classifyFailure,
  mcpAbortReason,
  newVisibleFailures,
  pairedTaskSummary,
  parseTestLog,
  parseVisibleFailures,
  renderReport,
  wilsonInterval,
  type RunRecord,
} from "./core";
import { cacheDirs, canonicalProjectRoot } from "./data";
import {
  codexResumeArgs,
  copyCodexSessions,
  isolatedCodexHome,
  isolatedCodexHomePath,
  mcpConfigArgs,
} from "./run";
import {
  assertNoAgsFiles,
  buildSkillsrc,
  extractSkillIds,
  mcpEnvForProject,
  normalizeVisibleBaselines,
  prepareCohort,
  printMcpDiff,
  probeFilesForFixture,
} from "./prepare";

test("Wilson interval is bounded and matches the all-success edge", () => {
  const [low, high] = wilsonInterval(10, 10);
  assert.ok(low > 0.6 && low < 1);
  assert.equal(high, 1);
  assert.deepEqual(wilsonInterval(0, 0), [0, 1]);
});

test("cost estimates apply cached-input pricing and never guess unknown usage", () => {
  const fast = estimateCostUsd(
    {
      promptTokens: 1_000_000,
      cachedPromptTokens: 200_000,
      completionTokens: 100_000,
      reasoningTokens: 0,
      wallMs: 1,
    },
    "fast",
  );
  // 800k uncached * $0.20/M + 200k cached * $0.02/M + 100k output * $1/M
  assert.ok(fast !== null);
  assert.ok(Math.abs(fast - 0.264) < 1e-12);
  const standard = estimateCostUsd(
    {
      promptTokens: 1_000_000,
      cachedPromptTokens: 0,
      completionTokens: 0,
      reasoningTokens: 0,
      wallMs: 1,
    },
    "standard",
  );
  assert.equal(standard, 0.1);
  assert.equal(estimateCostUsd(null, "fast"), null);
});

test("cap decision requires room for a whole block", () => {
  assert.deepEqual(capDecision(19, 0.5, 20), {
    allowed: false,
    projectedUsd: 20.5,
    reason: "projected $20.5000 exceeds cap $20.00",
  });
  assert.equal(capDecision(10, 0.5, 20).allowed, true);
  assert.equal(capDecision(0, 0, 20).allowed, true);
});

test("blocks are deterministic, balanced, and cover every cohort", () => {
  const blocks = buildBlocks(["a", "b"], 3, "seed");
  assert.equal(blocks.length, 6);
  for (const block of blocks) {
    assert.deepEqual([...block.cohorts].sort(), [...COHORTS].sort());
  }
  const keys = blocks.map((block) => `${block.taskId}:${block.rep}`).sort();
  assert.deepEqual(keys, ["a:1", "a:2", "a:3", "b:1", "b:2", "b:3"]);
  assert.deepEqual(
    buildBlocks(["a", "b"], 3, "seed"),
    buildBlocks(["a", "b"], 3, "seed"),
  );
});

const cannedJsonl = [
  JSON.stringify({ type: "thread.started", thread_id: "thread-1" }),
  JSON.stringify({
    type: "item.completed",
    item: {
      id: "item-0",
      type: "mcp_tool_call",
      server: "agent-skills-standard",
      tool: "list_workflows",
      status: "failed",
      error: {
        message:
          "MCP tool call requires approval, but approval policy is never",
      },
    },
  }),
  JSON.stringify({
    type: "item.completed",
    item: {
      id: "item-1",
      type: "mcp_tool_call",
      server: "agent-skills-standard",
      tool: "load_skills_for_files",
      status: "completed",
      arguments: { files: ["src/app.ts"] },
      result: {
        content: [
          {
            type: "text",
            text: "<!-- skill: typescript/typescript-language -->\n<!-- skill: react/react-hooks -->",
          },
        ],
      },
    },
  }),
  JSON.stringify({
    type: "item.completed",
    item: {
      id: "item-2",
      type: "command_execution",
      command: "cat .codex/skills/nestjs/nestjs-controllers/SKILL.md",
    },
  }),
  JSON.stringify({
    type: "turn.completed",
    usage: {
      input_tokens: 100,
      cached_input_tokens: 20,
      output_tokens: 10,
      reasoning_output_tokens: 0,
    },
  }),
].join("\n");

test("JSONL extraction finds MCP calls, skill files, expected and irrelevant skills", () => {
  const usage = extractAgsUsage(
    cannedJsonl,
    ["nestjs/nestjs-controllers", "typescript/typescript-language"],
    ["^react/"],
  );
  assert.equal(usage.mcpCalls, 1);
  assert.equal(usage.mcpFailures, 1);
  assert.deepEqual(usage.mcpFailureMessages, [
    "MCP tool call requires approval, but approval policy is never",
  ]);
  assert.equal(usage.skillFilesRead, 1);
  assert.deepEqual(usage.skillsOffered, [
    "react/react-hooks",
    "typescript/typescript-language",
  ]);
  assert.deepEqual(usage.skillsLoaded, ["nestjs/nestjs-controllers"]);
  assert.equal(usage.indexReads, 0);
  assert.deepEqual(usage.expectedOffered, ["typescript/typescript-language"]);
  assert.deepEqual(usage.irrelevantOffered, ["react/react-hooks"]);
  assert.deepEqual(usage.expectedLoaded, ["nestjs/nestjs-controllers"]);
  assert.deepEqual(usage.irrelevantLoaded, []);
  assert.equal(extractSessionId(cannedJsonl), "thread-1");
});

test("skill paths match inside shell commands and _INDEX reads are separate", () => {
  const jsonl = [
    JSON.stringify({
      type: "item.completed",
      item: {
        id: "cmd-1",
        type: "command_execution",
        command: "cat .codex/skills/nestjs/nestjs-controllers/SKILL.md'",
      },
    }),
    JSON.stringify({
      type: "item.completed",
      item: {
        id: "cmd-2",
        type: "command_execution",
        command: "sed -n 1,80p .codex/skills/common/_INDEX.md",
      },
    }),
    JSON.stringify({
      type: "item.completed",
      item: {
        id: "cmd-3",
        type: "command_execution",
        command: "rg --files .codex/skills/angular | head -100",
        output:
          ".codex/skills/angular/angular-components/SKILL.md\n.codex/skills/angular/_INDEX.md",
      },
    }),
  ].join("\n");
  const usage = extractAgsUsage(jsonl, ["nestjs/nestjs-controllers"]);
  assert.deepEqual(usage.skillsLoaded, ["nestjs/nestjs-controllers"]);
  assert.equal(usage.skillFilesRead, 1);
  assert.equal(usage.indexReads, 1);
  assert.deepEqual(
    extractSkillReadPaths("rg --files .codex/skills/angular | head -100"),
    { skills: [], indexes: [] },
  );
  assert.deepEqual(
    extractSkillReadPaths(
      "/bin/zsh -lc 'cat .codex/skills/common/common-debugging/SKILL.md'",
    ),
    { skills: ["common/common-debugging"], indexes: [] },
  );
});

test("MCP failure aborts C1/C2 but not C0", () => {
  const failedUsage = extractAgsUsage(cannedJsonl, [
    "nestjs/nestjs-controllers",
  ]);
  assert.match(
    mcpAbortReason({
      taskId: "task-a",
      cohort: "C1-repo-wide",
      ags: failedUsage,
    }) ?? "",
    /approval policy is never/,
  );
  assert.equal(
    mcpAbortReason({
      taskId: "task-a",
      cohort: "C0-none",
      ags: failedUsage,
    }),
    null,
  );
  const cleanUsage = extractAgsUsage(
    cannedJsonl.split("\n").slice(2).join("\n"),
    ["nestjs/nestjs-controllers"],
  );
  assert.equal(
    mcpAbortReason({
      taskId: "task-a",
      cohort: "C2-package-aware",
      ags: cleanUsage,
    }),
    null,
  );
});

test("cohort stats and report include Wilson intervals, recall, and spend", () => {
  const records: RunRecord[] = [
    {
      runId: "r1",
      taskId: "task-a",
      cohort: "C0-none",
      rep: 1,
      model: "gpt-6-luna",
      tier: "fast",
      passAt1: true,
      attempts: 1,
      finalPass: true,
      visibleRegression: false,
      wallMs: 1000,
      usage: { input: 100, cached: 20, output: 10 },
      estimatedUsd: 0.001,
      ags: {
        mcpCalls: 0,
        mcpFailures: 0,
        mcpFailureMessages: [],
        skillFilesRead: 0,
        indexReads: 0,
        skillsOffered: [],
        skillsLoaded: [],
        expectedOffered: [],
        irrelevantOffered: [],
        expectedLoaded: [],
        irrelevantLoaded: [],
      },
      startedAt: "2026-12-14T00:00:00.000Z",
      finishedAt: "2026-12-14T00:00:01.000Z",
    },
    {
      runId: "r1",
      taskId: "task-a",
      cohort: "C1-repo-wide",
      rep: 1,
      model: "gpt-6-luna",
      tier: "fast",
      passAt1: false,
      attempts: 2,
      finalPass: true,
      visibleRegression: false,
      wallMs: 2000,
      usage: null,
      estimatedUsd: null,
      ags: {
        mcpCalls: 1,
        mcpFailures: 0,
        mcpFailureMessages: [],
        skillFilesRead: 0,
        indexReads: 0,
        skillsOffered: ["typescript/typescript-language", "react/react-hooks"],
        skillsLoaded: ["typescript/typescript-language"],
        expectedOffered: ["typescript/typescript-language"],
        irrelevantOffered: ["react/react-hooks"],
        expectedLoaded: ["typescript/typescript-language"],
        irrelevantLoaded: [],
      },
      startedAt: "2026-12-14T00:01:00.000Z",
      finishedAt: "2026-12-14T00:01:02.000Z",
    },
  ];
  const c1 = cohortStats(records, "C1-repo-wide", 1);
  assert.equal(c1.passAt1, 0);
  assert.equal(c1.finalPass, 1);
  assert.equal(c1.meanAttempts, 2);
  assert.equal(c1.expectedRecallOffered, 1);
  assert.equal(c1.expectedRecallLoaded, 1);
  assert.equal(c1.offeredIrrelevantRate, 1);
  assert.equal(c1.loadedIrrelevantRate, 0);
  assert.equal(c1.unknownUsageRuns, 1);
  const markdown = renderReport(records, {
    runId: "r1",
    capUsd: 20,
    model: "gpt-6-luna",
    tier: "fast",
    tasks: [
      {
        id: "task-a",
        fixture: "fixture-a",
        title: "Task A",
        prompt: "do it",
        testCommand: "true",
        visibleTestCommand: "true",
        timeoutSec: 60,
        expectedSkills: ["typescript/typescript-language"],
        irrelevantSkillPatterns: ["^react/"],
      },
    ],
  });
  assert.match(markdown, /C1-repo-wide/);
  assert.match(markdown, /95% CI/);
  assert.match(markdown, /Total estimated spend/);
  assert.match(markdown, /Runs \(tasks × reps\)/);
  assert.match(markdown, /Other-framework skills \(MCP-offered\)/);
  assert.match(markdown, /reasoning effort: `high`/);
  assert.match(markdown, /Known limitations/);
  assert.doesNotMatch(markdown, /Recall \(loaded\)/);
});

test("skill markers and fixture probes are parsed deterministically", () => {
  assert.deepEqual(
    extractSkillIds(
      [
        "<!-- skill: typescript/typescript-language | matched: ext .ts -->",
        "body",
        "<!-- skill: common/common-api-design | matched: keyword -->",
        "<!-- skill: typescript/typescript-language | matched: again -->",
      ].join("\n"),
    ),
    ["common/common-api-design", "typescript/typescript-language"],
  );
  assert.deepEqual(
    probeFilesForFixture("nest-react-monorepo", {
      installCommand: "true",
      packageManager: "npm",
    }),
    [
      "apps/api/src/orders/orders.service.ts",
      "apps/web/src/App.tsx",
      "apps/web/src/hooks/useCounter.ts",
      "packages/shared/src/money.spec.ts",
    ],
  );
  assert.deepEqual(
    probeFilesForFixture("custom", {
      installCommand: "true",
      packageManager: "npm",
      probeFiles: ["src/main.ts"],
    }),
    ["src/main.ts"],
  );
});

test("cache and project roots canonicalize a symlinked base", async () => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "ags-value-trial-link-"),
  );
  const target = path.join(root, "target");
  const link = path.join(root, "cache-link");
  try {
    await fs.ensureDir(target);
    await fs.symlink(target, link, "dir");
    const real = await fs.realpath(link);
    assert.notEqual(real, link);
    assert.equal(canonicalProjectRoot(link), real);
    const dirs = cacheDirs(link);
    assert.equal(dirs.root, real);
    assert.equal(dirs.templates, path.join(real, "templates"));
    assert.equal(dirs.runs, path.join(real, "runs"));
    assert.equal(dirs.work, path.join(real, "work"));
    assert.equal(dirs.mcpPackages, path.join(real, "mcp-packages"));
    assert.equal(mcpEnvForProject(link).SKILLS_PROJECT_ROOT, real);
    const args = mcpConfigArgs(link, path.join(real, "mcp", "index.js"));
    assert.ok(
      args.includes(
        `mcp_servers.agent-skills-standard.env.SKILLS_PROJECT_ROOT=${JSON.stringify(real)}`,
      ),
    );
  } finally {
    await fs.remove(root);
  }
});

test("isolated CODEX_HOME copies only auth.json", async () => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "ags-value-trial-codex-home-"),
  );
  const auth = path.join(root, "auth.json");
  try {
    await fs.outputFile(auth, '{"token":"test"}');
    const home = await isolatedCodexHome(path.join(root, "work"), auth);
    assert.deepEqual(await fs.readdir(home), ["auth.json"]);
    assert.equal(
      await fs.readFile(path.join(home, "auth.json"), "utf8"),
      '{"token":"test"}',
    );
  } finally {
    await fs.remove(root);
  }
});

test("resume args use only flags that codex exec resume accepts", () => {
  const args = codexResumeArgs({
    sessionId: "session-123",
    runDir: "/tmp/run copy",
    tier: "fast",
    mcpEntry:
      "/tmp/run copy/.ags-mcp/node_modules/agent-skills-standard-mcp/dist/index.js",
    outputLastMessage: "/tmp/out/last.md",
  });
  assert.deepEqual(args.slice(0, 2), ["exec", "resume"]);
  assert.ok(!args.includes("--sandbox"));
  assert.ok(!args.includes("-C"));
  assert.ok(args.includes('sandbox_mode="workspace-write"'));
  assert.equal(args.at(-2), "session-123");
  assert.equal(args.at(-1), "-");
});

test("hasTurnCompleted requires a completed turn event", () => {
  assert.equal(hasTurnCompleted('{"type":"turn.started"}'), false);
  assert.equal(hasTurnCompleted('{"type":"turn.completed"}'), true);
  assert.equal(hasTurnCompleted('not json\n{"type":"turn.completed"}'), true);
});

test("visible failures only count when they are new", () => {
  const baseline = parseVisibleFailures(
    "FAIL src/a.test.ts > A\n× old failure\n",
  );
  const current = parseVisibleFailures(
    "FAIL src/a.test.ts > A\n× old failure\nFAIL src/b.test.ts > B\n",
  );
  assert.deepEqual(newVisibleFailures(current, baseline), [
    "FAIL src/b.test.ts > B",
  ]);
  assert.deepEqual(newVisibleFailures(baseline, baseline), []);
  assert.deepEqual(parseVisibleFailures("all good"), []);
});

test("test-log parsing and failure classification separate pass@1 stages", () => {
  assert.deepEqual(parseTestLog("exit: 1\n--- stdout ---\n"), {
    exitCode: 1,
    timedOut: false,
    text: "exit: 1\n--- stdout ---\n",
  });
  assert.equal(parseTestLog("exit: 0 (timeout)").timedOut, true);
  const base = {
    runId: "r",
    taskId: "t",
    cohort: "C1-repo-wide" as const,
    rep: 1,
    model: "gpt-6-luna",
    tier: "fast" as const,
    attempts: 2,
    visibleRegression: false,
    wallMs: 0,
    usage: null,
    estimatedUsd: null,
    startedAt: "",
    finishedAt: "",
    ags: {
      mcpCalls: 0,
      mcpFailures: 0,
      mcpFailureMessages: [],
      skillFilesRead: 0,
      indexReads: 0,
      skillsOffered: [],
      skillsLoaded: [],
      expectedOffered: [],
      irrelevantOffered: [],
      expectedLoaded: [],
      irrelevantLoaded: [],
    },
  };
  const records: RunRecord[] = [
    {
      ...base,
      passAt1: false,
      finalPass: true,
      passAt1Failure: "hidden-test failure",
      finalFailure: null,
    },
    {
      ...base,
      rep: 2,
      passAt1: false,
      finalPass: false,
      passAt1Failure: "visible regression: FAIL src/b.test.ts > B",
      finalFailure: "timeout",
    },
    {
      ...base,
      cohort: "C2-package-aware",
      passAt1: true,
      finalPass: true,
      passAt1Failure: null,
      finalFailure: null,
    },
    {
      ...base,
      cohort: "C2-package-aware",
      rep: 2,
      passAt1: false,
      finalPass: false,
      passAt1Failure: "hidden-test failure",
      finalFailure: "hidden-test failure",
    },
  ];
  assert.match(
    classifyFailure(records, "C1-repo-wide", [], "passAt1"),
    /hidden-test failure \(1\); visible regression: FAIL src\/b\.test\.ts > B \(1\)/,
  );
  assert.match(
    classifyFailure(records, "C1-repo-wide", [], "final"),
    /timeout \(1\)/,
  );
  const paired = pairedTaskSummary(records, ["t"]);
  assert.deepEqual(paired[0], {
    taskId: "t",
    c1Only: 0,
    c2Only: 1,
    both: 0,
    neither: 1,
    sign: "C2 > C1",
  });
});

test("visible baselines keep one entry per distinct command", () => {
  const map = normalizeVisibleBaselines({
    visible: { command: "pnpm test", pass: true, failures: [] },
    visibleCommands: {
      "pnpm test:api": { pass: false, failures: ["FAIL api"] },
    },
  });
  assert.equal(map["pnpm test"].pass, true);
  assert.deepEqual(map["pnpm test:api"].failures, ["FAIL api"]);
});

test("prepare fails when a fixture declares an expected routing difference but gets none", () => {
  const same = {
    tools: ["load_skills_for_files"],
    routingStatus: { state: "valid" },
    files: { "src/app.ts": ["typescript/typescript-language"] },
  };
  assert.throws(
    () => printMcpDiff("expected-diff", same, same, true),
    /expectRoutingDifference=true/,
  );
  assert.doesNotThrow(() => printMcpDiff("control", same, same, false));
});

test("C1 and C2 differ only by the package-aware routing flag", () => {
  const c1 = buildSkillsrc(null, "C1-repo-wide", ["typescript", "common"]);
  const c2 = buildSkillsrc(null, "C2-package-aware", ["typescript", "common"]);
  assert.equal(
    (c1.routing as { package_aware?: boolean }).package_aware,
    false,
  );
  assert.equal(c2.routing, undefined);
  assert.deepEqual(c1.agents, ["codex"]);
  assert.equal((c1.mcp as { version?: string }).version, "0.10.3");
  assert.deepEqual(c1.skills, c2.skills);
});

test("prepareCohort clones a tiny fixture and leaves C0 AGS-free", async () => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "ags-value-trial-prepare-"),
  );
  const source = path.join(root, "source");
  const destination = path.join(root, "destination");
  try {
    await fs.outputFile(
      path.join(source, "package.json"),
      JSON.stringify({ name: "tiny-fixture" }),
    );
    const prepared = await prepareCohort({
      fixture: "tiny",
      cohort: "C0-none",
      sourceDir: source,
      destinationDir: destination,
      checkDisk: false,
      fixtureManifest: {
        installCommand: "true",
        packageManager: "npm",
      },
    });
    assert.equal(prepared.templateDir, destination);
    assert.ok(await fs.pathExists(path.join(destination, "package.json")));
    await assertNoAgsFiles(destination);
  } finally {
    await fs.remove(root);
  }
});

test("a tiny fixture tree with AGS files fails the C0 guard", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-value-trial-c0-"));
  try {
    await fs.outputFile(path.join(root, "package.json"), "{}");
    await assertNoAgsFiles(root);
    await fs.outputFile(path.join(root, ".skillsrc"), "agents: []\n");
    await assert.rejects(() => assertNoAgsFiles(root), /contains AGS files/);
  } finally {
    await fs.remove(root);
  }
});

test("isolated CODEX_HOME sits next to, not inside, the run copy", () => {
  const workDir = path.join("/tmp", "work", "run", "task-C1-1");
  const home = isolatedCodexHomePath(workDir);
  assert.equal(home, `${workDir}.codex-home`);
  assert.ok(!home.startsWith(`${workDir}${path.sep}`));
});

test("codex sessions are copied without auth.json", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-codex-home-"));
  const home = path.join(root, "task-C1-1.codex-home");
  const outDir = path.join(root, "out");
  try {
    await fs.outputFile(
      path.join(home, "sessions", "2026", "rollout.jsonl"),
      '{"type":"session"}\n',
    );
    await fs.outputFile(path.join(home, "auth.json"), '{"token":"secret"}');
    const copied = await copyCodexSessions(home, outDir);
    assert.equal(copied, path.join(outDir, "codex-sessions"));
    assert.ok(
      await fs.pathExists(
        path.join(outDir, "codex-sessions", "2026", "rollout.jsonl"),
      ),
    );
    assert.ok(
      !(await fs.pathExists(path.join(outDir, "codex-sessions", "auth.json"))),
    );
    assert.ok(!(await fs.pathExists(path.join(outDir, "auth.json"))));
  } finally {
    await fs.remove(root);
  }
});
