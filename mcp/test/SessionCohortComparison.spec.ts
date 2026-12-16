import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  compareSessionCohorts,
  formatCohortComparisonMarkdown,
  type CohortComparisonInput,
  type CohortRecordInput,
  type RunMode,
  type SessionCohortComparisonReport,
} from "../src/services/SessionCohortComparison";
import {
  collectPreparedSessionJournal,
  prepareSessionManifest,
  type SessionManifest,
} from "../src/services/SessionJournal";
import { runSessionJournalCli } from "../src/session-journal-cli";

const roots: string[] = [];

afterEach(async () => {
  while (roots.length > 0) {
    const dir = roots.pop();
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  }
});

interface OmpRecordSpec {
  id: string;
  timestamp: string;
  input: number;
  cacheRead: number;
  cacheWrite?: number;
  output: number;
  reasoning?: number;
  costTotal?: number;
  stopReason?: string;
  model?: string;
}

async function writeOmpJournal(
  journalPath: string,
  sessionId: string,
  workspace: string,
  model: string,
  records: OmpRecordSpec[],
): Promise<void> {
  const lines = [
    JSON.stringify({
      type: "session",
      version: 3,
      id: sessionId,
      timestamp: records[0]?.timestamp ?? "2026-10-01T10:00:00.000Z",
      cwd: workspace,
    }),
    ...records.map((rec) =>
      JSON.stringify({
        type: "message",
        id: rec.id,
        timestamp: rec.timestamp,
        message: {
          role: "assistant",
          model: rec.model ?? model,
          stopReason: rec.stopReason ?? "stop",
          usage: {
            input: rec.input,
            cacheRead: rec.cacheRead,
            cacheWrite: rec.cacheWrite ?? 0,
            output: rec.output,
            ...(rec.reasoning !== undefined
              ? { reasoningTokens: rec.reasoning }
              : {}),
            ...(rec.costTotal !== undefined
              ? { cost: { total: rec.costTotal } }
              : {}),
          },
        },
      }),
    ),
  ];
  await fs.writeFile(journalPath, `${lines.join("\n")}\n`);
}

async function writeCodexJournal(
  journalPath: string,
  sessionId: string,
  workspace: string,
  model: string,
  preWindowTotal: {
    input: number;
    cached: number;
    cacheWrite?: number;
    output: number;
    reasoning?: number;
  },
  inWindowTotal: {
    timestamp: string;
    input: number;
    cached: number;
    cacheWrite?: number;
    output: number;
    reasoning?: number;
  },
): Promise<void> {
  const lines = [
    JSON.stringify({
      timestamp: "2026-10-01T09:58:00.000Z",
      type: "session_meta",
      payload: { id: sessionId, cwd: workspace },
    }),
    JSON.stringify({
      timestamp: "2026-10-01T09:58:30.000Z",
      type: "turn_context",
      payload: { model },
    }),
    JSON.stringify({
      timestamp: "2026-10-01T09:59:00.000Z",
      type: "event_msg",
      payload: {
        type: "token_count",
        info: {
          total_token_usage: {
            input_tokens: preWindowTotal.input,
            cached_input_tokens: preWindowTotal.cached,
            ...(preWindowTotal.cacheWrite !== undefined
              ? { cache_write_input_tokens: preWindowTotal.cacheWrite }
              : {}),
            output_tokens: preWindowTotal.output,
            reasoning_output_tokens: preWindowTotal.reasoning ?? 0,
            total_tokens: preWindowTotal.input + preWindowTotal.output,
          },
        },
      },
    }),
    JSON.stringify({
      timestamp: inWindowTotal.timestamp,
      type: "event_msg",
      payload: {
        type: "token_count",
        info: {
          total_token_usage: {
            input_tokens: inWindowTotal.input,
            cached_input_tokens: inWindowTotal.cached,
            ...(inWindowTotal.cacheWrite !== undefined
              ? { cache_write_input_tokens: inWindowTotal.cacheWrite }
              : {}),
            output_tokens: inWindowTotal.output,
            reasoning_output_tokens: inWindowTotal.reasoning ?? 0,
            total_tokens: inWindowTotal.input + inWindowTotal.output,
          },
        },
      },
    }),
  ];
  await fs.writeFile(journalPath, `${lines.join("\n")}\n`);
}

interface CodexSnapshotSpec {
  timestamp: string;
  input: number;
  cached: number;
  cacheWrite?: number;
  output: number;
  reasoning?: number;
}

async function writeCodexSnapshotJournal(
  journalPath: string,
  sessionId: string,
  workspace: string,
  model: string,
  snapshots: CodexSnapshotSpec[],
): Promise<void> {
  const lines = [
    JSON.stringify({
      timestamp: "2026-10-01T09:58:00.000Z",
      type: "session_meta",
      payload: { id: sessionId, cwd: workspace },
    }),
    JSON.stringify({
      timestamp: "2026-10-01T09:58:30.000Z",
      type: "turn_context",
      payload: { model },
    }),
    ...snapshots.map((snapshot) =>
      JSON.stringify({
        timestamp: snapshot.timestamp,
        type: "event_msg",
        payload: {
          type: "token_count",
          info: {
            total_token_usage: {
              input_tokens: snapshot.input,
              cached_input_tokens: snapshot.cached,
              ...(snapshot.cacheWrite !== undefined
                ? { cache_write_input_tokens: snapshot.cacheWrite }
                : {}),
              output_tokens: snapshot.output,
              reasoning_output_tokens: snapshot.reasoning ?? 0,
              total_tokens: snapshot.input + snapshot.output,
            },
          },
        },
      }),
    ),
  ];
  await fs.writeFile(journalPath, `${lines.join("\n")}\n`);
}

async function createTempRoot(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ags-cohort-"));
  roots.push(root);
  return root;
}

function taskRecord(
  mode: RunMode,
  workRef: string,
  revision: string,
  manifestPath: string,
  overrides: Partial<CohortRecordInput> = {},
): CohortRecordInput {
  return {
    mode,
    workRef,
    revision,
    manifestPath,
    accepted: true,
    attemptRef: "attempt-1",
    outcome: "completed",
    ...overrides,
  };
}

function auxiliaryRecord(
  mode: RunMode,
  workRef: string,
  revision: string,
  manifestPath: string,
  overrides: Partial<CohortRecordInput> = {},
): CohortRecordInput {
  return {
    mode,
    workRef,
    revision,
    manifestPath,
    recordKind: "auxiliary",
    accepted: false,
    ...overrides,
  };
}

async function writeManifest(
  root: string,
  name: string,
  manifest: SessionManifest,
): Promise<string> {
  await fs.writeFile(path.join(root, name), JSON.stringify(manifest));
  return name;
}

async function writeCohort(
  root: string,
  name: string,
  input: CohortComparisonInput,
): Promise<string> {
  const file = path.join(root, name);
  await fs.writeFile(file, JSON.stringify(input));
  return file;
}

type ResourceLimitingCap = "oversized-row" | "row-identity";

// Mirrors the opt-in comparison ingest budget that the CLI applies to journals.
const MAX_COHORT_BYTES = 512 * 1024 * 1024;
const MAX_COHORT_ROWS = 200_000;
const MAX_TOTAL_GROUPS = 2_000;

/**
 * Writes a native OMP journal whose strict read stops at one validated cap: a
 * record longer than the line cap, or the row-identity cap. Both fixtures keep
 * one in-window usage row before the cap, then an ignored usage row and more
 * than two 64 KiB reads of valid records after it, so the stop point leaves the
 * tail and EOF in later chunks while the whole file must still be hashed.
 */
async function writeResourceLimitedJournal(
  journalPath: string,
  workspace: string,
  sessionId: string,
  timestamp: string,
  cap: ResourceLimitingCap,
): Promise<void> {
  const usage = {
    input: 400,
    cacheRead: 5,
    cacheWrite: 0,
    output: 100,
    cost: { total: 0.01 },
  };
  const header = JSON.stringify({
    type: "session",
    version: 3,
    id: sessionId,
    timestamp,
    cwd: workspace,
  });
  const prefix = JSON.stringify({
    type: "message",
    id: "u1",
    timestamp,
    message: {
      role: "assistant",
      model: "m1",
      stopReason: "stop",
      usage,
    },
  });
  const capRows =
    cap === "oversized-row"
      ? [
          JSON.stringify({
            type: "custom",
            id: "oversized",
            data: "x".repeat(1_000_001),
          }),
        ]
      : [
          ...Array.from({ length: 9_999 }, (_, index) =>
            JSON.stringify({ type: "custom", id: `row-${index}` }),
          ),
          JSON.stringify({ type: "custom", id: "row-cap" }),
        ];
  const unreadTail = [
    JSON.stringify({
      type: "message",
      id: "ignored-after-cap",
      timestamp,
      message: {
        role: "assistant",
        model: "m1",
        stopReason: "stop",
        usage: {
          input: 900_000,
          cacheRead: 0,
          cacheWrite: 0,
          output: 900_000,
        },
      },
    }),
    ...["a", "b"].flatMap((group) =>
      Array.from({ length: 40 }, (_, index) =>
        JSON.stringify({
          type: "custom",
          id: `tail-${group}-${index}`,
          data: "y".repeat(1_800),
        }),
      ),
    ),
  ];
  await fs.writeFile(
    journalPath,
    `${[header, prefix, ...capRows, ...unreadTail].join("\n")}\n`,
  );
}

