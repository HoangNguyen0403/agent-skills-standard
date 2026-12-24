import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import {
  CONSENT_TEXT_VERSION,
  writeConsent,
} from "../src/retrospective/consent";
import { EVIDENCE_SEMANTICS_REVISION } from "../src/retrospective/contracts";
import { runRetrospective } from "../src/retrospective/run";
import { SessionTracker } from "../src/services/SessionTracker";

vi.mock("../src/retrospective/outcome", () => ({
  readGitOutcome: vi.fn(async () => ({
    source: "unavailable" as const,
    reason: "not-measured" as const,
  })),
}));

/**
 * What a report counts in the made-up session below, per revision. Zeros are
 * left out. Don't change the numbers of a revision that has been released.
 */
const NUMBERS: Record<string, unknown> = {
  "retro-diagnostics-v6": {
    activity: {
      stopReasons: {
        error: { count: 1 },
        stop: { count: 1 },
        toolUse: { count: 16 },
      },
      userRows: {
        automatic: 5,
        byAttribution: { other: { count: 8 } },
        human: 3,
        humanSteering: 1,
        permissionNotifications: 3,
        steering: 1,
        total: 8,
      },
      userRowsPer100TurnsTenths: 471,
    },
    agents: {
      main: {
        activeSeconds: 46,
        agsLookups: 1,
        bashCalls: 4,
        cacheReadPerTurn: 1000,
        compactions: 1,
        contextReductions: 1,
        costCents: 425,
        editCalls: 3,
        errorStops: 1,
        permissionAnswers: 2,
        readCalls: 3,
        toolCalls: 15,
        toolErrors: 6,
        turns: 17,
      },
      "worker-1": {
        activeSeconds: 2,
        bashCalls: 1,
        cacheReadPerTurn: 1000,
        costCents: 25,
        toolCalls: 1,
        turns: 1,
      },
    },
    claims: {
      "ags-lookups": { calls: 1, filesCalls: 1, mainCalls: 1 },
      "cost-drivers": {
        cacheReadPerTurnMain: 1000,
        cacheReadPerTurnOthers: 1000,
        compactionsMain: 1,
        contextReductionsMain: 1,
        costCentsMain: 425,
        costCentsMainCoordination: 113,
        costCentsMainReads: 85,
        costCentsOthers: 25,
        mainBashCalls: 4,
        mainCoordinationCalls: 4,
        mainEditCalls: 3,
        mainPermissionCalls: 3,
        mainReadCalls: 3,
        mainToolCalls: 15,
        maxCacheReadMain: 1000,
        postCompactionCacheReadPerTurnMain: 1000,
        turnsMain: 17,
        turnsOthers: 1,
      },
      coverage: {
        agentsCreated: 1,
        agentsRead: 1,
        fullyRead: 2,
        inventoryKnown: 1,
        sessions: 2,
        sessionsLinked: 1,
      },
      "delegation-accounting": { agentsRead: 1, taskRead: 1 },
      "error-stop-exposure": {
        busiestCellErrorStops: 1,
        busiestCellTurns: 17,
        cellCount: 2,
        errorStops: 1,
        topCellErrorStops: 1,
        topCellTurns: 17,
        turns: 18,
      },
      "failure-runs": { distinctTools: 1, longest: 3, minLength: 3, runs: 1 },
      "host-skill-reads": {
        measuredSessions: 2,
        readCalls: 2,
        sessionsWithAnySkillAccess: 1,
        sessionsWithHostRead: 1,
        uniqueSkills: 1,
      },
      "permission-answers": {
        allow: 1,
        answers: 2,
        deny: 1,
        failed: 1,
        maxPerTarget: 2,
        targets: 1,
        turns: 18,
      },
      "permission-requests": {
        agentsAsked: 2,
        allowed: 2,
        answered: 4,
        asked: 5,
        bashAsked: 3,
        commandsShown: 1,
        denied: 2,
        distinctCommands: 1,
        distinctPrograms: 1,
        unanswered: 1,
      },
      "routing-order": {
        agentsTotal: 2,
        agentsWithLookup: 1,
        byFilesTotal: 1,
        editEpisodesMain: 3,
        hostSkillReadCalls: 2,
        lookupsMain: 1,
        unguardedEditsMain: 2,
      },
      "skill-trigger-timing": {
        mainCallsBeforeFirstSkillLoad: 3,
        mainSkillLoadCalls: 1,
        measuredSessions: 2,
        sessions: 2,
        sessionsWithSkillLoad: 1,
        sessionsWithoutSkillLoad: 1,
      },
      "tool-errors": { failedToolCalls: 6, toolCalls: 16 },
      "turn-activity": {
        permissionNotifications: 3,
        steering: 1,
        stopReasonKinds: 3,
        userRows: 8,
        userRowsPer100TurnsTenths: 471,
      },
    },
    coverage: "complete",
    failureRuns: {
      longest: { length: 3 },
      minLength: 3,
      runs: 1,
      tools: { bash: { longest: 3, runs: 1 } },
    },
    hostSkills: { top: { "common-tdd": { reads: 2 } }, total: 2, unique: 1 },
    kinds: { main: "editing", "worker-1": "commands-only" },
    lookups: { tools: { load_skills_for_files: { calls: 1, mainCalls: 1 } } },
    models: {
      "model-a": {
        cacheReadTokens: 17000,
        costCents: 425,
        errorStops: 1,
        inputTokens: 1700,
        outputTokens: 170,
        turns: 17,
      },
      "model-b": {
        cacheReadTokens: 1000,
        costCents: 25,
        inputTokens: 100,
        outputTokens: 10,
        turns: 1,
      },
    },
    permissionFriction: {
      answered: 4,
      byTool: { bash: { repeatedRequests: 3, requests: 5 } },
      repeatedRequests: 3,
      requests: 5,
      unanswered: 1,
    },
    permissionRequests: {
      agentsAsked: 2,
      answered: 4,
      approvers: { extension: 1, local: 1 },
      asked: 5,
      commands: {
        "git status": { allow: 1, asked: 3, deny: 1, unmatchedObservations: 1 },
      },
      commandsOmitted: 2,
      distinctCommands: 1,
      distinctPrograms: 1,
      programs: { git: { allow: 1, asked: 3, deny: 1, unanswered: 1 } },
      sources: { notifications: 3, toolApprovals: 2 },
      tools: { bash: { allow: 2, asked: 5, deny: 2, unanswered: 1 } },
      unanswered: 1,
    },
    providerFailures: { "openai-codex": { errorStops: 1, turns: 1 } },
    signals: {
      prompts: { corrections: 1, goAheadPrompts: 1, typedPrompts: 3 },
    },
    time: { main: { idleGapMinSeconds: 600 }, wallSeconds: 46 },
    toolRows: {
      bash: { calls: 5, errors: 3 },
      create_agent: { calls: 1, errors: 1 },
      edit: { calls: 3, errors: 1 },
      respond_to_permission: { calls: 3, errors: 1 },
    },
  },
};

