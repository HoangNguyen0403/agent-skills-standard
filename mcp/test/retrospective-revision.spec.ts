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
    coverage: "complete",
    agentKinds: ["editing", "commands-only"],
    userRows: {
      total: 4,
      human: 2,
      automatic: 2,
      steering: 1,
      humanSteering: 1,
    },
    claims: {
      coverage: {
        sessions: 2,
        fullyRead: 2,
        inventoryKnown: 1,
        agentsCreated: 1,
        sessionsLinked: 1,
        agentsRead: 1,
      },
      "delegation-accounting": { agentsRead: 1, taskRead: 1 },
      "error-stop-exposure": {
        turns: 18,
        errorStops: 1,
        cellCount: 2,
        topCellTurns: 17,
        topCellErrorStops: 1,
        busiestCellTurns: 17,
        busiestCellErrorStops: 1,
      },
      "skill-trigger-timing": {
        sessions: 2,
        measuredSessions: 2,
        sessionsWithSkillLoad: 1,
        sessionsWithoutSkillLoad: 1,
        mainSkillLoadCalls: 1,
        mainCallsBeforeFirstSkillLoad: 3,
      },
      "host-skill-reads": {
        readCalls: 2,
        uniqueSkills: 1,
        measuredSessions: 2,
        sessionsWithHostRead: 1,
        sessionsWithAnySkillAccess: 1,
      },
      "tool-errors": { toolCalls: 16, failedToolCalls: 6 },
      "turn-activity": {
        userRows: 4,
        steering: 1,
        stopReasonKinds: 3,
        userRowsPer100TurnsTenths: 235,
      },
      "failure-runs": { runs: 1, longest: 3, minLength: 3, distinctTools: 1 },
      decisions: {},
      "permission-answers": {
        answers: 2,
        allow: 1,
        deny: 1,
        failed: 1,
        targets: 1,
        maxPerTarget: 2,
        turns: 18,
      },
      "cost-drivers": {
        costCentsMain: 425,
        costCentsMainReads: 85,
        costCentsMainCoordination: 113,
        costCentsOthers: 25,
        turnsMain: 17,
        turnsOthers: 1,
        cacheReadPerTurnMain: 1000,
        cacheReadPerTurnOthers: 1000,
        maxCacheReadMain: 1000,
        postCompactionCacheReadPerTurnMain: 1000,
        compactionsMain: 1,
        contextReductionsMain: 1,
        mainToolCalls: 15,
        mainReadCalls: 3,
        mainEditCalls: 3,
        mainBashCalls: 4,
        mainCoordinationCalls: 4,
        mainPermissionCalls: 3,
      },
      "routing-order": {
        agentsTotal: 2,
        agentsWithLookup: 1,
        lookupsMain: 1,
        byFilesTotal: 1,
        editEpisodesMain: 3,
        unguardedEditsMain: 2,
        hostSkillReadCalls: 2,
      },
      "ags-lookups": { calls: 1, mainCalls: 1, filesCalls: 1 },
      "permission-requests": {
        asked: 2,
        answered: 2,
        answeredWithoutRequest: 2,
        agentsAsked: 1,
        allowed: 1,
        denied: 1,
      },
    },
  },
};

const HINT =
  "The report counts this session differently now. Raise EVIDENCE_SEMANTICS_REVISION " +
  "and add the new numbers under it. Otherwise everybody keeps their old reports.";

const at = (second: number) =>
  new Date(Date.UTC(2026, 9, 1, 10, 0, second)).toISOString();

/** Builds the rows of one session, one second apart. */
function rowsOf(id: string, cwd: string, parentSession?: string) {
  let second = 0;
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
  const call = (name: string, args: object, isError = false) => {
    const callId = `call-${second}`;
    return [
      assistant([{ type: "toolCall", id: callId, name, arguments: args }]),
      {
        type: "message",
        timestamp: at(++second),
        message: {
          role: "toolResult",
          toolCallId: callId,
          toolName: name,
          isError,
          content: [{ type: "text", text: "x" }],
        },
      },
    ];
  };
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
  const approval = (toolCallId: string, approved: boolean, by: string) => [
    custom("tool_approval_requested", {
      requestedAt: at(second + 1),
      toolCallId,
      toolName: "bash",
    }),
    custom("tool_approval_resolved", {
      approved,
      by,
      resolvedAt: at(second + 1),
      toolCallId,
      toolName: "bash",
    }),
  ];
  const header = {
    type: "session",
    version: 3,
    id,
    timestamp: at(0),
    cwd,
    ...(parentSession === undefined ? {} : { parentSession }),
  };
  return { header, user, assistant, call, custom, compaction, approval };
}

/** A main session with every kind of row that a report counts. */
function mainSession(cwd: string): object[] {
  const { header, user, assistant, call, custom, compaction, approval } =
    rowsOf("main", cwd);
  const answer = (requestId: string, response: unknown, isError = false) =>
    call(
      "respond_to_permission",
      { agentId: "agent-1", requestId, response },
      isError,
    );
  const runTests = (isError: boolean) =>
    call("bash", { command: "npm test" }, isError);
  return [
    header,
    user("Please build it"),
    user("continue", { steering: true }),
    user("<system-notice>\nA job has completed.\n</system-notice>"),
    user('Done.\n\n<paseo-message kind="agent-notification" length="5"/>'),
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
    ...call("edit", { path: "src/other.ts" }, true),
    ...runTests(true),
    ...runTests(true),
    ...runTests(true),
    ...runTests(false),
    ...call("create_agent", { title: "x", provider: "p/m" }, true),
    ...answer("request-1", { behavior: "allow" }),
    ...answer("request-2", '{"behavior":"deny"}'),
    ...answer("request-3", { behavior: "allow" }, true),
    ...approval("call-x", true, "local"),
    ...approval("call-y", false, "extension"),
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

type StoredLedger = {
  coverage: string;
  agents: Array<{ kind: string }>;
  activity: { userRows: Record<string, unknown> };
  claims: Array<{ template: string; values: Record<string, unknown> }>;
};

function numbersOf(ledger: StoredLedger): unknown {
  const counts = (values: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(values).filter(
        ([, value]) => typeof value === "number" && value !== 0,
      ),
    );
  return {
    coverage: ledger.coverage,
    agentKinds: ledger.agents.map((agent) => agent.kind),
    userRows: counts(ledger.activity.userRows),
    claims: Object.fromEntries(
      ledger.claims.map((claim) => [claim.template, counts(claim.values)]),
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
  ) as StoredLedger;
  expect(numbersOf(ledger), HINT).toEqual(NUMBERS[EVIDENCE_SEMANTICS_REVISION]);
});