function singleSessionManifest(
  workspace: string,
  journalPath: string,
  sessionId: string,
  startedAt: string,
  completedAt: string,
  extra: Partial<SessionManifest["sessions"][number]> = {},
): SessionManifest {
  return {
    workspace,
    startedAt,
    completedAt,
    sessions: [
      {
        path: journalPath,
        format: "omp",
        role: "implementation",
        attemptOutcome: "completed",
        ...extra,
      },
    ],
    expectedSessionIds: [sessionId],
    phaseWindows: [],
  };
}

describe("SessionCohortComparison", () => {
  it("computes complete matched comparison with mixed Codex+OMP cache, non-additive reasoning, and provenance", async () => {
    const root = await createTempRoot();
    const wsA = path.join(root, "ws-a");
    const wsC = path.join(root, "ws-c");
    await fs.mkdir(wsA);
    await fs.mkdir(wsC);

    const jA = path.join(root, "a.jsonl");
    const jC = path.join(root, "c.jsonl");

    await writeCodexJournal(
      jA,
      "codex-a-1",
      wsA,
      "model-sol",
      {
        input: 10_000,
        cached: 2_000,
        cacheWrite: 0,
        output: 1_000,
        reasoning: 0,
      },
      {
        timestamp: "2026-10-01T10:01:00.000Z",
        input: 160_000,
        cached: 102_000,
        cacheWrite: 5_000,
        output: 11_000,
        reasoning: 2_000,
      },
    );

    await writeOmpJournal(jC, "omp-c-1", wsC, "model-sol", [
      {
        id: "row-c-1",
        timestamp: "2026-10-01T10:01:00.000Z",
        input: 45_000,
        cacheRead: 90_000,
        cacheWrite: 5_000,
        output: 9_000,
        reasoning: 1_500,
      },
    ]);

    await writeManifest(
      root,
      "m-a.json",
      singleSessionManifest(
        wsA,
        jA,
        "codex-a-1",
        "2026-10-01T10:00:00.000Z",
        "2026-10-01T10:10:00.000Z",
        { format: "codex", taskId: "work-1" },
      ),
    );
    await writeManifest(
      root,
      "m-c.json",
      singleSessionManifest(
        wsC,
        jC,
        "omp-c-1",
        "2026-10-01T10:00:00.000Z",
        "2026-10-01T10:10:00.000Z",
        { taskId: "work-1" },
      ),
    );

    const cohortPath = await writeCohort(root, "cohort.json", {
      baselineMode: "A",
      rateCardCurrency: "USD",
      rateCards: {
        "model-sol": {
          uncachedInputPerMillion: 1_000,
          cachedInputPerMillion: 100,
          cacheWritePerMillion: 500,
          outputPerMillion: 4_000,
        },
      },
      records: [
        taskRecord("A", "work-1", "rev-001", "m-a.json", {
          attemptRef: "attempt-a1",
        }),
        taskRecord("C", "work-1", "rev-001", "m-c.json", {
          attemptRef: "attempt-c1",
        }),
      ],
    });

    const report = await compareSessionCohorts(cohortPath);
    const armA = report.arms.find((a) => a.mode === "A")!;
    const armC = report.arms.find((a) => a.mode === "C")!;

    expect(armA.tokens.total).toBe(165_000);
    expect(armA.tokens.reasoning).toBe(2_000);
    expect(armA.cost.total).toBe(102.5);
    expect(armA.cost.currency).toBe("USD");
    expect(armA.cost.provenance).toBe("rate-card");

    expect(armC.tokens.total).toBe(149_000);
    expect(armC.cost.total).toBe(92.5);

    const cmp = report.comparisons[0];
    expect(cmp.sameWorkUniverse).toBe(true);
    expect(cmp.matchedOutcomeEquivalent).toBe(true);
    expect(cmp.pricingComplete).toBe(true);
    expect(cmp.matchedDelta.totalTokens).toBe(-16_000);
    expect(cmp.matchedDelta.totalCost).toBe(-10);
    expect(cmp.savings.eligible).toBe(true);
    expect(cmp.savings.costSavingsClaimed).toBe(true);
    expect(cmp.savings.tokenSavingsClaimed).toBe(true);

    const md = formatCohortComparisonMarkdown(report);
    expect(md).toContain("rate-card");
    expect(md).toContain("USD");

    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain(root);
    expect(serialized).not.toContain("codex-a-1");
    expect(serialized).not.toContain("omp-c-1");
    expect(serialized).not.toContain("work-1");
    expect(serialized).not.toContain("rev-001");
    expect(serialized).not.toContain("attempt-a1");
    expect(serialized).not.toContain("attempt-c1");
  });

  it("blocks savings when matched work is asymmetric or swaps accepted outcomes", async () => {
    const root = await createTempRoot();
    const wsA = path.join(root, "ws-a");
    const wsC = path.join(root, "ws-c");
    await fs.mkdir(wsA);
    await fs.mkdir(wsC);

    const jA1 = path.join(root, "a1.jsonl");
    const jA2 = path.join(root, "a2.jsonl");
    const jC1 = path.join(root, "c1.jsonl");
    const jC2 = path.join(root, "c2.jsonl");

    await writeOmpJournal(jA1, "omp-a1", wsA, "m1", [
      {
        id: "r1",
        timestamp: "2026-10-01T10:01:00.000Z",
        input: 50_000,
        cacheRead: 0,
        output: 5_000,
        costTotal: 55,
      },
    ]);
    await writeOmpJournal(jA2, "omp-a2", wsA, "m1", [
      {
        id: "r2",
        timestamp: "2026-10-01T10:11:00.000Z",
        input: 10_000,
        cacheRead: 0,
        output: 1_000,
        costTotal: 11,
      },
    ]);
    await writeOmpJournal(jC1, "omp-c1", wsC, "m1", [
      {
        id: "r3",
        timestamp: "2026-10-01T10:01:00.000Z",
        input: 10_000,
        cacheRead: 0,
        output: 1_000,
        costTotal: 11,
      },
    ]);
    await writeOmpJournal(jC2, "omp-c2", wsC, "m1", [
      {
        id: "r4",
        timestamp: "2026-10-01T10:11:00.000Z",
        input: 20_000,
        cacheRead: 0,
        output: 2_000,
        costTotal: 22,
      },
    ]);

    await writeManifest(
      root,
      "ma1.json",
      singleSessionManifest(
        wsA,
        jA1,
        "omp-a1",
        "2026-10-01T10:00:00.000Z",
        "2026-10-01T10:10:00.000Z",
      ),
    );
    await writeManifest(
      root,
      "ma2.json",
      singleSessionManifest(
        wsA,
        jA2,
        "omp-a2",
        "2026-10-01T10:10:00.000Z",
        "2026-10-01T10:20:00.000Z",
      ),
    );
    await writeManifest(
      root,
      "mc1.json",
      singleSessionManifest(
        wsC,
        jC1,
        "omp-c1",
        "2026-10-01T10:00:00.000Z",
        "2026-10-01T10:10:00.000Z",
      ),
    );
    await writeManifest(
      root,
      "mc2.json",
      singleSessionManifest(
        wsC,
        jC2,
        "omp-c2",
        "2026-10-01T10:10:00.000Z",
        "2026-10-01T10:20:00.000Z",
      ),
    );

    const swappedPath = await writeCohort(root, "swapped.json", {
      records: [
        taskRecord("A", "w1", "r1", "ma1.json", {
          accepted: true,
          attemptRef: "a-w1",
        }),
        taskRecord("A", "w2", "r1", "ma2.json", {
          accepted: false,
          attemptRef: "a-w2",
          outcome: "failed",
        }),
        taskRecord("C", "w1", "r1", "mc1.json", {
          accepted: false,
          attemptRef: "c-w1",
          outcome: "failed",
        }),
        taskRecord("C", "w2", "r1", "mc2.json", {
          accepted: true,
          attemptRef: "c-w2",
        }),
      ],
    });
    const swapped = await compareSessionCohorts(swappedPath);
    expect(swapped.comparisons[0].matchedOutcomeEquivalent).toBe(false);
    expect(swapped.comparisons[0].savings.eligible).toBe(false);
    expect(swapped.comparisons[0].savings.costSavingsClaimed).toBe(false);
    expect(swapped.comparisons[0].savings.tokenSavingsClaimed).toBe(false);

    const asymPath = await writeCohort(root, "asym.json", {
      records: [
        taskRecord("A", "w1", "r1", "ma1.json", { attemptRef: "a-w1" }),
        taskRecord("A", "w2", "r1", "ma2.json", { attemptRef: "a-w2" }),
        taskRecord("C", "w1", "r1", "mc1.json", { attemptRef: "c-w1" }),
      ],
    });
    const asym = await compareSessionCohorts(asymPath);
    expect(asym.comparisons[0].sameWorkUniverse).toBe(false);
    expect(asym.comparisons[0].savings.eligible).toBe(false);
    expect(asym.comparisons[0].savings.costSavingsClaimed).toBe(false);
  });

  it("rejects duplicate or overlapping accounting windows explicitly and preserves adjacent windows on one stable journal", async () => {
    const root = await createTempRoot();
    const ws = path.join(root, "ws");
    await fs.mkdir(ws);

    const j1 = path.join(root, "j1.jsonl");
    const j2 = path.join(root, "j2.jsonl");
    await writeOmpJournal(j1, "omp-1", ws, "m1", [
      {
        id: "r1",
        timestamp: "2026-10-01T10:02:00.000Z",
        input: 10_000,
        cacheRead: 0,
        output: 2_000,
        costTotal: 10,
      },
      {
        id: "r2",
        timestamp: "2026-10-01T10:12:00.000Z",
        input: 20_000,
        cacheRead: 0,
        output: 3_000,
        costTotal: 20,
      },
    ]);
    await writeOmpJournal(j2, "omp-2", ws, "m1", [
      {
        id: "r3",
        timestamp: "2026-10-01T10:02:00.000Z",
        input: 10_000,
        cacheRead: 0,
        output: 2_000,
        costTotal: 10,
      },
    ]);

    const m1 = singleSessionManifest(
      ws,
      j1,
      "omp-1",
      "2026-10-01T10:00:00.000Z",
      "2026-10-01T10:10:00.000Z",
    );
    const m2 = singleSessionManifest(
      ws,
      j2,
      "omp-2",
      "2026-10-01T10:00:00.000Z",
      "2026-10-01T10:10:00.000Z",
    );
    const mAdj = singleSessionManifest(
      ws,
      j1,
      "omp-1",
      "2026-10-01T10:10:00.000Z",
      "2026-10-01T10:20:00.000Z",
    );
    await writeManifest(root, "m1.json", m1);
    await writeManifest(root, "m2.json", m2);
    await writeManifest(root, "m-adj.json", mAdj);

    const diffMembersPath = await writeCohort(root, "diff-members.json", {
      records: [
        taskRecord("A", "w1", "r1", "m1.json", { attemptRef: "a1" }),
        taskRecord("A", "w1", "r1", "m2.json", { attemptRef: "a2" }),
      ],
    });
    await expect(compareSessionCohorts(diffMembersPath)).rejects.toThrow(
      /overlap/i,
    );

    const duplicatePath = await writeCohort(root, "duplicate.json", {
      records: [
        taskRecord("A", "w1", "r1", "m1.json"),
        taskRecord("A", "w1", "r1", "m1.json"),
      ],
    });
    await expect(compareSessionCohorts(duplicatePath)).rejects.toThrow(
      /duplicate|overlap/i,
    );

    const adjacentPath = await writeCohort(root, "adjacent.json", {
      records: [
        taskRecord("A", "w1", "r1", "m1.json", { attemptRef: "a1" }),
        taskRecord("A", "w2", "r1", "m-adj.json", { attemptRef: "a2" }),
      ],
    });
    const adjacent = await compareSessionCohorts(adjacentPath);
    expect(adjacent.arms[0].records).toBe(2);
    expect(adjacent.arms[0].acceptedUnits).toBe(2);
    expect(adjacent.arms[0].attemptedTasks).toBe(2);
    // Window one bills r1 (12k); the adjacent window bills r2 (23k) from the
    // same complete journal bytes, whose private digest must match.
    expect(adjacent.arms[0].tokens.total).toBe(35_000);
  });

  it("bills adjacent windows from same-byte same-identity Codex copies using the pre-window baseline", async () => {
    const root = await createTempRoot();
    const ws = path.join(root, "ws");
    await fs.mkdir(ws);
    const journalA = path.join(root, "copy-a.jsonl");
    const journalB = path.join(root, "copy-b.jsonl");
    await writeCodexSnapshotJournal(journalA, "codex-copy-1", ws, "model-sol", [
      {
        timestamp: "2026-10-01T09:59:00.000Z",
        input: 10_000,
        cached: 2_000,
        cacheWrite: 0,
        output: 1_000,
      },
      {
        timestamp: "2026-10-01T10:03:00.000Z",
        input: 60_000,
        cached: 22_000,
        cacheWrite: 3_000,
        output: 6_000,
        reasoning: 1_000,
      },
      {
        timestamp: "2026-10-01T10:13:00.000Z",
        input: 140_000,
        cached: 62_000,
        cacheWrite: 5_000,
        output: 16_000,
        reasoning: 3_000,
      },
    ]);
    await fs.copyFile(journalA, journalB);

    const first = singleSessionManifest(
      ws,
      journalA,
      "codex-copy-1",
      "2026-10-01T10:00:00.000Z",
      "2026-10-01T10:08:00.000Z",
      { format: "codex" },
    );
    const second = singleSessionManifest(
      ws,
      journalB,
      "codex-copy-1",
      "2026-10-01T10:08:00.000Z",
      "2026-10-01T10:18:00.000Z",
      { format: "codex" },
    );
    await writeManifest(root, "copy-a.json", first);
    await writeManifest(root, "copy-b.json", second);
    const firstOnly = await writeCohort(root, "copy-a-only.json", {
      records: [
        taskRecord("A", "w1", "r1", "copy-a.json", { attemptRef: "a1" }),
      ],
    });
    const secondOnly = await writeCohort(root, "copy-b-only.json", {
      records: [
        taskRecord("A", "w1", "r1", "copy-b.json", { attemptRef: "a2" }),
      ],
    });
    expect((await compareSessionCohorts(firstOnly)).arms[0].tokens.total).toBe(
      58_000,
    );
    expect((await compareSessionCohorts(secondOnly)).arms[0].tokens.total).toBe(
      92_000,
    );

    const cohortPath = await writeCohort(root, "copies.json", {
      records: [
        taskRecord("A", "w1", "r1", "copy-a.json", { attemptRef: "a1" }),
        taskRecord("A", "w1", "r1", "copy-b.json", { attemptRef: "a2" }),
      ],
    });
    const report = await compareSessionCohorts(cohortPath);
    const arm = report.arms[0];
    expect(arm.records).toBe(2);
    expect(arm.acceptedUnits).toBe(1);
    // 09:59 -> 10:03 delta: 30k uncached + 20k cached + 3k write + 5k output.
    // 10:03 -> 10:13 delta: 40k uncached + 40k cached + 2k write + 10k output.
    expect(arm.tokens.total).toBe(150_000);
    expect(arm.tokens.reasoning).toBe(3_000);
    expect(arm.tokens.background).toBe(0);
  });

  it("rejects divergent same-identity copies that omit the prior cumulative snapshot", async () => {
    const root = await createTempRoot();
    const ws = path.join(root, "ws");
    await fs.mkdir(ws);
    const journalA = path.join(root, "with-baseline.jsonl");
    const journalB = path.join(root, "rebased.jsonl");
    await writeCodexSnapshotJournal(journalA, "codex-copy-1", ws, "model-sol", [
      {
        timestamp: "2026-10-01T09:59:00.000Z",
        input: 10_000,
        cached: 2_000,
        cacheWrite: 0,
        output: 1_000,
      },
      {
        timestamp: "2026-10-01T10:03:00.000Z",
        input: 60_000,
        cached: 22_000,
        cacheWrite: 3_000,
        output: 6_000,
        reasoning: 1_000,
      },
    ]);
    await writeCodexSnapshotJournal(journalB, "codex-copy-1", ws, "model-sol", [
      {
        timestamp: "2026-10-01T10:13:00.000Z",
        input: 140_000,
        cached: 62_000,
        cacheWrite: 5_000,
        output: 16_000,
        reasoning: 3_000,
      },
    ]);
    const first = singleSessionManifest(
      ws,
      journalA,
      "codex-copy-1",
      "2026-10-01T10:00:00.000Z",
      "2026-10-01T10:08:00.000Z",
      { format: "codex" },
    );
    const second = singleSessionManifest(
      ws,
      journalB,
      "codex-copy-1",
      "2026-10-01T10:08:00.000Z",
      "2026-10-01T10:18:00.000Z",
      { format: "codex" },
    );
    await writeManifest(root, "with-baseline.json", first);
    await writeManifest(root, "rebased.json", second);
    const cohortPath = await writeCohort(root, "divergent.json", {
      records: [
        taskRecord("A", "w1", "r1", "with-baseline.json", {
          attemptRef: "a1",
        }),
        taskRecord("A", "w1", "r1", "rebased.json", { attemptRef: "a2" }),
      ],
    });
    await expect(compareSessionCohorts(cohortPath)).rejects.toThrow(
      /native session copies/i,
    );

    // Overlapping windows that share a declared native identity are still
    // rejected even when workspace and journal paths differ.
    const wsOverlap = path.join(root, "ws-overlap");
    await fs.mkdir(wsOverlap);
    const overlapping = singleSessionManifest(
      wsOverlap,
      journalB,
      "codex-copy-1",
      "2026-10-01T10:05:00.000Z",
      "2026-10-01T10:18:00.000Z",
      { format: "codex" },
    );
    await writeManifest(root, "overlapping.json", overlapping);
    const overlapPath = await writeCohort(root, "overlap-identity.json", {
      records: [
        taskRecord("A", "w1", "r1", "with-baseline.json", {
          attemptRef: "a1",
        }),
        taskRecord("A", "w1", "r1", "overlapping.json", {
          attemptRef: "a2",
        }),
      ],
    });
    await expect(compareSessionCohorts(overlapPath)).rejects.toThrow(
      /native session identity/i,
    );
  });

  it("rejects deterministic append and replacement between strict preflight and billing", async () => {
    const root = await createTempRoot();
    const ws = path.join(root, "ws");
    await fs.mkdir(ws);
    const journal = path.join(root, "j.jsonl");
    const original = [
      JSON.stringify({
        type: "session",
        version: 3,
        id: "omp-1",
        timestamp: "2026-10-01T10:00:00.000Z",
        cwd: ws,
      }),
      JSON.stringify({
        type: "message",
        id: "r1",
        timestamp: "2026-10-01T10:01:00.000Z",
        message: {
          role: "assistant",
          model: "m1",
          stopReason: "stop",
          usage: { input: 1_000, cacheRead: 0, cacheWrite: 0, output: 100 },
        },
      }),
    ].join("\n");
    await fs.writeFile(journal, `${original}\n`);
    const manifestName = await writeManifest(
      root,
      "m.json",
      singleSessionManifest(
        ws,
        journal,
        "omp-1",
        "2026-10-01T10:00:00.000Z",
        "2026-10-01T10:10:00.000Z",
      ),
    );

    const appended = await prepareSessionManifest(
      path.join(root, manifestName),
      { strict: true },
    );
    await fs.appendFile(journal, `${JSON.stringify({ type: "noise" })}\n`);
    await expect(
      collectPreparedSessionJournal(appended, { strict: true }),
    ).rejects.toThrow(/changed|snapshot/i);

    await fs.writeFile(journal, `${original}\n`);
    const replaced = await prepareSessionManifest(
      path.join(root, manifestName),
      { strict: true },
    );
    const replacement = path.join(root, "replacement.jsonl");
    await fs.writeFile(replacement, `${original}\n`);
    await fs.rename(replacement, journal);
    await expect(
      collectPreparedSessionJournal(replaced, { strict: true }),
    ).rejects.toThrow(/changed|snapshot/i);

    const truncated = await prepareSessionManifest(
      path.join(root, manifestName),
      { strict: true },
    );
    await fs.truncate(journal, 20);
    await expect(
      collectPreparedSessionJournal(truncated, { strict: true }),
    ).rejects.toThrow(/changed|snapshot/i);
  });

  it("separates operator acceptance per unit from attempts, so a failed attempt and completed retry share one denominator", async () => {
    const root = await createTempRoot();
    const ws = path.join(root, "ws");
    await fs.mkdir(ws);

    const j1 = path.join(root, "j1.jsonl");
    const j1b = path.join(root, "j1b.jsonl");
    const j2 = path.join(root, "j2.jsonl");
    const jBg = path.join(root, "jbg.jsonl");
    await writeOmpJournal(j1, "omp-1", ws, "m1", [
      {
        id: "r1",
        timestamp: "2026-10-01T10:01:00.000Z",
        input: 10_000,
        cacheRead: 0,
        output: 1_000,
        costTotal: 5,
      },
    ]);
    await writeOmpJournal(j1b, "omp-1b", ws, "m1", [
      {
        id: "r2",
        timestamp: "2026-10-01T10:06:00.000Z",
        input: 12_000,
        cacheRead: 0,
        output: 1_000,
        costTotal: 6,
      },
    ]);
    await writeOmpJournal(j2, "omp-2", ws, "m1", [
      {
        id: "r3",
        timestamp: "2026-10-01T10:11:00.000Z",
        input: 20_000,
        cacheRead: 0,
        output: 2_000,
        costTotal: 11,
      },
    ]);
    await writeOmpJournal(jBg, "omp-bg", ws, "m1", [
      {
        id: "r4",
        timestamp: "2026-10-01T10:21:00.000Z",
        input: 5_000,
        cacheRead: 0,
        output: 500,
        costTotal: 2,
      },
    ]);

    const m1 = singleSessionManifest(
      ws,
      j1,
      "omp-1",
      "2026-10-01T10:00:00.000Z",
      "2026-10-01T10:05:00.000Z",
      { attemptOutcome: "failed" },
    );
    const m1b = singleSessionManifest(
      ws,
      j1b,
      "omp-1b",
      "2026-10-01T10:05:00.000Z",
      "2026-10-01T10:10:00.000Z",
      { attemptOutcome: "failed" },
    );
    const m2 = singleSessionManifest(
      ws,
      j2,
      "omp-2",
      "2026-10-01T10:10:00.000Z",
      "2026-10-01T10:20:00.000Z",
      { attemptOutcome: "completed" },
    );
    const mBg = singleSessionManifest(
      ws,
      jBg,
      "omp-bg",
      "2026-10-01T10:20:00.000Z",
      "2026-10-01T10:30:00.000Z",
      {
        role: "auxiliary",
        auxiliaryPurpose: "digest",
        attemptOutcome: "completed",
      },
    );
    await writeManifest(root, "m1.json", m1);
    await writeManifest(root, "m1b.json", m1b);
    await writeManifest(root, "m2.json", m2);
    await writeManifest(root, "mbg.json", mBg);

    const cohortPath = await writeCohort(root, "attempts.json", {
      records: [
        taskRecord("D", "w1", "rev-1", "m1.json", {
          attemptRef: "att-failed",
          outcome: "failed",
        }),
        taskRecord("D", "w1", "rev-1", "m1b.json", {
          attemptRef: "att-failed",
          outcome: "failed",
        }),
        taskRecord("D", "w1", "rev-1", "m2.json", {
          attemptRef: "att-retry",
          outcome: "completed",
        }),
        auxiliaryRecord("D", "cust", "v1", "mbg.json"),
      ],
    });
    const report = await compareSessionCohorts(cohortPath);
    const armD = report.arms[0];
    expect(armD.records).toBe(4);
    expect(armD.acceptedUnits).toBe(1);
    expect(armD.attemptedTasks).toBe(2);
    expect(armD.failedOrCancelledTasks).toBe(1);
    expect(armD.tokens.total).toBe(51_500);
    expect(armD.tokens.background).toBe(5_500);
    expect(armD.perAccepted.totalTokens).toBe(51_500);
    expect(armD.cost.total).toBe(24);
    expect(armD.perAccepted.cost).toBe(24);

    const conflictOutcomePath = await writeCohort(
      root,
      "conflict-outcome.json",
      {
        records: [
          taskRecord("D", "w1", "rev-1", "m1.json", {
            attemptRef: "att-failed",
            outcome: "failed",
          }),
          taskRecord("D", "w1", "rev-1", "m1b.json", {
            attemptRef: "att-failed",
            outcome: "cancelled",
          }),
        ],
      },
    );
    await expect(compareSessionCohorts(conflictOutcomePath)).rejects.toThrow(
      /outcome/i,
    );

    const conflictAcceptPath = await writeCohort(
      root,
      "conflict-acceptance.json",
      {
        records: [
          taskRecord("D", "w1", "rev-1", "m1.json", {
            attemptRef: "att-failed",
            outcome: "failed",
          }),
          taskRecord("D", "w1", "rev-1", "m2.json", {
            attemptRef: "att-retry",
            accepted: false,
          }),
        ],
      },
    );
    await expect(compareSessionCohorts(conflictAcceptPath)).rejects.toThrow(
      /acceptance/i,
    );

    const missingAttemptPath = await writeCohort(root, "missing-attempt.json", {
      records: [
        {
          mode: "D",
          workRef: "w1",
          revision: "rev-1",
          accepted: true,
          manifestPath: "m1.json",
        } as CohortRecordInput,
      ],
    });
    await expect(compareSessionCohorts(missingAttemptPath)).rejects.toThrow(
      /attemptRef/i,
    );

    const auxAttemptPath = await writeCohort(root, "aux-attempt.json", {
      records: [
        auxiliaryRecord("D", "cust", "v1", "mbg.json", {
          attemptRef: "att-x",
        }),
      ],
    });
    await expect(compareSessionCohorts(auxAttemptPath)).rejects.toThrow(
      /cannot declare an attempt/i,
    );
  });

  it("blocks savings for zero acceptances while keeping per-accepted metrics undefined", async () => {
    const root = await createTempRoot();
    const ws = path.join(root, "ws");
    await fs.mkdir(ws);
    const jA = path.join(root, "a.jsonl");
    const jC = path.join(root, "c.jsonl");
    await writeOmpJournal(jA, "omp-a", ws, "m1", [
      {
        id: "r1",
        timestamp: "2026-10-01T10:01:00.000Z",
        input: 10_000,
        cacheRead: 0,
        output: 1_000,
        costTotal: 11,
      },
    ]);
    await writeOmpJournal(jC, "omp-c", ws, "m1", [
      {
        id: "r2",
        timestamp: "2026-10-01T10:11:00.000Z",
        input: 5_000,
        cacheRead: 0,
        output: 500,
        costTotal: 5,
      },
    ]);
    await writeManifest(
      root,
      "ma.json",
      singleSessionManifest(
        ws,
        jA,
        "omp-a",
        "2026-10-01T10:00:00.000Z",
        "2026-10-01T10:10:00.000Z",
      ),
    );
    await writeManifest(
      root,
      "mc.json",
      singleSessionManifest(
        ws,
        jC,
        "omp-c",
        "2026-10-01T10:10:00.000Z",
        "2026-10-01T10:20:00.000Z",
      ),
    );
    const cohortPath = await writeCohort(root, "zero.json", {
      rateCards: {
        m1: {
          uncachedInputPerMillion: 1_000,
          cachedInputPerMillion: 100,
          outputPerMillion: 4_000,
        },
      },
      records: [
        taskRecord("A", "w1", "r1", "ma.json", {
          accepted: false,
          outcome: "failed",
          attemptRef: "a1",
        }),
        taskRecord("C", "w1", "r1", "mc.json", {
          accepted: false,
          outcome: "failed",
          attemptRef: "c1",
        }),
      ],
    });
    const report = await compareSessionCohorts(cohortPath);
    const cmp = report.comparisons[0];
    expect(cmp.acceptableComparison).toBe(false);
    expect(cmp.savings.eligible).toBe(false);
    expect(cmp.savings.reason).toBe("zero-acceptances");
    expect(report.arms[0].perAccepted.totalTokens).toBeNull();
    expect(report.arms[0].perAccepted.cost).toBeNull();
    expect(cmp.savings.costSavingsClaimed).toBe(false);
    expect(cmp.savings.tokenSavingsClaimed).toBe(false);
  });

  it("charges separately labelled target auxiliary overhead so a nominal saving reverses", async () => {
    const root = await createTempRoot();
    const ws = path.join(root, "ws");
    await fs.mkdir(ws);
    const jA = path.join(root, "a.jsonl");
    const jC = path.join(root, "c.jsonl");
    const jCbg = path.join(root, "cbg.jsonl");
    await writeOmpJournal(jA, "omp-a", ws, "model-sol", [
      {
        id: "r1",
        timestamp: "2026-10-01T10:01:00.000Z",
        input: 100_000,
        cacheRead: 0,
        output: 10_000,
      },
    ]);
    await writeOmpJournal(jC, "omp-c", ws, "model-sol", [
      {
        id: "r2",
        timestamp: "2026-10-01T10:11:00.000Z",
        input: 10_000,
        cacheRead: 0,
        output: 1_000,
      },
    ]);
    await writeOmpJournal(jCbg, "omp-cbg", ws, "model-sol", [
      {
        id: "r3",
        timestamp: "2026-10-01T10:21:00.000Z",
        input: 200_000,
        cacheRead: 0,
        output: 20_000,
      },
    ]);
    await writeManifest(
      root,
      "ma.json",
      singleSessionManifest(
        ws,
        jA,
        "omp-a",
        "2026-10-01T10:00:00.000Z",
        "2026-10-01T10:10:00.000Z",
      ),
    );
    await writeManifest(
      root,
      "mc.json",
      singleSessionManifest(
        ws,
        jC,
        "omp-c",
        "2026-10-01T10:10:00.000Z",
        "2026-10-01T10:20:00.000Z",
      ),
    );
    await writeManifest(
      root,
      "mcbg.json",
      singleSessionManifest(
        ws,
        jCbg,
        "omp-cbg",
        "2026-10-01T10:20:00.000Z",
        "2026-10-01T10:30:00.000Z",
        { role: "auxiliary", auxiliaryPurpose: "digest" },
      ),
    );
    const cohortPath = await writeCohort(root, "overhead.json", {
      rateCards: {
        "model-sol": {
          uncachedInputPerMillion: 1_000,
          cachedInputPerMillion: 100,
          outputPerMillion: 4_000,
        },
      },
      records: [
        taskRecord("A", "w1", "r1", "ma.json", { attemptRef: "a1" }),
        taskRecord("C", "w1", "r1", "mc.json", { attemptRef: "c1" }),
        auxiliaryRecord("C", "cust-wide", "v1", "mcbg.json"),
      ],
    });
    const report = await compareSessionCohorts(cohortPath);
    const armC = report.arms.find((a) => a.mode === "C")!;
    expect(armC.tokens.total).toBe(231_000);
    expect(armC.tokens.background).toBe(220_000);
    expect(armC.cost.total).toBe(294);
    const cmp = report.comparisons[0];
    expect(cmp.sameWorkUniverse).toBe(true);
    expect(cmp.pricingComplete).toBe(true);
    expect(cmp.savings.eligible).toBe(true);
    expect(cmp.matchedDelta.totalCost).toBeGreaterThan(0);
    expect(cmp.savings.costSavingsClaimed).toBe(false);
    expect(cmp.savings.tokenSavingsClaimed).toBe(false);
    expect(cmp.savings.reason).toBe("no-savings");
  });

  it("keeps complete-lineage token drops descriptive when one overhead group is unpriced", async () => {
    const root = await createTempRoot();
    const ws = path.join(root, "ws");
    await fs.mkdir(ws);
    const jA = path.join(root, "a.jsonl");
    const jC = path.join(root, "c.jsonl");
    const jCbg = path.join(root, "cbg.jsonl");
    await writeOmpJournal(jA, "omp-a", ws, "model-sol", [
      {
        id: "r1",
        timestamp: "2026-10-01T10:01:00.000Z",
        input: 100_000,
        cacheRead: 0,
        output: 10_000,
      },
    ]);
    await writeOmpJournal(jC, "omp-c", ws, "model-sol", [
      {
        id: "r2",
        timestamp: "2026-10-01T10:11:00.000Z",
        input: 10_000,
        cacheRead: 0,
        output: 1_000,
      },
    ]);
    await writeOmpJournal(jCbg, "omp-cbg", ws, "mystery", [
      {
        id: "r3",
        timestamp: "2026-10-01T10:21:00.000Z",
        input: 50_000,
        cacheRead: 0,
        output: 0,
      },
    ]);
    await writeManifest(
      root,
      "ma.json",
      singleSessionManifest(
        ws,
        jA,
        "omp-a",
        "2026-10-01T10:00:00.000Z",
        "2026-10-01T10:10:00.000Z",
      ),
    );
    await writeManifest(
      root,
      "mc.json",
      singleSessionManifest(
        ws,
        jC,
        "omp-c",
        "2026-10-01T10:10:00.000Z",
        "2026-10-01T10:20:00.000Z",
      ),
    );
    await writeManifest(
      root,
      "mcbg.json",
      singleSessionManifest(
        ws,
        jCbg,
        "omp-cbg",
        "2026-10-01T10:20:00.000Z",
        "2026-10-01T10:30:00.000Z",
        { role: "auxiliary", auxiliaryPurpose: "digest" },
      ),
    );
    const cohortPath = await writeCohort(root, "partial-pricing.json", {
      rateCards: {
        "model-sol": {
          uncachedInputPerMillion: 1_000,
          cachedInputPerMillion: 100,
          outputPerMillion: 4_000,
        },
      },
      records: [
        taskRecord("A", "w1", "r1", "ma.json", { attemptRef: "a1" }),
        taskRecord("C", "w1", "r1", "mc.json", { attemptRef: "c1" }),
        auxiliaryRecord("C", "cust-wide", "v1", "mcbg.json"),
      ],
    });
    const report = await compareSessionCohorts(cohortPath);
    const armC = report.arms.find((a) => a.mode === "C")!;
    expect(armC.lineageComplete).toBe(true);
    expect(armC.tokens.total).toBe(61_000);
    expect(armC.cost.groupPricingCoverage).toBe("partial");
    expect(armC.cost.knownSubtotal).toBe(14);
    expect(armC.cost.total).toBeNull();
    expect(armC.cost.unavailableGroups).toBe(1);
    const cmp = report.comparisons[0];
    expect(cmp.pricingComplete).toBe(false);
    expect(cmp.savings.eligible).toBe(false);
    expect(cmp.savings.reason).toBe("unavailable-pricing");
    expect(cmp.matchedDelta.totalTokens).toBe(-49_000);
    expect(cmp.matchedDelta.totalCost).toBeNull();
    expect(cmp.matchedDelta.perAcceptedCost).toBeNull();
    expect(cmp.savings.costSavingsClaimed).toBe(false);
    expect(cmp.savings.tokenSavingsClaimed).toBe(false);
    const md = formatCohortComparisonMarkdown(report);
    expect(md).toContain("unavailable-pricing");
    expect(md).not.toContain("Infinity");
  });

  it("keeps numeric native estimates descriptive with unknown denomination and shows quota separately", async () => {
    const root = await createTempRoot();
    const ws = path.join(root, "ws");
    await fs.mkdir(ws);
    const jA = path.join(root, "a.jsonl");
    const jC = path.join(root, "c.jsonl");
    await writeOmpJournal(jA, "omp-a", ws, "m1", [
      {
        id: "r1",
        timestamp: "2026-10-01T10:01:00.000Z",
        input: 50_000,
        cacheRead: 0,
        output: 10_000,
        costTotal: 50,
      },
    ]);
    await writeOmpJournal(jC, "omp-c", ws, "m1", [
      {
        id: "r2",
        timestamp: "2026-10-01T10:11:00.000Z",
        input: 5_000,
        cacheRead: 0,
        output: 0,
        costTotal: 10,
      },
    ]);
    await writeManifest(
      root,
      "ma.json",
      singleSessionManifest(
        ws,
        jA,
        "omp-a",
        "2026-10-01T10:00:00.000Z",
        "2026-10-01T10:10:00.000Z",
      ),
    );
    await writeManifest(
      root,
      "mc.json",
      singleSessionManifest(
        ws,
        jC,
        "omp-c",
        "2026-10-01T10:10:00.000Z",
        "2026-10-01T10:20:00.000Z",
      ),
    );
    const cohortPath = await writeCohort(root, "native.json", {
      records: [
        taskRecord("A", "w1", "r1", "ma.json", {
          attemptRef: "a1",
          quota: { unit: "percent", used: 5, scope: "personal-plan" },
        }),
        taskRecord("C", "w1", "r1", "mc.json", { attemptRef: "c1" }),
      ],
    });
    const report = await compareSessionCohorts(cohortPath);
    const armA = report.arms.find((a) => a.mode === "A")!;
    expect(armA.cost.provenance).toBe("native-recorded");
    expect(armA.cost.currency).toBe("unknown-native");
    expect(armA.cost.total).toBe(50);
    expect(armA.perAccepted.cost).toBe(50);
    expect(armA.quota).toEqual([
      { unit: "percent", used: 5, scope: "personal-plan" },
    ]);
    const cmp = report.comparisons[0];
    expect(cmp.pricingComplete).toBe(false);
    expect(cmp.savings.eligible).toBe(false);
    expect(cmp.savings.reason).toBe("unavailable-pricing");
    expect(cmp.matchedDelta.totalCost).toBeNull();
    expect(cmp.wholeArmDelta.totalCost).toBeNull();
    expect(cmp.savings.costSavingsClaimed).toBe(false);
    const md = formatCohortComparisonMarkdown(report);
    expect(md).toContain("unknown-native");
    expect(md).toContain("Quota (non-monetary)");
    expect(md).not.toContain("USD");
  });

  it("keeps incomplete-lineage totals, background fractions, and monetary deltas unknown", async () => {
    const root = await createTempRoot();
    const ws = path.join(root, "ws");
    await fs.mkdir(ws);
    const jA = path.join(root, "a.jsonl");
    const jC = path.join(root, "c.jsonl");
    await writeOmpJournal(jA, "omp-a", ws, "m1", [
      {
        id: "r1",
        timestamp: "2026-10-01T10:01:00.000Z",
        input: 50_000,
        cacheRead: 0,
        output: 10_000,
      },
    ]);
    await writeOmpJournal(jC, "omp-c", ws, "m1", [
      {
        id: "r2",
        timestamp: "2026-10-01T10:11:00.000Z",
        input: 10_000,
        cacheRead: 0,
        output: 2_000,
      },
    ]);
    const mA = singleSessionManifest(
      ws,
      jA,
      "omp-a",
      "2026-10-01T10:00:00.000Z",
      "2026-10-01T10:10:00.000Z",
    );
    mA.expectedActors = [
      { role: "implementation", taskId: null, parentTaskId: null },
      { role: "review", taskId: "missing-review", parentTaskId: null },
    ];
    await writeManifest(root, "ma.json", mA);
    await writeManifest(
      root,
      "mc.json",
      singleSessionManifest(
        ws,
        jC,
        "omp-c",
        "2026-10-01T10:10:00.000Z",
        "2026-10-01T10:20:00.000Z",
      ),
    );
    const cohortPath = await writeCohort(root, "incomplete.json", {
      rateCards: {
        m1: {
          uncachedInputPerMillion: 1_000,
          cachedInputPerMillion: 100,
          outputPerMillion: 4_000,
        },
      },
      records: [
        taskRecord("A", "w1", "r1", "ma.json", { attemptRef: "a1" }),
        taskRecord("C", "w1", "r1", "mc.json", { attemptRef: "c1" }),
      ],
    });
    const report = await compareSessionCohorts(cohortPath);
    const armA = report.arms.find((a) => a.mode === "A")!;
    expect(armA.lineageComplete).toBe(false);
    expect(armA.missingActorsCount).toBe(1);
    expect(armA.missingActorRoles).toEqual([{ role: "review", count: 1 }]);
    expect(armA.tokens.observedSubtotal).toBe(60_000);
    expect(armA.tokens.total).toBeNull();
    expect(armA.tokens.background).toBeNull();
    expect(armA.tokens.backgroundFraction).toBeNull();
    expect(armA.perAccepted.totalTokens).toBeNull();
    expect(armA.cost.knownSubtotal).toBe(90);
    expect(armA.cost.total).toBeNull();
    const cmp = report.comparisons[0];
    expect(cmp.lineageComplete).toBe(false);
    expect(cmp.savings.eligible).toBe(false);
    expect(cmp.savings.reason).toBe("partial-lineage");
    expect(cmp.matchedDelta.totalTokens).toBeNull();
    expect(cmp.matchedDelta.totalCost).toBeNull();
    expect(cmp.savings.costSavingsClaimed).toBe(false);
    expect(cmp.savings.tokenSavingsClaimed).toBe(false);
  });

  it("keeps Number.MAX_VALUE finite in default comparison JSON and Markdown", async () => {
    const root = await createTempRoot();
    const ws = path.join(root, "ws");
    await fs.mkdir(ws);
    const journal = path.join(root, "max.jsonl");
    await writeOmpJournal(journal, "omp-max", ws, "m1", [
      {
        id: "r1",
        timestamp: "2026-10-01T10:01:00.000Z",
        input: 1,
        cacheRead: 0,
        output: 0,
        costTotal: Number.MAX_VALUE,
      },
    ]);
    await writeManifest(
      root,
      "m-max.json",
      singleSessionManifest(
        ws,
        journal,
        "omp-max",
        "2026-10-01T10:00:00.000Z",
        "2026-10-01T10:10:00.000Z",
      ),
    );
    const cohortPath = await writeCohort(root, "max.json", {
      records: [taskRecord("A", "w1", "r1", "m-max.json")],
    });
    const report = await compareSessionCohorts(cohortPath);
    expect(report.arms[0].cost.provenance).toBe("native-recorded");
    expect(report.arms[0].cost.total).toBe(Number.MAX_VALUE);
    const json = JSON.stringify(report);
    const md = formatCohortComparisonMarkdown(report);
    expect(json).not.toContain("Infinity");
    expect(md).not.toContain("Infinity");
    expect(json).toContain(String(Number.MAX_VALUE));
    expect(md).toContain(String(Number.MAX_VALUE));
  });

  it("renders finite large native amounts and equivalent split-group rate-card costs in JSON and Markdown", async () => {
    const root = await createTempRoot();
    const ws = path.join(root, "ws");
    await fs.mkdir(ws);

    const jLarge = path.join(root, "large.jsonl");
    await writeOmpJournal(jLarge, "omp-large", ws, "m1", [
      {
        id: "r1",
        timestamp: "2026-10-01T10:01:00.000Z",
        input: 1,
        cacheRead: 0,
        output: 0,
        costTotal: 1e300,
      },
    ]);
    await writeManifest(
      root,
      "m-large.json",
      singleSessionManifest(
        ws,
        jLarge,
        "omp-large",
        "2026-10-01T10:00:00.000Z",
        "2026-10-01T10:10:00.000Z",
      ),
    );
    const largePath = await writeCohort(root, "large.json", {
      records: [taskRecord("A", "w1", "r1", "m-large.json")],
    });
    const largeReport = await compareSessionCohorts(largePath);
    expect(largeReport.arms[0].cost.total).toBe(1e300);
    const largeMd = formatCohortComparisonMarkdown(largeReport);
    const largeJson = JSON.stringify(largeReport);
    expect(largeMd).not.toContain("Infinity");
    expect(largeMd).toContain("1e+300");
    expect(largeJson).toContain("1e+300");

    const jOne = path.join(root, "one.jsonl");
    const jC1 = path.join(root, "c1.jsonl");
    const jC2 = path.join(root, "c2.jsonl");
    await writeOmpJournal(jOne, "omp-one", ws, "model-sol", [
      {
        id: "r2",
        timestamp: "2026-10-01T10:01:00.000Z",
        input: 2,
        cacheRead: 0,
        output: 0,
      },
    ]);
    await writeOmpJournal(jC1, "omp-c1", ws, "model-sol", [
      {
        id: "r3",
        timestamp: "2026-10-01T10:11:00.000Z",
        input: 1,
        cacheRead: 0,
        output: 0,
      },
    ]);
    await writeOmpJournal(jC2, "omp-c2", ws, "model-sol", [
      {
        id: "r4",
        timestamp: "2026-10-01T10:16:00.000Z",
        input: 1,
        cacheRead: 0,
        output: 0,
      },
    ]);
    await writeManifest(
      root,
      "m-one.json",
      singleSessionManifest(
        ws,
        jOne,
        "omp-one",
        "2026-10-01T10:00:00.000Z",
        "2026-10-01T10:10:00.000Z",
      ),
    );
    await writeManifest(
      root,
      "m-c1.json",
      singleSessionManifest(
        ws,
        jC1,
        "omp-c1",
        "2026-10-01T10:10:00.000Z",
        "2026-10-01T10:15:00.000Z",
      ),
    );
    await writeManifest(
      root,
      "m-c2.json",
      singleSessionManifest(
        ws,
        jC2,
        "omp-c2",
        "2026-10-01T10:15:00.000Z",
        "2026-10-01T10:20:00.000Z",
      ),
    );
    const splitPath = await writeCohort(root, "split.json", {
      rateCards: {
        "model-sol": {
          uncachedInputPerMillion: 1_000_000,
          cachedInputPerMillion: 0,
          outputPerMillion: 0,
        },
      },
      records: [
        taskRecord("A", "w1", "r1", "m-one.json", { attemptRef: "a1" }),
        taskRecord("C", "w1", "r1", "m-c1.json", { attemptRef: "c1" }),
        taskRecord("C", "w1", "r1", "m-c2.json", { attemptRef: "c2" }),
      ],
    });
    const split = await compareSessionCohorts(splitPath);
    const armA = split.arms.find((a) => a.mode === "A")!;
    const armC = split.arms.find((a) => a.mode === "C")!;
    expect(armA.cost.total).toBe(2);
    expect(armC.cost.total).toBe(2);
    expect(armA.perAccepted.cost).toBe(2);
    expect(armC.perAccepted.cost).toBe(2);
    expect(split.comparisons[0].matchedDelta.totalCost).toBe(0);
    expect(split.comparisons[0].savings.costSavingsClaimed).toBe(false);
    const splitMd = formatCohortComparisonMarkdown(split);
    expect(splitMd).not.toContain("Infinity");
  });

  it("claims a matched rate-card cost-down with tokens up", async () => {
    const root = await createTempRoot();
    const ws = path.join(root, "ws");
    await fs.mkdir(ws);
    const jA = path.join(root, "a.jsonl");
    const jC = path.join(root, "c.jsonl");
    await writeOmpJournal(jA, "omp-a", ws, "pricey", [
      {
        id: "r1",
        timestamp: "2026-10-01T10:01:00.000Z",
        input: 10_000,
        cacheRead: 0,
        output: 1_000,
      },
    ]);
    await writeOmpJournal(jC, "omp-c", ws, "cheap", [
      {
        id: "r2",
        timestamp: "2026-10-01T10:11:00.000Z",
        input: 20_000,
        cacheRead: 0,
        output: 2_000,
      },
    ]);
    await writeManifest(
      root,
      "ma.json",
      singleSessionManifest(
        ws,
        jA,
        "omp-a",
        "2026-10-01T10:00:00.000Z",
        "2026-10-01T10:10:00.000Z",
      ),
    );
    await writeManifest(
      root,
      "mc.json",
      singleSessionManifest(
        ws,
        jC,
        "omp-c",
        "2026-10-01T10:10:00.000Z",
        "2026-10-01T10:20:00.000Z",
      ),
    );
    const cohortPath = await writeCohort(root, "cost-down.json", {
      rateCards: {
        pricey: {
          uncachedInputPerMillion: 1_000,
          cachedInputPerMillion: 100,
          outputPerMillion: 4_000,
        },
        cheap: {
          uncachedInputPerMillion: 100,
          cachedInputPerMillion: 10,
          outputPerMillion: 400,
        },
      },
      records: [
        taskRecord("A", "w1", "r1", "ma.json", { attemptRef: "a1" }),
        taskRecord("C", "w1", "r1", "mc.json", { attemptRef: "c1" }),
      ],
    });
    const report = await compareSessionCohorts(cohortPath);
    const cmp = report.comparisons[0];
    expect(cmp.matchedDelta.totalTokens).toBe(11_000);
    expect(cmp.matchedDelta.totalCost).toBeCloseTo(-11.2, 10);
    expect(cmp.savings.eligible).toBe(true);
    expect(cmp.savings.costSavingsClaimed).toBe(true);
    expect(cmp.savings.tokenSavingsClaimed).toBe(false);
    expect(cmp.savings.reason).toBe("cost-down-tokens-up");
    expect(formatCohortComparisonMarkdown(report)).toContain(
      "cost-down-tokens-up",
    );
  });

  it("bounds actual comparison bytes, rows, groups, and manifests while leaving legacy >1 MiB manifests intact", async () => {
    const root = await createTempRoot();
    const ws = path.join(root, "ws");
    await fs.mkdir(ws);
    const journal = path.join(root, "j.jsonl");
    await writeOmpJournal(journal, "omp-1", ws, "m1", [
      {
        id: "r1",
        timestamp: "2026-10-01T10:01:00.000Z",
        input: 1_000,
        cacheRead: 0,
        output: 100,
        costTotal: 1,
      },
    ]);
    const manifest = singleSessionManifest(
      ws,
      journal,
      "omp-1",
      "2026-10-01T10:00:00.000Z",
      "2026-10-01T10:10:00.000Z",
    );
    const mName = await writeManifest(root, "m.json", manifest);

    // Legacy default route keeps its no-size-cap manifest policy.
    const bigManifestPath = path.join(root, "big-manifest.json");
    await fs.writeFile(
      bigManifestPath,
      `${JSON.stringify(manifest)}${" ".repeat(1_100_000)}`,
    );
    const legacyMarkdown = await runSessionJournalCli([
      "--manifest",
      bigManifestPath,
    ]);
    expect(legacyMarkdown).toContain(
      "# Native Session Usage (explicit manifest)",
    );
    const legacyJson = await runSessionJournalCli([
      "--manifest",
      bigManifestPath,
      "--json",
    ]);
    const legacyReport = JSON.parse(legacyJson) as {
      window: { startedAt: string };
      coverage: { complete: boolean };
    };
    expect(legacyReport.window.startedAt).toBe("2026-10-01T10:00:00.000Z");
    expect(legacyReport.coverage.complete).toBe(true);

    // The same oversized manifest is refused only on the opt-in comparison route.
    const bigManifestCohort = await writeCohort(
      root,
      "big-manifest-cohort.json",
      {
        records: [taskRecord("A", "w1", "r1", "big-manifest.json")],
      },
    );
    await expect(compareSessionCohorts(bigManifestCohort)).rejects.toThrow(
      /byte budget/i,
    );

    const bigComparisonPath = path.join(root, "big-comparison.json");
    await fs.writeFile(
      bigComparisonPath,
      `${JSON.stringify({
        records: [taskRecord("A", "w1", "r1", mName)],
      })}${" ".repeat(1_100_000)}`,
    );
    await expect(compareSessionCohorts(bigComparisonPath)).rejects.toThrow(
      /byte budget/i,
    );

    // Actual journal bytes are charged from the same descriptor while
    // streaming, not after reading.
    const bytePrepared = await prepareSessionManifest(path.join(root, mName), {
      strict: true,
    });
    await expect(
      collectPreparedSessionJournal(bytePrepared, {
        budget: { bytes: 64, rows: 100, groups: 10 },
      }),
    ).rejects.toThrow(/byte budget/i);

    // Group insertions are bound during ingestion.
    const groupsJournal = path.join(root, "groups.jsonl");
    const groupLines = [
      JSON.stringify({
        type: "session",
        version: 3,
        id: "omp-groups",
        timestamp: "2026-10-01T10:00:00.000Z",
        cwd: ws,
      }),
      ...Array.from({ length: 2_001 }, (_, index) =>
        JSON.stringify({
          type: "message",
          id: `row-${index}`,
          timestamp: "2026-10-01T10:01:00.000Z",
          message: {
            role: "assistant",
            model: `m${index}`,
            stopReason: "stop",
            usage: { input: 1, cacheRead: 0, cacheWrite: 0, output: 1 },
          },
        }),
      ),
    ];
    await fs.writeFile(groupsJournal, `${groupLines.join("\n")}\n`);
    const groupsName = await writeManifest(
      root,
      "m-groups.json",
      singleSessionManifest(
        ws,
        groupsJournal,
        "omp-groups",
        "2026-10-01T10:00:00.000Z",
        "2026-10-01T10:10:00.000Z",
      ),
    );
    const groupsCohort = await writeCohort(root, "groups-cohort.json", {
      records: [taskRecord("A", "w1", "r1", groupsName)],
    });
    await expect(compareSessionCohorts(groupsCohort)).rejects.toThrow(
      /group budget/i,
    );

    // Row budgets are enforced while ingesting, not after materialization.
    const prepared = await prepareSessionManifest(path.join(root, mName), {
      strict: true,
    });
    await expect(
      collectPreparedSessionJournal(prepared, {
        budget: { bytes: 1_048_576, rows: 1, groups: 10 },
      }),
    ).rejects.toThrow(/row budget/i);
  });

  it("handles cwd-relative workspace, rejects non-regular inputs, and validates CLI flags strictly", async () => {
    const root = await createTempRoot();
    const ws = path.join(root, "ws");
    await fs.mkdir(ws);
    const j1 = path.join(root, "j1.jsonl");
    await writeOmpJournal(j1, "omp-1", ws, "m1", [
      {
        id: "r1",
        timestamp: "2026-10-01T10:01:00.000Z",
        input: 1_000,
        cacheRead: 0,
        output: 500,
        costTotal: 1.5,
      },
    ]);
    const relWs = path.relative(process.cwd(), ws);
    const manifest = singleSessionManifest(
      relWs,
      j1,
      "omp-1",
      "2026-10-01T10:00:00.000Z",
      "2026-10-01T10:10:00.000Z",
    );
    const mName = await writeManifest(root, "m.json", manifest);
    const mPath = path.join(root, mName);
    const cohortPath = await writeCohort(root, "cohort.json", {
      records: [taskRecord("A", "w1", "r1", mName)],
    });
    const report = await compareSessionCohorts(cohortPath);
    expect(report.arms[0].tokens.total).toBe(1_500);

    await expect(compareSessionCohorts(root)).rejects.toThrow(/regular file/i);

    await expect(
      runSessionJournalCli(["--manifest=", "--compare", cohortPath]),
    ).rejects.toThrow(/mutually exclusive/i);
    await expect(
      runSessionJournalCli(["--manifest", mPath, "--compare="]),
    ).rejects.toThrow(/mutually exclusive/i);
    await expect(runSessionJournalCli(["--manifest="])).rejects.toThrow(
      /non-empty/i,
    );
    await expect(runSessionJournalCli(["--compare="])).rejects.toThrow(
      /non-empty/i,
    );

    const md = await runSessionJournalCli(["--manifest", mPath]);
    expect(md).toContain("# Native Session Usage (explicit manifest)");
  });

  it("uses Map rate cards, rejects native currency relabeling, and validates input JSON", async () => {
    const root = await createTempRoot();
    const ws = path.join(root, "ws");
    await fs.mkdir(ws);
    const j1 = path.join(root, "j1.jsonl");
    await writeOmpJournal(j1, "omp-1", ws, "toString", [
      {
        id: "r1",
        timestamp: "2026-10-01T10:01:00.000Z",
        input: 1,
        cacheRead: 0,
        output: 0,
      },
    ]);
    const mName = await writeManifest(
      root,
      "m1.json",
      singleSessionManifest(
        ws,
        j1,
        "omp-1",
        "2026-10-01T10:00:00.000Z",
        "2026-10-01T10:10:00.000Z",
      ),
    );

    const protoAbsentPath = await writeCohort(root, "proto-absent.json", {
      rateCards: {
        "other-model": {
          uncachedInputPerMillion: 1_000,
          cachedInputPerMillion: 100,
          outputPerMillion: 4_000,
        },
      },
      records: [taskRecord("A", "w1", "r1", mName)],
    });
    const absent = await compareSessionCohorts(protoAbsentPath);
    expect(absent.arms[0].cost.coverage).toBe("unavailable");

    const relabelPath = await writeCohort(root, "relabel.json", {
      rateCardCurrency: "EUR",
      records: [taskRecord("A", "w1", "r1", mName)],
    });
    await expect(compareSessionCohorts(relabelPath)).rejects.toThrow(
      /currency/i,
    );

    const malformedPath = path.join(root, "malformed.json");
    await fs.writeFile(malformedPath, "{ not json");
    await expect(compareSessionCohorts(malformedPath)).rejects.toThrow(
      /not valid JSON/i,
    );
  });

  it("redacts all sensitive caller labels from JSON, Markdown, and errors", async () => {
    const root = await createTempRoot();
    const ws = path.join(root, "ws");
    await fs.mkdir(ws);
    const jA = path.join(root, "a.jsonl");
    await writeOmpJournal(jA, "SECRET-NATIVE-ID-999", ws, "m1", [
      {
        id: "r1",
        timestamp: "2026-10-01T10:01:00.000Z",
        input: 1_000,
        cacheRead: 0,
        output: 100,
        costTotal: 1,
      },
    ]);
    const manifest = singleSessionManifest(
      ws,
      jA,
      "SECRET-NATIVE-ID-999",
      "2026-10-01T10:00:00.000Z",
      "2026-10-01T10:10:00.000Z",
    );
    manifest.expectedActors = [
      { role: "implementation", taskId: null, parentTaskId: null },
      {
        role: "review",
        taskId: "SECRET-CROSS-COHORT-ID",
        parentTaskId: null,
      },
    ];
    await writeManifest(root, "m-a.json", manifest);

    const badRatePath = await writeCohort(root, "bad-rate.json", {
      rateCards: {
        "/Users/private/secret-model": {
          uncachedInputPerMillion: -1,
          cachedInputPerMillion: 0,
          outputPerMillion: 0,
        },
      },
      records: [taskRecord("A", "w1", "r1", "m-a.json")],
    });
    await expect(compareSessionCohorts(badRatePath)).rejects.toThrow(
      /rateCards\[0\]/,
    );
    await expect(compareSessionCohorts(badRatePath)).rejects.not.toThrow(
      /secret-model/,
    );

    const cohortPath = await writeCohort(root, "cohort.json", {
      records: [
        taskRecord("A", "SECRET-WORK-777", "SECRET-REV-777", "m-a.json", {
          attemptRef: "SECRET-ATTEMPT-777",
        }),
      ],
    });
    const report = await compareSessionCohorts(cohortPath);
    const json = JSON.stringify(report);
    const md = formatCohortComparisonMarkdown(report);
    for (const secret of [
      "SECRET-CROSS-COHORT-ID",
      "SECRET-NATIVE-ID-999",
      "SECRET-WORK-777",
      "SECRET-REV-777",
      "SECRET-ATTEMPT-777",
    ]) {
      expect(json).not.toContain(secret);
      expect(md).not.toContain(secret);
    }
    expect(report.arms[0].missingActorRoles).toEqual([
      { role: "review", count: 1 },
    ]);
  });

  it("reports bounded incomplete accounting when a validated cap stops a strict read before the trailing bytes", async () => {
    const root = await createTempRoot();
    const ws = path.join(root, "ws");
    await fs.mkdir(ws);
    const capped = [
      {
        mode: "A" as const,
        cap: "oversized-row" as const,
        sessionId: "omp-cap-a",
        journal: path.join(root, "oversized.jsonl"),
        manifestName: "cap-a.json",
        timestamp: "2026-10-01T10:01:00.000Z",
        startedAt: "2026-10-01T10:00:00.000Z",
        completedAt: "2026-10-01T10:10:00.000Z",
      },
      {
        mode: "C" as const,
        cap: "row-identity" as const,
        sessionId: "omp-cap-c",
        journal: path.join(root, "identity.jsonl"),
        manifestName: "cap-c.json",
        timestamp: "2026-10-01T10:11:00.000Z",
        startedAt: "2026-10-01T10:10:00.000Z",
        completedAt: "2026-10-01T10:20:00.000Z",
      },
    ];
    for (const fixture of capped) {
      await writeResourceLimitedJournal(
        fixture.journal,
        ws,
        fixture.sessionId,
        fixture.timestamp,
        fixture.cap,
      );
      await writeManifest(
        root,
        fixture.manifestName,
        singleSessionManifest(
          ws,
          fixture.journal,
          fixture.sessionId,
          fixture.startedAt,
          fixture.completedAt,
        ),
      );
    }
    const cohortPath = await writeCohort(root, "cap-cohort.json", {
      records: capped.map((fixture) =>
        taskRecord(fixture.mode, "w1", "r1", fixture.manifestName, {
          attemptRef: `attempt-${fixture.mode}`,
        }),
      ),
    });

    for (const fixture of capped) {
      const prepared = await prepareSessionManifest(
        path.join(root, fixture.manifestName),
        { strict: true },
      );
      const budget = {
        bytes: MAX_COHORT_BYTES,
        rows: MAX_COHORT_ROWS,
        groups: MAX_TOTAL_GROUPS,
      };
      const collected = await collectPreparedSessionJournal(prepared, {
        strict: true,
        budget,
      });
      const exactBytes = await fs.readFile(fixture.journal);
      const ignoredUsageOffset = exactBytes.indexOf('"ignored-after-cap"');
      expect(ignoredUsageOffset).toBeGreaterThan(0);
      // The stop point can trail the ignored row by at most one 64 KiB chunk,
      // so two chunks of tail guarantee at least one full drain read; a shorter
      // tail can leave the cap delimiter and EOF in the same chunk.
      expect(exactBytes.length - ignoredUsageOffset).toBeGreaterThan(
        128 * 1024,
      );

      expect(collected.report.coverage.resourceLimitReached).toBe(true);
      expect(collected.report.coverage.complete).toBe(false);
      expect(collected.report.groups).toHaveLength(1);
      expect(collected.report.groups[0].uncachedInputTokens).toBe(400);
      expect(collected.report.groups[0].cachedInputTokens).toBe(5);
      expect(collected.report.groups[0].outputTokens).toBe(100);
      expect(collected.journalSnapshots).toHaveLength(1);
      expect(collected.journalSnapshots[0].digest).toBe(
        createHash("sha256").update(exactBytes).digest("hex"),
      );
      // The exact file, unread tail included, is charged once from one budget.
      expect(MAX_COHORT_BYTES - budget.bytes).toBe(exactBytes.length);
      // One byte tighter than the file can only fail once the tail is read.
      await expect(
        collectPreparedSessionJournal(prepared, {
          strict: true,
          budget: {
            bytes: exactBytes.length - 1,
            rows: MAX_COHORT_ROWS,
            groups: MAX_TOTAL_GROUPS,
          },
        }),
      ).rejects.toThrow(/byte budget/i);
    }

    const report = await compareSessionCohorts(cohortPath);
    expect(report.arms.map((arm) => arm.mode)).toEqual(["A", "C"]);
    for (const arm of report.arms) {
      expect(arm.lineageComplete).toBe(false);
      expect(arm.tokens.uncachedInput).toBe(400);
      expect(arm.tokens.cachedInput).toBe(5);
      expect(arm.tokens.cacheWrite).toBe(0);
      expect(arm.tokens.output).toBe(100);
      expect(arm.tokens.observedSubtotal).toBe(505);
      expect(arm.tokens.total).toBeNull();
      expect(arm.perAccepted.totalTokens).toBeNull();
      expect(arm.perAccepted.cost).toBeNull();
      expect(arm.cost.knownSubtotal).toBe(0.01);
      expect(arm.cost.total).toBeNull();
    }
    const comparison = report.comparisons[0];
    expect(comparison.lineageComplete).toBe(false);
    expect(comparison.savings.eligible).toBe(false);
    expect(comparison.savings.tokenSavingsClaimed).toBe(false);
    expect(comparison.savings.costSavingsClaimed).toBe(false);
    expect(comparison.savings.reason).toBe("partial-lineage");
    expect(comparison.matchedDelta.totalTokens).toBeNull();
    expect(comparison.matchedDelta.totalCost).toBeNull();
    expect(comparison.matchedDelta.perAcceptedCost).toBeNull();
    expect(formatCohortComparisonMarkdown(report)).toContain("incomplete");

    const cliReport = JSON.parse(
      await runSessionJournalCli(["--compare", cohortPath, "--json"]),
    ) as SessionCohortComparisonReport;
    expect(cliReport.arms.map((arm) => arm.mode)).toEqual(["A", "C"]);
    for (const arm of cliReport.arms) {
      expect(arm.lineageComplete).toBe(false);
      expect(arm.tokens.observedSubtotal).toBe(505);
      expect(arm.tokens.total).toBeNull();
      expect(arm.perAccepted.totalTokens).toBeNull();
      expect(arm.perAccepted.cost).toBeNull();
    }
    expect(cliReport.comparisons[0].savings.eligible).toBe(false);
    expect(cliReport.comparisons[0].savings.reason).toBe("partial-lineage");
  });
});