const HINT =
  "The report counts this session differently now. Raise EVIDENCE_SEMANTICS_REVISION " +
  "and add the new numbers under it. Otherwise everybody keeps their old reports.";

/** The parts of a report with counts. The others repeat or summarize them. */
const SECTIONS = [
  "agents",
  "activity",
  "models",
  "toolRows",
  "hostSkills",
  "lookups",
  "permissionRequests",
  "failureRuns",
  "providerFailures",
  "signals",
  "time",
];

const at = (second: number) =>
  new Date(Date.UTC(2026, 11, 1, 10, 0, second)).toISOString();

/** Builds the rows of one session, one second apart. */
function rowsOf(id: string, cwd: string, parentSession?: string) {
  let second = 0;
  const header = {
    type: "session",
    version: 3,
    id,
    timestamp: at(0),
    cwd,
    ...(parentSession === undefined ? {} : { parentSession }),
  };
  const user = (text: string, extra: object = {}) => ({
    type: "message",
    timestamp: at(++second),
    message: { role: "user", content: [{ type: "text", text }], ...extra },
  });
  const assistant = (content: object[], extra: object = {}) => ({
    type: "message",
    id: `${id}-${++second}`,
    timestamp: at(second),
    message: {
      role: "assistant",
      provider: "anthropic",
      model: "model-a",
      stopReason: "toolUse",
      usage: {
        input: 100,
        output: 10,
        cacheRead: 1000,
        cacheWrite: 0,
        cost: { total: 0.25 },
      },
      content,
      ...extra,
    },
  });
  const custom = (customType: string, data: object) => ({
    type: "custom",
    customType,
    timestamp: at(++second),
    data,
  });
  const compaction = () => ({
    type: "compaction",
    timestamp: at(++second),
    summary: "x",
  });
  /** A tool call with its result and, if it needed one, its approval. */
  const call = (
    name: string,
    args: object,
    {
      failed = false,
      decidedBy,
    }: { failed?: boolean; decidedBy?: string } = {},
  ) => {
    const toolCallId = `${id}-call-${second}`;
    const about = { toolCallId, toolName: name };
    return [
      assistant([{ type: "toolCall", id: toolCallId, name, arguments: args }]),
      ...(decidedBy === undefined
        ? []
        : [
            custom("tool_approval_requested", {
              ...about,
              requestedAt: at(second + 1),
            }),
            custom("tool_approval_resolved", {
              ...about,
              approved: !failed,
              by: decidedBy,
              resolvedAt: at(second + 1),
            }),
          ]),
      {
        type: "message",
        timestamp: at(++second),
        message: {
          role: "toolResult",
          toolCallId,
          toolName: name,
          isError: failed,
          content: [{ type: "text", text: "x" }],
        },
      },
    ];
  };
  return { header, user, assistant, custom, compaction, call };
}

