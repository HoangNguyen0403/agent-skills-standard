import { describe, expect, it } from "vitest";
import type { TreeAggregate } from "../src/retrospective/aggregate";
import type { LedgerImprovement } from "../src/retrospective/improvements";
import {
  buildLedger,
  type Claim,
  type Ledger,
  type LedgerInput,
} from "../src/retrospective/ledger";
import {
  type LedgerAgent,
  type LedgerDay,
  type LedgerModel,
  type LedgerOutcome,
  type LedgerPermissionRequests,
  type LedgerToolRow,
  type OtherAgentsSummary,
  renderSummary,
} from "../src/retrospective/views/summary";
import type { SkillUsageSnapshot } from "../src/services/SessionTracker";

function create200CellTree(): TreeAggregate {
  const byDayModel: TreeAggregate["series"]["byDayModel"] = {};
  for (let i = 0; i < 200; i++) {
    const day = `2026-10-${String((i % 28) + 1).padStart(2, "0")}`;
    const model = `model-${i}`;
    byDayModel[`${day}|${model}`] = {
      turns: 10 + (i % 5),
      errorStops: i === 42 ? 5 : 1,
      costUnits: 5,
      costKnownTurns: 10 + (i % 5),
    };
  }

  return {
    sessions: 200,
    fullyRead: 200,
    folder: null,
    coverage: "complete",
    first: "2026-10-01T00:00:00.000Z",
    last: "2026-10-28T23:59:59.000Z",
    assistantTurns: 2400,
    userMessages: 400,
    compactions: 0,
    tokens: {
      input: 50000,
      output: 20000,
      cacheRead: 10000,
      cacheWrite: 5000,
    },
    cost: 300,
    costKnownTurns: 2400,
    costUnknownTurns: 0,
    models: {},
    stopReasons: {
      stop: 2350,
      error: 50,
    },
    toolCalls: {
      read: 100,
      write: 50,
    },
    serverToolCalls: {},
    hostSkillReads: {},
    skillLoad: {
      nodes: [
        {
          ordinal: 0,
          isMain: true,
          measured: false,
          skillLoadCalls: 0,
          callsBeforeFirstSkillLoad: null,
          hostSkillReadCalls: 0,
          callsBeforeFirstSkillAccess: null,
        },
      ],
      omittedNodes: 0,
    },
    toolErrors: {
      read: 0,
      write: 0,
    },
    nodes: [],
    skippedLines: 0,
    metricCompleteness: {
      assistantTurns: "complete",
      byDayModel: "complete",
      toolErrors: "complete",
    },
    series: { byDayModel },
  };
}

function skillsSnapshot(
  overrides: Partial<SkillUsageSnapshot> = {},
): SkillUsageSnapshot {
  return {
    since: "2026-10-01T09:00:00.000Z",
    events: 6,
    loadCalls: 3,
    noMatchCalls: 1,
    bodyReturns: 3,
    dedupedReturns: 1,
    estimatedTokens: 30,
    selectedNotLoaded: 1,
    workflows: 1,
    guides: 0,
    skillsTotal: 2,
    skills: [
      {
        id: "nextjs/app-router",
        returns: 2,
        firstAt: "2026-10-01T09:01:00.000Z",
        via: ["load_skills_for_files"],
      },
      {
        id: "typescript/strict",
        returns: 1,
        firstAt: "2026-10-01T09:02:00.000Z",
        via: ["get_skill"],
      },
    ],
    ...overrides,
  };
}

const COVERAGE_ID = "1111111111111111";
const VIEW_SCOPE = {
  nodes: [{ hostId: "local", sessionId: "main" }],
  from: "2026-10-01T10:00:00.000Z",
  to: "2026-10-01T11:00:00.000Z",
};

function viewClaim(
  id: string,
  template: Claim["template"] | "ags-lookups",
  values: Record<string, number | string>,
): Claim {
  return {
    id,
    type: "observation",
    template,
    values,
    scope: {
      nodes: VIEW_SCOPE.nodes,
      from: VIEW_SCOPE.from,
      to: VIEW_SCOPE.to,
    },
    coverage: "complete",
    supporting: [],
    contradicting: [],
    basedOn: [],
  };
}

type ViewLedgerInput = {
  coverageValues?: Record<string, number | string>;
  claims?: Claim[];
  session?: string | null;
  folder?: { name: string; parent: string | null } | null;
  lookups?: {
    tools?: Array<{
      tool: string;
      calls: number;
      noMatchCalls: number;
      errorCalls: number;
      bodiesReturned: number;
      reusedBodies: number;
      mainCalls: number;
      workerCalls: number;
    }>;
    skills?: Array<{
      id: string;
      returns: number;
      mainReturns: number;
      workerReturns: number;
    }>;
    distinctSkills?: number;
    otherSkillReturns?: number;
    unvalidatedReturns?: number;
    capped?: boolean;
  } | null;
  coverage?: "complete" | "partial";
  evidenceMode?: "native-files" | "tracker-only";
  rootVerification?: Ledger["rootVerification"];
  inventory?: Ledger["inventory"];
  hostSkills?: Ledger["hostSkills"];
  skillUsage?: SkillUsageSnapshot | null;
  cells?: Ledger["cells"];
  agents?: LedgerAgent[];
  otherAgents?: OtherAgentsSummary | null;
  improvements?: LedgerImprovement[];
  label?: string | null;
  models?: LedgerModel[];
  days?: LedgerDay[];
  toolRows?: LedgerToolRow[];
  outcome?: LedgerOutcome;
  permissionRequests?: LedgerPermissionRequests | null;
  permissionFriction?: Ledger["permissionFriction"];
  failureRuns?: Ledger["failureRuns"];
  activity?: Ledger["activity"];
  time?: Ledger["time"];
  evidenceCoverage?: Ledger["evidenceCoverage"];
  questionForms?: Ledger["questionForms"];
  versions?: Ledger["versions"];
  candidates?: Ledger["candidates"];
  outcomeEvidence?: Ledger["outcomeEvidence"];
  outcomeStoreHealth?: Ledger["outcomeStoreHealth"];
  providerFailures?: Ledger["providerFailures"];
  providerFailuresTruncated?: Ledger["providerFailuresTruncated"];
  providerFailuresUnattributedTurns?: Ledger["providerFailuresUnattributedTurns"];
  signals?: Ledger["signals"];
  decisions?: Ledger["decisions"];
};

function viewLedger(input: ViewLedgerInput = {}): Ledger {
  const coverageValues: Record<string, number | string> = {
    sessions: 2,
    fullyRead: 2,
    skippedLines: 0,
    agentsCreated: 3,
    agentsRead: 2,
    sessionsLinked: 3,
    unlinkedAgents: 1,
    ...input.coverageValues,
  };
  const claims = [
    viewClaim(COVERAGE_ID, "coverage", coverageValues),
    ...(input.claims ?? []),
  ];
  return {
    schemaVersion: 2,
    session: input.session === undefined ? "abcdef12" : input.session,
    folder: input.folder ?? null,
    lookups: input.lookups ?? null,
    cells: input.cells ?? [],
    cutoff: "2026-10-01T12:00:00.000Z",
    evidenceMode: input.evidenceMode ?? "native-files",
    rootVerification: input.rootVerification ?? "unverified-root",
    coverage: input.coverage ?? "complete",
    counts: {
      agentsCreated: Number(coverageValues.agentsCreated),
      sessionsLinked: Number(coverageValues.sessionsLinked),
      failedToolCalls: 0,
      errorStops: 0,
      claims: claims.length,
      hypotheses: 0,
    },
    skillUsage: input.skillUsage ?? null,
    hostSkills: input.hostSkills ?? null,
    claims,
    evidence: {},
    agents: input.agents ?? [],
    treeCoverage: {
      state:
        input.evidenceMode === "tracker-only"
          ? "not-measured"
          : Number(coverageValues.unlinkedAgents) > 0
            ? "partial"
            : "complete",
      agentsCreated: Number(coverageValues.agentsCreated),
      agentsRead: Number(coverageValues.agentsRead),
      unlinked: Number(coverageValues.unlinkedAgents),
      task: {
        created: Number(coverageValues.agentsCreated),
        read: Number(coverageValues.agentsRead),
      },
      hostAgents: {
        created: 0,
        read: 0,
        source: "call-count",
        truncated: false,
      },
    },
    inventory: input.inventory ?? null,
    activity: input.activity ?? null,
    failureRuns: input.failureRuns ?? null,
    time: input.time ?? null,
    decisions: input.decisions ?? null,
    signals: input.signals,
    otherAgents: input.otherAgents ?? null,
    evidenceCoverage: input.evidenceCoverage,
    questionForms: input.questionForms,
    versions: input.versions,
    candidates: input.candidates,
    outcomeEvidence: input.outcomeEvidence,
    outcomeStoreHealth: input.outcomeStoreHealth,
    improvements: input.improvements ?? [],
    label: input.label ?? null,
    models: input.models ?? [],
    days: input.days ?? [],
    toolRows: input.toolRows ?? [],
    outcome: input.outcome ?? { source: "unavailable", reason: "not-measured" },
    permissionRequests: input.permissionRequests ?? null,
    permissionFriction: input.permissionFriction ?? null,
    providerFailures: input.providerFailures,
    providerFailuresTruncated: input.providerFailuresTruncated,
    providerFailuresUnattributedTurns: input.providerFailuresUnattributedTurns,
  } as unknown as Ledger;
}

