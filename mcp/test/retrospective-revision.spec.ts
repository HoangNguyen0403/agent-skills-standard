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

const HINT =
  "The report counts this session differently now. Raise EVIDENCE_SEMANTICS_REVISION, " +
  "or everybody keeps their old reports. Only then run this test with `-u`, which " +
  "saves the numbers for the new revision";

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
      details,
    }: { failed?: boolean; decidedBy?: string; details?: object } = {},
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
          ...(details === undefined ? {} : { details }),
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
  /**
   * The rows OMP copies from an earlier session when it forks one: all older
   * than the start time in the header.
   */
  const copiedBashCall = "copied-bash";
  const copiedAsk = "copied-ask";
  const copiedUsage = {
    input: 900,
    output: 90,
    cacheRead: 9000,
    cacheWrite: 0,
    cost: { total: 9 },
  };
  const copied = [
    {
      type: "message",
      timestamp: at(-60),
      message: {
        role: "user",
        content: [{ type: "text", text: "Copied prompt" }],
      },
    },
    {
      type: "message",
      id: "copied-turn",
      timestamp: at(-59),
      message: {
        role: "assistant",
        provider: "openai",
        model: "model-copied",
        stopReason: "toolUse",
        usage: copiedUsage,
        content: [
          {
            type: "toolCall",
            id: copiedBashCall,
            name: "bash",
            arguments: tests,
          },
        ],
      },
    },
    {
      type: "custom",
      customType: "tool_approval_requested",
      timestamp: at(-58),
      data: {
        toolCallId: copiedBashCall,
        toolName: "bash",
        requestedAt: at(-58),
      },
    },
    {
      type: "custom",
      customType: "tool_approval_resolved",
      timestamp: at(-57),
      data: {
        toolCallId: copiedBashCall,
        toolName: "bash",
        approved: true,
        by: "local",
        resolvedAt: at(-57),
      },
    },
    {
      type: "custom",
      customType: "tool_approval_requested",
      timestamp: at(-56),
      data: {
        agentId: "22222222-bbbb-4ccc-8ddd-eeeeeeeeeeee",
        requestId: "copied-request",
        toolName: "bash",
        requestedAt: at(-56),
      },
    },
    {
      type: "custom",
      customType: "tool_approval_resolved",
      timestamp: at(-55),
      data: {
        agentId: "22222222-bbbb-4ccc-8ddd-eeeeeeeeeeee",
        requestId: "copied-request",
        approved: false,
        by: "local",
        resolvedAt: at(-55),
      },
    },
    {
      type: "message",
      id: "copied-ask-turn",
      timestamp: at(-54),
      message: {
        role: "assistant",
        provider: "openai",
        model: "model-copied",
        stopReason: "toolUse",
        usage: copiedUsage,
        content: [
          {
            type: "toolCall",
            id: copiedAsk,
            name: "ask",
            arguments: { questions: [{ question: "Copied question?" }] },
          },
        ],
      },
    },
    {
      type: "message",
      timestamp: at(-53),
      message: {
        role: "toolResult",
        toolCallId: copiedAsk,
        toolName: "ask",
        isError: false,
        content: [{ type: "text", text: "x" }],
        details: {
          answers: [{ question: "Copied question?", answer: "Copied answer" }],
          timedOut: false,
        },
      },
    },
    {
      type: "custom",
      customType: "shake-delta-v1",
      timestamp: at(-52),
      data: { anchor: "copied" },
    },
  ];
  return [
    header,
    // They are copies and count nothing: every number stays as it was without
    // them, which the saved report proves.
    ...copied,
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
    ...call(
      "ask",
      { questions: [{ question: "Which one?" }] },
      {
        details: {
          answers: [{ question: "Which one?", answer: "The first" }],
          timedOut: false,
        },
      },
    ),
    ...call(
      "ask",
      { questions: [{ question: "Which one?" }] },
      { failed: true },
    ),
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
  // A question form carries no name of its own; its time names it.
  "at",
  "text",
  "template",
  "rule",
  "tool",
  "name",
  "model",
  "reason",
  "provider",
  "day",
  "key",
  "id",
];

function nameOf(row: unknown): string | undefined {
  if (typeof row !== "object" || row === null) return undefined;
  const name = NAMES.map((key) => (row as Row)[key]).find(
    (value) => typeof value === "string",
  ) as string | undefined;
  // A label like "actor-1a2b3c4d" is generated and names nothing.
  return name && /^actor-[0-9a-f]{8}$/.test(name) ? undefined : name;
}

/** All counts in a value. Rows of a list go by name, or sorted without one. */
function countsIn(value: unknown): unknown {
  if (typeof value === "number") return value === 0 ? undefined : value;
  if (typeof value !== "object" || value === null) return undefined;
  const entries = Array.isArray(value)
    ? value.map((row: unknown) => [nameOf(row), row] as const)
    : Object.entries(value);
  const found: Row = {};
  const unnamed: string[] = [];
  for (const [name, item] of entries) {
    const counts = countsIn(item);
    if (counts === undefined) continue;
    if (name === undefined) unnamed.push(JSON.stringify(counts));
    else if (name in found) throw new Error(`two rows are named ${name}`);
    else found[name] = counts;
  }
  if (unnamed.length > 0)
    found.unnamed = unnamed.sort().map((row) => JSON.parse(row) as unknown);
  return Object.keys(found).length === 0 ? undefined : found;
}

/** The numbers in a report, without zeros and without its format version. */
function numbersOf(ledger: Row): unknown {
  const agents = ledger.agents as Array<{ label: string; kind: string }>;
  // The evidence of a claim repeats its numbers, and `verifyLedger` compares
  // the two in every run.
  const evidence = Object.entries(ledger.evidence as Row).filter(
    ([id]) => !id.startsWith("agg:claim:"),
  );
  return {
    coverage: ledger.coverage,
    kinds: Object.fromEntries(agents.map(({ label, kind }) => [label, kind])),
    ...(countsIn({
      ...ledger,
      schemaVersion: undefined,
      evidence: Object.fromEntries(evidence),
    }) as Row),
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
      // Version 8 names the grant, and the grant is part of the evidence ID.
      grantId: "a".repeat(32),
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

  expect(result.state, JSON.stringify(result)).toBe("prepared");
  if (result.state !== "prepared") return;
  const ledger = JSON.parse(
    await fsp.readFile(result.viewPaths.ledger, "utf8"),
  ) as Row;
  // One file per revision: in CI, Vitest rejects unused entries in a shared one.
  await expect(numbersOf(ledger), HINT).toMatchFileSnapshot(
    `./fixtures/report-numbers/${EVIDENCE_SEMANTICS_REVISION}.txt`,
  );
});