/** A main session with every kind of row that a report counts. */
function mainSession(cwd: string): object[] {
  const { header, user, assistant, custom, compaction, call } = rowsOf(
    "main",
    cwd,
  );
  const notification = (event: string) =>
    `<paseo-message kind="agent-notification" event="${event}" length="5"/>`;
  /** Another agent asks for permission, and this one answers. */
  const answer = (requestId: string, response: unknown, failed = false) => {
    const agentId = "11111111-aaaa-4bbb-8ccc-dddddddddddd";
    const about = { agentId, requestId };
    const request = { name: "bash", description: "Command: git status" };
    const body = JSON.stringify({ ...about, request });
    return [
      user(
        `Agent ${agentId} needs permission.\n\n<permission-request>\n${body}\n</permission-request>\n\n${notification("permission-required")}`,
      ),
      ...call("respond_to_permission", { ...about, response }, { failed }),
    ];
  };
  const tests = { command: "npm test" };
  return [
    header,
    user("Please build it"),
    user("continue", { steering: true }),
    user("No, that's wrong"),
    user("<system-notice>\nA job has completed.\n</system-notice>"),
    user(`Done.\n\n${notification("finished")}`),
    ...call("read", { path: "skill://common-tdd" }),
    ...call("read", { path: "/repo/.claude/skills/common-tdd/SKILL.md" }),
    ...call("read", { path: "/repo/src/index.ts" }),
    ...call("write", {
      path: "xd://mcp__agent_skills_standard_load_skills_for_files",
      files: ["src/index.ts"],
    }),
    ...call("edit", { path: "src/index.ts" }),
    custom("shake-delta-v1", { anchor: "a" }),
    ...call("edit", { path: "src/index.ts" }),
    compaction(),
    ...call("edit", { path: "src/other.ts" }, { failed: true }),
    ...call("bash", tests, { failed: true }),
    ...call("bash", tests, { failed: true }),
    ...call("bash", tests, { failed: true, decidedBy: "extension" }),
    ...call("bash", tests, { decidedBy: "local" }),
    ...call("create_agent", { title: "x", provider: "p/m" }, { failed: true }),
    ...answer("request-1", { behavior: "allow" }),
    ...answer("request-2", '{"behavior":"deny"}'),
    ...answer("request-3", { behavior: "allow" }, true),
    assistant([], { stopReason: "error", provider: "openai-codex" }),
    assistant([{ type: "text", text: "done" }], {
      stopReason: "stop",
      model: "model-b",
    }),
  ];
}