describe("retrospective summary view v3", () => {
  it("names the tool of the longest failure run instead of an unknown tool", () => {
    const summary = renderSummary(
      viewLedger({
        failureRuns: {
          minLength: 3,
          runs: 2,
          longest: { length: 4, tool: "bash", agent: "main" },
          tools: [{ tool: "bash", runs: 2, longest: 4 }],
          truncated: false,
        },
        improvements: [
          {
            rule: "failure-run",
            level: "watch",
            destination: "tool-setup",
            audience: "manager",
            claimIds: [],
            evidence: [],
            values: { runs: 2, longest: 4 },
          },
        ],
      }),
    );

    expect(summary).toContain("for bash.");
    expect(summary).not.toContain("an unknown tool");
  });

  it("separates human-typed and automatic user rows in the summary", () => {
    const summary = renderSummary(
      viewLedger({
        activity: {
          userRows: {
            total: 10,
            steering: 4,
            permissionNotifications: 2,
            byAttribution: [
              { key: "human", count: 6 },
              { key: "system", count: 4 },
            ],
            human: 6,
            automatic: 4,
            humanSteering: 2,
            automaticSteering: 2,
          },
          userRowsPer100TurnsTenths: 50,
          stopReasons: [],
        },
      }),
    );

    expect(summary).toContain("10 total (6 human-typed, 4 automatic)");
    expect(summary).toContain("4 steering (2 human-typed)");
  });

  it("labels the outcome as the session folder's repository", () => {
    const summary = renderSummary(
      viewLedger({
        outcome: {
          source: "git",
          branch: "main",
          commits: 2,
          revertCommits: 0,
          mergeCommits: 0,
          filesChanged: 3,
          insertions: 10,
          deletions: 4,
          windowFrom: "2026-10-01T10:00:00.000Z",
          windowTo: "2026-10-01T11:00:00.000Z",
        },
      }),
    );

    expect(summary).toContain("the session folder's repository");
    expect(summary).toContain("other repositories excluded");
  });

  it("renders observed provider stops separately from agent performance with cap and attribution notes", () => {
    const summary = renderSummary(
      viewLedger({
        providerFailures: [
          {
            provider: "anthropic",
            turns: 4,
            errorStops: 2,
            abortedStops: 1,
          },
        ],
        providerFailuresTruncated: true,
        providerFailuresUnattributedTurns: 3,
      }),
    );

    expect(summary).toContain(
      "Provider stops (observed; not agent performance): anthropic 2 error/1 aborted in 4 turns.",
    );
    expect(summary).toContain("3 assistant turns had no provider attribution");
    expect(summary).toContain("capped at 20");
  });

  it("keeps the provider cap warning when no provider row is retained", () => {
    const summary = renderSummary(
      viewLedger({
        providerFailures: [],
        providerFailuresTruncated: true,
      }),
    );

    expect(summary).toContain("Provider stops");
    expect(summary).toContain("capped at 20");
    expect(summary).toContain("no retained provider rows");
  });

  it("counts failed and result-missing permission calls as response attempts", () => {
    const summary = renderSummary(
      viewLedger({
        claims: [
          viewClaim("claim:perm", "permission-answers", {
            answers: 1,
            allow: 1,
            deny: 0,
            other: 0,
            askCalls: 0,
            abortedStops: 0,
            targetsAtLeast3: 0,
            turns: 10,
            failed: 2,
            resultMissing: 3,
          }),
        ],
      }),
    );

    expect(summary).toContain("6 recorded permission response attempts");
    expect(summary).toContain("2 failed");
    expect(summary).toContain("3 result missing");
  });

  it("separates request sources and approver channels in the permission line", () => {
    const summary = renderSummary(
      viewLedger({
        permissionRequests: {
          asked: 2,
          answered: 2,
          unanswered: 0,
          answeredWithoutRequest: 0,
          agentsAsked: 1,
          tools: [],
          programs: [],
          distinctPrograms: 0,
          sources: { notifications: 1, toolApprovals: 1, joined: 1 },
          approvers: { local: 1, extension: 1, unknown: 0 },
        },
      }),
    );

    expect(summary).toContain(
      "Raw-observation request sources: 1 notification row, 1 tool-approval row, 1 joined by shared id.",
    );
    expect(summary).toContain(
      "Raw-observation approvers: 1 local, 1 extension, 0 unknown.",
    );
  });

  it("labels deduplicated source and approver channels without the raw prefix", () => {
    const summary = renderSummary(
      viewLedger({
        permissionRequests: {
          asked: 2,
          answered: 2,
          unanswered: 0,
          answeredWithoutRequest: 0,
          agentsAsked: 1,
          tools: [],
          programs: [],
          distinctPrograms: 0,
          requestCountsBasis: "deduplicated-events",
          sources: { notifications: 1, toolApprovals: 1, joined: 1 },
          approvers: { local: 1, extension: 1, unknown: 0 },
        },
      }),
    );

    expect(summary).toContain(
      "Request sources: 1 notification row, 1 tool-approval row, 1 joined by shared id.",
    );
    expect(summary).toContain("Approvers: 1 local, 1 extension, 0 unknown.");
    expect(summary).not.toContain("Raw-observation request sources");
  });

  it("reports context reductions separately from full compactions", () => {
    const summary = renderSummary(
      viewLedger({
        claims: [
          viewClaim("claim:cost", "cost-drivers", {
            turnsMain: 10,
            compactionsMain: 1,
            contextReductionsMain: 2,
          }),
        ],
      }),
    );

    expect(summary).toContain(
      "Cost: main 10 turns, $0.00 est., 1 compaction, 2 context reductions without a full compaction",
    );
  });

  it("reports failed permission answers separately from allowed and denied", () => {
    const summary = renderSummary(
      viewLedger({
        claims: [
          viewClaim("claim:perm", "permission-answers", {
            answers: 0,
            allow: 0,
            deny: 0,
            other: 0,
            askCalls: 0,
            abortedStops: 0,
            targetsAtLeast3: 0,
            turns: 10,
            failed: 2,
          }),
        ],
      }),
    );

    expect(summary).toContain("0 successful permission response");
    expect(summary).toContain("2 failed");
  });

  it("labels capped failure counts and missing main timing as partial measurements", () => {
    const summary = renderSummary(
      viewLedger({
        failureRuns: {
          minLength: 3,
          runs: 2,
          longest: null,
          tools: [],
          truncated: true,
        },
        time: {
          wallSeconds: 1800,
          main: null,
          permissionLatency: null,
        },
      }),
    );

    expect(summary).toContain(
      "Partial measurement: counts are observed lower bounds.",
    );
    expect(summary).toContain("1800s wall; main idle timing: not measured");
  });

  it("does not sum permission waits when the source rows may repeat", () => {
    const summary = renderSummary(
      viewLedger({
        permissionFriction: {
          requests: 2,
          answered: 2,
          unanswered: 0,
          repeatedRequests: 0,
          waitMs: 2_000,
          waitMeasuredRequests: 2,
          humanAnswers: null,
          orchestratorAnswers: null,
          coverage: "partial",
          limitations: [],
          byAgent: [],
          byTool: [],
          overlapUnresolved: true,
        },
        time: {
          wallSeconds: 60,
          main: null,
          permissionLatency: { timed: 2, medianSeconds: 1, maxSeconds: 1 },
        },
      }),
    );

    expect(summary).toContain("repeats and wait time are not assessed");
    expect(summary).not.toContain("2000 ms");
    expect(summary).not.toContain("2 measured requests");
    expect(summary).toContain("permission response timing: not assessed");
    expect(summary).not.toContain("2 matched");
  });

  it("renders summary within 80 lines and 8192 bytes on a 200-cell fixture", () => {
    const input: LedgerInput = {
      tree: create200CellTree(),
      mainSessionId: "abcdef1234567890",
      cutoff: "2026-10-28T23:59:59.000Z",
      evidenceMode: "native-files",
      rootVerification: "unverified-root",
      skillUsage: null,
      unlinkedAgents: 10,
      agentsCreated: 50,
      sessionsLinked: 40,
      trackerSince: null,
      label: null,
      outcome: { source: "unavailable", reason: "not-measured" },
    } as unknown as LedgerInput;

    const ledger = buildLedger(input);
    const summary = renderSummary(ledger);

    const lines = summary.split("\n");
    expect(lines.length).toBeLessThanOrEqual(80);
    expect(Buffer.byteLength(summary, "utf8")).toBeLessThanOrEqual(8192);
    expect(lines[0]).toContain(
      "Tree: partial (40 of 50 observed agents read; created counts use observed task/create_agent calls and may include failures)",
    );
    expect(lines[0]).toContain(
      "Delegation: 40 worker files read of 50 estimated workers",
    );
    expect(lines[1]).toBe(
      "Scope: session abcdef12 | 2026-10-01T00:00:00.000Z to 2026-10-28T23:59:59.000Z",
    );
    expect(summary).toContain("## Summary");
    expect(summary).toContain("## Do next");
    expect(summary.indexOf("## Summary")).toBeLessThan(
      summary.indexOf("## Do next"),
    );
    expect(summary.indexOf("## Do next")).toBeLessThan(
      summary.indexOf("## Bottom line"),
    );
    expect(summary).toContain("- Counts show where to look, not why.");
  });

  it("links actions to rendered report evidence sections", () => {
    const summary = renderSummary(
      viewLedger({
        claims: [
          viewClaim("cost-claim", "cost-drivers", {
            turnsMain: 20,
            turnsOthers: 0,
          }),
          viewClaim("tool-errors", "tool-errors", {
            failedToolCalls: 4,
            toolCalls: 20,
          }),
          viewClaim("error-stop-exposure", "error-stop-exposure", {
            errorStops: 2,
            turns: 4,
          }),
        ],
        cells: [
          {
            key: "2026-10-01|model",
            day: "2026-10-01",
            model: "model",
            turns: 4,
            errorStops: 2,
            costCents: 0,
            inputTokens: 0,
            outputTokens: 0,
            cacheReadTokens: 0,
          },
        ],
        improvements: [
          {
            rule: "cost-concentration",
            level: "watch",
            destination: "orchestration-config",
            audience: "manager",
            claimIds: ["cost-claim"],
            evidence: ["cost-evidence"],
            values: { sharePercent: 90 },
          },
        ],
      }),
    );
    expect(summary).toContain(
      "[Main agent carries 90% of measured turn cost](report.html#sec-cost)",
    );
    expect(summary).toContain(
      "4 failed tool calls and 2 error stops. These are session signals, not product or test failures.",
    );
    expect(summary).toContain(
      "Evidence coverage: partial — 2 of 2 sessions fully read",
    );
    expect(summary).toContain("Impact: not assessed.");
  });

  it("takes total error stops from the claim, not the capped cells", () => {
    const cells = Array.from({ length: 50 }, (_, index) => ({
      key: `2026-10-01|model-${index}`,
      day: "2026-10-01",
      model: `model-${index}`,
      turns: 4,
      errorStops: 1,
      costCents: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
    }));
    const summary = renderSummary(
      viewLedger({
        claims: [
          viewClaim("error-stop-exposure", "error-stop-exposure", {
            errorStops: 120,
            turns: 200,
          }),
        ],
        cells,
      }),
    );
    expect(summary).toContain("and 120 error stops.");
    expect(summary).not.toContain("and 50 error stops.");
  });

  it("does not claim complete coverage while workers stay unproven", () => {
    const summary = renderSummary(
      viewLedger({
        coverageValues: { sessions: 18, fullyRead: 18, skippedLines: 0 },
        inventory: {
          provenance: "declared-user",
          known: true,
          expected: 18,
          linked: 18,
          read: 18,
          missing: 0,
          restricted: 0,
          unavailable: 0,
          remote: 0,
          unlinked: 5,
          actors: [],
        },
      }),
    );
    expect(summary).toContain(
      "Evidence coverage: partial — 18 of 18 sessions fully read; 0 lines skipped.",
    );
    expect(summary).toContain(
      "18 of 18 declared actors opened (5 unlinked or unproven)",
    );
    expect(summary).toContain(
      "18 of 18 declared actors opened (5 unlinked or unproven). Delegation completeness is not claimed.",
    );
    expect(summary).not.toMatch(/0 of 18 [^;]*unproven/);
    expect(summary).not.toContain("Evidence coverage: complete");
  });

  it("states each coverage gap once in plain words", () => {
    const summary = renderSummary(
      viewLedger({
        coverage: "partial",
        coverageValues: {
          sessions: 18,
          fullyRead: 17,
          skippedLines: 0,
          agentsCreated: 22,
          agentsRead: 17,
          unlinkedAgents: 5,
        },
        inventory: {
          provenance: "declared-user",
          known: false,
          expected: 22,
          linked: 17,
          read: 17,
          missing: 0,
          restricted: 0,
          unavailable: 0,
          remote: 0,
          unlinked: 0,
          actors: [],
        },
        evidenceCoverage: {
          root: "unverified-root",
          confidence: "partial",
          provenance: "observed-native",
          known: true,
          state: "partial",
          descendants: {
            created: 22,
            read: 17,
            gapped: 0,
            unlinked: 0,
            restricted: 0,
            unavailable: 0,
            missing: 0,
            remote: 0,
          },
          hostAgents: {
            created: 0,
            read: 0,
            gapped: 0,
            source: "call-count",
            truncated: false,
          },
          partialReasons: ["inventory-gap"],
          captureFailures: {
            restrictedActors: 0,
            unavailableActors: 0,
            missingActors: 0,
            remoteActors: 0,
            unlinkedActors: 0,
            truncatedHostInventory: false,
            skippedLines: 0,
          },
        },
      }),
    );
    expect(summary).toContain(
      "Evidence coverage: partial — 17 of 18 sessions fully read; 0 lines skipped. Why the rest were not fully read is not recorded. Also: 17 of 22 agents read, 5 not linked; worker list not verified.",
    );
    expect(summary).not.toContain("ledger coverage");
  });

  it("keeps a session-read gap without repeating it in the facts", () => {
    const summary = renderSummary(
      viewLedger({
        coverage: "partial",
        coverageValues: {
          sessions: 1,
          fullyRead: 1,
          skippedLines: 5,
          agentsCreated: 0,
          agentsRead: 0,
          unlinkedAgents: 0,
        },
      }),
    );
    expect(summary).toContain("1 of 1 session fully read; 5 lines skipped.");
    expect(summary).not.toContain("session files fully read");
  });

  it("keeps unguarded-edits action without an evidence link", () => {
    const summary = renderSummary(
      viewLedger({
        improvements: [
          {
            rule: "unguarded-edits",
            level: "act",
            destination: "agent-routing",
            audience: "manager",
            claimIds: [],
            evidence: [],
            values: {
              unguardedEdits: 5,
              editEpisodes: 10,
              byFilesTotal: 2,
              getSkillTotal: 1,
              unguardedPercent: 50,
            },
          },
        ],
      }),
    );
    expect(summary).toContain(
      "- 5 of 10 edits ran without a file-routed lookup",
    );
    expect(summary).not.toContain(
      "[5 of 10 edits ran without a file-routed lookup](report.html#",
    );
  });

  it("links repeated permission requests to friction, not the request section", () => {
    const summary = renderSummary(
      viewLedger({
        permissionFriction: {
          requests: 6,
          answered: 2,
          unanswered: 4,
          repeatedRequests: 3,
          humanAnswers: null,
          orchestratorAnswers: null,
          waitMs: null,
          waitMeasuredRequests: 0,
          coverage: "partial",
          limitations: [],
          byAgent: [],
          byTool: [],
        },
        improvements: [
          {
            rule: "repeated-permission-requests",
            level: "watch",
            destination: "permission-setup",
            audience: "manager",
            claimIds: [],
            evidence: [],
            values: { requests: 6, repeatedRequests: 3, repeatedPercent: 50 },
          },
        ],
      }),
    );
    expect(summary).toContain(
      "[3 of 6 permission requests repeated a tool category](report.html#sec-friction)",
    );
    expect(summary).not.toContain("report.html#sec-permissions");
  });

  it("links permission and error actions only when the section shows their number", () => {
    const permissionRequests = {
      asked: 4,
      agentsAsked: 1,
      answered: 4,
      unanswered: 0,
      answeredWithoutRequest: 0,
      tools: [],
      programs: [],
      distinctPrograms: 0,
      commands: [],
      distinctCommands: 0,
      commandsOmitted: 0,
    };
    const guardrailSummary = renderSummary(
      viewLedger({
        permissionRequests,
        improvements: [
          {
            rule: "guardrail-answers",
            level: "watch",
            destination: "permission-setup",
            audience: "manager",
            claimIds: [],
            evidence: [],
            values: { answers: 4 },
          },
        ],
      }),
    );
    expect(guardrailSummary).toContain(
      "[Recorded permission responses: 4 (0 requested allow, 0 requested deny, 4 other)](report.html#sec-permissions)",
    );

    const mismatchedGuardrail = renderSummary(
      viewLedger({
        permissionRequests,
        improvements: [
          {
            rule: "guardrail-answers",
            level: "watch",
            destination: "permission-setup",
            audience: "manager",
            claimIds: [],
            evidence: [],
            values: { answers: 9 },
          },
        ],
      }),
    );
    expect(mismatchedGuardrail).toContain(
      "Recorded permission responses: 9 (0 requested allow",
    );
    expect(mismatchedGuardrail).not.toContain("report.html#sec-permissions");

    const matchedError = renderSummary(
      viewLedger({
        claims: [
          viewClaim("error-stop-exposure", "error-stop-exposure", {
            errorStops: 6,
            turns: 10,
          }),
        ],
        improvements: [
          {
            rule: "agent-error-concentration",
            level: "act",
            destination: "provider-route-monitoring",
            audience: "manager",
            claimIds: [],
            evidence: [],
            values: { agents: 1, worstErrorStops: 6, worstTurns: 10 },
          },
        ],
      }),
    );
    expect(matchedError).toContain(
      "[1 agent ended at least half their turns in an error](report.html#sec-errors)",
    );

    const mismatchedError = renderSummary(
      viewLedger({
        claims: [
          viewClaim("error-stop-exposure", "error-stop-exposure", {
            errorStops: 2,
            turns: 10,
          }),
        ],
        improvements: [
          {
            rule: "agent-error-concentration",
            level: "act",
            destination: "provider-route-monitoring",
            audience: "manager",
            claimIds: [],
            evidence: [],
            values: { agents: 1, worstErrorStops: 6, worstTurns: 10 },
          },
        ],
      }),
    );
    expect(mismatchedError).toContain(
      "- 1 agent ended at least half their turns in an error",
    );
    expect(mismatchedError).not.toContain("report.html#sec-errors");
  });

  it("reports length-trimmed actions instead of claiming none were suggested", () => {
    const oversized = "synthetic-tool-".repeat(700);
    const summary = renderSummary(
      viewLedger({
        improvements: Array.from({ length: 3 }, (_, index) => ({
          rule: "failure-run",
          level: "watch",
          destination: "agent-routing",
          audience: "manager",
          claimIds: [`c${index}`],
          evidence: [`e${index}`],
          values: { runs: 1, longest: 3, tool: oversized },
        })),
      }),
    );

    expect(summary).toContain("actions omitted for length; see report.html");
    expect(summary).not.toContain(
      "No actions suggested from the measured signals",
    );
    expect(summary.indexOf("## Summary")).toBeLessThan(
      summary.indexOf("## Do next"),
    );
    expect(summary.indexOf("## Do next")).toBeLessThan(
      summary.indexOf("## Bottom line"),
    );
    expect(summary.split("\n").length).toBeLessThanOrEqual(80);
    expect(Buffer.byteLength(summary, "utf8")).toBeLessThanOrEqual(8192);
  });

  it("renders the line 1 and line 2 structure on a hand-built ledger", () => {
    const completeSummary = renderSummary(
      viewLedger({
        coverageValues: { agentsCreated: 3, agentsRead: 2, unlinkedAgents: 1 },
      }),
    );
    const completeLines = completeSummary.split("\n");
    expect(completeLines[0]).toContain(
      "Tree: partial (2 of 3 observed agents read; created counts use observed task/create_agent calls and may include failures)",
    );
    expect(completeLines[0]).toContain(
      "Delegation: 2 worker files read of 3 estimated workers",
    );
    const declaredSummary = renderSummary(
      viewLedger({
        coverageValues: {
          agentsCreated: 2,
          agentsRead: 2,
          unlinkedAgents: 0,
        },
        inventory: {
          provenance: "declared-user",
          known: true,
          expected: 3,
          linked: 3,
          read: 3,
          missing: 0,
          restricted: 0,
          unavailable: 0,
          remote: 0,
          unlinked: 0,
          actors: [],
        },
      }),
    );
    const declaredLines = declaredSummary.split("\n");
    expect(declaredLines[0]).toContain(
      "Delegation: 2 worker files read of 2 declared workers",
    );
    const declaredScoreIdx = declaredLines.indexOf("## Scorecards");
    const declaredCoverageLine =
      declaredLines
        .slice(declaredScoreIdx + 1)
        .find((line) => line.startsWith("Coverage:")) ?? "";
    expect(declaredCoverageLine).toContain(
      "2 worker files read of 2 declared workers",
    );
    expect(completeLines[1]).toBe(
      "Scope: session abcdef12 | 2026-10-01T10:00:00.000Z to 2026-10-01T11:00:00.000Z",
    );

    const partialLines = renderSummary(
      viewLedger({ coverage: "partial" }),
    ).split("\n");
    expect(partialLines[0]).toMatch(/^Session files: partial \|/);

    const trackerSummary = renderSummary(
      viewLedger({
        evidenceMode: "tracker-only",
        rootVerification: "not-applicable",
        coverage: "partial",
      }),
    );
    const trackerLines = trackerSummary.split("\n");
    expect(trackerLines[0]).toBe(
      "Session files: not read | Tree: not measured | Evidence: tracker only (no session files read) | Root: n/a | Delegation: n/a | Cutoff: 2026-10-01T12:00:00.000Z",
    );
    expect(trackerSummary).toContain(
      "Observed: delegation not measured (tracker only; no session files read).",
    );
    expect(trackerSummary).toContain(
      "Guardrails: not measured (tracker only; no session files read).",
    );
    expect(trackerSummary).toContain(
      "Coverage: Session files were not read; read counts are not measured.",
    );
    expect(trackerSummary).toContain(
      "Signals: not measured failed tool calls and not measured error stops. These are session signals, not product or test failures.",
    );
    expect(trackerSummary).toContain(
      "Warning: evidence coverage is partial; no session-file delegation completeness is claimed. Session files were not read; read counts are not measured.",
    );
    expect(trackerSummary).not.toContain("0 of 0");
    expect(trackerSummary).not.toContain("no permission-response attempts");
    expect(trackerSummary).not.toContain("0 worker files read of 0");

    const noSessionSummary = renderSummary(viewLedger({ session: null }));
    const noSessionLines = noSessionSummary.split("\n");
    expect(noSessionLines[0]).toMatch(/Delegation:[^|]*\b2\b[^|]*\b3\b/);
    expect(noSessionLines[1]).toBe(
      "Scope: 2026-10-01T10:00:00.000Z to 2026-10-01T11:00:00.000Z",
    );

    const zeroCreatedLine = renderSummary(
      viewLedger({
        coverageValues: { agentsCreated: 0, agentsRead: 0, unlinkedAgents: 0 },
      }),
    ).split("\n")[0];
    expect(zeroCreatedLine).toContain(
      "Tree: complete (0 of 0 observed agents read; created counts use observed task/create_agent calls and may include failures)",
    );
    expect(zeroCreatedLine).toContain(
      "Delegation: 0 worker files read of 0 estimated workers",
    );
  });

  it("labels worker kinds by observed evidence, matching the HTML table", () => {
    const summary = renderSummary(
      viewLedger({
        coverageValues: { agentsCreated: 3, agentsRead: 3 },
        agents: [
          {
            label: "main",
            kind: "editing",
            turns: 10,
            costCents: 100,
            compactions: 0,
            cacheReadPerTurn: 5000,
            errorStops: 0,
            toolCalls: 5,
            toolErrors: 0,
            editCalls: 2,
            bashCalls: 0,
            readCalls: 3,
            agsLookups: 0,
            permissionAnswers: 0,
            model: "anthropic/model-a",
          },
          {
            label: "worker-1",
            kind: "commands-only",
            editsMeasured: false,
            turns: 5,
            costCents: 50,
            compactions: 0,
            cacheReadPerTurn: 1000,
            errorStops: 0,
            toolCalls: 3,
            toolErrors: 0,
            editCalls: 0,
            bashCalls: 3,
            readCalls: 0,
            agsLookups: 0,
            permissionAnswers: 0,
            model: "openai/codex",
          },
          {
            label: "worker-2",
            kind: "read-only",
            turns: 4,
            costCents: 40,
            compactions: 0,
            cacheReadPerTurn: 1000,
            errorStops: 0,
            toolCalls: 2,
            toolErrors: 0,
            editCalls: 0,
            bashCalls: 0,
            readCalls: 2,
            agsLookups: 0,
            permissionAnswers: 0,
            model: "anthropic/model-b",
          },
        ],
      }),
    );
    const coverageLine =
      summary.split("\n").find((line) => line.startsWith("Coverage:")) ?? "";

    expect(coverageLine).toContain("1 shell calls; edits unknown");
    expect(coverageLine).toContain("1 no edit or shell calls observed");
    expect(coverageLine).not.toContain("read-only");
    expect(coverageLine).not.toContain("shell calls only");
  });

  it("renders exact bottom line with all claims present", () => {
    const ledger = viewLedger({
      coverageValues: { agentsCreated: 5, sessionsLinked: 3 },
      agents: [
        {
          label: "main",
          kind: "editing",
          turns: 100,
          costCents: 1550,
          compactions: 2,
          cacheReadPerTurn: 25000,
          errorStops: 0,
          toolCalls: 50,
          toolErrors: 0,
          editCalls: 10,
          bashCalls: 5,
          readCalls: 30,
          agsLookups: 12,
          permissionAnswers: 5,
          model: "claude-3-5-sonnet",
        },
        {
          label: "worker-1",
          kind: "editing",
          turns: 30,
          costCents: 550,
          compactions: 0,
          cacheReadPerTurn: 5000,
          errorStops: 0,
          toolCalls: 20,
          toolErrors: 0,
          editCalls: 5,
          bashCalls: 2,
          readCalls: 10,
          agsLookups: 2,
          permissionAnswers: 0,
          model: "claude-3-5-haiku",
        },
        {
          label: "worker-2",
          kind: "read-only",
          turns: 20,
          costCents: 400,
          compactions: 0,
          cacheReadPerTurn: 5000,
          errorStops: 0,
          toolCalls: 15,
          toolErrors: 0,
          editCalls: 0,
          bashCalls: 0,
          readCalls: 15,
          agsLookups: 2,
          permissionAnswers: 0,
          model: "claude-3-5-haiku",
        },
      ],
      claims: [
        viewClaim("claim:cost", "cost-drivers", {
          turnsMain: 100,
          costCentsMain: 1550,
          turnsOthers: 50,
          costCentsOthers: 950,
          cacheReadPerTurnMain: 25000,
          cacheReadPerTurnOthers: 5000,
          compactionsMain: 2,
          postCompactionCacheReadPerTurnMain: 12000,
          maxCacheReadMain: 45000,
          mainToolCalls: 60,
          mainReadCalls: 30,
          mainEditCalls: 10,
          mainBashCalls: 5,
          mainCoordinationCalls: 15,
          costCentsMainReads: 775,
          costCentsMainCoordination: 388,
        }),
        viewClaim("claim:perm", "permission-answers", {
          answers: 5,
          allow: 4,
          deny: 1,
          other: 0,
          targets: 2,
          maxPerTarget: 3,
          targetsAtLeast3: 1,
          askCalls: 2,
          abortedStops: 1,
          turns: 150,
        }),
        viewClaim("claim:routing", "routing-order", {
          lookupsMain: 12,
          lookupsOthers: 4,
          byFilesTotal: 8,
          byKeywordsTotal: 3,
          getSkillTotal: 1,
          agentsWithLookup: 3,
          agentsTotal: 3,
          editEpisodesMain: 10,
          unguardedEditsMain: 3,
          editEpisodesOthers: 5,
          unguardedEditsOthers: 2,
          overheadCalls: 2,
          hostSkillReadCalls: 0,
        }),
      ],
    });

    const summary = renderSummary(ledger);
    const lines = summary.split("\n");
    const bottomLineIdx = lines.indexOf("## Bottom line");
    expect(bottomLineIdx).toBeGreaterThan(-1);
    const bottomLine = lines[bottomLineIdx + 1] ?? "";
    expect(bottomLine).toMatch(/^Observed: main \+ 2 workers/);
    expect(bottomLine).toContain("2 worker files read of 5 estimated workers");
    expect(bottomLine).toContain(
      "5 successful permission responses (1 requested deny).",
    );
    expect(bottomLine).toContain("AGS lookups: 12 by main, 4 by workers.");
  });

  it("renders bottom line when no agents were created and omits absent claim clauses", () => {
    const ledger = viewLedger({
      coverageValues: {
        agentsCreated: 0,
        agentsRead: 0,
        sessionsLinked: 1,
      },
      agents: [
        {
          label: "main",
          kind: "read-only",
          turns: 10,
          costCents: 100,
          compactions: 0,
          cacheReadPerTurn: 2000,
          errorStops: 0,
          toolCalls: 5,
          toolErrors: 0,
          editCalls: 0,
          bashCalls: 0,
          readCalls: 5,
          agsLookups: 0,
          permissionAnswers: 0,
          model: "claude-3-5-sonnet",
        },
      ],
      claims: [
        // Only permission-answers claim present; cost-drivers and routing-order absent
        viewClaim("claim:perm", "permission-answers", {
          answers: 2,
          allow: 2,
          deny: 0,
          other: 0,
          targets: 1,
          maxPerTarget: 2,
          targetsAtLeast3: 0,
          askCalls: 0,
          abortedStops: 0,
          turns: 10,
        }),
      ],
    });

    const summary = renderSummary(ledger);
    const lines = summary.split("\n");
    const bottomLineIdx = lines.indexOf("## Bottom line");
    expect(bottomLineIdx).toBeGreaterThan(-1);
    expect(lines[bottomLineIdx + 1]).toMatch(/^Observed: main \+ 0 workers/);
    expect(lines[bottomLineIdx + 1]).toContain(
      "0 worker files read of 0 estimated workers",
    );
    expect(lines[bottomLineIdx + 1]).toContain(
      "2 successful permission responses (0 requested deny).",
    );
  });

  it("renders scorecard lines with measured permission labels", () => {
    const ledger = viewLedger({
      coverageValues: {
        agentsCreated: 5,
        sessionsLinked: 3,
        sessions: 2,
        skippedLines: 0,
      },
      agents: [
        {
          label: "main",
          kind: "editing",
          turns: 100,
          costCents: 1550,
          compactions: 2,
          cacheReadPerTurn: 25000,
          errorStops: 0,
          toolCalls: 60,
          toolErrors: 0,
          editCalls: 10,
          bashCalls: 5,
          readCalls: 30,
          agsLookups: 12,
          permissionAnswers: 5,
          model: "claude-3-5-sonnet",
        },
        {
          label: "worker-1",
          kind: "editing",
          turns: 30,
          costCents: 550,
          compactions: 0,
          cacheReadPerTurn: 5000,
          errorStops: 0,
          toolCalls: 20,
          toolErrors: 0,
          editCalls: 5,
          bashCalls: 2,
          readCalls: 10,
          agsLookups: 2,
          permissionAnswers: 0,
          model: "claude-3-5-haiku",
        },
        {
          label: "worker-2",
          kind: "read-only",
          turns: 20,
          costCents: 400,
          compactions: 0,
          cacheReadPerTurn: 5000,
          errorStops: 0,
          toolCalls: 15,
          toolErrors: 0,
          editCalls: 0,
          bashCalls: 0,
          readCalls: 15,
          agsLookups: 2,
          permissionAnswers: 0,
          model: "claude-3-5-haiku",
        },
      ],
      claims: [
        viewClaim("claim:perm", "permission-answers", {
          answers: 5,
          allow: 4,
          deny: 1,
          other: 0,
          targets: 2,
          maxPerTarget: 3,
          targetsAtLeast3: 1,
          askCalls: 2,
          abortedStops: 1,
          turns: 40, // 5 * 1000 / 40 = 125 tenths -> 12.5 per 100
        }),
        viewClaim("claim:cost", "cost-drivers", {
          turnsMain: 100,
          costCentsMain: 1550,
          turnsOthers: 50,
          costCentsOthers: 950,
          cacheReadPerTurnMain: 25000,
          cacheReadPerTurnOthers: 5000,
          compactionsMain: 2,
          postCompactionCacheReadPerTurnMain: 12000,
          maxCacheReadMain: 45000,
          mainToolCalls: 60,
          mainReadCalls: 30,
          mainEditCalls: 10,
          mainBashCalls: 5,
          mainCoordinationCalls: 15,
          costCentsMainReads: 775,
          costCentsMainCoordination: 388,
        }),
        viewClaim("claim:routing", "routing-order", {
          lookupsMain: 12,
          lookupsOthers: 4,
          byFilesTotal: 8,
          byKeywordsTotal: 3,
          getSkillTotal: 1,
          agentsWithLookup: 2,
          agentsTotal: 3,
          editEpisodesMain: 10,
          unguardedEditsMain: 3,
          editEpisodesOthers: 5,
          unguardedEditsOthers: 2,
          overheadCalls: 2,
          hostSkillReadCalls: 0,
        }),
        viewClaim("claim:skill", "skill-usage", {
          trackerWindow: "matches-session",
          noMatchCalls: 1,
          loadCalls: 3,
          bodyReturns: 2,
        }),
      ],
    });

    const summary = renderSummary(ledger);
    const lines = summary.split("\n");
    const scoreIdx = lines.indexOf("## Scorecards");
    expect(scoreIdx).toBeGreaterThan(-1);

    const guardrailsLine = lines[scoreIdx + 1] ?? "";
    expect(guardrailsLine).toContain("5 recorded permission response attempts");
    expect(guardrailsLine).toContain(
      "4 requested allow, 1 requested deny, 0 other",
    );
    expect(guardrailsLine).toContain("host application is not recorded");
    expect(guardrailsLine).toContain("2 ask-tool calls");
    expect(guardrailsLine).not.toContain("to a human");
    expect(lines[scoreIdx + 2]).toBe(
      "Cost: main 100 turns, $15.50 est., 2 compactions (post-compaction floor 12k, peak 45k cached tokens per turn); workers 50 turns, $9.50 est. Main made 30 reads, 10 edit-tool calls, 5 bash and 15 coordination calls itself; call-share estimate: reads $7.75, coordination $3.88.",
    );
    expect(summary).toContain(
      "AGS routing: main 12 lookups (12.0 per 100 turns), workers 4 (8.0 per 100 turns); 2 of 3 agents looked something up; 8 by file, 3 by keyword, 1 by name; 2 ceremony calls; 0 host skill reads (counted, not named).",
    );
    expect(summary).toContain(
      "Edits: 15 edit or file-write calls, 5 with no file-routed lookup since the agent's last full compaction or context reduction.",
    );
    expect(summary).toContain(
      "Tracker (this session): 1 of 3 lookups matched nothing; 2 skill bodies returned.",
    );
    const coverageLine =
      lines.slice(scoreIdx + 1).find((line) => line.startsWith("Coverage:")) ??
      "";
    expect(coverageLine).toMatch(/\b2 worker files read of 5\b/);
    expect(coverageLine).toContain(
      "2 of 2 sessions fully read; 0 lines skipped.",
    );
    expect(coverageLine).not.toContain("2 sessions read in full");
    expect(coverageLine).toMatch(/estimated workers|declared workers/);
    const outcomeLine =
      lines.slice(scoreIdx + 1).find((line) => line.startsWith("Outcome:")) ??
      "";
    expect(outcomeLine).toBe(
      "Outcome: not measured (not measured for this run).",
    );
  });

  it("handles scorecard absent-claim variants", () => {
    // When permission-answers is absent, outputs fallback guardrails line
    // When cost-drivers is absent, cost line is omitted
    // When routing-order is absent, routing lines are omitted
    const ledger = viewLedger({
      coverageValues: {
        agentsCreated: 2,
        sessionsLinked: 2,
        sessions: 1,
        fullyRead: 1,
        skippedLines: 5,
      },
      agents: [
        {
          label: "main",
          kind: "read-only",
          turns: 10,
          costCents: 100,
          compactions: 0,
          cacheReadPerTurn: 1000,
          errorStops: 0,
          toolCalls: 5,
          toolErrors: 0,
          editCalls: 0,
          bashCalls: 0,
          readCalls: 5,
          agsLookups: 0,
          permissionAnswers: 0,
          model: "claude-3-5-sonnet",
        },
      ],
      claims: [],
    });

    const summary = renderSummary(ledger);
    const lines = summary.split("\n");
    const scoreIdx = lines.indexOf("## Scorecards");
    expect(scoreIdx).toBeGreaterThan(-1);

    expect(lines[scoreIdx + 1]).toContain("no permission-response attempts");
    const absentCoverageLine =
      lines.slice(scoreIdx + 1).find((line) => line.startsWith("Coverage:")) ??
      "";
    expect(absentCoverageLine).toMatch(/\b2 worker files read of 2\b/);
    expect(absentCoverageLine).toContain(
      "1 of 1 session fully read; 5 lines skipped.",
    );
    expect(absentCoverageLine).not.toContain("1 session read in full");
    expect(absentCoverageLine).toMatch(/estimated workers|declared workers/);
    const outcomeLine =
      lines.slice(scoreIdx + 1).find((line) => line.startsWith("Outcome:")) ??
      "";
    expect(outcomeLine).toBe(
      "Outcome: not measured (not measured for this run).",
    );
    expect(summary).not.toContain("Cost: main");
    expect(summary).not.toContain("AGS routing: main");
    expect(summary).not.toContain("Edits:");
    expect(summary).not.toContain("Tracker");
  });

  it("reports session coverage conservatively when counts are partial or absent", () => {
    const partial = renderSummary(
      viewLedger({
        coverage: "partial",
        coverageValues: {
          agentsCreated: 22,
          agentsRead: 17,
          sessionsLinked: 17,
          sessions: 18,
          fullyRead: 17,
          skippedLines: 0,
        },
      }),
    );
    expect(partial).toContain(
      "Warning: evidence coverage is partial; no session-file delegation completeness is claimed. 17 of 18 sessions fully read; 0 lines skipped. Why the rest were not fully read is not recorded.",
    );
    const partialRoster = renderSummary(
      viewLedger({
        coverage: "partial",
        coverageValues: { sessions: 18, fullyRead: 17, skippedLines: 0 },
        inventory: {
          provenance: "declared-user",
          known: true,
          expected: 22,
          linked: 22,
          read: 17,
          missing: 5,
          restricted: 0,
          unavailable: 0,
          remote: 0,
          unlinked: 0,
          actors: [],
        },
      }),
    );
    expect(partialRoster).toContain(
      "Warning: evidence coverage is partial — 17 of 18 sessions fully read; 0 lines skipped. Why the rest were not fully read is not recorded. 17 of 22 declared actors opened (5 missing). Delegation completeness is not claimed.",
    );
    expect(partialRoster).toContain(
      "Evidence coverage: partial — 17 of 18 sessions fully read",
    );
    expect(partialRoster).toContain(
      "Also: 2 of 3 agents read, 1 not linked; 17 of 22 workers read, 5 missing",
    );
    expect(
      renderSummary(
        viewLedger({
          coverage: "partial",
          coverageValues: { sessions: 17, fullyRead: 17, skippedLines: 0 },
        }),
      ),
    ).toContain("Evidence coverage: partial — 17 of 17 sessions fully read");
    expect(partial).toContain("17 worker files read of 22 estimated workers");
    expect(partial).toContain("17 of 18 sessions fully read; 0 lines skipped.");
    expect(partial).not.toContain("18 sessions read in full");
    const skipped = renderSummary(
      viewLedger({
        coverage: "partial",
        coverageValues: { sessions: 18, fullyRead: 17, skippedLines: 5 },
      }),
    );
    expect(skipped).toContain("17 of 18 sessions fully read; 5 lines skipped.");
    expect(skipped).not.toContain(
      "Why the rest were not fully read is not recorded.",
    );
    expect(partial.split("\n").length).toBeLessThanOrEqual(80);
    expect(new TextEncoder().encode(partial).length).toBeLessThanOrEqual(8192);

    const complete = renderSummary(
      viewLedger({
        coverage: "partial",
        coverageValues: { sessions: 18, fullyRead: 18, skippedLines: 0 },
      }),
    );
    expect(complete).toContain(
      "18 of 18 sessions fully read; 0 lines skipped.",
    );
    expect(complete).not.toContain(
      "Why the rest were not fully read is not recorded.",
    );

    const singular = renderSummary(
      viewLedger({
        coverage: "partial",
        coverageValues: { sessions: 1, fullyRead: 1, skippedLines: 0 },
      }),
    );
    expect(singular).toContain("1 of 1 session fully read; 0 lines skipped.");
    expect(
      renderSummary(
        viewLedger({
          coverage: "partial",
          coverageValues: { sessions: 1, fullyRead: 1, skippedLines: 1 },
        }),
      ),
    ).toContain("1 of 1 session fully read; 1 line skipped.");

    const unknown = renderSummary({
      ...viewLedger(),
      claims: [viewClaim(COVERAGE_ID, "coverage", { sessions: 18 })],
    });
    expect(unknown).toContain(
      "Sessions fully read: not recorded (18 sessions found); skipped lines not recorded.",
    );
    expect(unknown).not.toContain(
      "Why the rest were not fully read is not recorded.",
    );
    expect(unknown).not.toContain("18 of 18 sessions fully read");

    const noCoverageClaim = renderSummary({
      ...viewLedger({ coverage: "partial" }),
      claims: [],
    });
    expect(noCoverageClaim).toContain(
      "Warning: evidence coverage is partial; no session-file delegation completeness is claimed. Session read counts are not recorded.",
    );
  });

  it("renders tracker line variants for process-only with and without since", () => {
    const withSince = renderSummary(
      viewLedger({
        claims: [
          viewClaim("claim:skill", "skill-usage", {
            trackerWindow: "process-only",
            since: "2026-10-01T08:00:00.000Z",
          }),
        ],
      }),
    );
    expect(withSince).toContain(
      "Tracker: not measured for this session (the server tracker covers this process since 2026-10-01T08:00:00.000Z only).",
    );

    const withoutSince = renderSummary(
      viewLedger({
        skillUsage: null,
        claims: [
          viewClaim("claim:skill", "skill-usage", {
            trackerWindow: "process-only",
          }),
        ],
      }),
    );
    expect(withoutSince).toContain(
      "Tracker: not measured for this session (the server tracker covers this server process only).",
    );
  });

  it("renders empty-state sentence in ## Do next when no manager improvements exist", () => {
    const summary = renderSummary(viewLedger({ improvements: [] }));
    const lines = summary.split("\n");
    const doNextIdx = lines.indexOf("## Do next");
    expect(doNextIdx).toBeGreaterThan(-1);
    expect(lines[doNextIdx + 1]).toBe(
      "No actions suggested from the measured signals. This is not a judgment of session quality.",
    );
  });

  it("renders each manager improvement with exact 3-line format and 3-space indentation", () => {
    const improvements: LedgerImprovement[] = [
      {
        rule: "guardrail-answers",
        level: "act",
        destination: "permission-setup",
        audience: "manager",
        claimIds: ["claim:perm"],
        evidence: ["agg:claim:permission-answers:answers"],
        values: {
          answers: 10,
          allow: 8,
          deny: 2,
          targetsAtLeast3: 1,
          per100Tenths: 127,
        },
      },
      {
        rule: "cost-concentration",
        level: "watch",
        destination: "orchestration-config",
        audience: "manager",
        claimIds: ["claim:cost"],
        evidence: ["agg:claim:cost-drivers:costCentsMain"],
        values: {
          sharePercent: 65,
          cacheReadPerTurnMain: 30000,
          cacheReadPerTurnOthers: 8000,
          compactionsMain: 4,
          mainReadCalls: 25,
          mainEditCalls: 12,
          mainCoordinationCalls: 18,
          costCentsMain: 2000,
          costCentsMainReads: 1000,
          costCentsMainCoordination: 500,
        },
      },
      {
        rule: "unguarded-edits",
        level: "act",
        destination: "agent-routing",
        audience: "manager",
        claimIds: ["claim:routing"],
        evidence: ["agg:claim:routing-order:editEpisodesMain"],
        values: {
          editEpisodes: 20,
          unguardedEdits: 10,
          unguardedPercent: 50,
          byFilesTotal: 15,
          getSkillTotal: 2,
        },
      },
    ];

    const summary = renderSummary(viewLedger({ improvements }));
    const lines = summary.split("\n");
    const doNextIdx = lines.indexOf("## Do next");
    expect(doNextIdx).toBeGreaterThan(-1);

    // Rule 1: guardrail-answers
    const guardrailTitle = lines[doNextIdx + 1] ?? "";
    expect(guardrailTitle).toContain("Recorded permission responses: 10");
    expect(guardrailTitle).toContain("8 requested allow, 2 requested deny");
    expect(guardrailTitle).toContain("other");
    const guardrailSaw = lines[doNextIdx + 2] ?? "";
    expect(guardrailSaw).toContain("successful respond_to_permission results");
    expect(guardrailSaw).toMatch(
      /actor.*not measured|provenance.*not measured/i,
    );
    expect(guardrailSaw).toContain("host application is not recorded");
    expect(guardrailSaw).not.toContain("orchestrator answered");
    const guardrailChange = lines[doNextIdx + 3] ?? "";
    expect(guardrailChange).toContain("Change (permission setup):");
    expect(guardrailChange).toMatch(/12\.7/);

    // Rule 2: cost-concentration
    expect(lines[doNextIdx + 4]).toBe(
      "- Main agent carries 65% of measured turn cost",
    );
    expect(lines[doNextIdx + 5]).toBe(
      "   Saw: main runs at 30k cached tokens per turn (workers 8k) with 4 compactions; it made 25 reads, 12 edit-tool calls and 18 coordination calls itself.",
    );
    expect(lines[doNextIdx + 6]).toBe(
      "   Change (orchestration config): check whether those reads and edits could be delegated; consider a turn limit per session and a cost alert. Next time: cached tokens per main turn (now 30k).",
    );

    // Rule 3: unguarded-edits
    expect(lines[doNextIdx + 7]).toBe(
      "- 10 of 20 edits ran without a file-routed lookup",
    );
    expect(lines[doNextIdx + 8]).toBe(
      "   Saw: edit and file-write calls with no load_skills_for_files by the same agent since its last full compaction or context reduction; 15 file lookups vs 2 lookups by name.",
    );
    expect(lines[doNextIdx + 9]).toBe(
      "   Change (AGS routing): check the router trigger and the brief given to agents that edit files. Next time: unguarded edit share (now 50%).",
    );
  });

  it("renders human-intervention and agent-error-concentration manager rules and caps at 3", () => {
    const improvements: LedgerImprovement[] = [
      {
        rule: "human-intervention",
        level: "watch",
        destination: "orchestration-config",
        audience: "manager",
        claimIds: ["claim:perm"],
        evidence: [],
        values: {
          askCalls: 3,
          abortedStops: 1,
          per100Tenths: 25,
        },
      },
      {
        rule: "agent-error-concentration",
        level: "watch",
        destination: "provider-route-monitoring",
        audience: "manager",
        claimIds: [],
        evidence: [],
        values: {
          agents: 2,
          worstErrorStops: 6,
          worstTurns: 10,
        },
      },
      {
        rule: "guardrail-answers",
        level: "watch",
        destination: "permission-setup",
        audience: "manager",
        claimIds: [],
        evidence: [],
        values: {
          answers: 2,
          allow: 2,
          deny: 0,
          targetsAtLeast3: 0,
          per100Tenths: 10,
        },
      },
      // 4th item: omitted because Summary and Markdown Do next are capped at three.
      {
        rule: "unguarded-edits",
        level: "act",
        destination: "agent-routing",
        audience: "manager",
        claimIds: [],
        evidence: [],
        values: {
          editEpisodes: 10,
          unguardedEdits: 5,
          unguardedPercent: 50,
          byFilesTotal: 5,
          getSkillTotal: 1,
        },
      },
      // 5th item: should be omitted because the cap is three
      {
        rule: "cost-concentration",
        level: "act",
        destination: "orchestration-config",
        audience: "manager",
        claimIds: [],
        evidence: [],
        values: { sharePercent: 61 },
      },
    ];

    const summary = renderSummary(viewLedger({ improvements }));
    const lines = summary.split("\n");
    const doNextIdx = lines.indexOf("## Do next");
    expect(doNextIdx).toBeGreaterThan(-1);

    expect(lines[doNextIdx + 1]).toContain("Ask-tool calls: 3 recorded calls");
    expect(lines[doNextIdx + 1]).not.toContain("report.html#sec-signals");
    expect(lines[doNextIdx + 2]).not.toContain("asked a human");
    expect(lines[doNextIdx + 3]).toContain(
      "review ask-tool call and aborted-stop observations",
    );

    expect(lines[doNextIdx + 4]).toBe(
      "- 2 agents ended at least half their turns in an error",
    );
    expect(lines[doNextIdx + 5]).toBe("   Saw: the worst: 6 of 10 turns.");
    expect(lines[doNextIdx + 6]).toBe(
      "   Change (provider route monitoring): read the error category of those records before changing any routing. Next time: agents above half error turns (now 2).",
    );

    const thirdCardTitle = lines[doNextIdx + 7] ?? "";
    expect(thirdCardTitle).toMatch(/^- /);
    expect(thirdCardTitle).toMatch(/\b2\b/);
    expect(thirdCardTitle).toContain("other");
    expect(summary).toContain("2 additional actions; see report.html.");

    expect(lines[doNextIdx + 10]).toContain(
      "2 additional actions; see report.html.",
    );
    expect(summary).not.toContain(
      "5 of 10 edits ran without a file-routed lookup",
    );
    expect(summary).not.toContain(
      "Main agent carries 61% of measured turn cost",
    );
  });

  it("labels cost share as measured turn cost and names excluded side calls", () => {
    const summary = renderSummary(
      viewLedger({
        improvements: [
          {
            rule: "cost-concentration",
            level: "watch",
            destination: "orchestration-config",
            audience: "manager",
            claimIds: [],
            evidence: [],
            values: {
              sharePercent: 100,
              cacheReadPerTurnMain: 10,
              cacheReadPerTurnOthers: 0,
              compactionsMain: 0,
              mainReadCalls: 1,
              mainEditCalls: 0,
              mainCoordinationCalls: 0,
              sideCalls: 3,
              sideCallCostCents: 25,
            },
          },
        ],
      }),
    );

    expect(summary).toContain("100% of measured turn cost");
    expect(summary).toContain(
      "3 side/helper calls ($0.25) are excluded from that share.",
    );
  });

  it("omits ## For the maintainer when no maintainer improvements exist", () => {
    const summary = renderSummary(
      viewLedger({
        improvements: [
          {
            rule: "guardrail-answers",
            level: "act",
            destination: "permission-setup",
            audience: "manager",
            claimIds: [],
            evidence: [],
            values: {
              answers: 5,
              allow: 5,
              deny: 0,
              targetsAtLeast3: 0,
              per100Tenths: 20,
            },
          },
        ],
      }),
    );
    expect(summary).not.toContain("## For the maintainer");
  });

  it("renders ## For the maintainer with bullets when present", () => {
    const improvements: LedgerImprovement[] = [
      {
        rule: "coverage-gap",
        level: "watch",
        destination: "session-linkage",
        audience: "maintainer",
        claimIds: ["claim:cov"],
        evidence: [],
        values: {
          agentsCreated: 10,
          unlinkedAgents: 0,
          inventoryGaps: 1,
        },
      },
      {
        rule: "tracker-not-measured",
        level: "watch",
        destination: "tracker-binding",
        audience: "maintainer",
        claimIds: ["claim:skill"],
        evidence: [],
        values: {},
      },
    ];

    const summary = renderSummary(viewLedger({ improvements }));
    const lines = summary.split("\n");
    const maintIdx = lines.indexOf("## For the maintainer");
    expect(maintIdx).toBeGreaterThan(-1);

    expect(lines[maintIdx + 1]).toContain(
      "Declared inventory gap: 1 entry unread or unlinked",
    );
    expect(lines[maintIdx + 1]).toContain(
      "created-agent linkage lower bound: 0 of 10",
    );
    expect(lines[maintIdx + 2]).toBe(
      "- Server tracker numbers cover this process only, so lookups that matched nothing and bodies returned are not measured for this session (tracker-binding).",
    );
  });

  it("never prints skill names anywhere in the summary", () => {
    const hostSkillId = "deep-learning/super-advanced-transformer";
    const serverSkillId = "react/complex-server-actions";

    const ledger = viewLedger({
      hostSkills: {
        total: 10,
        unique: 2,
        top: [{ id: hostSkillId, reads: 10 }],
      },
      skillUsage: skillsSnapshot({
        skills: [
          {
            id: serverSkillId,
            returns: 5,
            firstAt: "2026-10-01T09:00:00.000Z",
            via: ["load_skills_for_files"],
          },
        ],
      }),
    });

    const summary = renderSummary(ledger);

    expect(summary).not.toContain(hostSkillId);
    expect(summary).not.toContain(serverSkillId);
    expect(summary).not.toContain("## Skills");
    expect(summary).not.toContain("## Leads");
    expect(summary).not.toContain("Top skills");
    expect(summary).not.toContain("Top host-read skills");
  });

  it("formats money, k-tokens, and rates accurately", () => {
    const ledger = viewLedger({
      coverageValues: { agentsCreated: 1, sessionsLinked: 1 },
      agents: [
        {
          label: "main",
          kind: "editing",
          turns: 80,
          costCents: 1234, // $12.34
          compactions: 1,
          cacheReadPerTurn: 4567, // 5k
          errorStops: 0,
          toolCalls: 10,
          toolErrors: 0,
          editCalls: 2,
          bashCalls: 1,
          readCalls: 7,
          agsLookups: 0,
          permissionAnswers: 0,
          model: "claude-3-5-sonnet",
        },
      ],
      claims: [
        viewClaim("claim:cost", "cost-drivers", {
          turnsMain: 80,
          costCentsMain: 1234,
          turnsOthers: 0,
          costCentsOthers: 0,
          cacheReadPerTurnMain: 4567, // Math.round(4567 / 1000) = 5k
          cacheReadPerTurnOthers: 0,
          compactionsMain: 1,
          postCompactionCacheReadPerTurnMain: 999, // 1k
          maxCacheReadMain: 14999, // 15k
          mainToolCalls: 10,
          mainReadCalls: 7,
          mainEditCalls: 2,
          mainBashCalls: 1,
          mainCoordinationCalls: 0,
          costCentsMainReads: 864, // $8.64
          costCentsMainCoordination: 0, // $0.00
        }),
      ],
    });

    const summary = renderSummary(ledger);
    expect(summary).toContain("$12.34 est.");
    expect(summary).toContain("at 5k cached tokens per turn (workers: none)");
    expect(summary).toContain(
      "Cost: main 80 turns, $12.34 est., 1 compaction (post-compaction floor 1k, peak 15k cached tokens per turn); workers 0 turns, $0.00 est.",
    );
    expect(summary).toContain(
      "call-share estimate: reads $8.64, coordination $0.00.",
    );
  });

  it("handles plural forms for single items vs multiple items", () => {
    const singularSummary = renderSummary(
      viewLedger({
        coverageValues: {
          agentsCreated: 1,
          agentsRead: 1,
          unlinkedAgents: 0,
          sessionsLinked: 1,
          sessions: 1,
          skippedLines: 1,
        },
        agents: [
          {
            label: "main",
            kind: "editing",
            turns: 1,
            costCents: 10,
            compactions: 0,
            cacheReadPerTurn: 1000,
            errorStops: 0,
            toolCalls: 1,
            toolErrors: 0,
            editCalls: 1,
            bashCalls: 0,
            readCalls: 0,
            agsLookups: 0,
            permissionAnswers: 0,
            model: "claude-3-5-sonnet",
          },
          {
            label: "worker-1",
            kind: "read-only",
            turns: 1,
            costCents: 5,
            compactions: 0,
            cacheReadPerTurn: 500,
            errorStops: 0,
            toolCalls: 1,
            toolErrors: 0,
            editCalls: 0,
            bashCalls: 0,
            readCalls: 1,
            agsLookups: 0,
            permissionAnswers: 0,
            model: "claude-3-5-haiku",
          },
        ],
        claims: [
          viewClaim("claim:cov", "coverage", {
            agentsCreated: 1,
            agentsRead: 1,
            unlinkedAgents: 0,
            sessionsLinked: 1,
            sessions: 1,
            skippedLines: 1,
          }),
        ],
      }),
    );

    const singularHeader = singularSummary.split("\n")[0] ?? "";
    expect(singularHeader).toMatch(/Delegation:[^|]*\b1\b[^|]*\b1\b/);
    expect(singularHeader).toMatch(/estimate|estimated|unknown|approximat/i);
    expect(singularSummary).toMatch(/Coverage:[^;]*\b1\b[^;]*\b1\b/);
  });

  it("renders exact ## Limits section bullets", () => {
    const summary = renderSummary(viewLedger());
    const lines = summary.split("\n");
    const limitsIdx = lines.indexOf("## Limits");
    expect(limitsIdx).toBeGreaterThan(-1);

    expect(lines[limitsIdx + 1]).toBe("- Counts show where to look, not why.");
    expect(lines[limitsIdx + 2]).toBe(
      "- Question forms leave out sessions nobody prepared, approvals typed in chat, hosts other than OMP, older records, and forms that could not be read.",
    );
    expect(lines[limitsIdx + 3]).toBe(
      "- This summary shows no question or answer text.",
    );
    expect(lines[limitsIdx + 4]).toBe(
      "- Cost is a price-table estimate; call-share attribution is an estimate.",
    );
    expect(lines[limitsIdx + 5]).toBe(
      "- Agents without a read session file are not covered.",
    );
    expect(lines[limitsIdx + 6]).toBe(
      "- The root session is not verified against the host.",
    );
    expect(lines[limitsIdx + 7]).toBe(
      "- AGS lookups are counted, not whether the rules were followed.",
    );
  });

  it("renders byte-identically when called multiple times on the same ledger", () => {
    const ledger = viewLedger({
      claims: [
        viewClaim("claim:perm", "permission-answers", {
          answers: 2,
          allow: 2,
          deny: 0,
          other: 0,
          targets: 1,
          maxPerTarget: 2,
          targetsAtLeast3: 0,
          askCalls: 0,
          abortedStops: 0,
          turns: 10,
        }),
      ],
      improvements: [
        {
          rule: "guardrail-answers",
          level: "watch",
          destination: "permission-setup",
          audience: "manager",
          claimIds: [],
          evidence: [],
          values: {
            answers: 2,
            allow: 2,
            deny: 0,
            targetsAtLeast3: 0,
            per100Tenths: 200,
          },
        },
      ],
    });

    const run1 = renderSummary(ledger);
    const run2 = renderSummary(ledger);
    expect(run1).toBe(run2);
  });

  it("never includes forbidden verdict words in rendered summary", () => {
    const forbidden = /\b(wasted|failed agent|violation by [a-zA-Z0-9_-]+)\b/i;

    const fixtures = [
      viewLedger(),
      viewLedger({ coverage: "partial" }),
      viewLedger({ evidenceMode: "tracker-only" }),
      viewLedger({
        improvements: [
          {
            rule: "guardrail-answers",
            level: "act",
            destination: "permission-setup",
            audience: "manager",
            claimIds: [],
            evidence: [],
            values: {
              answers: 5,
              allow: 3,
              deny: 2,
              targetsAtLeast3: 1,
              per100Tenths: 50,
            },
          },
        ],
      }),
    ];

    for (const fixture of fixtures) {
      const text = renderSummary(fixture);
      expect(text).not.toMatch(forbidden);
    }
  });

  it("renders Scope line variants with and without folder and parent", () => {
    // 1. folder present with parent
    const withParent = renderSummary(
      viewLedger({
        session: "abcdef12",
        folder: { parent: "ags", name: "mcp-retrospective" },
      }),
    );
    expect(withParent.split("\n")[1]).toBe(
      "Scope: session abcdef12 | folder ags/mcp-retrospective | 2026-10-01T10:00:00.000Z to 2026-10-01T11:00:00.000Z",
    );

    // 2. folder present without parent
    const withoutParent = renderSummary(
      viewLedger({
        session: "abcdef12",
        folder: { parent: null, name: "repo" },
      }),
    );
    expect(withoutParent.split("\n")[1]).toBe(
      "Scope: session abcdef12 | folder repo | 2026-10-01T10:00:00.000Z to 2026-10-01T11:00:00.000Z",
    );

    // 3. folder null with session
    const nullFolder = renderSummary(
      viewLedger({
        session: "abcdef12",
        folder: null,
      }),
    );
    expect(nullFolder.split("\n")[1]).toBe(
      "Scope: session abcdef12 | 2026-10-01T10:00:00.000Z to 2026-10-01T11:00:00.000Z",
    );

    // 4. folder present in tracker-only (session: null)
    const trackerWithFolder = renderSummary(
      viewLedger({
        session: null,
        evidenceMode: "tracker-only",
        folder: { parent: "ags", name: "mcp-retrospective" },
      }),
    );
    expect(trackerWithFolder.split("\n")[1]).toBe(
      "Scope: folder ags/mcp-retrospective | 2026-10-01T10:00:00.000Z to 2026-10-01T11:00:00.000Z",
    );

    // 5. folder null in tracker-only (session: null)
    const trackerNullFolder = renderSummary(
      viewLedger({
        session: null,
        evidenceMode: "tracker-only",
        folder: null,
      }),
    );
    expect(trackerNullFolder.split("\n")[1]).toBe(
      "Scope: 2026-10-01T10:00:00.000Z to 2026-10-01T11:00:00.000Z",
    );
  });

  it("renders AGS lookups scorecard line with exact numbers and plural forms", () => {
    const pluralLedger = viewLedger({
      claims: [
        viewClaim("claim:routing", "routing-order", {
          lookupsMain: 12,
          lookupsOthers: 4,
          byFilesTotal: 8,
          byKeywordsTotal: 3,
          getSkillTotal: 1,
          agentsWithLookup: 2,
          agentsTotal: 3,
          editEpisodesMain: 10,
          unguardedEditsMain: 3,
          editEpisodesOthers: 5,
          unguardedEditsOthers: 2,
          overheadCalls: 2,
          hostSkillReadCalls: 0,
        }),
        viewClaim("claim:lookups", "ags-lookups", {
          calls: 15,
          noMatchCalls: 3,
          errorCalls: 2,
          bodiesReturned: 8,
          reusedBodies: 4,
          distinctSkills: 5,
          filesCalls: 7,
          filesNoMatch: 2,
          keywordsCalls: 5,
          keywordsNoMatch: 1,
          nameCalls: 3,
          nameNoMatch: 0,
        }),
      ],
    });

    const pluralSummary = renderSummary(pluralLedger);
    const pluralLines = pluralSummary.split("\n");
    const scoreIdx = pluralLines.indexOf("## Scorecards");
    expect(scoreIdx).toBeGreaterThan(-1);

    expect(pluralSummary).toContain("AGS routing: main");
    expect(pluralSummary).toContain(
      "AGS lookups: 8 skill bodies returned from 5 distinct skills; 3 of 15 lookups matched nothing; 4 already loaded; 2 errors. Calls by file 7 (2 matched nothing), by keyword 5 (1), by name 3 (0). Skill-level detail is in report.html.",
    );
    expect(pluralSummary).toContain("Edits: 15 edit or file-write calls");

    const singularLedger = viewLedger({
      claims: [
        viewClaim("claim:routing", "routing-order", {
          lookupsMain: 1,
          lookupsOthers: 0,
          byFilesTotal: 1,
          byKeywordsTotal: 0,
          getSkillTotal: 0,
          agentsWithLookup: 1,
          agentsTotal: 1,
          editEpisodesMain: 1,
          unguardedEditsMain: 0,
          editEpisodesOthers: 0,
          unguardedEditsOthers: 0,
          overheadCalls: 0,
          hostSkillReadCalls: 0,
        }),
        viewClaim("claim:lookups", "ags-lookups", {
          calls: 1,
          noMatchCalls: 1,
          errorCalls: 1,
          bodiesReturned: 1,
          reusedBodies: 0,
          distinctSkills: 1,
          filesCalls: 1,
          filesNoMatch: 1,
          keywordsCalls: 0,
          keywordsNoMatch: 0,
          nameCalls: 0,
          nameNoMatch: 0,
        }),
      ],
    });

    const singularSummary = renderSummary(singularLedger);
    const singularLines = singularSummary.split("\n");
    const lookupLine = singularLines.find((line) =>
      line.startsWith("AGS lookups:"),
    );
    expect(lookupLine).toMatch(/\b1 skill body\b/);
    expect(lookupLine).toMatch(/\b1 distinct skill\b/);
    expect(lookupLine).toMatch(/\b1 of 1 lookup\b/);
    expect(lookupLine).toMatch(/\b1 error\b/);
  });

  it("omits AGS lookups line when calls is zero or claim is absent", () => {
    const zeroCallsSummary = renderSummary(
      viewLedger({
        claims: [
          viewClaim("claim:routing", "routing-order", {
            lookupsMain: 0,
            lookupsOthers: 0,
            byFilesTotal: 0,
            byKeywordsTotal: 0,
            getSkillTotal: 0,
            agentsWithLookup: 0,
            agentsTotal: 1,
            editEpisodesMain: 0,
            unguardedEditsMain: 0,
            editEpisodesOthers: 0,
            unguardedEditsOthers: 0,
            overheadCalls: 0,
            hostSkillReadCalls: 0,
          }),
          viewClaim("claim:lookups", "ags-lookups", {
            calls: 0,
            noMatchCalls: 0,
            errorCalls: 0,
            bodiesReturned: 0,
            reusedBodies: 0,
            distinctSkills: 0,
            filesCalls: 0,
            filesNoMatch: 0,
            keywordsCalls: 0,
            keywordsNoMatch: 0,
            nameCalls: 0,
            nameNoMatch: 0,
          }),
        ],
      }),
    );
    expect(
      zeroCallsSummary
        .split("\n")
        .some(
          (line) =>
            line.startsWith("AGS lookups: ") && line.includes("returned from"),
        ),
    ).toBe(false);

    const noClaimSummary = renderSummary(
      viewLedger({
        claims: [
          viewClaim("claim:routing", "routing-order", {
            lookupsMain: 5,
            lookupsOthers: 0,
            byFilesTotal: 5,
            byKeywordsTotal: 0,
            getSkillTotal: 0,
            agentsWithLookup: 1,
            agentsTotal: 1,
            editEpisodesMain: 0,
            unguardedEditsMain: 0,
            editEpisodesOthers: 0,
            unguardedEditsOthers: 0,
            overheadCalls: 0,
            hostSkillReadCalls: 0,
          }),
        ],
      }),
    );
    expect(
      noClaimSummary
        .split("\n")
        .some(
          (line) =>
            line.startsWith("AGS lookups: ") && line.includes("returned from"),
        ),
    ).toBe(false);
  });

  it("reports lookup outcomes as not measured when no result was recorded", () => {
    const summary = renderSummary(
      viewLedger({
        claims: [
          viewClaim("claim:lookups", "ags-lookups", {
            calls: 40,
            noMatchCalls: 0,
            unrecordedCalls: 40,
            errorCalls: 0,
            bodiesReturned: 0,
            reusedBodies: 0,
            distinctSkills: 0,
            filesCalls: 40,
            filesNoMatch: 0,
            filesUnrecorded: 40,
            keywordsCalls: 0,
            keywordsNoMatch: 0,
            nameCalls: 0,
            nameNoMatch: 0,
          }),
        ],
      }),
    );
    expect(summary).toContain(
      "AGS lookups: matches and returned skills are not measured. Calls by file 40 (results not recorded), by keyword 0 (0), by name 0 (0).",
    );
    expect(summary).not.toContain("0 distinct skills");
    expect(summary).not.toContain("0 of 40 lookups matched nothing");
  });

  it("reports numbers over recorded lookups only and names the unrecorded ones", () => {
    const summary = renderSummary(
      viewLedger({
        claims: [
          viewClaim("claim:lookups", "ags-lookups", {
            calls: 10,
            noMatchCalls: 3,
            unrecordedCalls: 4,
            errorCalls: 0,
            bodiesReturned: 0,
            reusedBodies: 0,
            distinctSkills: 0,
            filesCalls: 10,
            filesNoMatch: 3,
            filesUnrecorded: 4,
            keywordsCalls: 0,
            keywordsNoMatch: 0,
            nameCalls: 0,
            nameNoMatch: 0,
          }),
        ],
        improvements: [
          {
            rule: "lookup-misses",
            level: "watch",
            destination: "agent-routing",
            audience: "manager",
            claimIds: [],
            evidence: [],
            values: {
              calls: 10,
              noMatchCalls: 3,
              unrecordedCalls: 4,
              percent: 50,
              filesNoMatch: 3,
              keywordsNoMatch: 0,
            },
          },
        ],
      }),
    );
    expect(summary).toContain(
      "AGS lookups: no skill bodies returned across 6 recorded lookups; 3 matched nothing; 0 already loaded; 0 errors; 4 lookups unrecorded. Calls by file 10 (3 of 6 recorded matched nothing; 4 unrecorded), by keyword 0 (0), by name 0 (0). Skill-level detail is in report.html.",
    );
    expect(summary).toContain(
      "[3 of 6 recorded lookups matched nothing (4 unrecorded)]",
    );
    expect(summary).not.toContain("3 of 10 lookups matched nothing");
  });

  it("keeps today's wording when every lookup has a recorded result", () => {
    const summary = renderSummary(
      viewLedger({
        claims: [
          viewClaim("claim:lookups", "ags-lookups", {
            calls: 40,
            noMatchCalls: 10,
            errorCalls: 1,
            bodiesReturned: 5,
            reusedBodies: 2,
            distinctSkills: 3,
            filesCalls: 40,
            filesNoMatch: 10,
            keywordsCalls: 0,
            keywordsNoMatch: 0,
            nameCalls: 0,
            nameNoMatch: 0,
          }),
        ],
      }),
    );
    expect(summary).toContain(
      "AGS lookups: 5 skill bodies returned from 3 distinct skills; 10 of 40 lookups matched nothing; 2 already loaded; 1 error. Calls by file 40 (10 matched nothing), by keyword 0 (0), by name 0 (0). Skill-level detail is in report.html.",
    );
  });

  it("renders lookup-misses manager improvement card with exact wording", () => {
    const improvements: LedgerImprovement[] = [
      {
        rule: "lookup-misses" as LedgerImprovement["rule"],
        level: "watch",
        destination: "agent-routing",
        audience: "manager",
        claimIds: ["claim:lookups"],
        evidence: [
          "agg:claim:ags-lookups:calls",
          "agg:claim:ags-lookups:noMatchCalls",
        ],
        values: {
          calls: 20,
          noMatchCalls: 6,
          percent: 30,
          filesNoMatch: 4,
          keywordsNoMatch: 2,
        },
      },
    ];

    const summary = renderSummary(viewLedger({ improvements }));
    const lines = summary.split("\n");
    const doNextIdx = lines.indexOf("## Do next");
    expect(doNextIdx).toBeGreaterThan(-1);

    expect(lines[doNextIdx + 1]).toBe(
      "- [6 of 20 lookups matched nothing](report.html#sec-lookups)",
    );
    expect(lines[doNextIdx + 2]).toBe(
      "   Saw: AGS returned no skill for 30% of lookups (4 by file, 2 by keyword).",
    );
    expect(lines[doNextIdx + 3]).toBe(
      "   Change (AGS routing): check the trigger words and file patterns of the skills these lookups should have found, and the file types the lookups were for. Next time: lookups that matched nothing (now 30%).",
    );
  });

  it("does not leak skill names or ids anywhere in summary.md even when ledger.lookups has skill ids", () => {
    const summary = renderSummary(
      viewLedger({
        lookups: {
          tools: [
            {
              tool: "load_skills_for_files",
              calls: 10,
              noMatchCalls: 2,
              errorCalls: 0,
              bodiesReturned: 8,
              reusedBodies: 2,
              mainCalls: 6,
              workerCalls: 4,
            },
          ],
          skills: [
            {
              id: "typescript/strict-types",
              returns: 5,
              mainReturns: 3,
              workerReturns: 2,
            },
            {
              id: "database/postgres-pool",
              returns: 3,
              mainReturns: 1,
              workerReturns: 2,
            },
          ],
          distinctSkills: 2,
          otherSkillReturns: 0,
          unvalidatedReturns: 0,
          capped: false,
        },
        claims: [
          viewClaim("claim:routing", "routing-order", {
            lookupsMain: 6,
            lookupsOthers: 4,
            byFilesTotal: 10,
            byKeywordsTotal: 0,
            getSkillTotal: 0,
            agentsWithLookup: 2,
            agentsTotal: 2,
            editEpisodesMain: 2,
            unguardedEditsMain: 0,
            editEpisodesOthers: 0,
            unguardedEditsOthers: 0,
            overheadCalls: 0,
            hostSkillReadCalls: 0,
          }),
          viewClaim("claim:lookups", "ags-lookups", {
            calls: 10,
            noMatchCalls: 2,
            errorCalls: 0,
            bodiesReturned: 8,
            reusedBodies: 2,
            distinctSkills: 2,
            filesCalls: 10,
            filesNoMatch: 2,
            keywordsCalls: 0,
            keywordsNoMatch: 0,
            nameCalls: 0,
            nameNoMatch: 0,
          }),
        ],
      }),
    );

    expect(summary).toContain(
      "AGS lookups: 8 skill bodies returned from 2 distinct skills;",
    );
    expect(summary).not.toContain("typescript/strict-types");
    expect(summary).not.toContain("strict-types");
    expect(summary).not.toContain("database/postgres-pool");
    expect(summary).not.toContain("postgres-pool");
  });

  it("fits 80-line and 8192-byte budget when AGS lookups and lookup-misses are present", () => {
    const improvements: LedgerImprovement[] = [
      {
        rule: "guardrail-answers",
        level: "act",
        destination: "permission-setup",
        audience: "manager",
        claimIds: ["claim:perm"],
        evidence: ["agg:claim:permission-answers:answers"],
        values: {
          answers: 5,
          allow: 4,
          deny: 1,
          targetsAtLeast3: 1,
          per100Tenths: 125,
        },
      },
      {
        rule: "cost-concentration",
        level: "watch",
        destination: "orchestration-config",
        audience: "manager",
        claimIds: ["claim:cost"],
        evidence: ["agg:claim:cost-drivers:costCentsMain"],
        values: {
          sharePercent: 62,
          cacheReadPerTurnMain: 25000,
          cacheReadPerTurnOthers: 5000,
          compactionsMain: 2,
          mainReadCalls: 30,
          mainEditCalls: 10,
          mainCoordinationCalls: 15,
        },
      },
      {
        rule: "unguarded-edits",
        level: "watch",
        destination: "agent-routing",
        audience: "manager",
        claimIds: ["claim:routing"],
        evidence: ["agg:claim:routing-order:unguardedEditsMain"],
        values: {
          unguardedEdits: 5,
          editEpisodes: 15,
          byFilesTotal: 8,
          getSkillTotal: 1,
          unguardedPercent: 33,
        },
      },
      {
        rule: "lookup-misses" as LedgerImprovement["rule"],
        level: "watch",
        destination: "agent-routing",
        audience: "manager",
        claimIds: ["claim:lookups"],
        evidence: ["agg:claim:ags-lookups:noMatchCalls"],
        values: {
          calls: 15,
          noMatchCalls: 3,
          percent: 20,
          filesNoMatch: 2,
          keywordsNoMatch: 1,
        },
      },
      {
        rule: "coverage-gap",
        level: "watch",
        destination: "session-linkage",
        audience: "maintainer",
        claimIds: [COVERAGE_ID],
        evidence: ["agg:claim:coverage:unlinkedAgents"],
        values: {
          unlinkedAgents: 1,
          agentsCreated: 5,
        },
      },
      {
        rule: "tracker-not-measured",
        level: "watch",
        destination: "tracker-binding",
        audience: "maintainer",
        claimIds: ["claim:skill"],
        evidence: ["agg:claim:skill-usage:trackerWindow"],
        values: {},
      },
    ];

    const ledger = viewLedger({
      coverageValues: {
        agentsCreated: 5,
        sessionsLinked: 3,
        sessions: 2,
        skippedLines: 0,
      },
      folder: { parent: "ags", name: "mcp-retrospective" },
      agents: [
        {
          label: "main",
          kind: "editing",
          turns: 100,
          costCents: 1550,
          compactions: 2,
          cacheReadPerTurn: 25000,
          errorStops: 0,
          toolCalls: 60,
          toolErrors: 0,
          editCalls: 10,
          bashCalls: 5,
          readCalls: 30,
          agsLookups: 12,
          permissionAnswers: 5,
          model: "claude-3-5-sonnet",
        },
      ],
      claims: [
        viewClaim("claim:perm", "permission-answers", {
          answers: 5,
          allow: 4,
          deny: 1,
          targetsAtLeast3: 1,
          turns: 40,
        }),
        viewClaim("claim:cost", "cost-drivers", {
          turnsMain: 100,
          costCentsMain: 1550,
          turnsOthers: 50,
          costCentsOthers: 950,
          cacheReadPerTurnMain: 25000,
          cacheReadPerTurnOthers: 5000,
          compactionsMain: 2,
          postCompactionCacheReadPerTurnMain: 12000,
          maxCacheReadMain: 45000,
          mainToolCalls: 60,
          mainReadCalls: 30,
          mainEditCalls: 10,
          mainBashCalls: 5,
          mainCoordinationCalls: 15,
          costCentsMainReads: 775,
          costCentsMainCoordination: 388,
        }),
        viewClaim("claim:routing", "routing-order", {
          lookupsMain: 12,
          lookupsOthers: 4,
          byFilesTotal: 8,
          byKeywordsTotal: 3,
          getSkillTotal: 1,
          agentsWithLookup: 2,
          agentsTotal: 3,
          editEpisodesMain: 10,
          unguardedEditsMain: 3,
          editEpisodesOthers: 5,
          unguardedEditsOthers: 2,
          overheadCalls: 2,
          hostSkillReadCalls: 0,
        }),
        viewClaim("claim:lookups", "ags-lookups", {
          calls: 15,
          noMatchCalls: 3,
          errorCalls: 2,
          bodiesReturned: 8,
          reusedBodies: 4,
          distinctSkills: 5,
          filesCalls: 7,
          filesNoMatch: 2,
          keywordsCalls: 5,
          keywordsNoMatch: 1,
          nameCalls: 3,
          nameNoMatch: 0,
        }),
        viewClaim("claim:skill", "skill-usage", {
          trackerWindow: "matches-session",
          noMatchCalls: 1,
          loadCalls: 3,
          bodyReturns: 2,
        }),
      ],
      improvements,
    });

    const summary = renderSummary(ledger);
    const lines = summary.split("\n");

    expect(lines.length).toBeLessThanOrEqual(80);
    expect(Buffer.byteLength(summary, "utf8")).toBeLessThanOrEqual(8192);
    expect(summary).toContain(
      "AGS lookups: 8 skill bodies returned from 5 distinct skills;",
    );
    expect(summary).toContain("3 of 15 lookups matched nothing");
  });
  describe("contract v3.2 summary extensions", () => {
    it("renders Title line after Scope line when ledger.label is non-null", () => {
      const ledger = viewLedger({
        label: "Refactor session retrospective MCP server",
      });
      const summary = renderSummary(ledger);
      const lines = summary.split("\n");
      expect(lines[1]).toContain("Scope:");
      expect(lines[2]).toBe(
        "Title: Refactor session retrospective MCP server (agent-supplied, unverified)",
      );
      const bottom = lines.indexOf("## Bottom line");
      expect(bottom).toBeGreaterThan(2);
      expect(lines[bottom - 1]).toBe("");
    });

    it("omits Title line when ledger.label is null", () => {
      const ledger = viewLedger({
        label: null,
      });
      const summary = renderSummary(ledger);
      const lines = summary.split("\n");
      expect(lines[1]).toContain("Scope:");
      expect(lines[2]).toBe("");
      const bottom = lines.indexOf("## Bottom line");
      expect(bottom).toBeGreaterThan(2);
      expect(lines[bottom - 1]).toBe("");
      expect(summary).not.toContain("Title:");
    });
    it("keeps absent session-signal measurements visibly unmeasured", () => {
      const summary = renderSummary(viewLedger());

      expect(summary).toContain("User activity: not measured.");
      expect(summary).toContain("Time: not measured.");
      expect(summary).toContain("Decisions: not measured.");
    });

    it("renders evidence coverage, capture gaps, versions and candidates with explicit counts", () => {
      const ledger = viewLedger({
        evidenceCoverage: {
          root: "unverified-root",
          confidence: "complete",
          provenance: "observed-native",
          known: true,
          state: "partial",
          descendants: {
            created: 3,
            read: 2,
            gapped: 1,
            unlinked: 0,
            restricted: 0,
            unavailable: 0,
            missing: 1,
            remote: 0,
          },
          hostAgents: {
            created: 0,
            read: 0,
            gapped: 0,
            source: "call-count",
            truncated: false,
          },
          partialReasons: ["inventory-gap"],
          captureFailures: {
            restrictedActors: 0,
            unavailableActors: 0,
            missingActors: 1,
            remoteActors: 0,
            unlinkedActors: 1,
            truncatedHostInventory: false,
            skippedLines: 0,
          },
        },
        outcomeStoreHealth: { corruptLines: 2 },
        versions: {
          state: "measured",
          collectionMode: "native-files",
          server: null,
          workflows: [{ id: "build", version: null }],
          skills: [],
          tools: [{ id: "read", version: "1.0.0" }],
          omitted: 1,
        },
        candidates: [
          {
            id: "0123456789abcdef",
            rule: "coverage-gap",
            level: "watch",
            situation: {
              rule: "coverage-gap",
              values: { gaps: 1 },
              evidence: [],
              claimIds: [],
            },
            provenance: "partial",
            scope: {
              evidenceMode: "native-files",
              coverage: "partial",
              treeState: "partial",
              comparable: false,
              key: "native-files|partial|partial|not-comparable|coverage-gap",
            },
            prevention: "session-linkage-repair",
            heldOutCheck: "unread-child-coverage",
            observations: 1,
            status: "proposed",
            adoption: "not-authorized",
          },
        ],
      });

      const summary = renderSummary(ledger);
      expect(summary).toContain(
        "Evidence coverage: partial (enumeration confidence complete; provenance observed-native; inventory known; root unverified); descendants 2 of 3 descendants read, 1 gapped; host agents 0 of 0 host agents read; partial reasons: inventory-gap.",
      );
      expect(summary).toContain(
        "Capture gaps (not agent-performance findings): 1 unread or unlinked actor (1 missing).",
      );
      expect(summary).toContain(
        "Local store health at preparation time: 2 corrupt lines.",
      );
      expect(summary).toContain(
        "Versions (native-files): server unknown; workflows 1, skills 0, tools 1; 1 entry omitted. Null versions are unknown.",
      );
      expect(summary).toContain(
        "Candidates: 1 proposed candidate (0 measured, 1 partial, 0 not measured; 0 comparable-scope; 0 measured ACT); none adopted.",
      );
    });

    it("normalizes older coverage records without provenance or confidence", () => {
      const summary = renderSummary(
        viewLedger({
          evidenceCoverage: {
            root: "unverified-root",
            known: true,
            state: "complete",
            descendants: {
              created: 0,
              read: 0,
              gapped: 0,
              unlinked: 0,
              restricted: 0,
              unavailable: 0,
              missing: 0,
              remote: 0,
            },
            hostAgents: {
              created: 0,
              read: 0,
              gapped: 0,
              source: "call-count",
              truncated: false,
            },
            partialReasons: [],
            captureFailures: {
              restrictedActors: 0,
              unavailableActors: 0,
              missingActors: 0,
              remoteActors: 0,
              unlinkedActors: 0,
              truncatedHostInventory: false,
              skippedLines: 0,
            },
          } as NonNullable<Ledger["evidenceCoverage"]>,
        }),
      );

      expect(summary).toContain(
        "enumeration confidence not-measured; provenance not-measured",
      );
      expect(summary).not.toContain("undefined");
    });

    it("renders declared outcome evidence as a declaration, never a verified failure", () => {
      const summary = renderSummary(
        viewLedger({
          outcomeEvidence: {
            state: "declared",
            capture: "declared",
            attempts: 3,
            omitted: 1,
            complete: false,
            declared: { passed: 1, failed: 2, unknown: 1 },
            sources: {
              observed: 1,
              agentDeclaration: 2,
              attributedCorrection: 1,
              unknown: 1,
            },
            invocations: { ok: 2, error: 1, missing: 1 },
            retries: {
              total: 2,
              sameCheck: 1,
              differentCheck: 1,
              unresolvedCheck: 0,
            },
            verifications: {
              total: 2,
              separateActor: 1,
              sameActor: 1,
              checkMismatch: 0,
              unresolved: 1,
              declaredPassed: 1,
              declaredFailed: 1,
            },
          },
        }),
      );

      expect(summary).toContain(
        "Outcome evidence: declared (partial; 1 record omitted; 3 attempts); declared passed 1, failed 2 (agent declaration, not a verified failure), unknown 1;",
      );
      expect(summary).toContain(
        "verifications 2 (separate declared actor 1 — not proof of independent verification, same actor 1, check mismatch 0, unresolved 1, declared passed 1, declared failed 1).",
      );
    });

    it("renders measured-empty outcome evidence without implying zero failures", () => {
      const summary = renderSummary(
        viewLedger({
          outcomeEvidence: {
            state: "measured-empty",
            capture: "empty",
            attempts: 0,
            omitted: 0,
            complete: true,
            declared: { passed: 0, failed: 0, unknown: 0 },
            sources: {
              observed: 0,
              agentDeclaration: 0,
              attributedCorrection: 0,
              unknown: 0,
            },
            invocations: { ok: 0, error: 0, missing: 0 },
            retries: {
              total: 0,
              sameCheck: 0,
              differentCheck: 0,
              unresolvedCheck: 0,
            },
            verifications: {
              total: 0,
              separateActor: 0,
              sameActor: 0,
              checkMismatch: 0,
              unresolved: 0,
              declaredPassed: 0,
              declaredFailed: 0,
            },
          },
        }),
      );

      expect(summary).toContain(
        "Outcome evidence: measured empty (complete); no structured outcome records were captured. This is not evidence of zero failures.",
      );
    });

    it("renders tracker-only evidence, versions and candidates as unknown rather than zero", () => {
      const summary = renderSummary(
        viewLedger({
          evidenceMode: "tracker-only",
          evidenceCoverage: {
            root: "not-applicable",
            confidence: "not-measured",
            provenance: "not-measured",
            known: false,
            state: "not-measured",
            descendants: {
              created: 0,
              read: 0,
              gapped: 0,
              unlinked: 0,
              restricted: 0,
              unavailable: 0,
              missing: 0,
              remote: 0,
            },
            hostAgents: {
              created: 0,
              read: 0,
              gapped: 0,
              source: "call-count",
              truncated: false,
            },
            partialReasons: [],
            captureFailures: {
              restrictedActors: 0,
              unavailableActors: 0,
              missingActors: 0,
              remoteActors: 0,
              unlinkedActors: 0,
              truncatedHostInventory: false,
              skippedLines: 0,
            },
          },
          versions: {
            state: "not-measured",
            collectionMode: "tracker-only",
            server: null,
            workflows: [],
            skills: [],
            tools: [],
            omitted: 0,
          },
          candidates: [],
        }),
      );

      expect(summary).toContain(
        "Outcome evidence: not measured (no structured outcome record); declared outcomes and verifications are unknown, not zero.",
      );
      expect(summary).toContain(
        "Evidence coverage: not measured (enumeration confidence not-measured; provenance not-measured; root not applicable). Counts are unknown, not zero.",
      );
      expect(summary).toContain(
        "Capture gaps (not agent-performance findings): not measured.",
      );
      expect(summary).toContain(
        "Versions: not measured (unknown, not zero or absent).",
      );
      expect(summary).toContain("Candidates: not measured.");
      expect(summary).not.toContain("0 of 0");
    });

    it("renders Tool failures scorecard line with top 3 toolRows and plural tool calls", () => {
      const ledger = viewLedger({
        claims: [
          viewClaim("claim:tool-errors", "tool-errors", {
            toolCalls: 25,
            failedToolCalls: 7,
          }),
        ],
        toolRows: [
          { tool: "bash", calls: 10, errors: 4 },
          { tool: "read", calls: 8, errors: 2 },
          { tool: "write", calls: 4, errors: 1 },
          { tool: "edit", calls: 3, errors: 1 },
        ],
      });
      const summary = renderSummary(ledger);
      expect(summary).toContain(
        "Tool failures: 7 of 25 tool calls returned an error (bash x4, read x2, write x1).",
      );
    });

    it("renders Tool failures scorecard line with singular tool call and single tool error", () => {
      const ledger = viewLedger({
        claims: [
          viewClaim("claim:tool-errors", "tool-errors", {
            toolCalls: 1,
            failedToolCalls: 1,
          }),
        ],
        toolRows: [{ tool: "bash", calls: 1, errors: 1 }],
      });
      const summary = renderSummary(ledger);
      expect(summary).toContain(
        "Tool failures: 1 of 1 tool call returned an error (bash x1).",
      );
    });

    it("renders Tool failures scorecard line with zero errors without parenthesis", () => {
      const ledger = viewLedger({
        claims: [
          viewClaim("claim:tool-errors", "tool-errors", {
            toolCalls: 5,
            failedToolCalls: 0,
          }),
        ],
        toolRows: [],
      });
      const summary = renderSummary(ledger);
      expect(summary).toContain(
        "Tool failures: 0 of 5 tool calls returned an error.",
      );
      expect(summary).not.toContain(
        "Tool failures: 0 of 5 tool calls returned an error (",
      );
    });

    it("omits Tool failures scorecard line when tool-errors claim is absent", () => {
      const ledger = viewLedger({
        claims: [],
        toolRows: [{ tool: "bash", calls: 5, errors: 2 }],
      });
      const summary = renderSummary(ledger);
      expect(summary).not.toContain("Tool failures:");
    });

    it("omits Tool failures scorecard line when toolCalls is zero", () => {
      const ledger = viewLedger({
        claims: [
          viewClaim("claim:tool-errors", "tool-errors", {
            toolCalls: 0,
            failedToolCalls: 0,
          }),
        ],
        toolRows: [],
      });
      const summary = renderSummary(ledger);
      expect(summary).not.toContain("Tool failures:");
    });

    it("renders Error stops scorecard line with both highest rate and most stops cells", () => {
      const ledger = viewLedger({
        claims: [
          viewClaim("claim:error-stops", "error-stop-exposure", {
            errorStops: 5,
            turns: 20,
            topCell: "2026-10-01|gpt-4",
            topCellErrorStops: 3,
            topCellTurns: 6,
            busiestCell: "2026-10-02|claude",
            busiestCellErrorStops: 4,
            busiestCellTurns: 10,
          }),
        ],
      });
      const summary = renderSummary(ledger);
      expect(summary).toContain(
        "Error stops: 5 across 20 assistant turns. Highest rate: 2026-10-01|gpt-4 (3 of 6 turns). Most stops: 2026-10-02|claude (4 of 10 turns).",
      );
    });

    it("renders Error stops scorecard line with singular assistant turn and turn count", () => {
      const ledger = viewLedger({
        claims: [
          viewClaim("claim:error-stops", "error-stop-exposure", {
            errorStops: 1,
            turns: 1,
            topCell: "2026-10-01|gpt-4",
            topCellErrorStops: 1,
            topCellTurns: 1,
            busiestCell: "2026-10-01|gpt-4",
            busiestCellErrorStops: 1,
            busiestCellTurns: 1,
          }),
        ],
      });
      const summary = renderSummary(ledger);
      expect(summary).toContain(
        "Error stops: 1 across 1 assistant turn. Highest rate: 2026-10-01|gpt-4 (1 of 1 turn). Most stops: 2026-10-01|gpt-4 (1 of 1 turn).",
      );
    });

    it("renders Error stops scorecard line with only most stops when topCell is absent", () => {
      const ledger = viewLedger({
        claims: [
          viewClaim("claim:error-stops", "error-stop-exposure", {
            errorStops: 2,
            turns: 4,
            busiestCell: "2026-10-01|gpt-4",
            busiestCellErrorStops: 2,
            busiestCellTurns: 4,
          }),
        ],
      });
      const summary = renderSummary(ledger);
      expect(summary).toContain(
        "Error stops: 2 across 4 assistant turns. Most stops: 2026-10-01|gpt-4 (2 of 4 turns).",
      );
      expect(summary).not.toContain("Highest rate:");
    });

    it("renders Error stops scorecard line with base count only when no cells are named", () => {
      const ledger = viewLedger({
        claims: [
          viewClaim("claim:error-stops", "error-stop-exposure", {
            errorStops: 2,
            turns: 10,
          }),
        ],
      });
      const summary = renderSummary(ledger);
      expect(summary).toContain("Error stops: 2 across 10 assistant turns.");
      expect(summary).not.toContain("Highest rate:");
      expect(summary).not.toContain("Most stops:");
    });

    it("omits Error stops scorecard line when error-stop-exposure claim is absent", () => {
      const ledger = viewLedger({
        claims: [],
      });
      const summary = renderSummary(ledger);
      expect(summary).not.toContain("Error stops:");
    });

    it("omits Error stops scorecard line when errorStops is zero", () => {
      const ledger = viewLedger({
        claims: [
          viewClaim("claim:error-stops", "error-stop-exposure", {
            errorStops: 0,
            turns: 10,
          }),
        ],
      });
      const summary = renderSummary(ledger);
      expect(summary).not.toContain("Error stops:");
    });

    it("renders Outcome scorecard line for git source with plural commits, files, reverts and merges", () => {
      const ledger = viewLedger({
        outcome: {
          source: "git",
          branch: "feat/mcp-native-retrospective",
          commits: 4,
          revertCommits: 2,
          mergeCommits: 2,
          filesChanged: 8,
          insertions: 120,
          deletions: 45,
          windowFrom: "2026-10-01T00:00:00.000Z",
          windowTo: "2026-10-01T12:00:00.000Z",
        },
      });
      const summary = renderSummary(ledger);
      expect(summary).toContain(
        "Outcome: 4 commits in the session window from the session folder's repository, all branches, other repositories excluded (8 files changed, +120 -45), 2 reverts, 2 merge commits; branch now feat/mcp-native-retrospective.",
      );
    });

    it("renders Outcome scorecard line for git source with singular commit, file, revert and merge", () => {
      const ledger = viewLedger({
        outcome: {
          source: "git",
          branch: "main",
          commits: 1,
          revertCommits: 1,
          mergeCommits: 1,
          filesChanged: 1,
          insertions: 5,
          deletions: 2,
          windowFrom: "2026-10-01T00:00:00.000Z",
          windowTo: "2026-10-01T12:00:00.000Z",
        },
      });
      const summary = renderSummary(ledger);
      expect(summary).toContain(
        "Outcome: 1 commit in the session window from the session folder's repository, all branches, other repositories excluded (1 file changed, +5 -2), 1 revert, 1 merge commit; branch now main.",
      );
    });

    it("renders Outcome scorecard line for git source with zero reverts and merge commits", () => {
      const ledger = viewLedger({
        outcome: {
          source: "git",
          branch: "main",
          commits: 2,
          revertCommits: 0,
          mergeCommits: 0,
          filesChanged: 3,
          insertions: 50,
          deletions: 10,
          windowFrom: "2026-10-01T00:00:00.000Z",
          windowTo: "2026-10-01T12:00:00.000Z",
        },
      });
      const summary = renderSummary(ledger);
      expect(summary).toContain(
        "Outcome: 2 commits in the session window from the session folder's repository, all branches, other repositories excluded (3 files changed, +50 -10), 0 reverts, 0 merge commits; branch now main.",
      );
    });

    it("renders Outcome scorecard line for git source when branch is null as detached HEAD", () => {
      const ledger = viewLedger({
        outcome: {
          source: "git",
          branch: null,
          commits: 3,
          revertCommits: 0,
          mergeCommits: 1,
          filesChanged: 2,
          insertions: 25,
          deletions: 8,
          windowFrom: "2026-10-01T00:00:00.000Z",
          windowTo: "2026-10-01T12:00:00.000Z",
        },
      });
      const summary = renderSummary(ledger);
      expect(summary).toContain(
        "Outcome: 3 commits in the session window from the session folder's repository, all branches, other repositories excluded (2 files changed, +25 -8), 0 reverts, 1 merge commit; branch now detached HEAD.",
      );
    });

    it("renders Outcome scorecard line for unavailable source with each reason variant", () => {
      const reasons = [
        {
          reason: "folder-missing",
          expected: "Outcome: not measured (session folder missing).",
        },
        {
          reason: "not-a-repo",
          expected: "Outcome: not measured (not a git repository).",
        },
        {
          reason: "git-error",
          expected: "Outcome: not measured (git could not be read safely).",
        },
        {
          reason: "not-measured",
          expected: "Outcome: not measured (not measured for this run).",
        },
      ] as const;

      for (const { reason, expected } of reasons) {
        const ledger = viewLedger({
          outcome: { source: "unavailable", reason },
        });
        const summary = renderSummary(ledger);
        expect(summary).toContain(expected);
      }
    });

    it("renders scorecard lines in exact order (Guardrails, Cost, Tool failures, Error stops, AGS routing, Coverage, Outcome)", () => {
      const ledger = viewLedger({
        claims: [
          viewClaim("claim:perm", "permission-answers", {
            answers: 2,
            allow: 2,
            deny: 0,
            other: 0,
            targets: 1,
            maxPerTarget: 2,
            targetsAtLeast3: 0,
            askCalls: 0,
            abortedStops: 0,
            turns: 20,
          }),
          viewClaim("claim:cost", "cost-drivers", {
            turnsMain: 20,
            costCentsMain: 200,
            turnsOthers: 0,
            costCentsOthers: 0,
            cacheReadPerTurnMain: 10000,
            cacheReadPerTurnOthers: 0,
            compactionsMain: 0,
            postCompactionCacheReadPerTurnMain: 0,
            maxCacheReadMain: 10000,
            mainToolCalls: 10,
            mainReadCalls: 5,
            mainEditCalls: 3,
            mainBashCalls: 2,
            mainCoordinationCalls: 0,
            costCentsMainReads: 100,
            costCentsMainCoordination: 0,
          }),
          viewClaim("claim:tool-errors", "tool-errors", {
            toolCalls: 10,
            failedToolCalls: 2,
          }),
          viewClaim("claim:error-stops", "error-stop-exposure", {
            errorStops: 1,
            turns: 20,
            busiestCell: "2026-10-01|gpt-4",
            busiestCellErrorStops: 1,
            busiestCellTurns: 20,
          }),
          viewClaim("claim:routing", "routing-order", {
            lookupsMain: 1,
            lookupsOthers: 0,
            byFilesTotal: 1,
            byKeywordsTotal: 0,
            getSkillTotal: 0,
            agentsWithLookup: 1,
            agentsTotal: 1,
            editEpisodesMain: 3,
            unguardedEditsMain: 0,
            editEpisodesOthers: 0,
            unguardedEditsOthers: 0,
            overheadCalls: 0,
            hostSkillReadCalls: 0,
          }),
        ],
        toolRows: [{ tool: "bash", calls: 2, errors: 2 }],
        outcome: {
          source: "git",
          branch: "main",
          commits: 1,
          revertCommits: 0,
          mergeCommits: 0,
          filesChanged: 1,
          insertions: 10,
          deletions: 2,
          windowFrom: "2026-10-01T00:00:00.000Z",
          windowTo: "2026-10-01T12:00:00.000Z",
        },
      });

      const summary = renderSummary(ledger);
      const lines = summary.split("\n");
      const scoreIdx = lines.indexOf("## Scorecards");
      expect(scoreIdx).toBeGreaterThan(-1);

      expect(lines[scoreIdx + 1]).toContain("Guardrails:");
      expect(lines[scoreIdx + 2]).toContain("Cost:");
      expect(lines[scoreIdx + 3]).toBe(
        "Tool failures: 2 of 10 tool calls returned an error (bash x2).",
      );
      expect(lines[scoreIdx + 4]).toBe(
        "Error stops: 1 across 20 assistant turns. Most stops: 2026-10-01|gpt-4 (1 of 20 turns).",
      );
      expect(summary).toContain("AGS routing:");
      expect(summary).toContain("Edits:");
      expect(summary).toContain("Coverage:");
      expect(summary).toContain(
        "Outcome: 1 commit in the session window from the session folder's repository, all branches, other repositories excluded (1 file changed, +10 -2), 0 reverts, 0 merge commits; branch now main.",
      );
    });

    it("enforces 80-line ceiling and truncates lines exceeding 80", () => {
      const manyImprovements: LedgerImprovement[] = Array.from(
        { length: 30 },
        (_, i) => ({
          rule: "guardrail-answers",
          level: "act",
          destination: "permission-setup",
          audience: "manager",
          claimIds: [],
          evidence: [],
          values: {
            answers: 10 + i,
            allow: 5,
            deny: 5 + i,
            targetsAtLeast3: 1,
            per100Tenths: 100 + i,
          },
        }),
      );

      const ledger = viewLedger({
        improvements: manyImprovements,
      });
      const summary = renderSummary(ledger);
      const lines = summary.split("\n");
      expect(lines.length).toBeLessThanOrEqual(80);
      expect(Buffer.byteLength(summary, "utf8")).toBeLessThanOrEqual(8192);
    });

    it("does not output any skill names in the summary", () => {
      const ledger = viewLedger({
        label: "Session testing skill anonymity",
        claims: [
          viewClaim("claim:tool-errors", "tool-errors", {
            toolCalls: 5,
            failedToolCalls: 1,
          }),
          viewClaim("claim:error-stops", "error-stop-exposure", {
            errorStops: 1,
            turns: 10,
            busiestCell: "2026-10-01|gpt-4",
            busiestCellErrorStops: 1,
            busiestCellTurns: 10,
          }),
        ],
        toolRows: [{ tool: "bash", calls: 2, errors: 1 }],
        outcome: {
          source: "git",
          branch: "main",
          commits: 1,
          revertCommits: 0,
          mergeCommits: 0,
          filesChanged: 1,
          insertions: 5,
          deletions: 1,
          windowFrom: "2026-10-01T00:00:00.000Z",
          windowTo: "2026-10-01T12:00:00.000Z",
        },
      });
      const summary = renderSummary(ledger);
      expect(summary).not.toContain("common-best-practices");
      expect(summary).not.toContain("typescript-language");
      expect(summary).not.toContain("skill://");
    });
  });

  describe("contract v3.3 permission requests (Slice G3)", () => {
    it("omits Permission requests line when permissionRequests is null", () => {
      const ledger = viewLedger({ permissionRequests: null });
      const summary = renderSummary(ledger);
      expect(summary).not.toContain("Permission requests:");
      const lines = summary.split("\n");
      const guardIdx = lines.findIndex((l) => l.startsWith("Guardrails:"));
      expect(guardIdx).toBeGreaterThan(-1);
      expect(lines[guardIdx + 1]?.startsWith("Permission requests:")).toBe(
        false,
      );
    });

    it("renders the line with plural forms, top-3 tools, and top-5 programs", () => {
      const ledger = viewLedger({
        permissionRequests: {
          asked: 5,
          answered: 4,
          unanswered: 1,
          answeredWithoutRequest: 0,
          requestCountsBasis: "deduplicated-events",
          agentsAsked: 2,
          tools: [
            {
              name: "bash",
              asked: 4,
              allow: 3,
              deny: 1,
              other: 0,
              unanswered: 0,
            },
            {
              name: "read",
              asked: 1,
              allow: 0,
              deny: 0,
              other: 0,
              unanswered: 1,
            },
          ],
          programs: [
            {
              name: "git",
              asked: 3,
              allow: 2,
              deny: 1,
              other: 0,
              unanswered: 0,
            },
            {
              name: "curl",
              asked: 1,
              allow: 1,
              deny: 0,
              other: 0,
              unanswered: 0,
            },
          ],
          distinctPrograms: 2,
        },
        claims: [
          viewClaim(
            "claim:perm-req",
            "permission-requests" as unknown as Claim["template"],
            {
              asked: 5,
              answered: 4,
              unanswered: 1,
              answeredWithoutRequest: 0,
              agentsAsked: 2,
              allowed: 3,
              denied: 1,
              bashAsked: 4,
              distinctPrograms: 2,
              otherVerdict: 0,
            },
          ),
        ],
      });
      const summary = renderSummary(ledger);
      const lines = summary.split("\n");
      const guardIdx = lines.findIndex((l) => l.startsWith("Guardrails:"));
      expect(guardIdx).toBeGreaterThan(-1);
      const requestsLine = lines[guardIdx + 1] ?? "";
      expect(requestsLine).toMatch(
        /^Permission requests: 5 requests? from 2 agents/,
      );
      expect(requestsLine).toContain(
        "4 answered (3 requested allow, 1 requested deny, 0 other)",
      );
      expect(requestsLine).toContain(
        "request totals and tool/program breakdowns deduplicate actor+request identities across nodes",
      );
      expect(requestsLine).toContain(
        "earliest valid timestamped response supplies the category (ties keep the first observed)",
      );
      expect(requestsLine).toContain("1 unanswered");
      expect(requestsLine).toContain(
        "Permission-response totals separately count successful tool-call results",
      );
    });

    it("renders singular variants for 1 request and 1 agent", () => {
      const ledger = viewLedger({
        permissionRequests: {
          asked: 1,
          answered: 1,
          unanswered: 0,
          answeredWithoutRequest: 0,
          agentsAsked: 1,
          tools: [
            {
              name: "bash",
              asked: 1,
              allow: 1,
              deny: 0,
              other: 0,
              unanswered: 0,
            },
          ],
          programs: [
            {
              name: "git",
              asked: 1,
              allow: 1,
              deny: 0,
              other: 0,
              unanswered: 0,
            },
          ],
          distinctPrograms: 1,
        },
        claims: [
          viewClaim(
            "claim:perm-req",
            "permission-requests" as unknown as Claim["template"],
            {
              asked: 1,
              answered: 1,
              unanswered: 0,
              answeredWithoutRequest: 0,
              agentsAsked: 1,
              allowed: 1,
              denied: 0,
              bashAsked: 1,
              distinctPrograms: 1,
              otherVerdict: 0,
            },
          ),
        ],
      });
      const summary = renderSummary(ledger);
      const lines = summary.split("\n");
      const guardIdx = lines.findIndex((l) => l.startsWith("Guardrails:"));
      expect(guardIdx).toBeGreaterThan(-1);
      const singularLine = lines[guardIdx + 1] ?? "";
      expect(singularLine).toMatch(
        /^Permission requests: 1 request from 1 agent/,
      );
      expect(singularLine).toContain("bash 1");
      expect(singularLine).toContain("git 1");
    });

    it("renders zero plural variants when counts are zero", () => {
      const ledger = viewLedger({
        permissionRequests: {
          asked: 0,
          answered: 0,
          unanswered: 0,
          answeredWithoutRequest: 0,
          agentsAsked: 0,
          tools: [],
          programs: [],
          distinctPrograms: 0,
        },
        claims: [
          viewClaim(
            "claim:perm-req",
            "permission-requests" as unknown as Claim["template"],
            {
              asked: 0,
              answered: 0,
              unanswered: 0,
              answeredWithoutRequest: 0,
              agentsAsked: 0,
              allowed: 0,
              denied: 0,
              bashAsked: 0,
              distinctPrograms: 0,
              otherVerdict: 0,
            },
          ),
        ],
      });
      const summary = renderSummary(ledger);
      const lines = summary.split("\n");
      const guardIdx = lines.findIndex((l) => l.startsWith("Guardrails:"));
      expect(guardIdx).toBeGreaterThan(-1);
      const zeroLine = lines[guardIdx + 1] ?? "";
      expect(zeroLine).toMatch(
        /^Permission requests: 0 requests from 0 agents/,
      );
      expect(zeroLine).toMatch(/0 unanswered/);
      expect(zeroLine).not.toContain("By tool:");
      expect(zeroLine).not.toContain("Top programs:");
    });

    it("exposes permission request categories and separate response-attempt totals without claiming application", () => {
      const ledger = viewLedger({
        permissionRequests: {
          asked: 47,
          answered: 47,
          unanswered: 0,
          answeredWithoutRequest: 0,
          agentsAsked: 4,
          tools: [
            {
              name: "bash",
              asked: 47,
              allow: 5,
              deny: 1,
              other: 41,
              unanswered: 0,
            },
          ],
          programs: [],
          distinctPrograms: 0,
        },
        claims: [
          viewClaim(
            "claim:perm-req",
            "permission-requests" as unknown as Claim["template"],
            {
              asked: 47,
              answered: 47,
              unanswered: 0,
              answeredWithoutRequest: 0,
              agentsAsked: 4,
              allowed: 5,
              denied: 1,
              bashAsked: 47,
              distinctPrograms: 0,
              otherVerdict: 41,
            },
          ),
          viewClaim("claim:perm", "permission-answers", {
            answers: 47,
            allow: 5,
            deny: 1,
            targets: 4,
            maxPerTarget: 20,
            targetsAtLeast3: 3,
            askCalls: 0,
            abortedStops: 0,
            turns: 300,
          }),
        ],
        improvements: [
          {
            rule: "guardrail-answers",
            level: "act",
            destination: "permission-setup",
            audience: "manager",
            claimIds: ["claim:perm"],
            evidence: [],
            values: {
              answers: 47,
              allow: 5,
              deny: 1,
              targetsAtLeast3: 3,
              per100Tenths: 69,
            },
          },
        ],
      });

      const summary = renderSummary(ledger);
      const lines = summary.split("\n");
      const guardrailsLine =
        lines.find((l) => l.startsWith("Guardrails:")) ?? "";
      expect(guardrailsLine).toContain("41");
      expect(guardrailsLine).toMatch(/other/i);
      expect(guardrailsLine).toMatch(
        /not recorded|not verified|unknown|unverified/i,
      );

      const requestsLine =
        lines.find((l) => l.startsWith("Permission requests:")) ?? "";
      expect(requestsLine).toContain("47");
      expect(requestsLine).toContain("41");
      expect(requestsLine).toMatch(/other/i);
      expect(requestsLine).toMatch(/unanswered/i);
      expect(requestsLine).toMatch(
        /not recorded|not verified|unknown|unverified/i,
      );

      // Card must not report 0 other when the improvement carried no `other` value.
      const cardTitle =
        lines.find((line) => line.includes("Recorded permission responses:")) ??
        "";
      expect(cardTitle).toMatch(/\b47\b.*\b41\b.*other/);
    });

    it("keeps every unanswered request visible", () => {
      const ledger = viewLedger({
        permissionRequests: {
          asked: 19,
          answered: 0,
          unanswered: 19,
          answeredWithoutRequest: 0,
          agentsAsked: 2,
          tools: [
            {
              name: "bash",
              asked: 19,
              allow: 0,
              deny: 0,
              other: 0,
              unanswered: 19,
            },
          ],
          programs: [],
          distinctPrograms: 0,
        },
      });

      const requestsLine =
        renderSummary(ledger)
          .split("\n")
          .find((l) => l.startsWith("Permission requests:")) ?? "";
      expect(requestsLine).toMatch(/^Permission requests: 19 requests? from/);
      expect(requestsLine).toMatch(/19 unanswered/);
    });

    it("refuses a combined request total when the sources may overlap", () => {
      const ledger = viewLedger({
        permissionRequests: {
          asked: 2,
          answered: 2,
          unanswered: 0,
          answeredWithoutRequest: 0,
          agentsAsked: 1,
          tools: [
            {
              name: "bash",
              asked: 2,
              allow: 2,
              deny: 0,
              other: 0,
              unanswered: 0,
            },
          ],
          programs: [],
          distinctPrograms: 0,
          sources: { notifications: 1, toolApprovals: 1, joined: 0 },
          overlapUnresolved: true,
        },
      });

      const requestsLine =
        renderSummary(ledger)
          .split("\n")
          .find((l) => l.startsWith("Permission requests:")) ?? "";
      expect(requestsLine).toContain("no combined request total");
      expect(requestsLine).toContain("not distinct requests");
      expect(requestsLine).not.toContain("2 requests");
      expect(requestsLine).toContain("1 notification row");
      expect(requestsLine).toContain("1 tool-approval row");
      expect(requestsLine).toContain("0 joined by shared id");
      expect(requestsLine).toMatch(/may describe the same request/i);
      expect(requestsLine).toMatch(/may count one request twice/i);
      expect(requestsLine).not.toMatch(
        /^Permission requests: 2 requests? from/,
      );
    });

    it("omits By tool and Top programs sentences when the lists are empty", () => {
      const ledger = viewLedger({
        permissionRequests: {
          asked: 2,
          answered: 2,
          unanswered: 0,
          answeredWithoutRequest: 0,
          agentsAsked: 1,
          tools: [],
          programs: [],
          distinctPrograms: 0,
        },
        claims: [
          viewClaim(
            "claim:perm-req",
            "permission-requests" as unknown as Claim["template"],
            {
              asked: 2,
              answered: 2,
              unanswered: 0,
              answeredWithoutRequest: 0,
              agentsAsked: 1,
              allowed: 2,
              denied: 0,
              bashAsked: 0,
              distinctPrograms: 0,
              otherVerdict: 0,
            },
          ),
        ],
      });
      const summary = renderSummary(ledger);
      const lines = summary.split("\n");
      const guardIdx = lines.findIndex((l) => l.startsWith("Guardrails:"));
      expect(guardIdx).toBeGreaterThan(-1);
      const emptyListsLine = lines[guardIdx + 1] ?? "";
      expect(emptyListsLine).toMatch(
        /^Permission requests: 2 requests? from 1 agent/,
      );
      expect(emptyListsLine).not.toContain("By tool:");
      expect(emptyListsLine).not.toContain("Top programs:");
    });

    it("omits Top programs sentence when programs list is empty but tools list is present", () => {
      const ledger = viewLedger({
        permissionRequests: {
          asked: 1,
          answered: 1,
          unanswered: 0,
          answeredWithoutRequest: 0,
          agentsAsked: 1,
          tools: [
            {
              name: "edit",
              asked: 1,
              allow: 1,
              deny: 0,
              other: 0,
              unanswered: 0,
            },
          ],
          programs: [],
          distinctPrograms: 0,
        },
        claims: [
          viewClaim(
            "claim:perm-req",
            "permission-requests" as unknown as Claim["template"],
            {
              asked: 1,
              answered: 1,
              unanswered: 0,
              answeredWithoutRequest: 0,
              agentsAsked: 1,
              allowed: 1,
              denied: 0,
              bashAsked: 0,
              distinctPrograms: 0,
              otherVerdict: 0,
            },
          ),
        ],
      });
      const summary = renderSummary(ledger);
      const lines = summary.split("\n");
      const guardIdx = lines.findIndex((l) => l.startsWith("Guardrails:"));
      expect(guardIdx).toBeGreaterThan(-1);
      const toolsOnlyLine = lines[guardIdx + 1] ?? "";
      expect(toolsOnlyLine).toMatch(
        /^Permission requests: 1 request from 1 agent/,
      );
      expect(toolsOnlyLine).toContain("By tool: edit 1");
      expect(toolsOnlyLine).not.toContain("Top programs:");
    });

    it("enforces top-3 cap on tools and top-5 cap on programs", () => {
      const ledger = viewLedger({
        permissionRequests: {
          asked: 30,
          answered: 28,
          unanswered: 2,
          answeredWithoutRequest: 0,
          agentsAsked: 3,
          tools: [
            {
              name: "bash",
              asked: 10,
              allow: 8,
              deny: 2,
              other: 0,
              unanswered: 0,
            },
            {
              name: "edit",
              asked: 8,
              allow: 7,
              deny: 1,
              other: 0,
              unanswered: 0,
            },
            {
              name: "read",
              asked: 6,
              allow: 6,
              deny: 0,
              other: 0,
              unanswered: 0,
            },
            {
              name: "write",
              asked: 4,
              allow: 4,
              deny: 0,
              other: 0,
              unanswered: 0,
            },
            {
              name: "other",
              asked: 2,
              allow: 0,
              deny: 0,
              other: 0,
              unanswered: 2,
            },
          ],
          programs: [
            {
              name: "git",
              asked: 5,
              allow: 4,
              deny: 1,
              other: 0,
              unanswered: 0,
            },
            {
              name: "npm",
              asked: 4,
              allow: 3,
              deny: 1,
              other: 0,
              unanswered: 0,
            },
            {
              name: "cargo",
              asked: 3,
              allow: 2,
              deny: 1,
              other: 0,
              unanswered: 0,
            },
            {
              name: "python",
              asked: 2,
              allow: 1,
              deny: 1,
              other: 0,
              unanswered: 0,
            },
            {
              name: "sh",
              asked: 2,
              allow: 1,
              deny: 1,
              other: 0,
              unanswered: 0,
            },
            {
              name: "node",
              asked: 1,
              allow: 1,
              deny: 0,
              other: 0,
              unanswered: 0,
            },
            {
              name: "docker",
              asked: 1,
              allow: 0,
              deny: 1,
              other: 0,
              unanswered: 0,
            },
          ],
          distinctPrograms: 7,
        },
        claims: [
          viewClaim(
            "claim:perm-req",
            "permission-requests" as unknown as Claim["template"],
            {
              asked: 30,
              answered: 28,
              unanswered: 2,
              answeredWithoutRequest: 0,
              agentsAsked: 3,
              allowed: 25,
              denied: 3,
              bashAsked: 18,
              distinctPrograms: 7,
              otherVerdict: 0,
            },
          ),
        ],
      });
      const summary = renderSummary(ledger);
      const lines = summary.split("\n");
      const guardIdx = lines.findIndex((l) => l.startsWith("Guardrails:"));
      expect(guardIdx).toBeGreaterThan(-1);
      const cappedLine = lines[guardIdx + 1] ?? "";
      expect(cappedLine).toMatch(
        /^Permission requests: 30 requests from 3 agents/,
      );
      expect(cappedLine).toMatch(/2 unanswered/);
      expect(cappedLine).toContain("bash 10");
      expect(cappedLine).toContain("edit 8");
      expect(cappedLine).toContain("read 6");
      expect(cappedLine).toContain("git 5");
      expect(cappedLine).toContain("sh 2");
      expect(lines[guardIdx + 1]).not.toContain("write 4");
      expect(lines[guardIdx + 1]).not.toContain("other 2");
      expect(lines[guardIdx + 1]).not.toContain("node 1");
      expect(lines[guardIdx + 1]).not.toContain("docker 1");
    });

    it("never outputs command text, arguments, or file paths anywhere in summary", () => {
      const ledger = viewLedger({
        permissionRequests: {
          asked: 2,
          answered: 2,
          unanswered: 0,
          answeredWithoutRequest: 0,
          agentsAsked: 1,
          tools: [
            {
              name: "bash",
              asked: 2,
              allow: 1,
              deny: 1,
              other: 0,
              unanswered: 0,
            },
          ],
          programs: [
            {
              name: "sed",
              asked: 2,
              allow: 1,
              deny: 1,
              other: 0,
              unanswered: 0,
            },
          ],
          distinctPrograms: 1,
        },
      });
      const summary = renderSummary(ledger);
      expect(summary).not.toContain("Command:");
      expect(summary).not.toContain("rm -rf");
      expect(summary).not.toContain("/Users/");
      expect(summary).not.toContain("/secret/");
      expect(summary).not.toContain("sk-test-123");
      expect(summary).toMatch(
        /^Permission requests: 2 requests? from 1 agent/m,
      );
      expect(summary).toContain("bash 2");
      expect(summary).toContain("sed 2");
    });

    it("falls back to ledger.permissionRequests values when permission-requests claim is absent", () => {
      const ledger = viewLedger({
        claims: [],
        permissionRequests: {
          asked: 3,
          answered: 2,
          unanswered: 1,
          answeredWithoutRequest: 0,
          agentsAsked: 2,
          tools: [
            {
              name: "bash",
              asked: 2,
              allow: 1,
              deny: 1,
              other: 0,
              unanswered: 0,
            },
            {
              name: "read",
              asked: 1,
              allow: 0,
              deny: 0,
              other: 0,
              unanswered: 1,
            },
          ],
          programs: [
            {
              name: "git",
              asked: 2,
              allow: 1,
              deny: 1,
              other: 0,
              unanswered: 0,
            },
          ],
          distinctPrograms: 1,
        },
      });
      const summary = renderSummary(ledger);
      const lines = summary.split("\n");
      const guardIdx = lines.findIndex((l) => l.startsWith("Guardrails:"));
      expect(guardIdx).toBeGreaterThan(-1);
      const fallbackLine = lines[guardIdx + 1] ?? "";
      expect(fallbackLine).toMatch(
        /^Permission requests: 3 requests from 2 agents/,
      );
      expect(fallbackLine).toContain("bash 2, read 1");
      expect(fallbackLine).toMatch(/1 unanswered/);
    });
  });
});