/** A helper of that session that only runs a command. */
function helperSession(cwd: string): object[] {
  const { header, call } = rowsOf("helper", cwd, "main");
  return [header, ...call("bash", { command: "git status" })];
}

type Row = Record<string, unknown>;

/** The fields that can name a row in a list, the most specific one first. */
const NAMES = [
  "label",
  "text",
  "tool",
  "name",
  "model",
  "reason",
  "provider",
  "key",
  "id",
];

/** All counts in a part of a report. A row in a list goes by its name. */
function countsIn(value: unknown): unknown {
  if (typeof value === "number") return value === 0 ? undefined : value;
  if (typeof value !== "object" || value === null) return undefined;
  const nameOf = (row: Row) =>
    String(NAMES.map((name) => row[name]).find((name) => name !== undefined));
  const entries = Array.isArray(value)
    ? value.map((row: Row) => [nameOf(row), countsIn(row)] as const)
    : Object.entries(value).map(
        ([key, item]) => [key, countsIn(item)] as const,
      );
  const counted = entries.filter(([, counts]) => counts !== undefined);
  return counted.length === 0 ? undefined : Object.fromEntries(counted);
}

function numbersOf(ledger: Row): unknown {
  const agents = ledger.agents as Array<{ label: string; kind: string }>;
  // Its rows per agent carry generated IDs; the sums stay.
  const permissionFriction = { ...(ledger.permissionFriction as Row) };
  delete permissionFriction.byAgent;
  const claims = ledger.claims as Array<{ template: string; values: Row }>;
  return {
    coverage: ledger.coverage,
    kinds: Object.fromEntries(agents.map(({ label, kind }) => [label, kind])),
    ...Object.fromEntries(
      SECTIONS.map((section) => [section, countsIn(ledger[section])]),
    ),
    permissionFriction: countsIn(permissionFriction),
    claims: Object.fromEntries(
      claims.map(({ template, values }) => [template, countsIn(values)]),
    ),
  };
}

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0))
    await fsp.rm(root, { recursive: true, force: true });
});

it("counts a session the same way until the evidence revision is raised", async () => {
  const root = await fsp.realpath(
    await fsp.mkdtemp(path.join(os.tmpdir(), "ags-revision-")),
  );
  roots.push(root);
  const sessions = path.join(root, "sessions");
  const workspace = path.join(root, "workspace");
  await fsp.mkdir(sessions, { mode: 0o700 });
  await fsp.mkdir(workspace);
  const save = async (name: string, rows: object[]) => {
    const file = path.join(sessions, name);
    const text = rows.map((row) => `${JSON.stringify(row)}\n`).join("");
    await fsp.writeFile(file, text, { mode: 0o600 });
    return file;
  };
  const sessionPath = await save("main.jsonl", mainSession(workspace));
  await save("helper.jsonl", helperSession(workspace));
  const consentPath = path.join(root, "consent.json");
  await writeConsent(
    {
      schemaVersion: 1,
      consentTextVersion: CONSENT_TEXT_VERSION,
      grantedAt: at(0),
      storeRoot: path.join(root, "store"),
      allowedSourceRoots: [sessions],
      storageRiskAcknowledged: true,
    },
    consentPath,
  );

  const result = await runRetrospective(
    { tracker: new SessionTracker(), workspace, consentPath, sessionPath },
    new AbortController().signal,
  );

  expect(result.state).toBe("prepared");
  if (result.state !== "prepared") return;
  const ledger = JSON.parse(
    await fsp.readFile(result.viewPaths.ledger, "utf8"),
  ) as Row;
  expect(numbersOf(ledger), HINT).toEqual(NUMBERS[EVIDENCE_SEMANTICS_REVISION]);
});