describe("question forms in summary.md", () => {
  function formsPart(overrides: {
    state?: "measured" | "not-measured";
    total?: number;
    answered?: number;
    cancelled?: number;
    unreadable?: number;
  }) {
    const total = overrides.total ?? 39;
    return {
      state: overrides.state ?? ("measured" as const),
      counts: {
        total,
        answered: overrides.answered ?? 23,
        cancelled: overrides.cancelled ?? 16,
        unreadable: overrides.unreadable ?? 0,
      },
      items: [],
      itemsOmitted: 0,
    };
  }

  const COMPLETE_COVERAGE: Ledger["evidenceCoverage"] = {
    root: "unverified-root",
    confidence: "complete",
    provenance: "observed-native",
    known: true,
    state: "complete",
    descendants: {
      created: 0,
      read: 0,
      gapped: 0,
      unlinked: 0,
      restricted: 0,
      unavailable: 0,
      missing: 0,
      remote: 0,
    },
    hostAgents: {
      created: 0,
      read: 0,
      gapped: 0,
      source: "call-count",
      truncated: false,
    },
    partialReasons: [],
    captureFailures: {
      restrictedActors: 0,
      unavailableActors: 0,
      missingActors: 0,
      remoteActors: 0,
      unlinkedActors: 0,
      truncatedHostInventory: false,
      skippedLines: 0,
    },
  };

  it("writes the counts line after Decisions and states what the count does not cover", () => {
    const summary = renderSummary(
      viewLedger({
        questionForms: {
          ...formsPart({}),
          project: { id: "a".repeat(64), name: "PROJECT-MARKER" },
          items: [
            {
              at: null,
              node: 0,
              status: "answered" as const,
              openSeconds: null,
              text: "included" as const,
              questions: [
                {
                  key: "field",
                  question: "QUESTION-MARKER",
                  options: [
                    {
                      label: "OPTION-MARKER",
                      preselected: false,
                      recommended: false,
                      chosen: true,
                    },
                  ],
                  typed: "ANSWER-MARKER",
                  shortened: false,
                },
              ],
            },
          ],
        },
        evidenceCoverage: COMPLETE_COVERAGE,
      }),
    );
    expect(summary).toContain("39 question forms: 23 answered, 16 cancelled.");
    expect(summary).toContain(
      "- This summary shows no question or answer text.",
    );
    const lines = summary.split("\n");
    const limitsLine = lines.findIndex((line) => line === "## Limits");
    const questionLimitsLine = lines.findIndex((line) =>
      line.startsWith("- Question forms leave out"),
    );
    expect(questionLimitsLine).toBeGreaterThan(limitsLine);
    expect(lines[questionLimitsLine + 1]).toBe(
      "- This summary shows no question or answer text.",
    );
    expect(summary).toContain(
      "- Question forms leave out sessions nobody prepared",
    );
    expect(summary).not.toContain("This count may be incomplete");
    expect(summary).not.toContain("PROJECT-MARKER");
    expect(summary).not.toContain("QUESTION-MARKER");
    expect(summary).not.toContain("OPTION-MARKER");
    expect(summary).not.toContain("ANSWER-MARKER");
    const decisionsLine = summary
      .split("\n")
      .findIndex((entry) => entry.startsWith("Decisions"));
    const formsLine = summary
      .split("\n")
      .findIndex((entry) => entry.startsWith("39 question forms"));
    expect(formsLine).toBeGreaterThan(decisionsLine);
  });

  it("shows one form, no forms and unreadable forms as the same shared wording", () => {
    const one = renderSummary(
      viewLedger({
        questionForms: formsPart({ total: 1, answered: 1, cancelled: 0 }),
        evidenceCoverage: COMPLETE_COVERAGE,
      }),
    );
    expect(one).toContain("1 question form: 1 answered, 0 cancelled.");

    const none = renderSummary(
      viewLedger({
        questionForms: formsPart({ total: 0, answered: 0, cancelled: 0 }),
        evidenceCoverage: COMPLETE_COVERAGE,
      }),
    );
    expect(none).toContain("No question forms.");

    const unreadable = renderSummary(
      viewLedger({
        questionForms: formsPart({
          total: 41,
          answered: 23,
          cancelled: 16,
          unreadable: 2,
        }),
        evidenceCoverage: COMPLETE_COVERAGE,
      }),
    );
    expect(unreadable).toContain(", 2 not readable.");
  });

  it("never reports an unmeasured or older record as zero", () => {
    const notMeasured = renderSummary(
      viewLedger({ questionForms: formsPart({ state: "not-measured" }) }),
    );
    expect(notMeasured).toContain("Question forms: not measured.");
    expect(notMeasured).toContain("- Question forms leave out");

    const notRecorded = renderSummary(viewLedger());
    expect(notRecorded).toContain("Question forms: not recorded.");
    expect(notRecorded).toContain("- Question forms leave out");
    expect(notRecorded).not.toContain("0 answered");
  });

  it("marks a measured count as possibly incomplete only when reading was partial", () => {
    const missingCoverage = renderSummary(
      viewLedger({ questionForms: formsPart({}) }),
    );
    expect(missingCoverage).toContain(
      "This count may be incomplete, because not everything was read.",
    );

    const partial = renderSummary(
      viewLedger({
        questionForms: formsPart({}),
        evidenceCoverage: {
          ...COMPLETE_COVERAGE,
          partialReasons: ["time-ceiling"],
        },
      }),
    );
    expect(partial).toContain(
      "This count may be incomplete, because not everything was read.",
    );

    const unmeasuredPartial = renderSummary(
      viewLedger({
        questionForms: formsPart({ state: "not-measured" }),
        evidenceCoverage: {
          ...COMPLETE_COVERAGE,
          partialReasons: ["time-ceiling"],
        },
      }),
    );
    expect(unmeasuredPartial).not.toContain("This count may be incomplete");
  });

  it("names the newer consent for question forms, and keeps the old words without it", () => {
    const counted = {
      state: "not-measured" as const,
      sessionsNotMeasured: 2,
      counts: { total: 0, answered: 0, cancelled: 0, unreadable: 0 },
      items: [],
      itemsOmitted: 0,
    };
    const needsConsent = renderSummary(
      viewLedger({
        questionForms: { ...counted, reason: "needs-consent" },
      }),
    );
    expect(needsConsent).toContain(
      "Question forms: not measured (needs the new consent text; run ags retrospective enable).",
    );

    const plain = renderSummary(viewLedger({ questionForms: counted }));
    expect(plain).toContain("Question forms: not measured.");
    expect(plain).not.toContain("needs the new consent text");
  });

  it("keeps the 80-line and 8,192-byte summary budget with both sides", () => {
    const summary = renderSummary(
      viewLedger({
        questionForms: formsPart({}),
        evidenceCoverage: COMPLETE_COVERAGE,
        inventory: {
          provenance: "declared-user",
          known: true,
          expected: 18,
          linked: 18,
          read: 18,
          missing: 0,
          restricted: 0,
          unavailable: 0,
          remote: 0,
          unlinked: 5,
          actors: [],
        },
        versions: {
          state: "measured",
          collectionMode: "native-files",
          server: null,
          workflows: [{ id: "build", version: null }],
          skills: [],
          tools: [{ id: "read", version: "1.0.0" }],
        },
      }),
    );
    expect(summary.split("\n").length).toBeLessThanOrEqual(80);
    expect(Buffer.byteLength(summary, "utf8")).toBeLessThanOrEqual(8192);
    expect(summary).toContain("39 question forms: 23 answered, 16 cancelled");
    expect(summary).toContain("Tree:");
  });

  it("keeps the same budget when everything of both sides is in one record", () => {
    // Every provider key of the closed list, so the section is at its longest.
    const providers = [
      "anthropic",
      "openai",
      "openai-codex",
      "google",
      "google-antigravity",
      "antigravity",
      "xai",
      "openrouter",
      "deepseek",
      "mistral",
      "groq",
      "amazon-bedrock",
      "azure",
      "ollama",
      "other",
    ];
    const summary = renderSummary(
      viewLedger({
        questionForms: formsPart({
          total: 1200,
          answered: 1000,
          cancelled: 200,
          unreadable: 2,
        }),
        evidenceCoverage: COMPLETE_COVERAGE,
        inventory: {
          provenance: "declared-user",
          known: true,
          expected: 18,
          linked: 18,
          read: 18,
          missing: 0,
          restricted: 0,
          unavailable: 0,
          remote: 0,
          unlinked: 5,
          actors: [],
        },
        versions: {
          state: "measured",
          collectionMode: "native-files",
          server: null,
          workflows: [{ id: "build", version: null }],
          skills: [],
          tools: [{ id: "read", version: "1.0.0" }],
        },
        signals: {
          prompts: {
            state: "measured",
            typedPrompts: 1200,
            goAheadPrompts: 700,
            corrections: 40,
          },
          finishChecks: {
            state: "measured",
            passed: 300,
            reminded: 200,
            notVerified: 100,
            last: "reminded",
          },
        },
        decisions: {
          total: 1200,
          byBasis: { rule: 1000, defaultPendingReview: 200 },
          byImpact: {
            high: { rule: 100, defaultPendingReview: 100 },
            medium: { rule: 400, defaultPendingReview: 100 },
            low: { rule: 500, defaultPendingReview: 0 },
          },
          irreversible: 100,
          rejected: 200,
          unconfirmed: 100,
          unmeasuredEvalDecisions: 3,
        },
        claims: [
          viewClaim("claim:perm", "permission-answers", {
            turns: 5000,
            answers: 4000,
            allow: 3000,
            deny: 500,
            other: 500,
            failed: 200,
            resultMissing: 100,
            askCalls: 700,
            abortedStops: 300,
            targetsAtLeast3: 200,
          }),
          viewClaim("claim:cost", "cost-drivers", {
            turnsMain: 4000,
            compactionsMain: 200,
            contextReductionsMain: 300,
            costCentsMain: 12345,
          }),
        ],
        permissionRequests: {
          asked: 4000,
          answered: 3900,
          unanswered: 100,
          answeredWithoutRequest: 0,
          requestCountsBasis: "deduplicated-events",
          agentsAsked: 400,
          tools: [],
          programs: [],
          distinctPrograms: 0,
          sources: { notifications: 3000, toolApprovals: 1000, joined: 500 },
          approvers: { local: 2000, extension: 1500, unknown: 500 },
          overlapUnresolved: true,
        },
        permissionFriction: {
          requests: 4000,
          answered: 3900,
          unanswered: 100,
          repeatedRequests: 0,
          overlapUnresolved: true,
          humanAnswers: null,
          orchestratorAnswers: null,
          waitMs: null,
          waitMeasuredRequests: 0,
          coverage: "complete",
          limitations: [],
          byAgent: [],
          byTool: [],
        },
        providerFailures: providers.map((provider) => ({
          provider,
          turns: 1000,
          errorStops: 1000,
          abortedStops: 1000,
        })),
        providerFailuresTruncated: true,
        providerFailuresUnattributedTurns: 1000,
        agents: [
          {
            label: "main",
            kind: "editing",
            turns: 1000,
            costCents: 10000,
            compactions: 100,
            cacheReadPerTurn: 1000,
            errorStops: 100,
            toolCalls: 1000,
            toolErrors: 100,
            editCalls: 100,
            bashCalls: 0,
            readCalls: 100,
            agsLookups: 100,
            permissionAnswers: 100,
            model: "anthropic/model-a",
          },
          {
            label: "worker-1",
            kind: "commands-only",
            editsMeasured: false,
            turns: 1000,
            costCents: 10000,
            compactions: 100,
            cacheReadPerTurn: 1000,
            errorStops: 100,
            toolCalls: 1000,
            toolErrors: 100,
            editCalls: 0,
            bashCalls: 100,
            readCalls: 0,
            agsLookups: 100,
            permissionAnswers: 100,
            model: "openai/codex",
          },
          {
            label: "worker-2",
            kind: "read-only",
            turns: 1000,
            costCents: 10000,
            compactions: 100,
            cacheReadPerTurn: 1000,
            errorStops: 100,
            toolCalls: 1000,
            toolErrors: 100,
            editCalls: 0,
            bashCalls: 0,
            readCalls: 1000,
            agsLookups: 100,
            permissionAnswers: 100,
            model: "anthropic/model-b",
          },
        ],
      }),
    );
    const lines = summary.split("\n");
    // Both sections and every count of ours are present before the budget is read.
    expect(summary).toContain("1200 question forms: ");
    expect(summary).toContain("Provider stops");
    expect(summary).toMatch(/^## Limits$/m);
    expect(summary).toContain("1200 typed, 700 go-ahead, 40 corrections");
    expect(summary).toContain("300 passed, 200 reminded, 100 not verified");
    expect(lines.length).toBeLessThanOrEqual(80);
    expect(Buffer.byteLength(summary, "utf8")).toBeLessThanOrEqual(8192);
  });
});
