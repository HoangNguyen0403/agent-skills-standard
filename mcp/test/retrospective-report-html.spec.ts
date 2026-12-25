import { describe, expect, it } from "vitest";
import type { LedgerImprovement } from "../src/retrospective/improvements";
import type { Claim, Ledger, LedgerAgent } from "../src/retrospective/ledger";
import type { QuestionFormItem } from "../src/retrospective/question-forms";
import type { ReportContext, SessionRates } from "../src/retrospective/trend";
import {
  escapeHtml,
  formatMoney,
  formatOpenSeconds,
  formatRate,
  formatTokensK,
  plural,
} from "../src/retrospective/views/format";
import {
  formatTokensCompact,
  type LedgerDay,
  type LedgerFolder,
  type LedgerLookups,
  type LedgerModel,
  type LedgerOutcome,
  type LedgerPermissionCommand,
  type LedgerPermissionRequests,
  type LedgerToolRow,
  renderReportHtml,
} from "../src/retrospective/views/report-html";

const BASE_SCOPE = {
  nodes: [{ hostId: "local", sessionId: "main" }],
  from: "2026-10-01T10:00:00.000Z",
  to: "2026-10-01T11:00:00.000Z",
};

function createClaim(
  template: Claim["template"],
  values: Record<string, number | string>,
): Claim {
  return {
    id: `c_${template}`,
    type: "observation",
    template,
    values,
    scope: BASE_SCOPE,
    coverage: "complete",
    supporting: [],
    contradicting: [],
    basedOn: [],
  };
}

function createLedgerFixture(
  overrides: Partial<Ledger> & {
    label?: string | null;
    models?: LedgerModel[];
    days?: LedgerDay[];
    toolRows?: LedgerToolRow[];
    outcome?: LedgerOutcome;
    folder?: LedgerFolder | null;
    lookups?: LedgerLookups | null;
    permissionRequests?: LedgerPermissionRequests | null;
  } = {},
): Ledger {
  const coverageClaim = overrides.claims?.find(
    (claim) => claim.template === "coverage",
  );
  const agentsCreated =
    typeof coverageClaim?.values.agentsCreated === "number"
      ? coverageClaim.values.agentsCreated
      : 0;
  const agentsRead =
    typeof coverageClaim?.values.agentsRead === "number"
      ? coverageClaim.values.agentsRead
      : 0;
  return {
    schemaVersion: 2,
    cutoff: "2026-10-01T12:00:00.000Z",
    session: "01a167e1",
    label: null,
    models: [],
    days: [],
    toolRows: [],
    outcome: { source: "unavailable", reason: "not-measured" },
    evidenceMode: "native-files",
    rootVerification: "unverified-root",
    coverage: "complete",
    counts: {
      sessions: 1,
      fullyRead: 1,
      skippedLines: 0,
      agentsCreated: 0,
      sessionsLinked: 1,
      unlinkedAgents: 0,
    },
    skillUsage: null,
    hostSkills: null,
    cells: [],
    agents: [],
    treeCoverage: {
      state: agentsCreated > agentsRead ? "partial" : "complete",
      agentsCreated,
      agentsRead,
      unlinked: Math.max(0, agentsCreated - agentsRead),
      task: { created: agentsCreated, read: agentsRead },
      hostAgents: {
        created: 0,
        read: 0,
        source: "call-count",
        truncated: false,
      },
    },
    activity: null,
    failureRuns: null,
    time: null,
    decisions: null,
    otherAgents: null,
    improvements: [],
    claims: [],
    evidence: {},
    permissionRequests: null,
    ...overrides,
  } as unknown as Ledger;
}

function lookupFixture(options: {
  calls: number;
  noMatch?: number;
  unrecorded?: number;
  distinct?: number;
}): LedgerLookups {
  return {
    tools: [
      "load_skills_for_files",
      "load_skills_for_keywords",
      "get_skill",
      "get_workflow",
      "get_category_guide",
    ].map((tool) => ({
      tool,
      calls: tool === "load_skills_for_files" ? options.calls : 0,
      noMatchCalls:
        tool === "load_skills_for_files" ? (options.noMatch ?? 0) : 0,
      errorCalls: 0,
      bodiesReturned: 0,
      reusedBodies: 0,
      mainCalls: tool === "load_skills_for_files" ? options.calls : 0,
      workerCalls: 0,
      unrecordedCalls:
        tool === "load_skills_for_files" ? (options.unrecorded ?? 0) : 0,
    })),
    skills: [],
    distinctSkills: options.distinct ?? 0,
    otherSkillReturns: 0,
    unvalidatedReturns: 0,
    capped: false,
  };
}

const COMPLETE_EVIDENCE: NonNullable<Ledger["evidenceCoverage"]> = {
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

function permissionSection(markup: string): string {
  const start = markup.indexOf("<h3>Permission requests</h3>");
  if (start < 0) return "";
  const end = markup.indexOf("<h3>Outcome</h3>", start);
  return markup.slice(start, end < 0 ? undefined : end);
}

describe("format helpers", () => {
  it("plural handles standard nouns and custom irregular plurals", () => {
    expect(plural(1, "apple")).toBe("1 apple");
    expect(plural(2, "apple")).toBe("2 apples");
    expect(plural(0, "apple")).toBe("0 apples");
    expect(plural(1, "child", "children")).toBe("1 child");
    expect(plural(3, "child", "children")).toBe("3 children");
  });

  it("formatMoney formats cents to dollars", () => {
    expect(formatMoney(0)).toBe("$0.00");
    expect(formatMoney(1234)).toBe("$12.34");
    expect(formatMoney(50)).toBe("$0.50");
    expect(formatMoney(5000)).toBe("$50.00");
  });

  it("formatTokensK rounds to thousands with k suffix", () => {
    expect(formatTokensK(0)).toBe("0k");
    expect(formatTokensK(999)).toBe("1k");
    expect(formatTokensK(12345)).toBe("12k");
    expect(formatTokensK(50000)).toBe("50k");
  });

  it("formatRate divides tenths by 10 with 1 decimal place", () => {
    expect(formatRate(0)).toBe("0.0");
    expect(formatRate(15)).toBe("1.5");
    expect(formatRate(100)).toBe("10.0");
  });

  it("escapeHtml replaces &, <, >, \", and '", () => {
    expect(escapeHtml("a & b")).toBe("a &amp; b");
    expect(escapeHtml("<tag>")).toBe("&lt;tag&gt;");
    expect(escapeHtml('"quote"')).toBe("&quot;quote&quot;");
    expect(escapeHtml("it's")).toBe("it&#39;s");
  });

  it("formatTokensCompact formats numbers into compact k and M strings", () => {
    expect(formatTokensCompact(0)).toBe("0");
    expect(formatTokensCompact(-5)).toBe("0");
    expect(formatTokensCompact(500)).toBe("500");
    expect(formatTokensCompact(1000)).toBe("1k");
    expect(formatTokensCompact(1500)).toBe("1.5k");
    expect(formatTokensCompact(456000)).toBe("456k");
    expect(formatTokensCompact(12300000)).toBe("12.3M");
  });
});

describe("renderReportHtml", () => {
  it("renders observed provider stops separately from agent performance with cap and attribution notes", () => {
    const html = renderReportHtml(
      createLedgerFixture({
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

    expect(html).toContain(
      "Provider stops (observed; not agent performance): anthropic 2 error/1 aborted in 4 turns.",
    );
    expect(html).toContain("3 assistant turns had no provider attribution");
    expect(html).toContain("capped at 20");
    expect(html).toContain("not attributed to the agents that used them");
  });

  it("shows provider truncation coverage even when no provider row survives", () => {
    const html = renderReportHtml(
      createLedgerFixture({
        providerFailures: [],
        providerFailuresTruncated: true,
      }),
    );

    expect(html).toContain("Provider stops");
    expect(html).toContain(
      "provider list capped at 20; later providers omitted",
    );
    expect(html).toContain("no retained provider rows");
  });

  it("labels agent kinds by what was observed, including unknown edits for codex", () => {
    const agent = {
      label: "worker-1",
      kind: "commands-only" as const,
      editsMeasured: false,
      turns: 1,
      costCents: 0,
      compactions: 0,
      cacheReadPerTurn: 0,
      errorStops: 0,
      toolCalls: 1,
      toolErrors: 0,
      editCalls: 0,
      bashCalls: 1,
      readCalls: 0,
      agsLookups: 0,
      permissionAnswers: 0,
      model: "anthropic/model-a",
      activeSeconds: null,
    };
    const html = renderReportHtml(
      createLedgerFixture({
        agents: [
          agent,
          {
            ...agent,
            label: "worker-2",
            kind: "editing",
            editsMeasured: undefined,
          },
          {
            ...agent,
            label: "worker-3",
            kind: "read-only",
            editsMeasured: undefined,
          },
        ],
      }),
    );

    expect(html).toContain("shell calls; edits unknown");
    expect(html).toContain("edit or write calls observed");
    expect(html).toContain("no edit or shell calls observed");
    expect(html).toContain("<th>Successful permission responses</th>");
  });

  it("labels successful permission responses separately from attempts", () => {
    const html = renderReportHtml(
      createLedgerFixture({
        claims: [
          createClaim("permission-answers", {
            answers: 4,
            allow: 3,
            deny: 1,
            other: 0,
            askCalls: 0,
            abortedStops: 0,
            targetsAtLeast3: 0,
            turns: 10,
            failed: 2,
            resultMissing: 1,
          }),
        ],
        improvements: [
          {
            rule: "guardrail-answers",
            level: "act",
            destination: "permission-setup",
            audience: "manager",
            claimIds: ["c_permission-answers"],
            evidence: [],
            values: {
              answers: 4,
              allow: 3,
              deny: 1,
              targetsAtLeast3: 0,
              per100Tenths: 40,
            },
          },
        ],
      }),
    );

    expect(html).toContain("Recorded permission responses: 4");
    expect(html).toContain("successful permission responses per 100 turns");
    // The tile still counts every observed attempt, including failures.
    expect(html).toContain("Permission response attempts</span><b>7</b>");
    expect(html).not.toContain("Permission response attempts: 4");
  });

  it("shows failed permission answers in the permission tile", () => {
    const html = renderReportHtml(
      createLedgerFixture({
        claims: [
          createClaim("permission-answers", {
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

    expect(html).toContain("2 failed");
  });

  it("separates request sources and approver channels in the permission section", () => {
    const html = renderReportHtml(
      createLedgerFixture({
        permissionRequests: {
          asked: 2,
          answered: 2,
          unanswered: 0,
          answeredWithoutRequest: 0,
          agentsAsked: 1,
          tools: [],
          programs: [],
          distinctPrograms: 0,
          commands: [],
          distinctCommands: 0,
          commandsOmitted: 0,
          sources: { notifications: 1, toolApprovals: 1, joined: 1 },
          approvers: { local: 1, extension: 1, unknown: 0 },
        },
      }),
    );

    expect(html).toContain(
      "Raw-observation request sources: 1 notification row, 1 tool-approval row, 1 joined by shared id.",
    );
    expect(html).toContain(
      "Raw-observation approvers: 1 local, 1 extension, 0 unknown.",
    );

    const deduplicated = renderReportHtml(
      createLedgerFixture({
        permissionRequests: {
          asked: 2,
          answered: 2,
          unanswered: 0,
          answeredWithoutRequest: 0,
          agentsAsked: 1,
          tools: [],
          programs: [],
          distinctPrograms: 0,
          commands: [],
          distinctCommands: 0,
          commandsOmitted: 0,
          requestCountsBasis: "deduplicated-events",
          sources: { notifications: 1, toolApprovals: 1, joined: 1 },
          approvers: { local: 1, extension: 1, unknown: 0 },
        },
      }),
    );
    expect(deduplicated).toContain(
      "Request sources: 1 notification row, 1 tool-approval row, 1 joined by shared id.",
    );
    expect(deduplicated).toContain(
      "Approvers: 1 local, 1 extension, 0 unknown.",
    );
    expect(deduplicated).not.toContain("Raw-observation request sources");
  });

  it("refuses a combined request total when the sources may overlap", () => {
    const html = renderReportHtml(
      createLedgerFixture({
        permissionRequests: {
          asked: 2,
          answered: 2,
          unanswered: 0,
          answeredWithoutRequest: 0,
          agentsAsked: 1,
          tools: [],
          programs: [],
          distinctPrograms: 0,
          commands: [],
          distinctCommands: 0,
          commandsOmitted: 0,
          sources: { notifications: 1, toolApprovals: 1, joined: 0 },
          overlapUnresolved: true,
        },
      }),
    );

    expect(html).toContain("no combined request total");
    expect(html).toContain("Identity rows (not distinct requests)");
    expect(html).not.toContain("2 requests");
    expect(html).toContain("1 notification row");
    expect(html).toContain("1 tool-approval row");
    expect(html).toContain("0 joined by shared id");
    expect(html).toMatch(/may describe the same request/i);
    expect(html).toMatch(/may count one request twice/i);
    expect(html).not.toMatch(/<p>2 requests? from 1 agent/);
  });

  it("does not sum permission waits or count overlap in the nav when rows may repeat", () => {
    const html = renderReportHtml(
      createLedgerFixture({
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

    expect(html).toContain("repeats and wait time are not assessed");
    expect(html).toContain(
      "wait: not assessed (permission rows may be the same request)",
    );
    expect(html).not.toContain("2000 ms");
    expect(html).not.toContain("2 measured requests");
    expect(html).not.toContain("Friction (2)");
    expect(html).toContain(
      "Not assessed: permission rows may be the same request",
    );
    expect(html).not.toContain("2 matched pairs");
  });

  it("renders context reductions separately from full compactions", () => {
    const html = renderReportHtml(
      createLedgerFixture({
        claims: [
          createClaim("cost-drivers", {
            turnsMain: 10,
            compactionsMain: 1,
            contextReductionsMain: 2,
          }),
        ],
      }),
    );

    expect(html).toContain(
      "<td>Context reductions (not full compactions)</td><td>2</td>",
    );
  });

  it("takes the worker context-reduction total from the aggregate, not the capped roster", () => {
    const html = renderReportHtml(
      createLedgerFixture({
        claims: [
          createClaim("cost-drivers", {
            turnsMain: 10,
            compactionsMain: 1,
            contextReductionsMain: 0,
            contextReductionsOthers: 7,
          }),
        ],
      }),
    );

    expect(html).toContain(
      "<td>Context reductions (not full compactions)</td><td>0</td><td>7</td>",
    );
  });

  it("leads partial coverage warning with session read counts without claiming unread reasons", () => {
    const partial = renderReportHtml(
      createLedgerFixture({
        coverage: "partial",
        claims: [
          createClaim("coverage", {
            agentsCreated: 22,
            agentsRead: 17,
            sessions: 18,
            fullyRead: 17,
            skippedLines: 0,
          }),
        ],
      }),
    );
    expect(partial).toContain(
      "<strong>Coverage warning:</strong> evidence coverage is partial; no session-file delegation completeness is claimed. 17 of 18 sessions fully read; 0 lines skipped. Why the rest were not fully read is not recorded.",
    );
    expect(partial).not.toContain("18 sessions read in full");

    const skipped = renderReportHtml(
      createLedgerFixture({
        coverage: "partial",
        claims: [
          createClaim("coverage", {
            agentsCreated: 22,
            agentsRead: 17,
            sessions: 18,
            fullyRead: 17,
            skippedLines: 5,
          }),
        ],
      }),
    );
    expect(skipped).toContain("17 of 18 sessions fully read; 5 lines skipped.");
    expect(skipped).not.toContain(
      "Why the rest were not fully read is not recorded.",
    );

    const partialRoster = renderReportHtml(
      createLedgerFixture({
        coverage: "partial",
        claims: [
          createClaim("coverage", {
            sessions: 18,
            fullyRead: 17,
            skippedLines: 0,
          }),
        ],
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
      "<strong>Coverage warning:</strong> evidence coverage is partial — 17 of 18 sessions fully read; 0 lines skipped. Why the rest were not fully read is not recorded. 17 of 22 declared actors opened (5 missing). Delegation completeness is not claimed.",
    );

    const complete = renderReportHtml(
      createLedgerFixture({
        coverage: "partial",
        claims: [
          createClaim("coverage", {
            agentsCreated: 22,
            agentsRead: 17,
            sessions: 18,
            fullyRead: 18,
            skippedLines: 0,
          }),
        ],
      }),
    );
    expect(complete).toContain(
      "18 of 18 sessions fully read; 0 lines skipped.",
    );
    expect(complete).not.toContain(
      "Why the rest were not fully read is not recorded.",
    );

    const unknown = renderReportHtml(
      createLedgerFixture({
        coverage: "partial",
        claims: [
          createClaim("coverage", {
            agentsCreated: 22,
            agentsRead: 17,
            sessions: 18,
          }),
        ],
      }),
    );
    expect(unknown).toContain(
      "Sessions fully read: not recorded (18 sessions found); skipped lines not recorded.",
    );
    expect(unknown).not.toContain(
      "Why the rest were not fully read is not recorded.",
    );
    expect(unknown).not.toContain("18 of 18 sessions fully read");

    const noCoverageClaim = renderReportHtml(
      createLedgerFixture({ coverage: "partial", claims: [] }),
    );
    expect(noCoverageClaim).toContain(
      "evidence coverage is partial; no session-file delegation completeness is claimed. Session read counts are not recorded.",
    );

    const trackerOnly = renderReportHtml(
      createLedgerFixture({
        evidenceMode: "tracker-only",
        coverage: "partial",
        treeCoverage: {
          state: "not-measured",
          agentsCreated: 0,
          agentsRead: 0,
          unlinked: 0,
          task: { created: 0, read: 0 },
          hostAgents: {
            created: 0,
            read: 0,
            source: "call-count",
            truncated: false,
          },
        },
        claims: [
          createClaim("coverage", {
            agentsCreated: 0,
            agentsRead: 0,
            sessions: 0,
            fullyRead: 0,
            skippedLines: 0,
          }),
        ],
      }),
    );
    expect(trackerOnly).toContain(
      "<strong>Coverage warning:</strong> evidence coverage is partial; no session-file delegation completeness is claimed. Session files were not read; read counts are not measured.",
    );
    expect(trackerOnly).not.toContain("0 of 0");
  });

  it("produces deterministic output for a given ledger", () => {
    const ledger = createLedgerFixture({
      folder: { name: "repo", parent: "workspace" },
      claims: [
        createClaim("coverage", { agentsCreated: 2, agentsRead: 2 }),
        createClaim("cost-drivers", {
          turnsMain: 10,
          costCentsMain: 250,
          turnsOthers: 2,
          costCentsOthers: 50,
        }),
      ],
    });

    const out1 = renderReportHtml(ledger);
    const out2 = renderReportHtml(ledger);
    expect(out1).toBe(out2);
  });

  it("states tree coverage and identifies the call-count fallback", () => {
    const html = renderReportHtml(
      createLedgerFixture({
        treeCoverage: {
          state: "partial",
          agentsCreated: 3,
          agentsRead: 1,
          unlinked: 2,
          task: { created: 2, read: 1 },
          hostAgents: {
            created: 1,
            read: 0,
            source: "call-count",
            truncated: false,
          },
        },
      }),
    );

    expect(html).toContain("Tree: partial (1 of 3 counted agent items read;");
    expect(html).toContain(
      "task counts are observed task-call attempts (not guaranteed successful)",
    );
    expect(html).toContain(
      "host counts are observed create_agent call attempts (not guaranteed successful)",
    );
  });

  it("distinguishes descendant-record host counts from task call attempts", () => {
    const html = renderReportHtml(
      createLedgerFixture({
        treeCoverage: {
          state: "partial",
          agentsCreated: 3,
          agentsRead: 1,
          unlinked: 2,
          task: { created: 2, read: 1 },
          hostAgents: {
            created: 1,
            read: 0,
            source: "agent-records",
            truncated: false,
          },
        },
      }),
    );

    expect(html).toContain("Tree: partial (1 of 3 counted agent items read;");
    expect(html).toContain(
      "task counts are observed task-call attempts (not guaranteed successful)",
    );
    expect(html).toContain("host counts are observed descendant agent records");
    expect(html).not.toContain(
      "host counts are observed create_agent call attempts",
    );
  });

  it("includes CSP meta and doctype, and contains no raw script or external http resources", () => {
    const ledger = createLedgerFixture();
    const html = renderReportHtml(ledger);

    expect(html).toContain("<!doctype html>");
    expect(html).toContain(
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'\">",
    );
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain(
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
    );
    expect(html).toContain("<title>Agent retrospective</title>");
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/https?:\/\//i);
  });

  describe("header section", () => {
    it("renders title line when label is present", () => {
      const ledger = createLedgerFixture({
        label: "Refactor database migrations",
      });
      const html = renderReportHtml(ledger);

      expect(html).toContain(
        '<p class="title">Title: Refactor database migrations <span class="soft">(agent-supplied, unverified)</span></p>',
      );
    });

    it("omits title line when label is null", () => {
      const ledger = createLedgerFixture({ label: null });
      const html = renderReportHtml(ledger);

      expect(html).not.toContain("Title:");
      expect(html).not.toContain("(agent-supplied, unverified)");
    });

    it("renders branch now with branch name when git outcome has branch", () => {
      const ledger = createLedgerFixture({
        outcome: {
          source: "git",
          branch: "feat/mcp-native-retrospective",
          commits: 3,
          revertCommits: 0,
          mergeCommits: 0,
          filesChanged: 5,
          insertions: 120,
          deletions: 30,
          windowFrom: "2026-10-01T10:00:00.000Z",
          windowTo: "2026-10-01T11:00:00.000Z",
        },
      });
      const html = renderReportHtml(ledger);
      expect(html).toContain("Branch now: feat/mcp-native-retrospective");
    });

    it("renders detached HEAD when git outcome has null branch", () => {
      const ledger = createLedgerFixture({
        outcome: {
          source: "git",
          branch: null,
          commits: 1,
          revertCommits: 0,
          mergeCommits: 0,
          filesChanged: 1,
          insertions: 5,
          deletions: 0,
          windowFrom: "2026-10-01T10:00:00.000Z",
          windowTo: "2026-10-01T11:00:00.000Z",
        },
      });
      const html = renderReportHtml(ledger);
      expect(html).toContain("Branch now: detached HEAD");
    });

    it("renders branch not recorded when outcome is unavailable", () => {
      const ledger = createLedgerFixture({
        outcome: { source: "unavailable", reason: "not-a-repo" },
      });
      const html = renderReportHtml(ledger);
      expect(html).toContain("branch not recorded");
      expect(html).not.toContain("Branch now:");
    });

    it("marks delegation as an estimate and not applicable for tracker-only evidence", () => {
      const bound = renderReportHtml(
        createLedgerFixture({
          claims: [
            createClaim("coverage", {
              agentsCreated: 3,
              agentsRead: 2,
              unlinkedAgents: 1,
            }),
          ],
        }),
      );
      expect(bound).toMatch(/Tree: partial \(2 of 3 counted agent items read;/);
      expect(bound).toMatch(/estimate|estimated|unknown|approximat/i);

      const trackerOnly = renderReportHtml(
        createLedgerFixture({
          evidenceMode: "tracker-only",
          rootVerification: "not-applicable",
          treeCoverage: {
            state: "not-measured",
            agentsCreated: 0,
            agentsRead: 0,
            unlinked: 0,
            task: { created: 0, read: 0 },
            hostAgents: {
              created: 0,
              read: 0,
              source: "call-count",
              truncated: false,
            },
          },
          claims: [
            createClaim("coverage", {
              agentsCreated: 3,
              agentsRead: 2,
              unlinkedAgents: 1,
            }),
          ],
        }),
      );
      expect(trackerOnly).toContain("Tree: tree not measured");
    });
  });

  describe("summary and action ordering", () => {
    it("renders Summary and first action before navigation and metadata on mobile", () => {
      const imps: LedgerImprovement[] = [
        {
          rule: "guardrail-answers",
          level: "act",
          destination: "permission-setup",
          audience: "manager",
          claimIds: ["c1"],
          evidence: ["e1"],
          values: {},
        },
        {
          rule: "cost-concentration",
          level: "watch",
          destination: "orchestration-config",
          audience: "manager",
          claimIds: ["c2"],
          evidence: ["e2"],
          values: {},
        },
        {
          rule: "unguarded-edits",
          level: "act",
          destination: "agent-routing",
          audience: "manager",
          claimIds: ["c3"],
          evidence: ["e3"],
          values: {},
        },
        {
          rule: "human-intervention",
          level: "watch",
          destination: "permission-setup",
          audience: "manager",
          claimIds: ["c4"],
          evidence: ["e4"],
          values: {},
        },
        {
          rule: "agent-error-concentration",
          level: "act",
          destination: "provider-route-monitoring",
          audience: "manager",
          claimIds: ["c5"],
          evidence: ["e5"],
          values: {},
        },
        {
          rule: "lookup-misses",
          level: "watch",
          destination: "agent-routing",
          audience: "manager",
          claimIds: ["c6"],
          evidence: ["e6"],
          values: {},
        },
      ];
      const ledger = createLedgerFixture({
        claims: [
          createClaim("cost-drivers", {
            turnsMain: 20,
            costCentsMain: 100,
            turnsOthers: 0,
            costCentsOthers: 0,
          }),
        ],
        improvements: imps,
      });
      const html = renderReportHtml(ledger);

      expect(html).toContain("<h2>Summary</h2>");
      expect(html).not.toContain("Decisions for you");
      expect(html).toContain(
        "<b>Evidence coverage:</b> partial — Session read counts are not recorded.",
      );
      expect(html).toContain("<h3>Do next</h3>");
      expect(html).toContain(
        "<b>Decide:</b> review repeated requests under the existing approval policy; counts alone do not establish safety or justify allowlisting?",
      );
      expect(html).toContain(
        "<b>Decide:</b> split the orchestrator session and hand reads and edits to workers, or accept the cost?",
      );
      expect(html).toContain(
        "<b>Decide:</b> require a file lookup before edits in the worker brief?",
      );
      expect(html).toContain(
        "<b>Decide:</b> review ask-tool calls and aborted-stop observations before changing setup?",
      );
      expect(html).toContain(
        "<b>Decide:</b> check the provider route before the next run?",
      );
      expect(html).toContain(
        "<b>Decide:</b> fix the trigger words and file patterns of the skills these lookups missed?",
      );

      const headerIdx = html.indexOf("<h1>Agent retrospective</h1>");
      const summaryIdx = html.indexOf("<h2>Summary</h2>");
      const doNextIdx = html.indexOf("<h3>Do next</h3>");
      const navIdx = html.indexOf('<nav class="top-nav"');
      const metadataIdx = html.indexOf('<p class="meta">');
      const warningIdx = html.indexOf('class="coverage-warning"');
      const tilesIdx = html.indexOf('<div class="tiles">');
      const bottomLineIdx = html.indexOf('class="bl"');
      expect(headerIdx).toBeGreaterThan(-1);
      expect(summaryIdx).toBeGreaterThan(headerIdx);
      if (warningIdx >= 0) {
        expect(warningIdx).toBeGreaterThan(0);
        expect(warningIdx).toBeLessThan(summaryIdx);
      }
      expect(doNextIdx).toBeGreaterThan(summaryIdx);
      expect(navIdx).toBeGreaterThan(doNextIdx);
      expect(metadataIdx).toBeGreaterThan(navIdx);
      expect(tilesIdx).toBeGreaterThan(metadataIdx);
      expect(bottomLineIdx).toBeGreaterThan(tilesIdx);
      expect(html.slice(summaryIdx, doNextIdx).match(/<li>/g)?.length).toBe(3);
      expect(
        html
          .slice(doNextIdx, tilesIdx)
          .match(/<div class="card (?:act|watch)"/g)?.length,
      ).toBe(6);
    });

    it("shows the existing no-actions wording when no manager improvements exist", () => {
      const ledger = createLedgerFixture({ improvements: [] });
      const html = renderReportHtml(ledger);

      expect(html).toContain("No actions suggested from the measured signals");
      expect(html).not.toContain("Decisions for you");
    });
  });

  it("uses the plural entries wording for multiple unread inventory gaps", () => {
    const html = renderReportHtml(
      createLedgerFixture({
        improvements: [
          {
            rule: "coverage-gap",
            level: "watch",
            destination: "session-linkage",
            audience: "maintainer",
            claimIds: ["gap"],
            evidence: ["gap-evidence"],
            values: { inventoryGaps: 5, unlinkedAgents: 5, agentsCreated: 8 },
          },
        ],
      }),
    );
    expect(html).toContain(
      "Declared inventory gap: 5 entries unread or unlinked",
    );
    expect(html).not.toContain("unlinkeds");
  });

  it("shows the required summary signals and marks tracker-only values unmeasured", () => {
    const measured = renderReportHtml(
      createLedgerFixture({
        coverage: "partial",
        claims: [
          createClaim("coverage", {
            sessions: 17,
            fullyRead: 17,
            skippedLines: 0,
          }),
          createClaim("tool-errors", {
            failedToolCalls: 4,
            toolCalls: 20,
          }),
          createClaim("error-stop-exposure", { errorStops: 2, turns: 4 }),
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
      }),
    );
    expect(measured).toContain(
      "Evidence coverage:</b> partial — 17 of 17 sessions fully read",
    );
    expect(measured).toContain(
      "4 failed tool calls and 2 error stops. These are session signals, not product or test failures.",
    );
    expect(measured).toContain("Impact:</b> not assessed.");

    const tracker = renderReportHtml(
      createLedgerFixture({
        evidenceMode: "tracker-only",
        coverage: "partial",
      }),
    );
    expect(tracker).toContain("Session files: not read");
    expect(tracker).toContain("Evidence coverage:</b> not measured");
    expect(tracker).toContain(
      "not measured failed tool calls and not measured error stops.",
    );
    expect(tracker).toMatch(
      /<span>AGS lookups<\/span><b>n\/a<\/b><small>not measured/,
    );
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
    const html = renderReportHtml(
      createLedgerFixture({
        claims: [
          createClaim("error-stop-exposure", { errorStops: 120, turns: 200 }),
        ],
        cells,
      }),
    );
    expect(html).toContain('<span class="sum">120 error stops</span>');
    expect(html).toContain("Error stops (120)");
    expect(html).toContain("120 error stops. These are session signals");
    expect(html).toContain("<td>1</td><td>4</td><td>25.0%</td>");
    expect(html).not.toContain("50 error stops");
  });

  it("does not claim complete coverage while workers stay unproven", () => {
    const html = renderReportHtml(
      createLedgerFixture({
        evidenceCoverage: COMPLETE_EVIDENCE,
        claims: [
          createClaim("coverage", {
            sessions: 18,
            fullyRead: 18,
            skippedLines: 0,
          }),
        ],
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
    expect(html).toContain(
      "<b>Evidence coverage:</b> partial — 18 of 18 sessions fully read",
    );
    expect(html).toContain(
      "18 of 18 declared actors opened (5 unlinked or unproven)",
    );
    expect(html).toContain(
      "18 of 18 declared actors opened (5 unlinked or unproven). Delegation completeness is not claimed.",
    );
    expect(html).not.toMatch(/0 of 18 [^;]*unproven/);
    expect(html).not.toContain("<b>Evidence coverage:</b> complete");
  });

  it("states each coverage gap once in plain words", () => {
    const html = renderReportHtml(
      createLedgerFixture({
        coverage: "partial",
        claims: [
          createClaim("coverage", {
            sessions: 18,
            fullyRead: 17,
            skippedLines: 0,
            agentsCreated: 22,
            agentsRead: 17,
          }),
        ],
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
    expect(html).toContain(
      "<b>Evidence coverage:</b> partial — 17 of 18 sessions fully read; 0 lines skipped. Why the rest were not fully read is not recorded. Also: 17 of 22 agents read, 5 not linked; worker list not verified.",
    );
    expect(html).not.toContain("ledger coverage");
  });

  it("links repeated permission requests to friction, not the request section", () => {
    const html = renderReportHtml(
      createLedgerFixture({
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
    expect(html).toContain(
      "3 of 6 permission requests repeated a tool category",
    );
    expect(html).toContain('<a href="#sec-friction">Evidence</a>');
    expect(html).not.toContain('href="#sec-permissions">Evidence');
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
    const matched = renderReportHtml(
      createLedgerFixture({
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
    expect(matched).toContain('<a href="#sec-permissions">Evidence</a>');

    const mismatched = renderReportHtml(
      createLedgerFixture({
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
    expect(mismatched).toContain("Recorded permission responses: 9");
    expect(mismatched).not.toContain('href="#sec-permissions">Evidence');

    const matchedError = renderReportHtml(
      createLedgerFixture({
        claims: [createClaim("error-stop-exposure", { errorStops: 6 })],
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
    expect(matchedError).toContain('<a href="#sec-errors">Evidence</a>');

    const mismatchedError = renderReportHtml(
      createLedgerFixture({
        claims: [createClaim("error-stop-exposure", { errorStops: 2 })],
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
      "1 agent ended at least half their turns in an error",
    );
    expect(mismatchedError).not.toContain('href="#sec-errors">Evidence');
  });

  it("keeps every fragment href pointed at a rendered target inside details content", () => {
    const html = renderReportHtml(
      createLedgerFixture({
        claims: [
          createClaim("cost-drivers", {
            turnsMain: 10,
            costCentsMain: 500,
            turnsOthers: 0,
            costCentsOthers: 0,
          }),
        ],
        improvements: [
          {
            rule: "cost-concentration",
            level: "watch",
            destination: "orchestration-config",
            audience: "manager",
            claimIds: ["c1"],
            evidence: ["e1"],
            values: {},
          },
        ],
      }),
    );
    const ids = new Set(
      [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]),
    );
    for (const [, target] of html.matchAll(/href="#([^"]+)"/g)) {
      expect(ids.has(target)).toBe(true);
    }
    expect(html).toContain('<a href="#sec-cost">Evidence</a>');
    const costTarget = html.indexOf('<span id="sec-cost"></span>');
    const costDetails = html.lastIndexOf('<details class="sec"', costTarget);
    expect(costTarget).toBeGreaterThan(costDetails);
    expect(html.slice(costDetails, costTarget)).toContain("</summary>\n");
    expect(html).toContain("details.sec::details-content");
    expect(html).toContain("details.sec:not([open])::details-content");
  });

  it("renders session-signal section breaks as real newlines", () => {
    const html = renderReportHtml(
      createLedgerFixture({
        failureRuns: {
          minLength: 3,
          runs: 1,
          longest: { tool: "read", agent: "main", length: 3 },
          tools: [{ tool: "read", runs: 1, longest: 3 }],
          truncated: false,
        },
      }),
    );
    expect(html).toContain("</p>\n<h4>Consecutive same-tool failures</h4>");
    expect(html).not.toContain("</p>\\n<h4>");
  });

  describe("tile colour rules", () => {
    it("renders plain tiles when conditions for red and amber are not met", () => {
      const ledger = createLedgerFixture({
        claims: [
          createClaim("permission-answers", {
            answers: 5,
            allow: 5,
            deny: 0,
            askCalls: 0,
          }),
          createClaim("coverage", { agentsCreated: 4, agentsRead: 4 }),
          createClaim("cost-drivers", {
            costCentsMain: 4000,
            costCentsOthers: 1000,
          }),
        ],
      });
      const html = renderReportHtml(ledger);
      expect(html).not.toContain("tile red");
      expect(html).not.toContain("tile amber");
    });

    it("marks permission tile red when deny > 0", () => {
      const ledger = createLedgerFixture({
        claims: [
          createClaim("permission-answers", {
            answers: 3,
            allow: 1,
            deny: 1,
          }),
        ],
      });
      const html = renderReportHtml(ledger);
      expect(html).toMatch(
        /<div class="tile red"><span>Permission response attempts<\/span><b>3<\/b><small>/,
      );
      expect(html).toContain("1 requested deny, 1 other, 0 ask-tool calls");
    });
    it("marks coverage tile red when observed * 4 < created (and created > 0)", () => {
      const ledger = createLedgerFixture({
        claims: [
          createClaim("coverage", {
            agentsCreated: 10,
            agentsRead: 2, // 2 * 4 = 8 < 10 -> red
          }),
        ],
      });
      const html = renderReportHtml(ledger);
      expect(html).toMatch(/<div class="tile red"><span>Coverage<\/span>/);
    });
    it("labels coverage using declared inventory when known", () => {
      const html = renderReportHtml(
        createLedgerFixture({
          claims: [
            createClaim("coverage", { agentsCreated: 2, agentsRead: 2 }),
          ],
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

      expect(html).toContain(
        "<span>Coverage</span><b>3 of 3</b><small>3 declared actors opened</small>",
      );
    });

    it("marks cost tile amber when main share >= 90% and cost > $50", () => {
      const ledger = createLedgerFixture({
        claims: [
          createClaim("cost-drivers", {
            costCentsMain: 5500, // $55.00 > $50
            costCentsOthers: 0, // 100% >= 90%
            turnsMain: 20,
            turnsOthers: 0,
          }),
        ],
      });
      const html = renderReportHtml(ledger);
      expect(html).toMatch(
        /<div class="tile amber"><span>Estimated cost<\/span>/,
      );
    });

    it("keeps cost tile plain when cost > $50 but main share < 90%", () => {
      const ledger = createLedgerFixture({
        claims: [
          createClaim("cost-drivers", {
            costCentsMain: 6000,
            costCentsOthers: 4000, // 60% < 90%
            turnsMain: 20,
            turnsOthers: 10,
          }),
        ],
      });
      const html = renderReportHtml(ledger);
      expect(html).not.toMatch(
        /<div class="tile amber"><span>Estimated cost<\/span>/,
      );
    });
  });

  describe("improvement cards exact wording and new rows", () => {
    it("renders guardrail-answers card with Change, Next time, and Unknown", () => {
      const imp: LedgerImprovement = {
        rule: "guardrail-answers",
        level: "act",
        destination: "permission-setup",
        audience: "manager",
        claimIds: ["c1"],
        evidence: ["e1"],
        values: {
          answers: 4,
          allow: 3,
          deny: 1,
          targetsAtLeast3: 1,
          per100Tenths: 15,
        },
      };
      const ledger = createLedgerFixture({ improvements: [imp] });
      const html = renderReportHtml(ledger);

      expect(html).toContain("Recorded permission responses: 4");
      expect(html).toContain("3 requested allow, 1 requested deny");
      expect(html).toContain("successful respond_to_permission results");
      expect(html).toContain(
        "answering actor and human provenance are not measured",
      );
      expect(html).not.toContain("the orchestrator answered");
      expect(html).toContain(
        "counts alone do not establish safety or justify allowlisting",
      );
      expect(html).toContain(
        "Next time: successful permission responses per 100 turns (now 1.5).",
      );
      expect(html).toContain(
        "Unknown: whether each command was safe: read the commands in Permission requests.",
      );
    });

    it("renders cost-concentration card with Change, Next time, and Unknown", () => {
      const imp: LedgerImprovement = {
        rule: "cost-concentration",
        level: "watch",
        destination: "orchestration-config",
        audience: "manager",
        claimIds: ["c2"],
        evidence: ["e2"],
        values: {
          sharePercent: 85,
          cacheReadPerTurnMain: 120000,
          cacheReadPerTurnOthers: 30000,
          compactionsMain: 1,
          mainReadCalls: 50,
          mainEditCalls: 10,
          mainCoordinationCalls: 25,
        },
      };
      const ledger = createLedgerFixture({ improvements: [imp] });
      const html = renderReportHtml(ledger);

      expect(html).toContain("Main agent carries 85% of measured turn cost");
      expect(html).toContain(
        "main runs at 120k cached tokens per turn (workers 30k) with 1 compactions; it made 50 reads, 10 edit-tool calls and 25 coordination calls itself.",
      );
      expect(html).toContain(
        "Change (orchestration config): check whether those reads and edits could be delegated; consider a turn limit per session and a cost alert.",
      );
      expect(html).toContain(
        "Next time: cached tokens per main turn (now 120k).",
      );
      expect(html).toContain(
        "Unknown: why the main kept the work and whether the spend was worth it.",
      );
    });

    it("renders unguarded-edits card with Change, Next time, and Unknown", () => {
      const imp: LedgerImprovement = {
        rule: "unguarded-edits",
        level: "act",
        destination: "agent-routing",
        audience: "manager",
        claimIds: ["c3"],
        evidence: ["e3"],
        values: {
          unguardedEdits: 5,
          editEpisodes: 10,
          byFilesTotal: 2,
          getSkillTotal: 1,
          unguardedPercent: 50,
        },
      };
      const ledger = createLedgerFixture({ improvements: [imp] });
      const html = renderReportHtml(ledger);

      expect(html).toContain("5 of 10 edits ran without a file-routed lookup");
      expect(html).toContain(
        "edit and file-write calls with no load_skills_for_files by the same agent since its last full compaction or context reduction; 2 file lookups vs 1 lookups by name.",
      );
      expect(html).toContain(
        "Change (AGS routing): check the router trigger and the brief given to agents that edit files.",
      );
      expect(html).toContain("Next time: unguarded edit share (now 50%).");
      expect(html).toContain(
        "Unknown: whether the edited files needed a skill.",
      );
      expect(html).toContain("5 of 10 edits ran without a file-routed lookup");
      expect(html).not.toContain(">Evidence</a>");
    });

    it("renders lookup-misses card with Change, Next time, and Unknown", () => {
      const imp: LedgerImprovement = {
        rule: "lookup-misses",
        level: "watch",
        destination: "agent-routing",
        audience: "manager",
        claimIds: ["c4"],
        evidence: ["e4"],
        values: {
          calls: 20,
          noMatchCalls: 8,
          percent: 40,
          filesNoMatch: 5,
          keywordsNoMatch: 3,
        },
      };
      const ledger = createLedgerFixture({ improvements: [imp] });
      const html = renderReportHtml(ledger);

      expect(html).toContain("8 of 20 lookups matched nothing");
      expect(html).toContain(
        "AGS returned no skill for 40% of lookups (5 by file, 3 by keyword).",
      );
      expect(html).toContain(
        "Change (AGS routing): check the trigger words and file patterns of the skills these lookups should have found, and the file types the lookups were for.",
      );
      expect(html).toContain(
        "Next time: lookups that matched nothing (now 40%).",
      );
      expect(html).toContain(
        "Unknown: which file types the empty lookups were for.",
      );
    });

    it("renders human-intervention card with Change, Next time, and Unknown", () => {
      const imp: LedgerImprovement = {
        rule: "human-intervention",
        level: "watch",
        destination: "permission-setup",
        audience: "manager",
        claimIds: ["c5"],
        evidence: ["e5"],
        values: {
          askCalls: 3,
          abortedStops: 1,
          per100Tenths: 20,
        },
      };
      const ledger = createLedgerFixture({ improvements: [imp] });
      const html = renderReportHtml(ledger);

      expect(html).toContain(
        "Ask-tool calls: 3 recorded calls, 1 aborted stop",
      );
      expect(html).not.toContain("asked a human");
      expect(html).toContain(
        "Change (permission setup): review ask-tool call and aborted-stop observations before changing setup.",
      );
      expect(html).not.toContain(">Evidence</a>");
    });

    it("renders agent-error-concentration card with Change, Next time, and Unknown", () => {
      const imp: LedgerImprovement = {
        rule: "agent-error-concentration",
        level: "act",
        destination: "provider-route-monitoring",
        audience: "manager",
        claimIds: ["c6"],
        evidence: ["e6"],
        values: {
          agents: 2,
          worstErrorStops: 5,
          worstTurns: 8,
        },
      };
      const ledger = createLedgerFixture({ improvements: [imp] });
      const html = renderReportHtml(ledger);

      expect(html).toContain(
        "2 agents ended at least half their turns in an error",
      );
      expect(html).toContain("the worst: 5 of 8 turns.");
      expect(html).toContain(
        "Change (provider route monitoring): read the error category of those records before changing any routing.",
      );
      expect(html).toContain(
        "Next time: agents above half error turns (now 2).",
      );
      expect(html).toContain("Unknown: the error category behind each stop.");
    });

    it("renders maintainer improvements", () => {
      const imps: LedgerImprovement[] = [
        {
          rule: "coverage-gap",
          level: "watch",
          destination: "session-linkage",
          audience: "maintainer",
          claimIds: ["m1"],
          evidence: ["me1"],
          values: {
            unlinkedAgents: 0,
            agentsCreated: 6,
            inventoryGaps: 1,
          },
        },
        {
          rule: "tracker-not-measured",
          level: "watch",
          destination: "tracker-binding",
          audience: "maintainer",
          claimIds: ["m2"],
          evidence: ["me2"],
          values: {},
        },
      ];
      const ledger = createLedgerFixture({ improvements: imps });
      const html = renderReportHtml(ledger);

      expect(html).toContain("For the maintainer");
      expect(html).toContain(
        "Declared inventory gap: 1 entry unread or unlinked",
      );
      expect(html).toContain("created-agent linkage lower bound: 0 of 6");
      expect(html).toContain(
        "Server tracker numbers cover this process only, so lookups that matched nothing and bodies returned are not measured for this session (tracker-binding).",
      );
    });
  });

  describe("permission requests section", () => {
    it("omits permission requests section when permissionRequests is null", () => {
      const ledger = createLedgerFixture({ permissionRequests: null });
      const html = renderReportHtml(ledger);

      expect(html).not.toContain("<h3>Permission requests</h3>");
      expect(html).not.toContain("By tool");
      expect(html).not.toContain("By program (bash)");
    });

    it("renders permission requests section between Do next and Outcome when present", () => {
      const permReqs: LedgerPermissionRequests = {
        asked: 8,
        answered: 7,
        unanswered: 1,
        answeredWithoutRequest: 0,
        agentsAsked: 2,
        tools: [
          {
            name: "bash",
            asked: 5,
            allow: 4,
            deny: 1,
            other: 0,
            unanswered: 0,
          },
          {
            name: "edit",
            asked: 3,
            allow: 2,
            deny: 0,
            other: 0,
            unanswered: 1,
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
        ],
        distinctPrograms: 1,
        commands: [],
        distinctCommands: 0,
        commandsOmitted: 0,
      };
      const ledger = createLedgerFixture({ permissionRequests: permReqs });
      const html = renderReportHtml(ledger);

      const doNextIndex = html.indexOf("<h3>Do next</h3>");
      const permReqIndex = html.indexOf("<h3>Permission requests</h3>");
      const outcomeIndex = html.indexOf("<h3>Outcome</h3>");

      expect(doNextIndex).toBeGreaterThan(-1);
      expect(permReqIndex).toBeGreaterThan(doNextIndex);
      expect(outcomeIndex).toBeGreaterThan(permReqIndex);
    });

    it("renders the permission request summary and footer", () => {
      const permReqs: LedgerPermissionRequests = {
        asked: 10,
        answered: 9,
        unanswered: 1,
        answeredWithoutRequest: 0,
        requestCountsBasis: "deduplicated-events",
        agentsAsked: 3,
        tools: [
          {
            name: "bash",
            asked: 10,
            allow: 8,
            deny: 1,
            other: 0,
            unanswered: 1,
          },
        ],
        programs: [
          {
            name: "npm",
            asked: 10,
            allow: 8,
            deny: 1,
            other: 0,
            unanswered: 1,
          },
        ],
        distinctPrograms: 1,
        commands: [],
        distinctCommands: 0,
        commandsOmitted: 0,
      };
      const ledger = createLedgerFixture({
        permissionRequests: permReqs,
        claims: [
          createClaim("permission-requests", {
            asked: 10,
            answered: 9,
            unanswered: 1,
            answeredWithoutRequest: 0,
            agentsAsked: 3,
            bashAsked: 10,
            distinctPrograms: 1,
            allowed: 8,
            denied: 1,
            otherVerdict: 0,
          }),
        ],
      });
      const html = renderReportHtml(ledger);

      expect(html).toMatch(
        /<p>Captured permission requests and their recorded response categories/,
      );
      expect(html).toContain("best-effort removal of secrets");
      expect(html).toMatch(/10 requests? from 3 agents/);
      expect(html).toMatch(/1 unanswered/);
      expect(html).toMatch(/not recorded|not verified|unknown|unverified/i);
      expect(html).toContain(
        "the earliest valid timestamped response supplies each category (ties keep the first observed response)",
      );
      expect(html).toContain(
        "<p>Programs are the first word of the command (after wrappers such as rtk proxy and env). Redaction is best effort: check the commands before sharing this report.</p>",
      );
      expect(html).not.toContain("the command text is not read");
      expect(html).not.toContain("sudo, sh and bash hide the real command");
    });

    it("pluralises headline for singular and plural counts", () => {
      const permReqsSingle: LedgerPermissionRequests = {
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
        programs: [],
        distinctPrograms: 0,
        commands: [],
        distinctCommands: 0,
        commandsOmitted: 0,
      };
      const htmlSingle = renderReportHtml(
        createLedgerFixture({ permissionRequests: permReqsSingle }),
      );
      expect(htmlSingle).toMatch(/1 request from 1 agent/);
      expect(htmlSingle).toMatch(/0 unanswered/);

      const permReqsPlural: LedgerPermissionRequests = {
        asked: 2,
        answered: 2,
        unanswered: 0,
        answeredWithoutRequest: 0,
        agentsAsked: 3,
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
        commands: [],
        distinctCommands: 0,
        commandsOmitted: 0,
      };
      const htmlPlural = renderReportHtml(
        createLedgerFixture({ permissionRequests: permReqsPlural }),
      );
      expect(htmlPlural).toMatch(/2 requests from 3 agents/);
      expect(htmlPlural).toMatch(/0 unanswered/);
    });

    it("renders By tool table with requested allow/deny, Other, and Unanswered headers and row values", () => {
      const permReqs: LedgerPermissionRequests = {
        asked: 6,
        answered: 6,
        unanswered: 0,
        answeredWithoutRequest: 0,
        agentsAsked: 1,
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
            name: "other",
            asked: 2,
            allow: 1,
            deny: 0,
            other: 1,
            unanswered: 0,
          },
        ],
        programs: [],
        distinctPrograms: 0,
        commands: [],
        distinctCommands: 0,
        commandsOmitted: 0,
      };
      const ledger = createLedgerFixture({ permissionRequests: permReqs });
      const html = renderReportHtml(ledger);

      expect(html).toContain("<h4>By tool</h4>");
      expect(html).toContain(
        "<tr>\n<th>Tool</th>\n<th>Asked</th>\n<th>Requested allow</th>\n<th>Requested deny</th>\n<th>Other</th>\n<th>Unanswered</th>\n</tr>",
      );
      expect(html).toContain(
        "<tr><td>bash</td><td>4</td><td>3</td><td>1</td><td>0</td><td>0</td></tr>",
      );
      expect(html).toContain(
        "<tr><td>other</td><td>2</td><td>1</td><td>0</td><td>1</td><td>0</td></tr>",
      );
    });

    it("renders By program (bash) table with rounded requested-allow share %", () => {
      const permReqs: LedgerPermissionRequests = {
        asked: 7,
        answered: 7,
        unanswered: 0,
        answeredWithoutRequest: 0,
        agentsAsked: 1,
        tools: [
          {
            name: "bash",
            asked: 7,
            allow: 5,
            deny: 2,
            other: 0,
            unanswered: 0,
          },
        ],
        programs: [
          {
            name: "git",
            asked: 3,
            allow: 2, // 2/3 = 66.666...% -> 67%
            deny: 1,
            other: 0,
            unanswered: 0,
          },
          {
            name: "curl",
            asked: 3,
            allow: 1, // 1/3 = 33.333...% -> 33%
            deny: 1,
            other: 1,
            unanswered: 0,
          },
          {
            name: "other",
            asked: 1,
            allow: 1, // 1/1 = 100%
            deny: 0,
            other: 0,
            unanswered: 0,
          },
        ],
        distinctPrograms: 3,
        commands: [],
        distinctCommands: 0,
        commandsOmitted: 0,
      };

      const ledger = createLedgerFixture({ permissionRequests: permReqs });
      const html = renderReportHtml(ledger);

      expect(html).toContain("<h4>By program (bash)</h4>");
      expect(html).toContain(
        "<tr>\n<th>Program</th>\n<th>Asked</th>\n<th>Requested allow</th>\n<th>Requested deny</th>\n<th>Other</th>\n<th>Unanswered</th>\n<th>Requested allow share %</th>\n</tr>",
      );
      expect(html).toContain(
        "<tr><td>git</td><td>3</td><td>2</td><td>1</td><td>0</td><td>0</td><td>67%</td></tr>",
      );
      expect(html).toContain(
        "<tr><td>curl</td><td>3</td><td>1</td><td>1</td><td>1</td><td>0</td><td>33%</td></tr>",
      );
      expect(html).toContain(
        "<tr><td>other</td><td>1</td><td>1</td><td>0</td><td>0</td><td>0</td><td>100%</td></tr>",
      );
    });

    it("renders review candidates only as approval-policy prompts", () => {
      const permReqs: LedgerPermissionRequests = {
        asked: 35,
        answered: 35,
        unanswered: 0,
        answeredWithoutRequest: 0,
        agentsAsked: 2,
        tools: [],
        programs: [
          { name: "p1", asked: 5, allow: 5, deny: 0, other: 0, unanswered: 0 },
          { name: "p2", asked: 6, allow: 6, deny: 0, other: 0, unanswered: 0 },
          { name: "p3", asked: 7, allow: 7, deny: 0, other: 0, unanswered: 0 },
          { name: "p4", asked: 8, allow: 8, deny: 0, other: 0, unanswered: 0 },
          { name: "p5", asked: 9, allow: 9, deny: 0, other: 0, unanswered: 0 },
          {
            name: "p6",
            asked: 10,
            allow: 10,
            deny: 0,
            other: 0,
            unanswered: 0,
          },
        ],
        distinctPrograms: 6,
        commands: [],
        distinctCommands: 0,
        commandsOmitted: 0,
      };
      const ledger = createLedgerFixture({ permissionRequests: permReqs });
      const html = renderReportHtml(ledger);

      expect(html).not.toContain("at least 5 allowed observations");
      expect(html).not.toContain("p6.");
    });

    it("omits review candidate notice when no program qualifies", () => {
      const permReqs: LedgerPermissionRequests = {
        asked: 6,
        answered: 6,
        unanswered: 0,
        answeredWithoutRequest: 0,
        agentsAsked: 1,
        tools: [],
        programs: [
          // asked < 5
          { name: "p1", asked: 4, allow: 4, deny: 0, other: 0, unanswered: 0 },
          // asked >= 5 but deny > 0
          { name: "p2", asked: 5, allow: 4, deny: 1, other: 0, unanswered: 0 },
          // asked >= 5 but allow === 0
          { name: "p3", asked: 5, allow: 0, deny: 0, other: 5, unanswered: 0 },
        ],
        distinctPrograms: 3,
        commands: [],
        distinctCommands: 0,
        commandsOmitted: 0,
      };
      const ledger = createLedgerFixture({ permissionRequests: permReqs });
      const html = renderReportHtml(ledger);

      expect(html).not.toContain(
        "review candidates under the existing approval policy",
      );
    });

    it("renders denied requests sentence when any program has deny > 0 capped at 5 programs", () => {
      const permReqs: LedgerPermissionRequests = {
        asked: 12,
        answered: 12,
        unanswered: 0,
        answeredWithoutRequest: 0,
        agentsAsked: 2,
        tools: [],
        programs: [
          { name: "d1", asked: 2, allow: 1, deny: 1, other: 0, unanswered: 0 },
          { name: "d2", asked: 2, allow: 1, deny: 1, other: 0, unanswered: 0 },
          { name: "d3", asked: 2, allow: 1, deny: 1, other: 0, unanswered: 0 },
          { name: "d4", asked: 2, allow: 1, deny: 1, other: 0, unanswered: 0 },
          { name: "d5", asked: 2, allow: 1, deny: 1, other: 0, unanswered: 0 },
          { name: "d6", asked: 2, allow: 1, deny: 1, other: 0, unanswered: 0 },
        ],
        distinctPrograms: 6,
        commands: [],
        distinctCommands: 0,
        commandsOmitted: 0,
      };
      const ledger = createLedgerFixture({ permissionRequests: permReqs });
      const html = renderReportHtml(ledger);

      expect(html).toMatch(/<p>[^<]*\bd1, d2, d3, d4, d5\b[^<]*<\/p>/);
      expect(html).not.toContain("d6.");
    });

    it("omits denied requests sentence when no program has deny > 0", () => {
      const permReqs: LedgerPermissionRequests = {
        asked: 5,
        answered: 5,
        unanswered: 0,
        answeredWithoutRequest: 0,
        agentsAsked: 1,
        tools: [],
        programs: [
          { name: "ok1", asked: 5, allow: 5, deny: 0, other: 0, unanswered: 0 },
        ],
        distinctPrograms: 1,
        commands: [],
        distinctCommands: 0,
        commandsOmitted: 0,
      };
      const ledger = createLedgerFixture({ permissionRequests: permReqs });
      const html = renderReportHtml(ledger);

      expect(html).not.toContain(
        "Programs with recorded requested-deny entries identify commands to inspect",
      );
    });

    it("exposes other and unanswered permission categories without claiming application", () => {
      const permReqs: LedgerPermissionRequests = {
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
        commands: [],
        distinctCommands: 0,
        commandsOmitted: 0,
      };
      const guardrail: LedgerImprovement = {
        rule: "guardrail-answers",
        level: "act",
        destination: "permission-setup",
        audience: "manager",
        claimIds: ["c1"],
        evidence: ["e1"],
        values: {
          answers: 47,
          allow: 5,
          deny: 1,
          targetsAtLeast3: 3,
          per100Tenths: 69,
        },
      };
      const html = renderReportHtml(
        createLedgerFixture({
          permissionRequests: permReqs,
          improvements: [guardrail],
          claims: [
            createClaim("permission-requests", {
              asked: 47,
              answered: 47,
              unanswered: 0,
              answeredWithoutRequest: 0,
              agentsAsked: 4,
              allowed: 5,
              denied: 1,
              otherVerdict: 41,
            }),
            createClaim("permission-answers", {
              answers: 47,
              allow: 5,
              deny: 1,
              askCalls: 0,
            }),
          ],
        }),
      );

      const section = permissionSection(html);
      expect(section).toContain("41");
      expect(section).toMatch(/<span class="sum">[^<]*other[^<]*<\/span>/i);
      expect(section).toMatch(
        /<span class="sum">[^<]*unanswered[^<]*<\/span>/i,
      );
      expect(section).toMatch(/not recorded|not verified|unknown|unverified/i);

      expect(html).toMatch(
        /<div class="tile red"><span>Permission response attempts<\/span><b>47<\/b><small>1 requested deny, 41 other, 0 ask-tool calls<\/small><\/div>/,
      );
      // Card must not report 0 other when the improvement carried no `other` value.
      expect(html).toMatch(
        /Recorded permission responses: 47[^<]*\b41\b[^<]*other/,
      );
    });

    it("keeps unanswered requests visible when no response was recorded", () => {
      const permReqs: LedgerPermissionRequests = {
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
        commands: [],
        distinctCommands: 0,
        commandsOmitted: 0,
      };
      const html = renderReportHtml(
        createLedgerFixture({ permissionRequests: permReqs }),
      );

      const section = permissionSection(html);
      expect(section).toMatch(/<span class="sum">[^<]*19[^<]*unanswered/);
    });

    it("escapes hostile tool and program names across tables and lists", () => {
      const hostileToolName = '<b>tool<script>alert("tool")</script></b>';
      const hostileProgramCandidate = 'cand<script>alert("cand")</script>&"\'';
      const hostileProgramDenied = 'deny<script>alert("deny")</script>';

      const permReqs: LedgerPermissionRequests = {
        asked: 10,
        answered: 10,
        unanswered: 0,
        answeredWithoutRequest: 0,
        agentsAsked: 1,
        tools: [
          {
            name: hostileToolName,
            asked: 5,
            allow: 5,
            deny: 0,
            other: 0,
            unanswered: 0,
          },
        ],
        programs: [
          {
            name: hostileProgramCandidate,
            asked: 6,
            allow: 6,
            deny: 0,
            other: 0,
            unanswered: 0,
          },
          {
            name: hostileProgramDenied,
            asked: 2,
            allow: 0,
            deny: 2,
            other: 0,
            unanswered: 0,
          },
        ],
        distinctPrograms: 2,
        commands: [],
        distinctCommands: 0,
        commandsOmitted: 0,
      };
      const ledger = createLedgerFixture({ permissionRequests: permReqs });
      const html = renderReportHtml(ledger);

      expect(html).not.toMatch(/<script>/i);
      expect(html).toContain(
        "&lt;b&gt;tool&lt;script&gt;alert(&quot;tool&quot;)&lt;/script&gt;&lt;/b&gt;",
      );
      expect(html).toContain(
        "cand&lt;script&gt;alert(&quot;cand&quot;)&lt;/script&gt;&amp;&quot;&#39;",
      );
      expect(html).toContain(
        "deny&lt;script&gt;alert(&quot;deny&quot;)&lt;/script&gt;",
      );
    });
    it("omits Requests to review table when commands is empty", () => {
      const permReqs: LedgerPermissionRequests = {
        asked: 5,
        answered: 5,
        unanswered: 0,
        answeredWithoutRequest: 0,
        agentsAsked: 1,
        tools: [
          {
            name: "bash",
            asked: 5,
            allow: 5,
            deny: 0,
            other: 0,
            unanswered: 0,
          },
        ],
        programs: [],
        distinctPrograms: 0,
        commands: [],
        distinctCommands: 0,
        commandsOmitted: 0,
      };
      const html = renderReportHtml(
        createLedgerFixture({ permissionRequests: permReqs }),
      );

      expect(html).not.toContain("<h4>Raw command observations</h4>");
      expect(html).not.toContain("distinct requests; denied ones come first");
      expect(html).not.toContain("had no command text recorded");
    });

    it("renders command observation rows with verdict counts, tools, and text", () => {
      const commands: LedgerPermissionCommand[] = [
        {
          text: "git status",
          tool: "bash",
          kind: "tool",
          asked: 5,
          allow: 4,
          deny: 1,
          other: 0,
          unmatchedObservations: 0,
        },
        {
          text: "npm test",
          tool: "bash",
          kind: "tool",
          asked: 3,
          allow: 2,
          deny: 0,
          other: 1,
          unmatchedObservations: 0,
        },
        {
          text: "curl https://example.com",
          tool: "bash",
          kind: "tool",
          asked: 2,
          allow: 0,
          deny: 1,
          other: 0,
          unmatchedObservations: 1,
        },
        {
          text: "Deploy to staging?",
          tool: "OMP select",
          kind: "question",
          asked: 7,
          allow: 3,
          deny: 1,
          other: 2,
          unmatchedObservations: 1,
        },
      ];

      const permReqs: LedgerPermissionRequests = {
        asked: 17,
        answered: 15,
        unanswered: 2,
        answeredWithoutRequest: 0,
        agentsAsked: 2,
        tools: [],
        programs: [],
        distinctPrograms: 0,
        commands,
        distinctCommands: 4,
        commandsOmitted: 0,
      };
      const html = renderReportHtml(
        createLedgerFixture({ permissionRequests: permReqs }),
      );

      expect(html).toContain("<h4>Raw command observations</h4>");
      expect(html).toContain("<th>Asked observations</th>");
      expect(html).toContain("<th>Tool</th>");
      expect(html).toContain("<th>Command</th>");
      expect(html).toContain("<td>4 allow, 1 deny</td>");
      expect(html).toContain("<td>2 allow, 0 deny, 1 other</td>");
      expect(html).toContain(
        "<td>0 allow, 1 deny, 1 unmatched observations</td>",
      );
      expect(html).toContain(
        "<td>3 allow, 1 deny, 2 other, 1 unmatched observations</td>",
      );
      // Asked column
      expect(html).toContain("<td>5</td>");
      expect(html).toContain("<td>7</td>");
      // Tool column: tool when kind === "tool", tool (kind) when kind !== "tool"
      expect(html).toContain("<td>bash</td>");
      expect(html).toContain("<td>OMP select (question)</td>");
      // Command cell: <pre class="cmd"> with text
      expect(html).toContain('<pre class="cmd">git status</pre>');
      expect(html).toContain('<pre class="cmd">Deploy to staging?</pre>');
    });

    it("preserves ledger order and applies denied row styling", () => {
      const commands: LedgerPermissionCommand[] = [
        {
          text: "denied command 1",
          tool: "bash",
          kind: "tool",
          asked: 2,
          allow: 0,
          deny: 2,
          other: 0,
          unanswered: 0,
        },
        {
          text: "denied command 2",
          tool: "bash",
          kind: "tool",
          asked: 3,
          allow: 2,
          deny: 1,
          other: 0,
          unanswered: 0,
        },
        {
          text: "allowed command 3",
          tool: "bash",
          kind: "tool",
          asked: 1,
          allow: 1,
          deny: 0,
          other: 0,
          unanswered: 0,
        },
      ];

      const permReqs: LedgerPermissionRequests = {
        asked: 6,
        answered: 6,
        unanswered: 0,
        answeredWithoutRequest: 0,
        agentsAsked: 1,
        tools: [],
        programs: [],
        distinctPrograms: 0,
        commands,
        distinctCommands: 3,
        commandsOmitted: 0,
      };
      const html = renderReportHtml(
        createLedgerFixture({ permissionRequests: permReqs }),
      );

      // Ledger order preserved
      const idx1 = html.indexOf("denied command 1");
      const idx2 = html.indexOf("denied command 2");
      const idx3 = html.indexOf("allowed command 3");
      expect(idx1).toBeGreaterThan(-1);
      expect(idx2).toBeGreaterThan(idx1);
      expect(idx3).toBeGreaterThan(idx2);

      // Denied rows have class="denied", allowed row does not
      expect(html).toMatch(
        /<tr class="denied"><td>[^<]*<\/td><td>2<\/td><td>bash<\/td><td><pre class="cmd">denied command 1<\/pre>/,
      );
      expect(html).toMatch(
        /<tr class="denied"><td>[^<]*<\/td><td>3<\/td><td>bash<\/td><td><pre class="cmd">denied command 2<\/pre>/,
      );
      expect(html).toMatch(
        /<tr><td>[^<]*<\/td><td>1<\/td><td>bash<\/td><td><pre class="cmd">allowed command 3<\/pre>/,
      );
    });

    it("escapes hostile command text, tool, and kind while preserving full text and newlines", () => {
      const longCommand =
        "<script>alert(1)</script> & \"test\" 'quotes' <tag>\nline2: " +
        "a".repeat(400) +
        "\nline3: done";

      const commands: LedgerPermissionCommand[] = [
        {
          text: longCommand,
          tool: '<b>tool<script>alert("t")</script></b>',
          kind: "<kind>&\"'",
          asked: 1,
          allow: 1,
          deny: 0,
          other: 0,
          unanswered: 0,
        },
      ];

      const permReqs: LedgerPermissionRequests = {
        asked: 1,
        answered: 1,
        unanswered: 0,
        answeredWithoutRequest: 0,
        agentsAsked: 1,
        tools: [],
        programs: [],
        distinctPrograms: 0,
        commands,
        distinctCommands: 1,
        commandsOmitted: 0,
      };
      const html = renderReportHtml(
        createLedgerFixture({ permissionRequests: permReqs }),
      );

      expect(html).not.toMatch(/<script>/i);
      expect(html).toContain(
        "&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;test&quot; &#39;quotes&#39; &lt;tag&gt;\nline2: " +
          "a".repeat(400) +
          "\nline3: done",
      );
      // Tool and kind escaped with kind in parentheses
      expect(html).toContain(
        "&lt;b&gt;tool&lt;script&gt;alert(&quot;t&quot;)&lt;/script&gt;&lt;/b&gt; (&lt;kind&gt;&amp;&quot;&#39;)",
      );
      // Ensure <pre class="cmd"> surrounds the command
      expect(html).toContain(
        '<pre class="cmd">&lt;script&gt;alert(1)&lt;/script&gt;',
      );
    });

    it("preserves visible command rows and the omitted observation count", () => {
      const commands: LedgerPermissionCommand[] = [
        {
          text: "cmd1",
          tool: "bash",
          kind: "tool",
          asked: 1,
          allow: 1,
          deny: 0,
          other: 0,
          unmatchedObservations: 0,
        },
        {
          text: "cmd2",
          tool: "bash",
          kind: "tool",
          asked: 1,
          allow: 1,
          deny: 0,
          other: 0,
          unmatchedObservations: 0,
        },
      ];

      // Case A: distinctCommands > commands.length and commandsOmitted > 0
      const permReqsA: LedgerPermissionRequests = {
        asked: 5,
        answered: 5,
        unanswered: 0,
        answeredWithoutRequest: 0,
        agentsAsked: 1,
        tools: [],
        programs: [],
        distinctPrograms: 0,
        commands,
        distinctCommands: 5,
        commandsOmitted: 3,
      };
      const htmlA = renderReportHtml(
        createLedgerFixture({ permissionRequests: permReqsA }),
      );

      const sectionStart = htmlA.indexOf("<h4>Raw command observations</h4>");
      const sectionEnd = htmlA.indexOf("</details>", sectionStart);
      const commandSection = htmlA.slice(sectionStart, sectionEnd);
      expect(commandSection.match(/<tr>/g) ?? []).toHaveLength(3);
      expect(commandSection).toContain('<pre class="cmd">cmd1</pre>');
      expect(commandSection).toContain('<pre class="cmd">cmd2</pre>');
      const omittedCount = htmlA.match(
        /<p>(\d+) requests had no command text recorded\.<\/p>/,
      );
      expect(Number(omittedCount?.[1])).toBe(3);

      // Case B: distinctCommands === commands.length and commandsOmitted === 0
      const permReqsB: LedgerPermissionRequests = {
        asked: 2,
        answered: 2,
        unanswered: 0,
        answeredWithoutRequest: 0,
        agentsAsked: 1,
        tools: [],
        programs: [],
        distinctPrograms: 0,
        commands,
        distinctCommands: 2,
        commandsOmitted: 0,
      };
      const htmlB = renderReportHtml(
        createLedgerFixture({ permissionRequests: permReqsB }),
      );

      expect(htmlB).not.toMatch(
        /Showing \d+ of \d+ distinct raw command observations/,
      );
      expect(htmlB).not.toMatch(
        /<p>\d+ requests had no command text recorded<\/p>/,
      );
    });

    it("includes CSS for pre.cmd and denied row left border in style block", () => {
      const ledger = createLedgerFixture();
      const html = renderReportHtml(ledger);

      expect(html).toContain(
        "pre.cmd{white-space:pre-wrap;word-break:break-word;margin:0;font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;max-width:70ch;text-align:left}",
      );
      expect(html).toContain("tr.denied{border-left:3px solid var(--red)}");
      expect(html).toContain(
        "tr.denied td:first-child{border-left:3px solid var(--red)}",
      );
    });
  });

  describe("outcome section", () => {
    it("renders git outcome table and caveat sentence when source is git", () => {
      const outcome: LedgerOutcome = {
        source: "git",
        branch: "main",
        commits: 5,
        revertCommits: 1,
        mergeCommits: 2,
        filesChanged: 14,
        insertions: 350,
        deletions: 120,
        windowFrom: "2026-10-01T08:00:00.000Z",
        windowTo: "2026-10-01T12:00:00.000Z",
      };
      const ledger = createLedgerFixture({ outcome });
      const html = renderReportHtml(ledger);

      expect(html).toContain("<h3>Outcome</h3>");
      expect(html).toContain("<th>Commits</th>");
      expect(html).toContain("<th>Merge commits</th>");
      expect(html).toContain("<th>Reverts</th>");
      expect(html).toContain("<th>Files changed</th>");
      expect(html).toContain("<th>Insertions (+)</th>");
      expect(html).toContain("<th>Deletions (-)</th>");
      expect(html).toContain("<th>Window</th>");

      expect(html).toContain("<td>5</td>");
      expect(html).toContain("<td>2</td>");
      expect(html).toContain("<td>1</td>");
      expect(html).toContain("<td>14</td>");
      expect(html).toContain("<td>+350</td>");
      expect(html).toContain("<td>-120</td>");
      expect(html).toContain(
        "<td>2026-10-01T08:00:00.000Z to 2026-10-01T12:00:00.000Z</td>",
      );
      expect(html).toContain(
        "Commits are counted across all branches of the session folder's repository in the session window (other repositories are excluded) and may include other work; the branch is the current one, not necessarily the session's.",
      );
    });

    it("renders exact sentence for each unavailable reason", () => {
      const reasons: Array<[LedgerOutcome["reason"], string]> = [
        [
          "folder-missing",
          "The session's folder no longer exists, so no git outcome could be read.",
        ],
        ["not-a-repo", "The folder is not a git repository."],
        ["git-error", "Git could not be read safely for this folder."],
        ["not-measured", "Outcome was not measured for this run."],
      ];

      for (const [reason, sentence] of reasons) {
        const ledger = createLedgerFixture({
          outcome: { source: "unavailable", reason },
        });
        const html = renderReportHtml(ledger);
        expect(html).toContain("<h3>Outcome</h3>");
        expect(html).toContain(`<p>${sentence}</p>`);
      }
    });
  });

  describe("timeline section", () => {
    it("renders timeline table with inline CSS bar based on max turns", () => {
      const days: LedgerDay[] = [
        { day: "2026-10-01", turns: 20, costCents: 500, errorStops: 1 },
        { day: "2026-10-02", turns: 10, costCents: 250, errorStops: 0 },
      ];
      const ledger = createLedgerFixture({ days });
      const html = renderReportHtml(ledger);

      expect(html).toContain("<h3>Timeline</h3>");
      expect(html).toContain("<th>Day</th>");
      expect(html).toContain("<th>Turns</th>");
      expect(html).toContain("<th>Cost</th>");
      expect(html).toContain("<th>Error stops</th>");

      expect(html).toContain("<td>2026-10-01</td>");
      expect(html).toContain(
        '<td>20 <span class="bar" style="width:100%"></span></td>',
      );
      expect(html).toContain("<td>$5.00 est.</td>");
      expect(html).toContain("<td>1</td>");

      expect(html).toContain("<td>2026-10-02</td>");
      expect(html).toContain(
        '<td>10 <span class="bar" style="width:50%"></span></td>',
      );
      expect(html).toContain("<td>$2.50 est.</td>");
      expect(html).toContain("<td>0</td>");
    });

    it("renders a one-line note when days count exceeds 31", () => {
      const days: LedgerDay[] = [];
      for (let i = 1; i <= 35; i++) {
        days.push({
          day: `2026-10-${String(i).padStart(2, "0")}`,
          turns: 5,
          costCents: 100,
          errorStops: 0,
        });
      }
      const ledger = createLedgerFixture({ days });
      const html = renderReportHtml(ledger);

      expect(html).toContain(
        '<p class="mt">Session spans 35 days (more than 31 days; all rows shown).</p>',
      );
    });

    it("omits the > 31 days note when days count is <= 31", () => {
      const days: LedgerDay[] = [
        { day: "2026-10-01", turns: 5, costCents: 100, errorStops: 0 },
      ];
      const ledger = createLedgerFixture({ days });
      const html = renderReportHtml(ledger);

      expect(html).not.toContain("more than 31 days");
    });
  });

  describe("cost and models section", () => {
    it("renders main-vs-workers table and models breakdown table with total row", () => {
      const models: LedgerModel[] = [
        {
          model: "claude-3-5-sonnet",
          turns: 30,
          costCents: 450,
          inputTokens: 12300000,
          outputTokens: 456000,
          cacheReadTokens: 5000000,
          errorStops: 1,
        },
        {
          model: "gemini-1.5-pro",
          turns: 10,
          costCents: 150,
          inputTokens: 2000000,
          outputTokens: 100000,
          cacheReadTokens: 1000000,
          errorStops: 0,
        },
      ];
      const ledger = createLedgerFixture({
        models,
        claims: [
          createClaim("cost-drivers", {
            turnsMain: 25,
            costCentsMain: 400,
            turnsOthers: 15,
            costCentsOthers: 200,
            cacheReadPerTurnMain: 100000,
            cacheReadPerTurnOthers: 20000,
            compactionsMain: 0,
            mainReadCalls: 10,
            mainEditCalls: 5,
            mainBashCalls: 2,
            mainCoordinationCalls: 8,
            costCentsMainReads: 150,
            costCentsMainCoordination: 100,
          }),
        ],
      });
      const html = renderReportHtml(ledger);

      expect(html).toContain("<h3>Cost and models</h3>");
      expect(html).toContain("<th>Metric</th>");
      expect(html).toContain("<th>Main</th>");
      expect(html).toContain("<th>Workers</th>");

      expect(html).toContain("<th>Model</th>");
      expect(html).toContain("<th>Input tokens</th>");
      expect(html).toContain("<th>Output tokens</th>");
      expect(html).toContain("<th>Cached tokens</th>");

      // Model 1
      expect(html).toContain("<td>claude-3-5-sonnet</td>");
      expect(html).toContain("<td>12.3M</td>");
      expect(html).toContain("<td>456k</td>");
      expect(html).toContain("<td>5M</td>");

      // Model 2
      expect(html).toContain("<td>gemini-1.5-pro</td>");
      expect(html).toContain("<td>2M</td>");
      expect(html).toContain("<td>100k</td>");
      expect(html).toContain("<td>1M</td>");

      // Total row
      expect(html).toContain(
        '<tr class="total"><td>Total</td><td>40</td><td>$6.00 est.</td><td>14.3M</td><td>556k</td><td>6M</td><td>1</td></tr>',
      );
    });
  });

  describe("tool failures section", () => {
    it("renders tool failures table and summary line from tool-errors claim", () => {
      const toolRows: LedgerToolRow[] = [
        { tool: "bash", calls: 20, errors: 4 },
        { tool: "read_file", calls: 50, errors: 2 },
      ];
      const ledger = createLedgerFixture({
        toolRows,
        claims: [
          createClaim("tool-errors", {
            failedToolCalls: 6,
            toolCalls: 70,
          }),
        ],
      });
      const html = renderReportHtml(ledger);

      expect(html).toContain("<h3>Tool failures</h3>");
      expect(html).toContain("<p>6 of 70 tool calls returned an error.</p>");
      expect(html).toContain(
        "<td>bash</td><td>20</td><td>4</td><td>20.0%</td>",
      );
      expect(html).toContain(
        "<td>read_file</td><td>50</td><td>2</td><td>4.0%</td>",
      );
    });

    it("omits tool failures section when toolRows is empty", () => {
      const ledger = createLedgerFixture({ toolRows: [] });
      const html = renderReportHtml(ledger);

      expect(html).not.toContain("<h3>Tool failures</h3>");
    });
  });

  describe("error stops section", () => {
    it("renders top cells by error stops with chips and explanation sentence", () => {
      const ledger = createLedgerFixture({
        cells: [
          {
            key: "2026-10-01|gpt-4o",
            turns: 10,
            errorStops: 4, // rate 40% (turns >= 5) -> highest rate
          },
          {
            key: "2026-10-01|claude-3-opus",
            turns: 20,
            errorStops: 6, // 6 stops -> most stops, rate 30%
          },
          {
            key: "2026-10-02|claude-3-sonnet",
            turns: 15,
            errorStops: 2,
          },
          {
            key: "2026-10-02|zero-errors-model",
            turns: 5,
            errorStops: 0, // should not be listed
          },
        ],
      });
      const html = renderReportHtml(ledger);

      expect(html).toContain("<h3>Error stops</h3>");
      expect(html).toContain(
        "<p>Error stops are turns that ended in an error; the file records that, not why.</p>",
      );
      expect(html).toContain("<th>Day</th>");
      expect(html).toContain("<th>Model</th>");
      expect(html).toContain("<th>Error stops</th>");
      expect(html).toContain("<th>Turns</th>");
      expect(html).toContain("<th>Rate</th>");

      expect(html).toContain('<span class="chip act">most stops</span>');
      expect(html).toContain('<span class="chip watch">highest rate</span>');
      expect(html).not.toContain("zero-errors-model");
    });

    it("omits error stops section when no cells have errorStops > 0", () => {
      const ledger = createLedgerFixture({
        cells: [
          {
            key: "2026-10-01|claude-3-sonnet",
            turns: 10,
            errorStops: 0,
          },
        ],
      });
      const html = renderReportHtml(ledger);

      expect(html).not.toContain("<h3>Error stops</h3>");
    });
  });

  describe("AGS lookups and timing line", () => {
    it("renders skill-trigger-timing sentence when claim is present", () => {
      const toolNames: LedgerLookups["tools"][number]["tool"][] = [
        "load_skills_for_files",
        "load_skills_for_keywords",
        "get_skill",
        "get_workflow",
        "get_category_guide",
      ];
      const ledger = createLedgerFixture({
        claims: [
          createClaim("skill-trigger-timing", {
            mainCallsBeforeFirstSkillLoad: 4,
            sessionsWithSkillLoad: 2,
            measuredSessions: 3,
          }),
        ],
        lookups: {
          tools: toolNames.map((tool) => ({
            tool,
            calls: 0,
            noMatchCalls: 0,
            errorCalls: 0,
            bodiesReturned: 0,
            reusedBodies: 0,
            mainCalls: 0,
            workerCalls: 0,
          })),
          skills: [],
          distinctSkills: 0,
          otherSkillReturns: 0,
          unvalidatedReturns: 0,
          capped: false,
        },
      });
      const html = renderReportHtml(ledger);

      expect(html).toContain(
        "The main session made 4 other tool calls before its first skill lookup; 2 of 3 sessions looked a skill up.",
      );
    });

    it("tiles and section say not measured when no lookup result was recorded", () => {
      const ledger = createLedgerFixture({
        claims: [
          createClaim("ags-lookups", {
            calls: 40,
            noMatchCalls: 0,
            unrecordedCalls: 40,
            bodiesReturned: 0,
            distinctSkills: 0,
          }),
        ],
        lookups: lookupFixture({ calls: 40, unrecorded: 40 }),
      });
      const html = renderReportHtml(ledger);

      expect(html).toContain(
        "<span>AGS lookups</span><b>40</b><small>results not recorded, matches not measured</small>",
      );
      expect(html).toContain("40 lookups, results not recorded");
      expect(html).toContain(
        "Matches and returned skills are not measured: none of the 40 lookups has a recorded result.",
      );
      expect(html).not.toContain("0 distinct skills");
      expect(html).not.toContain("0 matched nothing");
      expect(html).toContain(
        "<tr><td>by file</td><td>40</td><td>—</td><td>—</td><td>—</td><td>0</td><td>40/0</td><td>40</td></tr>",
      );
    });

    it("counts outcomes over recorded lookups and names the unrecorded ones", () => {
      const ledger = createLedgerFixture({
        claims: [
          createClaim("ags-lookups", {
            calls: 10,
            noMatchCalls: 3,
            unrecordedCalls: 4,
            bodiesReturned: 0,
            distinctSkills: 0,
          }),
        ],
        lookups: lookupFixture({ calls: 10, noMatch: 3, unrecorded: 4 }),
      });
      const html = renderReportHtml(ledger);

      expect(html).toContain(
        "<span>AGS lookups</span><b>10</b><small>3 matched nothing of 6 recorded, 4 unrecorded</small>",
      );
      expect(html).toContain(
        "10 lookups, 3 matched nothing of 6 recorded, 4 unrecorded",
      );
      expect(html).toContain(
        "0 distinct skills among 6 recorded lookups; 4 lookups have no recorded result and are not counted above.",
      );
      expect(html).not.toContain("3 of 10 lookups matched nothing");
    });

    it("keeps today's lookup wording when every result was recorded", () => {
      const ledger = createLedgerFixture({
        claims: [
          createClaim("ags-lookups", {
            calls: 40,
            noMatchCalls: 10,
            bodiesReturned: 5,
            distinctSkills: 3,
          }),
        ],
        lookups: lookupFixture({ calls: 40, noMatch: 10, distinct: 3 }),
      });
      const html = renderReportHtml(ledger);

      expect(html).toContain(
        "<span>AGS lookups</span><b>40</b><small>10 matched nothing, 3 distinct skills</small>",
      );
      expect(html).toContain("40 lookups, 10 matched nothing");
      expect(html).toContain(
        "3 distinct skills; 0 more deliveries outside this list; 0 deliveries with an unreadable id.",
      );
    });

    it("omits skill-trigger-timing sentence when claim is absent", () => {
      const ledger = createLedgerFixture({ claims: [] });
      const html = renderReportHtml(ledger);

      expect(html).not.toContain(
        "other tool calls before its first skill lookup",
      );
    });
  });

  describe("evidence coverage, versions and candidates", () => {
    it("separates capture gaps from performance and renders measured counts", () => {
      const ledger = createLedgerFixture({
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
            unlinkedActors: 0,
            truncatedHostInventory: false,
            skippedLines: 0,
          },
        },
      });
      const html = renderReportHtml(ledger);

      expect(html).toContain("<h3>Evidence coverage</h3>");
      expect(html).toContain("State: partial");
      expect(html).toContain("enumeration confidence: complete");
      expect(html).toContain("provenance: observed-native");
      expect(html).toContain("Descendants (main excluded)");
      expect(html).toContain(
        "<h4>Capture gaps (not agent-performance findings)</h4>",
      );
      expect(html).toContain("<td>Missing actors</td><td>1</td>");
      expect(html).toContain("Partial reasons: inventory-gap");
    });

    it("normalizes older coverage records without provenance or confidence", () => {
      const legacy = {
        ...COMPLETE_EVIDENCE,
      } as Record<string, unknown>;
      delete legacy.provenance;
      delete legacy.confidence;
      const ledger = createLedgerFixture({
        evidenceCoverage: legacy as unknown as NonNullable<
          Ledger["evidenceCoverage"]
        >,
      });

      const html = renderReportHtml(ledger);
      expect(html).toContain("enumeration confidence: not-measured");
      expect(html).toContain("provenance: not-measured");
      expect(html).not.toContain("undefined");
    });

    it("marks absent evidence and versions as not measured, not zero", () => {
      const html = renderReportHtml(createLedgerFixture({ claims: [] }));

      expect(html).toContain("<h3>Evidence coverage</h3>");
      expect(html).toContain("no evidence-coverage record (legacy)");
      expect(html).toContain("<h3>Versions</h3>");
      expect(html).toContain("Versions were not measured");
      expect(html).toContain(
        "unknown version is not an absent or zero version",
      );
      expect(html).toContain("no candidate record (legacy)");
    });

    it("renders versions with unknown entries and bounded metadata only", () => {
      const ledger = createLedgerFixture({
        versions: {
          state: "measured",
          collectionMode: "native-files",
          server: null,
          workflows: [{ id: "build", version: null }],
          skills: [{ id: "common-tdd", version: "1.2.3" }],
          tools: [],
          omitted: 1,
        },
      });
      const html = renderReportHtml(ledger);

      expect(html).toContain("Collection mode: native-files");
      expect(html).toContain("server: unknown");
      expect(html).toContain("<td>build</td><td>unknown</td>");
      expect(html).toContain("<td>common-tdd</td><td>1.2.3</td>");
      expect(html).toContain("None measured.");
      expect(html).toContain("1 entry omitted");
    });

    it("never presents partial or not-measured candidates as measured ACT", () => {
      const baseCandidate = {
        rule: "coverage-gap" as const,
        situation: {
          rule: "coverage-gap" as const,
          values: { gaps: 1 },
          evidence: [],
          claimIds: [],
        },
        prevention: "session-linkage-repair" as const,
        heldOutCheck: "unread-child-coverage" as const,
        observations: 1,
        status: "proposed" as const,
        adoption: "not-authorized" as const,
      };
      const ledger = createLedgerFixture({
        candidates: [
          {
            ...baseCandidate,
            id: "0123456789abcdef",
            level: "act",
            provenance: "partial",
            scope: {
              evidenceMode: "native-files",
              coverage: "partial",
              treeState: "partial",
              comparable: false,
              key: "native-files|partial|partial|not-comparable|coverage-gap",
            },
          },
          {
            ...baseCandidate,
            id: "fedcba9876543210",
            level: "watch",
            provenance: "not-measured",
            scope: {
              evidenceMode: "tracker-only",
              coverage: "partial",
              treeState: "not-measured",
              comparable: false,
              key: "tracker-only|partial|not-measured|not-comparable|coverage-gap",
            },
          },
          {
            ...baseCandidate,
            id: "0011223344556677",
            level: "act",
            provenance: "measured",
            scope: {
              evidenceMode: "native-files",
              coverage: "complete",
              treeState: "complete",
              comparable: true,
              key: "native-files|complete|complete|comparable|coverage-gap",
            },
          },
        ],
      });

      const html = renderReportHtml(ledger);
      expect(html).toContain("Learning candidates");
      expect(html).toContain("act, partial evidence");
      expect(html).toContain('<span class="badge mute">not measured</span>');
      expect(html).toContain('<span class="badge act">ACT</span>');
      expect(html).toContain("not comparable");
      expect(html).toContain("comparable");
      expect(html).toContain(
        "Repetition is not approval and nothing is auto-adopted",
      );
      expect(html).toContain("Session linkage repair");
      expect(html).toContain("Unread child coverage");
    });

    it("renders declared outcomes as declarations, never proof or verified failures", () => {
      const ledger = createLedgerFixture({
        outcomeStoreHealth: { corruptLines: 2 },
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
      });
      const html = renderReportHtml(ledger);

      expect(html).toContain("<h3>Outcome evidence</h3>");
      expect(html).toContain("State: declared");
      expect(html).toContain("partial; 1 record omitted");
      expect(html).not.toContain("store health: 2 unattributable lines");
      expect(html).toContain(
        "Failed is an agent declaration, not a verified failure",
      );
      expect(html).toContain("<tr><td>1</td><td>2</td><td>1</td></tr>");
      expect(html).toContain(
        "A successful invocation is not proof its underlying check passed",
      );
      expect(html).toContain("Verifications");
      expect(html).toContain(
        "a separate actor is not proof of independent verification",
      );
      expect(html).toContain(
        "Declared passed and failed are agent declarations",
      );
    });
    it("renders local store health separately from tree outcome evidence", () => {
      const ledger = createLedgerFixture({
        outcomeStoreHealth: { corruptLines: 2 },
      });
      const html = renderReportHtml(ledger);
      const outcomeIndex = html.indexOf("<h3>Outcome evidence</h3>");
      const healthIndex = html.indexOf(
        "<h3>Local store health at preparation time</h3>",
      );

      expect(outcomeIndex).toBeGreaterThan(-1);
      expect(healthIndex).toBeGreaterThan(outcomeIndex);
      expect(html).toContain(
        "Local store health at preparation time: 2 corrupt lines.",
      );
      expect(html).toContain("separate from tree-scoped outcome evidence");
    });

    it("renders measured-empty outcome evidence explicitly without implying zero failures", () => {
      const ledger = createLedgerFixture({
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
      });
      const html = renderReportHtml(ledger);

      expect(html).toContain("measured empty");
      expect(html).toContain("This is not evidence of zero failures");
      expect(html).not.toContain("declared failed");
    });
  });

  describe("trend section", () => {
    it("omits trend section when context is undefined or previous is empty", () => {
      const ledger = createLedgerFixture();
      expect(renderReportHtml(ledger)).not.toContain(
        "Compared with earlier reports for this folder",
      );
      expect(renderReportHtml(ledger, { previous: [] })).not.toContain(
        "Compared with earlier reports for this folder",
      );
    });

    it("refuses cross-session rates for tracker-only evidence instead of showing zeros", () => {
      const ledger = createLedgerFixture({
        evidenceMode: "tracker-only",
        coverage: "partial",
        treeCoverage: {
          state: "not-measured",
          agentsCreated: 3,
          agentsRead: 2,
          unlinked: 1,
          task: { created: 3, read: 2 },
          hostAgents: {
            created: 0,
            read: 0,
            source: "call-count",
            truncated: false,
          },
        },
        claims: [createClaim("coverage", { agentsCreated: 3, agentsRead: 2 })],
      });
      const html = renderReportHtml(ledger, {
        previous: [
          {
            session: "prev-native",
            to: "2026-09-30T15:00:00.000Z",
            evidenceMode: "native-files",
            coverage: "complete",
            treeState: "complete",
            turns: 10,
            costCentsPer100Turns: 100,
            permissionAnswersPer100TurnsTenths: 0,
            errorStopsPer100TurnsTenths: 0,
            toolErrorsPer100CallsTenths: 0,
            lookupMissPercent: 0,
            compactionsPer100TurnsTenths: 0,
            unguardedEditPercent: 0,
          },
        ],
      });

      expect(html).toContain("not comparable");
      expect(html).toContain(
        "This session has no native session-file evidence",
      );
      expect(html).not.toContain("<th>session prev-nat ending 2026-09-30</th>");
    });

    it("omits tracker-only previous reports from a native session's rate table", () => {
      const ledger = createLedgerFixture({
        evidenceCoverage: COMPLETE_EVIDENCE,
        claims: [
          createClaim("coverage", { agentsCreated: 1, agentsRead: 1 }),
          createClaim("cost-drivers", {
            turnsMain: 20,
            costCentsMain: 500,
            turnsOthers: 0,
            costCentsOthers: 0,
          }),
        ],
      });
      const trackerPrevious: SessionRates = {
        session: "prev-tracker",
        to: "2026-09-30T15:00:00.000Z",
        turns: 0,
        costCentsPer100Turns: null,
        permissionAnswersPer100TurnsTenths: null,
        errorStopsPer100TurnsTenths: null,
        toolErrorsPer100CallsTenths: null,
        lookupMissPercent: null,
        compactionsPer100TurnsTenths: null,
        unguardedEditPercent: null,
        evidenceMode: "tracker-only",
        coverage: "partial",
        treeState: "not-measured",
      };
      const nativePrevious: SessionRates = {
        ...trackerPrevious,
        session: "prev-native",
        evidenceMode: "native-files",
        coverage: "complete",
        treeState: "complete",
        evidenceState: "complete",
        evidenceKnown: true,
      };

      const html = renderReportHtml(ledger, {
        previous: [trackerPrevious, nativePrevious],
      });

      expect(html).toContain(
        "1 earlier report omitted because its evidence mode, coverage or tree state is not comparable.",
      );
      expect(html).toContain("<th>session prev-nat ending 2026-09-30</th>");
      expect(html).not.toContain("<th>session prev-tr ending 2026-09-30</th>");
      expect(html).toContain("compared with 1 of 2 earlier reports");
    });

    it("marks tracker-only tiles and delegation as not measured rather than zero", () => {
      const html = renderReportHtml(
        createLedgerFixture({
          evidenceMode: "tracker-only",
          coverage: "partial",
          treeCoverage: {
            state: "not-measured",
            agentsCreated: 3,
            agentsRead: 2,
            unlinked: 1,
            task: { created: 3, read: 2 },
            hostAgents: {
              created: 0,
              read: 0,
              source: "call-count",
              truncated: false,
            },
          },
          claims: [
            createClaim("coverage", { agentsCreated: 3, agentsRead: 2 }),
          ],
        }),
      );

      expect(html).toContain(
        "Observed: delegation not measured (tracker only; no session files read).",
      );
      expect(html).not.toContain("0 worker files read of 0");
      expect(html).not.toContain("none observed");
      expect(html).not.toContain("$0.00");
      expect(html).not.toContain("no estimated workers");
    });

    it("renders trend table with 7 metric rows and up to 3 previous sessions", () => {
      const prev1: SessionRates = {
        session: "prev0001-session",
        to: "2026-09-30T15:00:00.000Z",
        evidenceMode: "native-files",
        coverage: "complete",
        treeState: "complete",
        evidenceState: "complete",
        evidenceKnown: true,
        turns: 40,
        costCentsPer100Turns: 1200,
        permissionAnswersPer100TurnsTenths: 25,
        errorStopsPer100TurnsTenths: 10,
        toolErrorsPer100CallsTenths: 5,
        lookupMissPercent: 20,
        compactionsPer100TurnsTenths: 0,
        unguardedEditPercent: 15,
      };
      const prev2: SessionRates = {
        session: "prev0002-session",
        to: "2026-09-29T12:00:00.000Z",
        evidenceMode: "native-files",
        coverage: "complete",
        treeState: "complete",
        evidenceState: "complete",
        evidenceKnown: true,
        turns: 30,
        costCentsPer100Turns: null,
        permissionAnswersPer100TurnsTenths: null,
        errorStopsPer100TurnsTenths: null,
        toolErrorsPer100CallsTenths: null,
        lookupMissPercent: null,
        compactionsPer100TurnsTenths: null,
        unguardedEditPercent: null,
      };
      const context: ReportContext = {
        previous: [prev1, prev2],
      };

      const ledger = createLedgerFixture({
        session: "curr0001-session",
        evidenceCoverage: COMPLETE_EVIDENCE,
        claims: [
          createClaim("coverage", { agentsCreated: 1, agentsRead: 1 }),
          createClaim("cost-drivers", {
            turnsMain: 20,
            costCentsMain: 500,
            turnsOthers: 0,
            costCentsOthers: 0,
          }),
        ],
      });

      const html = renderReportHtml(ledger, context);

      expect(html).toContain(
        "<h3>Compared with earlier reports for this folder</h3>",
      );
      expect(html).toContain(
        "<p>Earlier reports for the same folder; not necessarily the same task. Only reports measured with the same evidence mode and coverage are compared.</p>",
      );
      expect(html).toContain("<th>This session</th>");
      expect(html).toContain("<th>session prev0001 ending 2026-09-30</th>");
      expect(html).toContain("<th>session prev0002 ending 2026-09-29</th>");

      // 7 metrics
      expect(html).toContain("<td>Cost per 100 turns</td>");
      expect(html).toContain(
        "<td>Successful permission responses per 100 turns</td>",
      );
      expect(html).toContain("<td>Error stops per 100 turns</td>");
      expect(html).toContain("<td>Tool errors per 100 calls</td>");
      expect(html).toContain("<td>Lookups matching nothing</td>");
      expect(html).toContain("<td>Compactions per 100 turns</td>");
      expect(html).toContain("<td>Unguarded edits</td>");

      // Formatted values from prev1
      expect(html).toContain("<td>$12.00</td>");
      expect(html).toContain("<td>2.5</td>");
      expect(html).toContain("<td>1.0</td>");
      expect(html).toContain("<td>0.5</td>");
      expect(html).toContain("<td>20%</td>");
      expect(html).toContain("<td>0.0</td>");
      expect(html).toContain("<td>15%</td>");

      // Null values from prev2 formatted as n/a
      expect(html).toContain("<td>n/a</td>");
    });
  });

  describe("agents table", () => {
    it("renders agents table with main highlighted and otherAgents row", () => {
      const agents: LedgerAgent[] = [
        {
          label: "main",
          kind: "editing",
          model: "claude-3-opus",
          turns: 50,
          costCents: 1500,
          compactions: 1,
          cacheReadPerTurn: 40000,
          errorStops: 1,
          toolCalls: 100,
          toolErrors: 2,
          editCalls: 10,
          bashCalls: 20,
          readCalls: 30,
          agsLookups: 5,
          permissionAnswers: 3,
        },
        {
          label: "worker-1",
          kind: "read-only",
          model: "gemini-flash",
          turns: 10,
          costCents: 50,
          compactions: 0,
          cacheReadPerTurn: 15000,
          errorStops: 0,
          toolCalls: 15,
          toolErrors: 0,
          editCalls: 0,
          bashCalls: 0,
          readCalls: 10,
          agsLookups: 2,
          permissionAnswers: 0,
        },
      ];
      const otherAgents = { count: 3, turns: 12, costCents: 80 };

      const ledger = createLedgerFixture({ agents, otherAgents });
      const html = renderReportHtml(ledger);

      expect(html).toContain('<tr class="main"><td>main</td>');
      expect(html).toContain("<td>worker-1</td>");
      expect(html).toContain("<td>3 more agents</td>");
      expect(html).toContain("<td>$15.00</td>");
      expect(html).toContain("<td>40k</td>");
      expect(html).toContain("<td>2/100</td>");
      expect(html).toContain("<td>3</td>");
    });
  });

  describe("limits section", () => {
    it("renders all six limits bullets verbatim", () => {
      const ledger = createLedgerFixture();
      const html = renderReportHtml(ledger);

      expect(html).toContain("<h3>Limits</h3>");
      expect(html).toContain("Counts show where to look, not why.");
      expect(html).toContain(
        "Cost is a price-table estimate; call-share attribution is an estimate.",
      );
      expect(html).toContain(
        "Agents without a read session file are not covered.",
      );
      expect(html).toContain(
        "The root session is not verified against the host.",
      );
      expect(html).toContain(
        "AGS lookups are counted, not whether the rules were followed.",
      );
      expect(html).toContain(
        "Commit counts and the branch come from git at report time.",
      );
    });
  });

  describe("hostile string escaping across all sections", () => {
    it("escapes hostile strings in folder, model, skill id, agent label, title, branch, and tool", () => {
      const hostileFolder: LedgerFolder = {
        name: '<script>alert("folder")</script>',
        parent: "<b>parent</b>",
      };
      const hostileAgent: LedgerAgent = {
        label: '<script>alert("main")</script>',
        kind: "editing",
        model: "gpt-6<script>",
        turns: 5,
        costCents: 100,
        compactions: 0,
        cacheReadPerTurn: 1000,
        errorStops: 0,
        toolCalls: 5,
        toolErrors: 0,
        editCalls: 2,
        bashCalls: 1,
        readCalls: 2,
        agsLookups: 0,
        permissionAnswers: 0,
      };
      const hostileLookups: LedgerLookups = {
        tools: [
          {
            tool: "load_skills_for_files",
            calls: 1,
            noMatchCalls: 0,
            errorCalls: 0,
            bodiesReturned: 1,
            reusedBodies: 0,
            mainCalls: 1,
            workerCalls: 0,
          },
          {
            tool: "load_skills_for_keywords",
            calls: 0,
            noMatchCalls: 0,
            errorCalls: 0,
            bodiesReturned: 0,
            reusedBodies: 0,
            mainCalls: 0,
            workerCalls: 0,
          },
          {
            tool: "get_skill",
            calls: 0,
            noMatchCalls: 0,
            errorCalls: 0,
            bodiesReturned: 0,
            reusedBodies: 0,
            mainCalls: 0,
            workerCalls: 0,
          },
          {
            tool: "get_workflow",
            calls: 0,
            noMatchCalls: 0,
            errorCalls: 0,
            bodiesReturned: 0,
            reusedBodies: 0,
            mainCalls: 0,
            workerCalls: 0,
          },
          {
            tool: "get_category_guide",
            calls: 0,
            noMatchCalls: 0,
            errorCalls: 0,
            bodiesReturned: 0,
            reusedBodies: 0,
            mainCalls: 0,
            workerCalls: 0,
          },
        ],
        skills: [
          {
            id: 'test/<script>alert("skill")</script>',
            returns: 1,
            mainReturns: 1,
            workerReturns: 0,
          },
        ],
        distinctSkills: 1,
        otherSkillReturns: 0,
        unvalidatedReturns: 0,
        capped: false,
      };

      const ledger = createLedgerFixture({
        label: '<script>alert("label")</script>',
        outcome: {
          source: "git",
          branch: '<script>alert("branch")</script>',
          commits: 1,
          revertCommits: 0,
          mergeCommits: 0,
          filesChanged: 1,
          insertions: 1,
          deletions: 0,
          windowFrom: '<script>alert("from")</script>',
          windowTo: '<script>alert("to")</script>',
        },
        days: [
          {
            day: '<script>alert("day")</script>',
            turns: 5,
            costCents: 100,
            errorStops: 1,
          },
        ],
        models: [
          {
            model: '<script>alert("model")</script>',
            turns: 5,
            costCents: 100,
            inputTokens: 1000,
            outputTokens: 500,
            cacheReadTokens: 200,
            errorStops: 1,
          },
        ],
        toolRows: [
          {
            tool: '<script>alert("tool")</script>',
            calls: 10,
            errors: 2,
          },
        ],
        cells: [
          {
            key: '<script>alert("day")</script>|<script>alert("model")</script>',
            turns: 5,
            errorStops: 1,
          },
        ],
        folder: hostileFolder,
        agents: [hostileAgent],
        lookups: hostileLookups,
      });

      const html = renderReportHtml(ledger);
      expect(html).not.toMatch(/<script>/i);
      expect(html).toContain(
        "&lt;script&gt;alert(&quot;label&quot;)&lt;/script&gt;",
      );
      expect(html).toContain(
        "&lt;script&gt;alert(&quot;branch&quot;)&lt;/script&gt;",
      );
      expect(html).toContain(
        "&lt;script&gt;alert(&quot;folder&quot;)&lt;/script&gt;",
      );
      expect(html).toContain("&lt;b&gt;parent&lt;/b&gt;");
      expect(html).toContain(
        "&lt;script&gt;alert(&quot;main&quot;)&lt;/script&gt;",
      );
      expect(html).toContain("gpt-6&lt;script&gt;");
      expect(html).toContain(
        "test/&lt;script&gt;alert(&quot;skill&quot;)&lt;/script&gt;",
      );
      expect(html).toContain(
        "&lt;script&gt;alert(&quot;day&quot;)&lt;/script&gt;",
      );
      expect(html).toContain(
        "&lt;script&gt;alert(&quot;tool&quot;)&lt;/script&gt;",
      );
    });
  });

  describe("collapsible sections (SLICE F6)", () => {
    function createRichLedger(): { ledger: Ledger; context: ReportContext } {
      const imps: LedgerImprovement[] = [
        {
          rule: "guardrail-answers",
          level: "act",
          action: "tighten-routing",
          destination: "router-configuration",
          audience: "manager",
          claimIds: ["c1"],
          evidence: ["e1"],
          values: {
            answers: 4,
            allow: 3,
            deny: 1,
            targetsAtLeast3: 1,
            per100Tenths: 25,
          },
        },
        {
          rule: "coverage-gap",
          level: "watch",
          action: "read-sessions",
          destination: "session-linkage",
          audience: "maintainer",
          claimIds: ["m1"],
          evidence: ["me1"],
          values: { unlinkedAgents: 2, agentsCreated: 4 },
        },
        {
          rule: "tracker-not-measured",
          level: "watch",
          action: "bind-tracker",
          destination: "tracker-binding",
          audience: "maintainer",
          claimIds: ["m2"],
          evidence: ["me2"],
          values: {},
        },
      ];

      const permReqs: LedgerPermissionRequests = {
        asked: 5,
        agentsAsked: 2,
        answered: 4,
        unanswered: 1,
        answeredWithoutRequest: 0,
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
            name: "edit",
            asked: 1,
            allow: 0,
            deny: 0,
            other: 0,
            unanswered: 1,
          },
        ],
        programs: [
          { name: "git", asked: 4, allow: 3, deny: 1, other: 0, unanswered: 0 },
        ],
        commands: [
          {
            tool: "bash",
            kind: "tool",
            text: "git push",
            allow: 0,
            deny: 1,
            other: 0,
            unanswered: 0,
            asked: 1,
          },
        ],
        distinctCommands: 1,
        commandsOmitted: 0,
      };

      const outcome: LedgerOutcome = {
        source: "git",
        branch: "main",
        commits: 3,
        mergeCommits: 0,
        revertCommits: 0,
        filesChanged: 2,
        insertions: 50,
        deletions: 10,
        windowFrom: "2026-10-01T10:00:00.000Z",
        windowTo: "2026-10-01T11:00:00.000Z",
      };

      const days: LedgerDay[] = [
        { day: "2026-10-01", turns: 10, costCents: 500, errorStops: 1 },
        { day: "2026-10-02", turns: 5, costCents: 250, errorStops: 0 },
      ];

      const models: LedgerModel[] = [
        {
          model: "gpt-5.4",
          turns: 15,
          costCents: 750,
          inputTokens: 10000,
          outputTokens: 2000,
          cacheReadTokens: 50000,
          errorStops: 1,
        },
      ];

      const toolRows: LedgerToolRow[] = [{ tool: "bash", calls: 8, errors: 2 }];

      const cells = [{ key: "2026-10-01|gpt-5.4", errorStops: 1, turns: 10 }];

      const lookups: LedgerLookups = {
        tools: [
          {
            tool: "load_skills_for_files",
            calls: 6,
            noMatchCalls: 1,
            bodiesReturned: 5,
            reusedBodies: 0,
            errorCalls: 0,
            mainCalls: 6,
            workerCalls: 0,
          },
        ],
        skills: [
          {
            id: "typescript-language",
            returns: 5,
            mainReturns: 5,
            workerReturns: 0,
          },
        ],
        distinctSkills: 1,
        otherSkillReturns: 0,
        unvalidatedReturns: 0,
        capped: false,
      };

      const agents: LedgerAgent[] = [
        {
          label: "main",
          kind: "orchestrator",
          model: "gpt-5.4",
          turns: 15,
          costCents: 750,
          compactions: 0,
          cacheReadPerTurn: 3333,
          errorStops: 1,
          toolCalls: 10,
          toolErrors: 2,
          editCalls: 2,
          bashCalls: 4,
          readCalls: 4,
          agsLookups: 6,
          permissionAnswers: 4,
        },
      ];

      const ledger = createLedgerFixture({
        evidenceCoverage: COMPLETE_EVIDENCE,
        improvements: imps,
        permissionRequests: permReqs,
        outcome,
        days,
        models,
        toolRows,
        cells,
        lookups,
        agents,
        claims: [
          createClaim("coverage", { agentsCreated: 2, agentsRead: 2 }),
          createClaim("error-stop-exposure", { errorStops: 1, turns: 10 }),
          createClaim("cost-drivers", {
            turnsMain: 15,
            costCentsMain: 750,
            turnsOthers: 0,
            costCentsOthers: 0,
            cacheReadPerTurnMain: 3333,
            cacheReadPerTurnOthers: 0,
            compactionsMain: 0,
            mainReadCalls: 4,
            mainEditCalls: 2,
            mainBashCalls: 4,
            mainCoordinationCalls: 0,
            costCentsMainReads: 100,
            costCentsMainCoordination: 0,
          }),
        ],
      });

      const context: ReportContext = {
        previous: [
          {
            session: "prev-1",
            from: "2026-09-30T10:00:00.000Z",
            to: "2026-09-30T11:00:00.000Z",
            evidenceMode: "native-files",
            coverage: "complete",
            treeState: "complete",
            evidenceState: "complete",
            evidenceKnown: true,
            costCentsPer100Turns: 400,
          },
        ],
      };

      return { ledger, context };
    }

    it("(a) renders smart auto-expanded flagged sections, deterministic section IDs, top TOC, and uncollapsed preamble", () => {
      const { ledger, context } = createRichLedger();
      const html = renderReportHtml(ledger, context);

      const detailsMatches = html.match(/<details class="sec"/g);
      expect(detailsMatches).toBeDefined();
      expect(detailsMatches?.length).toBeGreaterThan(0);

      // Flagged sections in createRichLedger: permissions (denied/unanswered/act), tool failures (errors>0 + act), error stops (>0)
      expect(html).toContain('<details class="sec" open>');
      expect(html).toContain('<span id="sec-permissions"></span>');
      expect(html).toContain('<span id="sec-tools"></span>');
      expect(html).toContain('<span id="sec-errors"></span>');

      // Unflagged / secondary sections remain collapsed
      expect(html).toContain('<details class="sec">');
      expect(html).toContain('<details class="sec">');
      expect(html).toContain('<span id="sec-cost"></span>');
      expect(html).toContain('<span id="sec-lookups"></span>');
      expect(html).toContain('<span id="sec-trend"></span>');
      expect(html).toContain('<span id="sec-agents"></span>');
      expect(html).toContain('<span id="sec-limits"></span>');
      expect(html).toContain('<span id="sec-maintainer"></span>');

      const navIdx = html.indexOf('<nav class="top-nav"');
      const metadataIdx = html.indexOf('<p class="meta">');
      const firstDetailsIdx = html.indexOf("<details");
      const headerIdx = html.indexOf("<h1>Agent retrospective</h1>");
      const tilesIdx = html.indexOf('<div class="tiles">');
      const summaryIdx = html.indexOf("<h2>Summary</h2>");
      const doNextIdx = html.indexOf("<h3>Do next</h3>");

      expect(headerIdx).toBeGreaterThan(-1);
      expect(summaryIdx).toBeGreaterThan(headerIdx);
      expect(doNextIdx).toBeGreaterThan(summaryIdx);
      expect(navIdx).toBeGreaterThan(doNextIdx);
      expect(metadataIdx).toBeGreaterThan(navIdx);
      expect(tilesIdx).toBeGreaterThan(metadataIdx);
      expect(doNextIdx).toBeLessThan(firstDetailsIdx);
    });

    it("shows a singular git outcome with tree coverage separate from agent rows", () => {
      const mainAgent: LedgerAgent = {
        label: "main",
        kind: "orchestrator",
        model: "gpt-5.4",
        turns: 4,
        costCents: 100,
        compactions: 0,
        cacheReadPerTurn: 1000,
        errorStops: 0,
        toolCalls: 3,
        toolErrors: 0,
        editCalls: 1,
        bashCalls: 1,
        readCalls: 1,
        agsLookups: 0,
        permissionAnswers: 0,
      };
      const ledger = createLedgerFixture({
        outcome: {
          source: "git",
          branch: "main",
          commits: 1,
          mergeCommits: 0,
          revertCommits: 0,
          filesChanged: 1,
          insertions: 3,
          deletions: 1,
          windowFrom: "2026-10-01T10:00:00.000Z",
          windowTo: "2026-10-01T12:00:00.000Z",
        },
        agents: [mainAgent],
        claims: [createClaim("coverage", { agentsCreated: 0, agentsRead: 0 })],
      });

      const html = renderReportHtml(ledger);

      expect(html).toContain(
        '<details class="sec"><summary><h3>Outcome</h3><span class="sum">1 commit, 1 file changed</span></summary>',
      );
      expect(html).toContain(
        '<details class="sec"><summary><h3>Agents</h3></summary>',
      );
      expect(html).toContain(
        "Tree: complete (0 of 0 counted agent items read;",
      );
      expect(html).toContain(
        "task counts are observed task-call attempts (not guaranteed successful)",
      );
      expect(html).toContain(
        "host counts are observed create_agent call attempts (not guaranteed successful)",
      );
    });

    it("(b) each section summary contains its exact headline string with plural variants and section id", () => {
      const { ledger, context } = createRichLedger();
      const html = renderReportHtml(ledger, context);

      expect(html).toMatch(
        /<details class="sec" open><summary><h3>Permission requests<\/h3><span class="sum">[^<]*\b5\b[^<]*\b1\b[^<]*unanswered<\/span><\/summary>/,
      );
      expect(html).toContain("other");
      expect(html).toContain(
        '<details class="sec"><summary><h3>Outcome</h3><span class="sum">3 commits, 2 files changed</span></summary>',
      );
      expect(html).toContain(
        '<details class="sec"><summary><h3>Timeline</h3><span class="sum">2 days</span></summary>',
      );
      expect(html).toContain(
        '<details class="sec"><summary><h3>Cost and models</h3><span class="sum">$7.50 est., 1 model</span></summary>',
      );
      expect(html).toContain(
        '<details class="sec" open><summary><h3>Tool failures</h3><span class="sum">2 of 8 tool calls failed</span></summary>',
      );
      expect(html).toContain(
        '<details class="sec" open><summary><h3>Error stops</h3><span class="sum">1 error stop</span></summary>',
      );
      expect(html).toContain(
        '<details class="sec"><summary><h3>AGS lookups</h3><span class="sum">6 lookups, 1 matched nothing</span></summary>',
      );
      expect(html).toContain(
        '<details class="sec"><summary><h3>Compared with earlier reports for this folder</h3><span class="sum">compared with 1 earlier report</span></summary>',
      );
      expect(html).toContain(
        '<details class="sec"><summary><h3>Agents</h3><span class="sum">2 of 2 agents observed</span></summary>',
      );
      expect(html).toContain(
        '<details class="sec"><summary><h3>Limits</h3></summary>',
      );
      expect(html).not.toMatch(/<summary><h3>Limits<\/h3><span class="sum">/);
      expect(html).not.toMatch(/<details class="sec" id=/);
      expect(html).toContain('<span id="sec-permissions"></span>');
      expect(html).toContain('<span id="sec-outcome"></span>');
      expect(html).toContain(
        '<details class="sec"><summary><h3 class="mt">For the maintainer</h3><span class="sum">2 items</span></summary>',
      );

      // Test plural variants:
      // Permission requests: 1 request
      const singleReqLedger = createLedgerFixture({
        permissionRequests: {
          asked: 1,
          agentsAsked: 1,
          answered: 1,
          unanswered: 0,
          answeredWithoutRequest: 0,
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
          commands: [],
          distinctCommands: 0,
          commandsOmitted: 0,
        },
      });
      const singleReqHtml = renderReportHtml(singleReqLedger);
      expect(singleReqHtml).toContain(
        '<details class="sec"><summary><h3>Permission requests</h3><span class="sum">1 request, 0 requested deny, 0 other, 0 unanswered</span></summary>',
      );

      // Trend: 2 earlier reports
      const multiTrendContext: ReportContext = {
        previous: [
          {
            session: "s1",
            to: "2026-09-30T10:00:00.000Z",
            evidenceMode: "native-files",
            coverage: "complete",
            treeState: "complete",
            evidenceState: "complete",
            evidenceKnown: true,
            costCentsPer100Turns: 100,
          },
          {
            session: "s2",
            to: "2026-09-29T10:00:00.000Z",
            evidenceMode: "native-files",
            coverage: "complete",
            treeState: "complete",
            evidenceState: "complete",
            evidenceKnown: true,
            costCentsPer100Turns: 200,
          },
        ],
      };
      const multiTrendHtml = renderReportHtml(ledger, multiTrendContext);
      expect(multiTrendHtml).toContain(
        '<details class="sec"><summary><h3>Compared with earlier reports for this folder</h3><span class="sum">compared with 2 earlier reports</span></summary>',
      );

      // Outcome: unavailable short sentence reused as headline
      const unavailLedger = createLedgerFixture({
        outcome: { source: "unavailable", reason: "not-measured" },
      });
      const unavailHtml = renderReportHtml(unavailLedger);
      expect(unavailHtml).toContain(
        '<details class="sec"><summary><h3>Outcome</h3><span class="sum">Outcome was not measured for this run.</span></summary>',
      );
    });

    it("(c) omits unavailable unrelated sections and marks unmeasured signals", () => {
      const emptyLedger = createLedgerFixture({
        permissionRequests: null,
        models: [],
        days: [],
        toolRows: [],
        cells: [],
        lookups: null,
        agents: [],
        improvements: [],
        claims: [],
      });
      const html = renderReportHtml(emptyLedger);

      expect(html).not.toContain("<h3>Permission requests</h3>");
      expect(html).not.toContain("<h3>Tool failures</h3>");
      expect(html).not.toContain("<h3>Error stops</h3>");
      expect(html).not.toContain("<h3>Cost and models</h3>");
      expect(html).not.toContain(
        "<h3>Compared with earlier reports for this folder</h3>",
      );
      expect(html).not.toContain("<h3>Agents</h3>");
      expect(html).not.toContain("For the maintainer");
      expect(html).toContain(
        "Decision recording was not measured for this session.",
      );
      expect(html).toContain(
        "<h4>Main-session user rows</h4><p>Not measured.</p>",
      );
      expect(html).toContain("<h4>Time and waits</h4><p>Not measured.</p>");
    });
    it("separates human-typed and automatic user rows in the report", () => {
      const html = renderReportHtml(
        createLedgerFixture({
          activity: {
            userRows: {
              total: 10,
              steering: 4,
              permissionNotifications: 2,
              byAttribution: [{ key: "human", count: 6 }],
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

      expect(html).toContain("10 total (6 human-typed, 4 automatic)");
      expect(html).toContain("4 steering (2 human-typed)");
    });
    it("labels capped failure counts and missing main timing in the report", () => {
      const html = renderReportHtml(
        createLedgerFixture({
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

      expect(html).toContain(
        "Partial measurement: counts are observed lower bounds.",
      );
      expect(html).toContain(
        "1800s wall time. Main-session idle timing: not measured.",
      );
    });
    it("prioritizes high-impact pending decisions before the report's 50-item cap", () => {
      const lowItems = Array.from({ length: 50 }, (_, index) => ({
        at: `2026-10-${String((index % 28) + 1).padStart(2, "0")}T10:00:00.000Z`,
        agent: "main",
        basis: "default-pending-review" as const,
        impact: "low" as const,
        reversible: true,
        ruleRef: null,
        label: `low-${index}`,
      }));
      const html = renderReportHtml(
        createLedgerFixture({
          decisions: {
            total: 51,
            byBasis: { rule: 0, defaultPendingReview: 51 },
            byImpact: {
              high: { rule: 0, defaultPendingReview: 1 },
              medium: { rule: 0, defaultPendingReview: 0 },
              low: { rule: 0, defaultPendingReview: 50 },
            },
            irreversible: 0,
            rejected: 0,
            unconfirmed: 0,
            ruleRefs: [],
            otherRuleRefs: 0,
            items: [
              ...lowItems,
              {
                at: "2026-10-31T10:00:00.000Z",
                agent: "main",
                basis: "default-pending-review",
                impact: "high",
                reversible: false,
                ruleRef: null,
                label: "priority-high",
              },
            ],
            itemsOmitted: 0,
          },
        }),
      );

      expect(html.indexOf("priority-high")).toBeGreaterThan(-1);
      expect(html.indexOf("priority-high")).toBeLessThan(html.indexOf("low-0"));

      const pendingList = html.match(
        /<h4>Pending-review defaults \(first 50\)<\/h4>[\s\S]*?<ol>([\s\S]*?)<\/ol>/,
      );
      expect(pendingList?.[1].match(/<li>/g)).toHaveLength(50);
    });

    it("discloses unmeasured eval-embedded decision details", () => {
      const html = renderReportHtml(
        createLedgerFixture({
          decisions: {
            total: 0,
            byBasis: { rule: 0, defaultPendingReview: 0 },
            byImpact: {
              high: { rule: 0, defaultPendingReview: 0 },
              medium: { rule: 0, defaultPendingReview: 0 },
              low: { rule: 0, defaultPendingReview: 0 },
            },
            irreversible: 0,
            rejected: 0,
            unconfirmed: 0,
            ruleRefs: [],
            otherRuleRefs: 0,
            items: [],
            itemsOmitted: 0,
            unmeasuredEvalDecisions: 1,
          },
        }),
      );

      expect(html).toContain(
        "1 eval-embedded record_decision call exposed only an operation name; the decision details are unmeasured.",
      );
    });

    it("(d) the hint line appears iff a collapsed section exists", () => {
      const { ledger, context } = createRichLedger();
      const html = renderReportHtml(ledger, context);

      const hintText =
        '<p class="hint">Flagged sections are expanded automatically; jump to any section above or click a title to expand or collapse.</p>';
      expect(html).toContain(hintText);

      const doNextIdx = html.indexOf("<h3>Do next</h3>");
      const hintIdx = html.indexOf(hintText);
      const firstDetailsIdx = html.indexOf("<details");

      expect(hintIdx).toBeGreaterThan(doNextIdx);
      expect(hintIdx).toBeLessThan(firstDetailsIdx);
    });

    it("(e) escaping: hostile strings in summary headlines produce no unescaped <script tags", () => {
      const hostileClaim = createClaim("coverage", {
        agentsCreated: 2,
        agentsRead: 2,
      });
      const hostileLedger = createLedgerFixture({
        outcome: {
          source: "unavailable",
          reason:
            '<script>alert("outcome")</script>' as unknown as "not-measured",
        },
        claims: [hostileClaim],
      });
      const html = renderReportHtml(hostileLedger);

      expect(html).not.toMatch(/<script>/i);
      expect(html).not.toMatch(/<script\b/i);
    });

    it("(f) CSP meta tag is preserved and no <script anywhere in document", () => {
      const { ledger, context } = createRichLedger();
      const html = renderReportHtml(ledger, context);

      expect(html).toContain(
        "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'\">",
      );
      expect(html).not.toContain("<script");
    });
  });

  describe("navigation, smart auto-expand truth table, table-wrap, and link safety (REQ-001, REQ-003..REQ-006)", () => {
    function makeActImprovement(
      rule: LedgerImprovement["rule"],
      level: "act" | "watch" = "act",
    ): LedgerImprovement {
      return {
        rule,
        level,
        action: "act-now",
        destination: "orchestration-config",
        audience: "manager",
        claimIds: ["c1"],
        evidence: ["e1"],
        values: {
          answers: 2,
          allow: 1,
          deny: 1,
          targetsAtLeast3: 0,
          per100Tenths: 10,
          sharePercent: 90,
          cacheReadPerTurnMain: 50000,
          cacheReadPerTurnOthers: 0,
          compactionsMain: 1,
          mainReadCalls: 5,
          mainEditCalls: 5,
          mainCoordinationCalls: 0,
          unguardedEdits: 2,
          editEpisodes: 4,
          byFilesTotal: 1,
          getSkillTotal: 0,
          unguardedPercent: 50,
          noMatchCalls: 2,
          calls: 4,
          filesNoMatch: 2,
          keywordsNoMatch: 0,
          percent: 50,
          askCalls: 2,
          abortedStops: 1,
          agents: 1,
          worstErrorStops: 3,
          worstTurns: 4,
        },
      };
    }

    it("renders top-nav jump pills with status hints for rendered sections only and includes :target CSS", () => {
      const ledger = createLedgerFixture({
        models: [
          {
            model: "gpt-5.4",
            turns: 10,
            costCents: 350,
            inputTokens: 100,
            outputTokens: 50,
            cacheReadTokens: 1000,
            errorStops: 0,
          },
        ],
        toolRows: [],
        cells: [],
        agents: [],
        improvements: [],
      });
      const html = renderReportHtml(ledger);

      expect(html).toContain('<nav class="top-nav"');
      expect(html).not.toContain("← All sessions");
      expect(html).toContain('href="#sec-outcome"');
      expect(html).toContain('href="#sec-timeline"');
      expect(html).toContain('href="#sec-cost"');
      expect(html).toContain("Cost ($3.50)");
      expect(html).toContain('href="#sec-lookups"');
      expect(html).toContain('href="#sec-limits"');
      expect(html).not.toContain('href="#sec-permissions"');
      expect(html).not.toContain('href="#sec-errors"');
      expect(html).not.toContain('href="#sec-tools"');
      expect(html).not.toContain('href="#sec-trend"');
      expect(html).not.toContain('href="#sec-agents"');
      expect(html).not.toContain('href="#sec-maintainer"');
      expect(html).toContain(
        "details.sec:target{outline:2px solid #0969da;border-radius:6px;padding-left:6px;padding-right:6px}",
      );
    });

    it("renders back link to indexHref and clickable trend headers when valid, omitting hostile hrefs", () => {
      const ledger = createLedgerFixture({
        evidenceCoverage: COMPLETE_EVIDENCE,
        claims: [createClaim("coverage", { agentsCreated: 1, agentsRead: 1 })],
      });
      const html = renderReportHtml(ledger, {
        indexHref: "../../../../index.html",
        previous: [
          {
            session: "prev0001-session",
            to: "2026-09-30T15:00:00.000Z",
            evidenceMode: "native-files",
            coverage: "complete",
            treeState: "complete",
            evidenceState: "complete",
            evidenceKnown: true,
            turns: 10,
            costCentsPer100Turns: 100,
            permissionAnswersPer100TurnsTenths: 0,
            errorStopsPer100TurnsTenths: 0,
            toolErrorsPer100CallsTenths: 0,
            lookupMissPercent: 0,
            compactionsPer100TurnsTenths: 0,
            unguardedEditPercent: 0,
            reportHref:
              "../../../0123456789abcdef0123456789abcdef/generations/gen-1/report.html",
          },
          {
            session: "prev0002-session",
            to: "2026-09-29T15:00:00.000Z",
            evidenceMode: "native-files",
            coverage: "complete",
            treeState: "complete",
            evidenceState: "complete",
            evidenceKnown: true,
            turns: 10,
            costCentsPer100Turns: 200,
            permissionAnswersPer100TurnsTenths: 0,
            errorStopsPer100TurnsTenths: 0,
            toolErrorsPer100CallsTenths: 0,
            lookupMissPercent: 0,
            compactionsPer100TurnsTenths: 0,
            unguardedEditPercent: 0,
            reportHref: null,
          },
        ],
      });

      expect(html).toContain(
        '<a class="nav-back" href="../../../../index.html">← All sessions</a>',
      );
      expect(html).toContain(
        '<th><a href="../../../0123456789abcdef0123456789abcdef/generations/gen-1/report.html">session prev0001 ending 2026-09-30</a></th>',
      );
      expect(html).toContain("<th>session prev0002 ending 2026-09-29</th>");

      const hostileInputs = [
        "javascript:alert(1)",
        "https://evil.example/index.html",
        "http://evil.example/index.html",
        "data:text/html,<script>alert(1)</script>",
        "//evil.example/index.html",
        "../../../../../etc/passwd",
        "../../../../etc/passwd",
        "../../../%2e%2e/generations/g1/report.html",
        "../../../../index.html\x00",
      ];
      for (const badHref of hostileInputs) {
        const badHtml = renderReportHtml(ledger, {
          indexHref: badHref,
          previous: [
            {
              session: "prevbad1",
              to: "2026-09-30T15:00:00.000Z",
              evidenceMode: "native-files",
              coverage: "complete",
              treeState: "complete",
              evidenceState: "complete",
              evidenceKnown: true,
              turns: 10,
              costCentsPer100Turns: 100,
              permissionAnswersPer100TurnsTenths: 0,
              errorStopsPer100TurnsTenths: 0,
              toolErrorsPer100CallsTenths: 0,
              lookupMissPercent: 0,
              compactionsPer100TurnsTenths: 0,
              unguardedEditPercent: 0,
              reportHref: badHref,
            },
          ],
        });
        expect(badHtml).not.toContain("← All sessions");
        expect(badHtml).toContain(
          "<th>session prevbad1 ending 2026-09-30</th>",
        );
        expect(badHtml).not.toMatch(/href="(?!#sec-)/);
        expect(badHtml).not.toMatch(/https?:\/\//i);
        expect(badHtml).not.toContain("<script");
      }
    });

    it("keeps all sections collapsed for a clean ledger (zero denials, zero error stops, zero act improvements)", () => {
      const cleanLedger = createLedgerFixture({
        evidenceCoverage: COMPLETE_EVIDENCE,
        improvements: [makeActImprovement("cost-concentration", "watch")],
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
          commands: [],
          distinctCommands: 0,
          commandsOmitted: 0,
        },
        toolRows: [{ tool: "bash", calls: 10, errors: 1 }],
        cells: [{ key: "2026-10-01|gpt-5.4", turns: 10, errorStops: 0 }],
        models: [
          {
            model: "gpt-5.4",
            turns: 10,
            costCents: 100,
            inputTokens: 100,
            outputTokens: 50,
            cacheReadTokens: 100,
            errorStops: 0,
          },
        ],
        lookups: {
          tools: [],
          skills: [],
          distinctSkills: 0,
          otherSkillReturns: 0,
          unvalidatedReturns: 0,
          capped: false,
        },
        agents: [
          {
            label: "main",
            kind: "orchestrator",
            model: "gpt-5.4",
            turns: 10,
            costCents: 100,
            compactions: 0,
            cacheReadPerTurn: 10,
            errorStops: 0,
            toolCalls: 10,
            toolErrors: 1,
            editCalls: 1,
            bashCalls: 2,
            readCalls: 7,
            agsLookups: 0,
            permissionAnswers: 2,
          },
        ],
      });
      const html = renderReportHtml(cleanLedger, {
        previous: [
          {
            session: "p1",
            to: "2026-09-29T10:00:00.000Z",
            evidenceMode: "native-files",
            coverage: "complete",
            treeState: "complete",
            evidenceState: "complete",
            evidenceKnown: true,
            turns: 10,
            costCentsPer100Turns: 100,
            permissionAnswersPer100TurnsTenths: 0,
            errorStopsPer100TurnsTenths: 0,
            toolErrorsPer100CallsTenths: 0,
            lookupMissPercent: 0,
            compactionsPer100TurnsTenths: 0,
            unguardedEditPercent: 0,
          },
        ],
      });

      expect(html).not.toMatch(/<details[^>]*\bopen\b/);
    });

    it("auto-opens sec-cost, sec-lookups, sec-agents, and sec-tools only per truth table", () => {
      const flaggedLedger = createLedgerFixture({
        improvements: [
          makeActImprovement("cost-concentration", "act"),
          makeActImprovement("unguarded-edits", "act"),
          makeActImprovement("human-intervention", "act"),
        ],
        models: [
          {
            model: "gpt-5.4",
            turns: 10,
            costCents: 5000,
            inputTokens: 100,
            outputTokens: 50,
            cacheReadTokens: 1000,
            errorStops: 0,
          },
        ],
        lookups: {
          tools: [],
          skills: [],
          distinctSkills: 0,
          otherSkillReturns: 0,
          unvalidatedReturns: 0,
          capped: false,
        },
        agents: [
          {
            label: "main",
            kind: "orchestrator",
            model: "gpt-5.4",
            turns: 10,
            costCents: 5000,
            compactions: 0,
            cacheReadPerTurn: 100,
            errorStops: 0,
            toolCalls: 10,
            toolErrors: 0,
            editCalls: 2,
            bashCalls: 0,
            readCalls: 8,
            agsLookups: 0,
            permissionAnswers: 0,
          },
        ],
        toolRows: [{ tool: "bash", calls: 5, errors: 0 }],
      });

      const html = renderReportHtml(flaggedLedger);
      expect(html).toContain('<span id="sec-cost"></span>');
      expect(html).toContain('<span id="sec-lookups"></span>');
      expect(html).toContain('<span id="sec-agents"></span>');
      // toolRows has 0 errors even though act improvements exist -> stays collapsed
      expect(html).toContain('<details class="sec">');
      expect(html).toContain('<details class="sec">');
      expect(html).toContain('<details class="sec">');
    });

    it("wraps wide tables in .table-wrap and includes nowrap CSS rules", () => {
      const ledger = createLedgerFixture({
        evidenceCoverage: COMPLETE_EVIDENCE,
        outcome: {
          source: "git",
          branch: "main",
          commits: 2,
          mergeCommits: 0,
          revertCommits: 0,
          filesChanged: 3,
          insertions: 10,
          deletions: 4,
          windowFrom: "2026-10-01T10:00:00.000Z",
          windowTo: "2026-10-01T11:00:00.000Z",
        },
        days: [{ day: "2026-10-01", turns: 10, costCents: 100, errorStops: 1 }],
        models: [
          {
            model: "gpt-5.4",
            turns: 10,
            costCents: 100,
            inputTokens: 100,
            outputTokens: 50,
            cacheReadTokens: 200,
            errorStops: 1,
          },
        ],
        toolRows: [{ tool: "bash", calls: 5, errors: 1 }],
        cells: [{ key: "2026-10-01|gpt-5.4", turns: 10, errorStops: 1 }],
        agents: [
          {
            label: "main",
            kind: "orchestrator",
            model: "gpt-5.4",
            turns: 10,
            costCents: 100,
            compactions: 0,
            cacheReadPerTurn: 20,
            errorStops: 1,
            toolCalls: 5,
            toolErrors: 1,
            editCalls: 1,
            bashCalls: 2,
            readCalls: 2,
            agsLookups: 0,
            permissionAnswers: 0,
          },
        ],
      });
      const html = renderReportHtml(ledger, {
        previous: [
          {
            session: "p1",
            to: "2026-09-29T10:00:00.000Z",
            evidenceMode: "native-files",
            coverage: "complete",
            treeState: "complete",
            evidenceState: "complete",
            evidenceKnown: true,
            turns: 10,
            costCentsPer100Turns: 100,
            permissionAnswersPer100TurnsTenths: 0,
            errorStopsPer100TurnsTenths: 0,
            toolErrorsPer100CallsTenths: 0,
            lookupMissPercent: 0,
            compactionsPer100TurnsTenths: 0,
            unguardedEditPercent: 0,
          },
        ],
      });
      expect(html).toContain(".table-wrap{overflow-x:auto;");
      expect(html).toContain("white-space:nowrap");
      expect(html).toContain('<div class="table-wrap');
      // Every <table> in report.html must be inside a .table-wrap container
      const tableCount = (html.match(/<table>/g) ?? []).length;
      const wrappedTableCount = (
        html.match(/<div class="table-wrap[^"]*">\s*<table>/g) ?? []
      ).length;
      expect(tableCount).toBeGreaterThan(0);
      expect(wrappedTableCount).toBe(tableCount);
    });
  });
});

describe("question forms section", () => {
  const measuredPart = {
    state: "measured" as const,
    sessionsNotMeasured: 0,
    counts: { total: 3, answered: 1, cancelled: 1, unreadable: 1 },
    items: [
      {
        at: "2026-10-01T10:00:00.000Z",
        status: "answered" as const,
        openSeconds: 45,
        node: 0,
      },
      {
        at: "2026-10-01T10:10:00.000Z",
        status: "cancelled" as const,
        openSeconds: 3_590,
        node: 1,
      },
      { at: null, status: "unreadable" as const, openSeconds: null, node: 2 },
    ],
    itemsOmitted: 7,
  };

  function questionsSection(markup: string): string {
    const start = markup.indexOf("<h3>Question forms</h3>");
    if (start < 0) return "";
    const end = markup.indexOf("<h3>Decision records</h3>", start);
    return markup.slice(start, end < 0 ? undefined : end);
  }

  it("lists counts, statuses, sessions, open times, omitted forms and the limits", () => {
    const html = renderReportHtml(
      createLedgerFixture({
        questionForms: measuredPart,
        evidenceCoverage: COMPLETE_EVIDENCE,
      }),
    );
    const section = questionsSection(html);
    expect(section).toContain(
      "3 question forms: 1 answered, 1 cancelled, 1 not readable.",
    );
    expect(section).toContain("Answered means at least one result");
    expect(section).toContain("<td>main</td>");
    expect(section).toContain("<td>worker-1</td>");
    expect(section).toContain("<td>worker-2</td>");
    expect(section).toContain("<td>not readable</td>");
    expect(section).toContain("<td>45 s</td>");
    expect(section).toContain("<td>59 min</td>");
    expect(section).toContain("<td>not measured</td>");
    expect(section).toContain("7 more question forms counted but not listed.");
    expect(section).toContain(
      "Question forms leave out sessions nobody prepared",
    );
    expect(section).toContain("This record keeps no question or answer text.");
    expect(html).toContain('id="sec-questions"');
    expect(html).toContain('href="#sec-questions"');
    expect(html.indexOf('id="sec-questions"')).toBeLessThan(
      html.indexOf('id="sec-decisions"'),
    );
  });

  it("shows question forms and provider stops once each, with their pills", () => {
    const agent = {
      label: "main",
      kind: "editing" as const,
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
      activeSeconds: null,
    };
    const html = renderReportHtml(
      createLedgerFixture({
        agents: [agent],
        questionForms: measuredPart,
        evidenceCoverage: COMPLETE_EVIDENCE,
        providerFailures: [
          { provider: "anthropic", turns: 4, errorStops: 2, abortedStops: 1 },
        ],
      }),
    );
    const occurrences = (needle: string) => html.split(needle).length - 1;
    expect(occurrences('id="sec-questions"')).toBe(1);
    expect(occurrences('id="sec-provider-failures"')).toBe(1);
    expect(html).toContain('href="#sec-questions"');
    expect(html).toContain('href="#sec-provider-failures"');
    // Agents, then Provider stops, then Limits: the page order of both sides.
    const agentsAt = html.indexOf('id="sec-agents"');
    const providerAt = html.indexOf('id="sec-provider-failures"');
    const limitsAt = html.indexOf('id="sec-limits"');
    expect(agentsAt).toBeGreaterThan(-1);
    expect(providerAt).toBeGreaterThan(agentsAt);
    expect(limitsAt).toBeGreaterThan(providerAt);
  });

  it("marks a measured count as possibly incomplete when reading was partial", () => {
    const partial = renderReportHtml(
      createLedgerFixture({
        questionForms: measuredPart,
        evidenceCoverage: {
          ...COMPLETE_EVIDENCE,
          partialReasons: ["time-ceiling"],
        },
      }),
    );
    expect(questionsSection(partial)).toContain(
      "This count may be incomplete, because not everything was read.",
    );
    const mixed = renderReportHtml(
      createLedgerFixture({
        questionForms: { ...measuredPart, sessionsNotMeasured: 1 },
        evidenceCoverage: COMPLETE_EVIDENCE,
      }),
    );
    expect(questionsSection(mixed)).toContain(
      "This count may be incomplete, because not everything was read.",
    );
    expect(questionsSection(mixed)).toContain(
      "3 question forms (may be incomplete)",
    );
    expect(mixed).toContain("Questions (3+)");

    const complete = renderReportHtml(
      createLedgerFixture({
        questionForms: measuredPart,
        evidenceCoverage: COMPLETE_EVIDENCE,
      }),
    );
    expect(questionsSection(complete)).not.toContain(
      "This count may be incomplete",
    );
  });

  it("omits the table when a measured session has no listed forms", () => {
    const html = renderReportHtml(
      createLedgerFixture({
        questionForms: {
          state: "measured",
          sessionsNotMeasured: 0,
          counts: { total: 0, answered: 0, cancelled: 0, unreadable: 0 },
          items: [],
          itemsOmitted: 0,
        },
        evidenceCoverage: COMPLETE_EVIDENCE,
      }),
    );
    expect(questionsSection(html)).not.toContain("<table>");
  });

  it("shows text reasons, question answers and plain-text hostile values", () => {
    const reasons = [
      ["included", "kept"],
      ["text-off", "off"],
      ["started-earlier", "started earlier"],
      ["project-unknown", "project unknown"],
      ["another-project", "another project"],
      ["folder-changed", "folder changed"],
      ["moved", "session moved"],
      ["unreadable", "not readable"],
      ["limit", "too long"],
    ] as const;
    const sentences = [
      "Off: question text is not turned on for this project.",
      "Started earlier: the session started before question text was last turned on for this project.",
      "Project unknown: AGS could not tell which project the session belongs to.",
      "Another project: this helper worked in another project than the main session.",
      "Folder changed: the folder of the session was replaced after it started, or AGS was not started in it.",
      "Session moved: the session was moved here from another folder.",
      "Not readable: AGS could not read this question or its answer.",
      "Too long: the text was left out because of its size.",
    ];
    const statuses = [
      "answered",
      "cancelled",
      "unreadable",
      "answered",
      "cancelled",
      "unreadable",
      "answered",
      "cancelled",
      "unreadable",
    ] as const;
    const forms = reasons.map(([text], index) => ({
      at: `2026-10-01T10:0${index}:00.000Z`,
      status: statuses[index],
      openSeconds: index,
      node: 0,
      text,
      ...(text === "included"
        ? {
            questions: [
              {
                key: "<script>",
                question:
                  '<script>alert("q")</script> <img onerror=bad> " & javascript:evil </details>',
                options: [
                  {
                    label: "<img onerror=bad> chosen",
                    preselected: true,
                    recommended: true,
                    chosen: true,
                  },
                  {
                    label: 'recommended " &',
                    preselected: true,
                    recommended: true,
                    chosen: false,
                  },
                  {
                    label: "unknown",
                    preselected: null,
                    recommended: false,
                    chosen: true,
                  },
                ],
                typed: '<script>typed</script> javascript:bad & " </details>',
                shortened: true,
              },
              {
                key: "unanswered",
                question: "No option chosen",
                options: [],
                typed: null,
                shortened: false,
              },
            ],
          }
        : {}),
    }));
    const html = renderReportHtml(
      createLedgerFixture({
        questionForms: {
          state: "measured",
          sessionsNotMeasured: 0,
          counts: { total: 9, answered: 3, cancelled: 3, unreadable: 3 },
          items: forms,
          itemsOmitted: 0,
          project: {
            id: "a".repeat(64),
            name: "<img onerror=bad>Project & name",
          },
        },
        evidenceCoverage: COMPLETE_EVIDENCE,
      }),
    );
    const section = questionsSection(html);
    expect(section).toContain("<th>Text</th>");
    expect(section.indexOf("<h4>Questions and answers</h4>")).toBeLessThan(
      section.indexOf("<th>Text</th>"),
    );
    for (const [, label] of reasons)
      expect(section).toContain(`<td>${label}</td>`);
    for (const sentence of sentences) {
      expect(section.split(sentence).length - 1).toBe(1);
    }
    expect(section).toContain("<h4>Questions and answers</h4>");
    expect(html).not.toContain("@media(prefers-color-scheme:dark)");
    expect(html).toContain(
      ".qa{border-left:3px solid var(--line);padding-left:12px;margin:14px 0;overflow-wrap:anywhere}",
    );
    expect(section).toContain(
      "Project: &lt;img onerror=bad&gt;Project &amp; name",
    );
    expect(section).toContain("chosen");
    expect(section).toContain("preselected");
    expect(section).toContain("recommended");
    expect(section).toContain("Preselected: not recorded.");
    expect(section).toContain("Own answer:");
    expect(section).toContain("Shortened.");
    expect(section).toContain(
      '<span class="hint mark">chosen · preselected · recommended</span>',
    );
    expect(section).toContain('<p class="hint">Shortened.</p>');
    expect(section).toContain('<p class="hint">No answer.</p>');
    expect(section).toContain(
      "Form 1 · main · answered · open 0 s · 2026-10-01T10:00:00.000Z",
    );
    expect(section).not.toContain("<script>");
    expect(section).toContain('<p class="hint">Preselected: not recorded.</p>');
    expect(section).not.toContain("<img onerror=bad>");
    expect(section).not.toContain('href="javascript:');
  });

  it("only says an answer may have been sent automatically for exact preselected choices without typed text", () => {
    const makeForm = (
      questions: Array<{
        key: string;
        question: string;
        options: Array<{
          label: string;
          preselected: boolean | null;
          recommended: boolean;
          chosen: boolean;
        }>;
        typed: string | null;
        shortened: boolean;
      }>,
      status: "answered" | "cancelled" | "unreadable" = "answered",
    ) => ({
      at: null,
      status,
      openSeconds: null,
      node: 0,
      text: "included" as const,
      questions,
    });
    const html = renderReportHtml(
      createLedgerFixture({
        questionForms: {
          state: "measured",
          sessionsNotMeasured: 0,
          counts: { total: 7, answered: 6, cancelled: 1, unreadable: 0 },
          items: [
            makeForm([
              {
                key: "typed-match",
                question: "Typed match",
                options: [
                  {
                    label: "Yes",
                    preselected: true,
                    recommended: false,
                    chosen: true,
                  },
                ],
                typed: "Own words",
                shortened: false,
              },
            ]),
            makeForm([
              {
                key: "automatic",
                question: "Automatic",
                options: [
                  {
                    label: "Yes",
                    preselected: true,
                    recommended: false,
                    chosen: true,
                  },
                ],
                typed: null,
                shortened: false,
              },
            ]),
            makeForm([
              {
                key: "two-preselected",
                question: "Partial match",
                options: [
                  {
                    label: "A",
                    preselected: true,
                    recommended: false,
                    chosen: true,
                  },
                  {
                    label: "B",
                    preselected: true,
                    recommended: false,
                    chosen: false,
                  },
                ],
                typed: null,
                shortened: false,
              },
            ]),
            makeForm([
              {
                key: "different-choice",
                question: "Different option chosen",
                options: [
                  {
                    label: "A",
                    preselected: true,
                    recommended: false,
                    chosen: false,
                  },
                  {
                    label: "B",
                    preselected: false,
                    recommended: false,
                    chosen: true,
                  },
                ],
                typed: null,
                shortened: false,
              },
            ]),
            makeForm([
              {
                key: "two-other-choices",
                question: "Two different options chosen",
                options: [
                  {
                    label: "A",
                    preselected: true,
                    recommended: false,
                    chosen: false,
                  },
                  {
                    label: "B",
                    preselected: true,
                    recommended: false,
                    chosen: false,
                  },
                  {
                    label: "C",
                    preselected: false,
                    recommended: false,
                    chosen: true,
                  },
                  {
                    label: "D",
                    preselected: false,
                    recommended: false,
                    chosen: true,
                  },
                ],
                typed: null,
                shortened: false,
              },
            ]),
            makeForm([
              {
                key: "not-recorded",
                question: "Unknown layout",
                options: [
                  {
                    label: "A",
                    preselected: null,
                    recommended: false,
                    chosen: true,
                  },
                ],
                typed: null,
                shortened: false,
              },
            ]),
            makeForm(
              [
                {
                  key: "unanswered",
                  question: "Unanswered",
                  options: [
                    {
                      label: "A",
                      preselected: false,
                      recommended: false,
                      chosen: false,
                    },
                  ],
                  typed: null,
                  shortened: false,
                },
              ],
              "cancelled",
            ),
          ],
          itemsOmitted: 0,
        },
        evidenceCoverage: COMPLETE_EVIDENCE,
      }),
    );
    const section = questionsSection(html);
    expect(
      section.split(
        "This answer was preselected, so it may have been sent automatically.",
      ).length - 1,
    ).toBe(1);
    for (const question of [
      "Partial match",
      "Different option chosen",
      "Two different options chosen",
    ]) {
      const questionStart = section.indexOf(`<strong>${question}</strong>`);
      const questionEnd = section.indexOf("</div>", questionStart);
      expect(section.slice(questionStart, questionEnd)).not.toContain(
        "This answer was preselected, so it may have been sent automatically.",
      );
    }
    expect(section).toContain("Own answer:");
    expect(section).toContain("Own words</span>");
    expect(section).toContain("Preselected: not recorded.");
    expect(section).not.toContain("No answer.");
  });

  it("renders text-only questions without an empty option list", () => {
    const html = renderReportHtml(
      createLedgerFixture({
        questionForms: {
          state: "measured",
          sessionsNotMeasured: 0,
          counts: { total: 1, answered: 1, cancelled: 0, unreadable: 0 },
          items: [
            {
              at: "2026-10-01T10:00:00.000Z",
              status: "answered",
              openSeconds: null,
              node: 0,
              text: "included",
              questions: [
                {
                  key: "text-field",
                  question: "Write a note",
                  options: [],
                  typed: "Made-up text",
                  shortened: false,
                },
              ],
            },
          ],
          itemsOmitted: 0,
        },
      }),
    );
    const section = questionsSection(html);
    const formStart = section.indexOf('<section class="qa"');
    const formEnd = section.indexOf("</section>", formStart);
    const form = section.slice(formStart, formEnd);
    expect(form).toContain(
      "Form 1 · main · answered · open time not measured · 2026-10-01T10:00:00.000Z",
    );
    expect(form).toContain("<strong>Write a note</strong>");
    expect(form).not.toContain("<ul>");
  });

  it("shows not measured and not recorded without a zero", () => {
    const notMeasured = renderReportHtml(
      createLedgerFixture({
        questionForms: {
          state: "not-measured",
          sessionsNotMeasured: 0,
          counts: { total: 0, answered: 0, cancelled: 0, unreadable: 0 },
          items: [],
          itemsOmitted: 0,
        },
      }),
    );
    expect(questionsSection(notMeasured)).toContain(
      "Question forms: not measured.",
    );
    expect(questionsSection(notMeasured)).toContain("Question forms leave out");
    expect(questionsSection(notMeasured)).toContain(
      "This record keeps no question or answer text.",
    );

    const notRecorded = renderReportHtml(createLedgerFixture());
    expect(questionsSection(notRecorded)).not.toContain("<th>Text</th>");
    expect(questionsSection(notRecorded)).toContain(
      "Question forms were not recorded for this session.",
    );
    expect(questionsSection(notRecorded)).toContain(
      "This record keeps no question or answer text.",
    );
    expect(questionsSection(notRecorded)).toContain("Question forms leave out");
    expect(questionsSection(notRecorded)).not.toContain("0 answered");
  });

  it("names the newer consent when question forms need it", () => {
    const needsConsent = renderReportHtml(
      createLedgerFixture({
        questionForms: {
          state: "not-measured",
          reason: "needs-consent",
          sessionsNotMeasured: 2,
          counts: { total: 0, answered: 0, cancelled: 0, unreadable: 0 },
          items: [],
          itemsOmitted: 0,
        },
      }),
    );
    expect(questionsSection(needsConsent)).toContain(
      "Question forms: not measured (needs the new consent text; run ags retrospective enable).",
    );
  });

  function formWith(
    sentByTimer: boolean | undefined,
    question = "Made-up question",
    typed: string | null = null,
  ) {
    return {
      at: "2026-10-01T10:00:00.000Z",
      status: "answered" as const,
      openSeconds: 5,
      node: 0,
      text: "included" as const,
      ...(sentByTimer === undefined ? {} : { sentByTimer }),
      questions: [
        {
          key: "choice",
          question,
          options: [
            {
              label: "Yes",
              preselected: true,
              recommended: false,
              chosen: true,
            },
          ],
          typed,
          shortened: false,
        },
      ],
    };
  }

  function timerSection(sentByTimer: boolean | undefined): string {
    return questionsSection(
      renderReportHtml(
        createLedgerFixture({
          questionForms: {
            state: "measured",
            sessionsNotMeasured: 0,
            counts: { total: 1, answered: 1, cancelled: 0, unreadable: 0 },
            items: [formWith(sentByTimer)],
            itemsOmitted: 0,
          },
          evidenceCoverage: COMPLETE_EVIDENCE,
        }),
      ),
    );
  }

  it("marks the timer in the table and in the form heading, and above the questions", () => {
    const section = timerSection(true);
    expect(section).toContain("<td>answered by the timer</td>");
    expect(section).toContain(
      "Form 1 · main · answered by the timer · open 5 s · 2026-10-01T10:00:00.000Z",
    );
    const timerLine =
      "This form was not finished in time, so the host's timer sent it with these values.";
    expect(section).toContain(timerLine);
    const formStart = section.indexOf('<section class="qa"');
    const timerAt = section.indexOf(timerLine);
    const questionAt = section.indexOf("<strong>Made-up question</strong>");
    expect(formStart).toBeLessThan(timerAt);
    expect(timerAt).toBeLessThan(questionAt);
    expect(section).not.toContain(
      "This answer was preselected, so it may have been sent automatically.",
    );
  });

  it("shows a person's answer as answered, without the automatic hint", () => {
    const section = timerSection(false);
    expect(section).toContain("<td>answered</td>");
    expect(section).toContain("Form 1 · main · answered · open 5 s");
    expect(section).not.toContain("answered by the timer");
    expect(section).not.toContain("was not finished in time");
    expect(section).not.toContain(
      "This answer was preselected, so it may have been sent automatically.",
    );
  });

  it("keeps the automatic hint only when the host does not say", () => {
    const section = timerSection(undefined);
    expect(section).toContain("<td>answered</td>");
    expect(section).toContain(
      '<p class="hint">This answer was preselected, so it may have been sent automatically.</p>',
    );
    expect(section).not.toContain("was not finished in time");
  });

  it("never marks a form with no answers as sent by the timer", () => {
    const section = questionsSection(
      renderReportHtml(
        createLedgerFixture({
          questionForms: {
            state: "measured",
            sessionsNotMeasured: 0,
            counts: { total: 2, answered: 2, cancelled: 0, unreadable: 0 },
            items: [
              {
                at: "2026-10-01T10:00:00.000Z",
                status: "answered",
                openSeconds: 1,
                node: 0,
                text: "included",
                questions: [
                  {
                    key: "choice",
                    question: "Made-up question",
                    options: [],
                    typed: null,
                    shortened: false,
                  },
                ],
              },
              {
                at: "2026-10-01T10:01:00.000Z",
                status: "answered",
                openSeconds: 1,
                node: 1,
                text: "text-off",
              },
            ],
            itemsOmitted: 0,
          },
          evidenceCoverage: COMPLETE_EVIDENCE,
        }),
      ),
    );
    expect(section).toContain('<section class="qa"');
    expect(section).toContain("<td>answered</td>");
    expect(section).not.toContain("answered by the timer");
    expect(section).not.toContain("was not finished in time");
    expect(section).not.toContain("The host's timer sent");
  });

  it("marks every nightly form and explains the reason once", () => {
    const section = questionsSection(
      renderReportHtml(
        createLedgerFixture({
          questionForms: {
            state: "measured",
            sessionsNotMeasured: 0,
            counts: { total: 2, answered: 1, cancelled: 1, unreadable: 0 },
            items: [
              {
                at: "2026-10-01T10:00:00.000Z",
                status: "answered",
                openSeconds: 1,
                node: 0,
                text: "nobody-asked",
              },
              {
                at: "2026-10-01T10:01:00.000Z",
                status: "cancelled",
                openSeconds: null,
                node: 1,
                text: "nobody-asked",
              },
            ],
            itemsOmitted: 0,
          },
          evidenceCoverage: COMPLETE_EVIDENCE,
        }),
      ),
    );
    expect(section.match(/<td>nobody asked<\/td>/g)).toHaveLength(2);
    const sentence = section.match(/<p>Nobody asked:[^<]*<\/p>/g) ?? [];
    expect(sentence).toHaveLength(1);
    expect(sentence[0]).toContain(
      "To keep the text, prepare the session with: ags retrospective prepare --session &lt;file&gt;",
    );
    expect(section).not.toContain("<file>");
  });

  it("calls a typed value an own answer only when a person sent it", () => {
    const timerPart = {
      state: "measured" as const,
      sessionsNotMeasured: 0,
      counts: { total: 1, answered: 1, cancelled: 0, unreadable: 0 },
      items: [formWith(true, "Made-up question", "main")],
      itemsOmitted: 0,
    };
    const timerSection = questionsSection(
      renderReportHtml(
        createLedgerFixture({
          questionForms: timerPart,
          evidenceCoverage: COMPLETE_EVIDENCE,
        }),
      ),
    );
    expect(timerSection).toContain(
      'Text in the field: <span class="q-text">main</span>',
    );
    expect(timerSection).not.toContain("Own answer:");

    const personSection = questionsSection(
      renderReportHtml(
        createLedgerFixture({
          questionForms: {
            ...timerPart,
            items: [formWith(false, "Made-up question", "main")],
          },
          evidenceCoverage: COMPLETE_EVIDENCE,
        }),
      ),
    );
    expect(personSection).toContain(
      'Own answer: <span class="q-text">main</span>',
    );
    expect(personSection).not.toContain("Text in the field:");
  });

  it("marks the timer in the table without question text", () => {
    const section = questionsSection(
      renderReportHtml(
        createLedgerFixture({
          questionForms: {
            state: "measured",
            sessionsNotMeasured: 0,
            counts: { total: 1, answered: 1, cancelled: 0, unreadable: 0 },
            items: [
              {
                at: "2026-10-01T10:00:00.000Z",
                status: "answered",
                openSeconds: 5,
                node: 0,
                text: "text-off",
                sentByTimer: true,
              },
            ],
            itemsOmitted: 0,
          },
          evidenceCoverage: COMPLETE_EVIDENCE,
        }),
      ),
    );
    expect(section).toContain("<td>answered by the timer</td>");
    expect(section).not.toContain("was not finished in time");
    expect(section).not.toContain("This answer was preselected");
  });

  it("counts the timer answers after the count sentence, with a lower bound when forms are not listed", () => {
    const timed = formWith(true);
    const person = formWith(false);
    const listed = timerSection(true);
    expect(listed).toContain("The host's timer sent 1 of the answers.");
    expect(listed.indexOf("1 question form: 1 answered")).toBeLessThan(
      listed.indexOf("The host's timer sent 1 of the answers."),
    );

    const two = questionsSection(
      renderReportHtml(
        createLedgerFixture({
          questionForms: {
            state: "measured",
            sessionsNotMeasured: 0,
            counts: { total: 3, answered: 3, cancelled: 0, unreadable: 0 },
            items: [timed, { ...timed, node: 1 }, person],
            itemsOmitted: 0,
          },
          evidenceCoverage: COMPLETE_EVIDENCE,
        }),
      ),
    );
    expect(two).toContain("The host's timer sent 2 of the answers.");

    const omitted = questionsSection(
      renderReportHtml(
        createLedgerFixture({
          questionForms: {
            state: "measured",
            sessionsNotMeasured: 0,
            counts: { total: 3, answered: 3, cancelled: 0, unreadable: 0 },
            items: [timed, { ...timed, node: 1 }, person],
            itemsOmitted: 7,
          },
          evidenceCoverage: COMPLETE_EVIDENCE,
        }),
      ),
    );
    expect(omitted).toContain(
      "The host's timer sent at least 2 of the answers.",
    );

    expect(timerSection(false)).not.toContain("The host's timer sent");
  });
});

describe("open time rendering", () => {
  it("rounds down and covers the boundaries the plan names", () => {
    expect(formatOpenSeconds(null)).toBe("not measured");
    expect(formatOpenSeconds(0)).toBe("0 s");
    expect(formatOpenSeconds(45)).toBe("45 s");
    expect(formatOpenSeconds(59)).toBe("59 s");
    expect(formatOpenSeconds(60)).toBe("1 min");
    expect(formatOpenSeconds(3_590)).toBe("59 min");
    expect(formatOpenSeconds(3_599)).toBe("59 min");
    expect(formatOpenSeconds(3_600)).toBe("1 h 0 min");
    expect(formatOpenSeconds(7_199)).toBe("1 h 59 min");
    expect(formatOpenSeconds(7_200)).toBe("2 h 0 min");
  });
});

describe("question repeats on the record page", () => {
  type OptionSpec = {
    label: string;
    chosen?: boolean;
    preselected?: boolean | null;
    recommended?: boolean;
  };
  type QuestionSpec = {
    key: string;
    question: string;
    options?: OptionSpec[];
    typed?: string | null;
    shortened?: boolean;
  };
  type FormSpec = {
    at?: string | null;
    status?: "answered" | "cancelled" | "unreadable";
    openSeconds?: number | null;
    node?: number;
    sentByTimer?: boolean;
    text?: "text-off";
    questions?: QuestionSpec[];
  };

  function repeatItems(specs: FormSpec[]): QuestionFormItem[] {
    return specs.map((spec, index) => {
      const base = {
        at:
          spec.at === undefined
            ? `2026-10-01T10:00:${String(index).padStart(2, "0")}.000Z`
            : spec.at,
        status: spec.status ?? "answered",
        openSeconds: spec.openSeconds ?? null,
        node: spec.node ?? 0,
        ...(spec.sentByTimer === undefined
          ? {}
          : { sentByTimer: spec.sentByTimer }),
      };
      if (spec.text === "text-off" || spec.questions === undefined)
        return { ...base, text: "text-off" };
      return {
        ...base,
        text: "included" as const,
        questions: spec.questions.map((question) => ({
          key: question.key,
          question: question.question,
          options: (question.options ?? [{ label: "Yes", chosen: true }]).map(
            (option) => ({
              label: option.label,
              preselected:
                option.preselected === undefined ? false : option.preselected,
              recommended: option.recommended ?? false,
              chosen: option.chosen ?? false,
            }),
          ),
          typed: question.typed === undefined ? null : question.typed,
          shortened: question.shortened ?? false,
        })),
      };
    });
  }

  function repeatPage(specs: FormSpec[]): { html: string; section: string } {
    const items = repeatItems(specs);
    const html = renderReportHtml(
      createLedgerFixture({
        questionForms: {
          state: "measured",
          sessionsNotMeasured: 0,
          counts: {
            total: items.length,
            answered: items.filter((item) => item.status === "answered").length,
            cancelled: items.filter((item) => item.status === "cancelled")
              .length,
            unreadable: items.filter((item) => item.status === "unreadable")
              .length,
          },
          items,
          itemsOmitted: 0,
        },
        evidenceCoverage: COMPLETE_EVIDENCE,
      }),
    );
    const start = html.indexOf("<h3>Question forms</h3>");
    const end = html.indexOf("<h3>Decision records</h3>", start);
    return { html, section: html.slice(start, end < 0 ? undefined : end) };
  }

  function manyForms(total: number, alike = true): FormSpec[] {
    const specs: FormSpec[] = [];
    for (let start = 0; start < total; start += 20) {
      const questions: QuestionSpec[] = [];
      for (let offset = 0; offset < 20 && start + offset < total; offset += 1) {
        const position = start + offset;
        questions.push({
          key: "field-1",
          question:
            alike && position >= total - 2
              ? "Deploy the database"
              : `topic-${position}`,
        });
      }
      specs.push({ questions });
    }
    return specs;
  }

  it("AC-027 shows six attempts once and folds the five earlier forms", () => {
    const repeated = { key: "choice", question: "Deploy the database" };
    const specs: FormSpec[] = [];
    for (let index = 0; index < 5; index += 1)
      specs.push({ status: "cancelled", questions: [repeated] });
    specs.push({ questions: [repeated] });
    const { html, section } = repeatPage(specs);
    expect(section).toContain("6 question forms");
    const body = section.slice(
      section.indexOf("<tbody>"),
      section.indexOf("</tbody>"),
    );
    expect((body.match(/<tr>/g) ?? []).length).toBe(6);
    expect((section.match(/6 attempts/g) ?? []).length).toBe(1);
    expect(section).toContain(
      '6 attempts. Cancelled before in <a href="#sec-form-1">form 1</a>, <a href="#sec-form-2">form 2</a>, <a href="#sec-form-3">form 3</a>, <a href="#sec-form-4">form 4</a>, <a href="#sec-form-5">form 5</a>.',
    );
    expect((section.match(/asked again, last in/g) ?? []).length).toBe(5);
    for (const match of section.matchAll(
      /asked again, last in <a href="#sec-form-(\d+)">/g,
    ))
      expect(match[1]).toBe("6");
    for (let number = 1; number <= 6; number += 1)
      expect(html).toContain(`id="sec-form-${number}"`);
    for (const match of section.matchAll(/href="#sec-form-(\d+)"/g))
      expect(html).toContain(`id="sec-form-${match[1]}"`);
  });

  it("AC-029 shows every question that came back once, with two attempts", () => {
    const specs: FormSpec[] = [];
    for (const [key, question] of [
      ["a", "alpha"],
      ["b", "beta"],
      ["c", "gamma"],
    ] as const) {
      specs.push({ status: "cancelled", questions: [{ key, question }] });
      specs.push({ questions: [{ key, question }] });
    }
    const { section } = repeatPage(specs);
    expect((section.match(/2 attempts/g) ?? []).length).toBe(3);
    expect((section.match(/asked again, last in/g) ?? []).length).toBe(3);
    expect(section).toContain(
      "3 questions in the forms with text. 3 of them were cancelled and asked again; each counts once.",
    );
    expect(section).not.toContain("Similar questions");
  });

  it("shows nothing about attempts when no question came back", () => {
    const { section } = repeatPage([
      { questions: [{ key: "a", question: "alpha" }] },
      { questions: [{ key: "b", question: "beta" }] },
      { questions: [{ key: "c", question: "gamma" }] },
    ]);
    expect(section).not.toContain("attempts");
    expect(section).not.toContain("asked again");
    expect(section).not.toContain("Similar questions");
    expect(section).toContain("3 questions in the forms with text.");
  });

  it("counts questions and the ones that came back with 0, 1 and several", () => {
    const empty = repeatPage([{ questions: [] }]).section;
    expect(empty).toContain("0 questions in the forms with text.");
    expect(empty).not.toContain("cancelled and asked again");

    const one = repeatPage([
      { status: "cancelled", questions: [{ key: "a", question: "alpha" }] },
      { questions: [{ key: "a", question: "alpha" }] },
    ]).section;
    expect(one).toContain(
      "1 question in the forms with text. 1 of them was cancelled and asked again; it counts once.",
    );

    const several = repeatPage([
      { status: "cancelled", questions: [{ key: "a", question: "alpha" }] },
      { questions: [{ key: "a", question: "alpha" }] },
      { status: "cancelled", questions: [{ key: "b", question: "beta" }] },
      { questions: [{ key: "b", question: "beta" }] },
      { status: "cancelled", questions: [{ key: "c", question: "gamma" }] },
      { questions: [{ key: "c", question: "gamma" }] },
    ]).section;
    expect(several).toContain(
      "3 questions in the forms with text. 3 of them were cancelled and asked again; each counts once.",
    );
  });

  it("keeps table numbers when forms without text stand between", () => {
    const { html, section } = repeatPage([
      {
        status: "cancelled",
        questions: [{ key: "choice", question: "Deploy the database" }],
      },
      { text: "text-off" },
      { questions: [{ key: "choice", question: "Deploy the database" }] },
    ]);
    expect(html).toContain('id="sec-form-1"');
    expect(html).toContain('id="sec-form-3"');
    expect(html).not.toContain('id="sec-form-2"');
    expect(section).toContain('href="#sec-form-1"');
    expect(section).toContain("2 attempts. Cancelled before in");
  });

  it("lists a group with every kind of answer", () => {
    const question = "Deploy the database";
    const { section } = repeatPage([
      {
        questions: [
          { key: "k1", question, options: [{ label: "Alpha", chosen: true }] },
        ],
      },
      { questions: [{ key: "k2", question, options: [], typed: "alpha" }] },
      {
        questions: [
          {
            key: "k3",
            question,
            options: [{ label: "Alpha", chosen: true }],
            typed: "alpha",
          },
        ],
      },
      { questions: [{ key: "k4", question, options: [{ label: "Alpha" }] }] },
      {
        status: "cancelled",
        questions: [
          { key: "k5", question, options: [{ label: "Alpha", chosen: true }] },
        ],
      },
      { status: "unreadable", questions: [{ key: "k6", question }] },
      {
        sentByTimer: true,
        questions: [
          { key: "k7", question, options: [{ label: "Alpha", chosen: true }] },
        ],
      },
    ]);
    expect(section).toContain("<h4>Similar questions</h4>");
    expect(section).toContain(
      "Fixed rules compare the words of questions and answers. A group can miss a question or hold a wrong one, and answers that share words can still mean different things.",
    );
    expect(section).toContain(
      "Group 1 · 7 questions · 1 session · all 3 answers similar",
    );
    expect(section).toContain("newest 2026-10-01T10:00:06.000Z");
    expect(section).toContain("Answer: <strong>Alpha</strong>");
    expect(section).toContain('Own answer: <span class="q-text">alpha</span>');
    expect(section).toContain(
      'Answer: <strong>Alpha</strong>; Own answer: <span class="q-text">alpha</span>',
    );
    expect(section).toContain("· No answer");
    expect(section).toContain("· Cancelled");
    expect(section).toContain("· Not readable");
    expect(section).toContain(
      "Sent by the host's timer, not counted: <strong>Alpha</strong>",
    );
  });

  it("says how many answers were similar", () => {
    const question = "Deploy the database";
    const notMeasured = repeatPage([
      { questions: [{ key: "a", question, options: [{ label: "Alpha" }] }] },
      { questions: [{ key: "b", question, options: [{ label: "Beta" }] }] },
    ]).section;
    expect(notMeasured).toContain("similar answers: not measured");

    const all = repeatPage([
      {
        questions: [
          { key: "a", question, options: [{ label: "Alpha", chosen: true }] },
        ],
      },
      {
        questions: [
          { key: "b", question, options: [{ label: "Alpha", chosen: true }] },
        ],
      },
    ]).section;
    expect(all).toContain("all 2 answers similar");

    const none = repeatPage([
      {
        questions: [
          { key: "a", question, options: [{ label: "Alpha", chosen: true }] },
        ],
      },
      {
        questions: [
          { key: "b", question, options: [{ label: "Zeta", chosen: true }] },
        ],
      },
    ]).section;
    expect(none).toContain("no two answers similar");

    const some = repeatPage([
      {
        questions: [
          { key: "a", question, options: [{ label: "Alpha", chosen: true }] },
        ],
      },
      {
        questions: [
          { key: "b", question, options: [{ label: "Alpha", chosen: true }] },
        ],
      },
      {
        questions: [
          { key: "c", question, options: [{ label: "Alpha", chosen: true }] },
        ],
      },
      {
        questions: [
          { key: "d", question, options: [{ label: "Zeta", chosen: true }] },
        ],
      },
    ]).section;
    expect(some).toContain("3 of 4 answers similar");
  });

  it("writes the usual answer escaped, on one line", () => {
    const label = '<img src=x onerror=alert(1)> "quoted"';
    const { section } = repeatPage([
      {
        questions: [
          {
            key: "a",
            question: "Deploy the database",
            options: [{ label, chosen: true }],
          },
        ],
      },
      {
        questions: [
          {
            key: "b",
            question: "Deploy the database",
            options: [{ label, chosen: true }],
          },
        ],
      },
    ]);
    expect(section).toContain(
      "usual answer: “&lt;img src=x onerror=alert(1)&gt; &quot;quoted&quot;”",
    );
    expect(section).not.toContain("<img src=x");
  });

  it("counts a helper session in a group", () => {
    const { section } = repeatPage([
      {
        node: 0,
        questions: [
          {
            key: "a",
            question: "Deploy the database",
            options: [{ label: "Alpha", chosen: true }],
          },
        ],
      },
      {
        node: 1,
        questions: [
          {
            key: "b",
            question: "Deploy the database",
            options: [{ label: "Alpha", chosen: true }],
          },
        ],
      },
    ]);
    expect(section).toContain("Group 1 · 2 questions · 2 sessions ·");
  });

  it("escapes hostile text in a fold and in the group list", () => {
    const hostile = 'Deploy <script>alert("q")</script> database';
    const { section } = repeatPage([
      {
        status: "cancelled",
        questions: [{ key: "field-3", question: hostile }],
      },
      {
        questions: [
          {
            key: "field-3",
            question: hostile,
            options: [{ label: "<img onerror=bad>Alpha", chosen: true }],
            typed: '<script>typed</script> & "',
          },
        ],
      },
      {
        questions: [
          {
            key: "field-4",
            question: "Deploy database",
            options: [{ label: "Alpha", chosen: true }],
          },
        ],
      },
    ]);
    expect(section).not.toContain("<script>");
    expect(section).not.toContain("<img onerror=bad>");
    const summaryStart = section.indexOf("<details><summary>");
    const summary = section.slice(
      summaryStart,
      section.indexOf("</summary>", summaryStart),
    );
    expect(summary).toContain(
      "Deploy &lt;script&gt;alert(&quot;q&quot;)&lt;/script&gt; database",
    );
    expect(summary).toContain("asked again, last in");
    expect(section).toContain("&lt;img onerror=bad&gt;Alpha");
    expect(section).toContain(
      "&lt;script&gt;typed&lt;/script&gt; &amp; &quot;",
    );
    expect(section).toContain("· 2 attempts");
    expect(section).toContain("<h4>Similar questions</h4>");
  });

  it("shows no attempt when only an unreadable form read the same question", () => {
    const { section } = repeatPage([
      {
        status: "unreadable",
        questions: [{ key: "choice", question: "Deploy the database" }],
      },
      { questions: [{ key: "choice", question: "Deploy the database" }] },
    ]);
    expect(section).toContain("2 questions in the forms with text.");
    expect(section).not.toContain("attempts");
    expect(section).not.toContain("asked again");
  });

  it("counts questions above the comparison limit as not compared", () => {
    const over = repeatPage(manyForms(2_020)).section;
    expect(over).toContain("20 older questions were not compared.");
    expect(over).toContain("<h4>Similar questions</h4>");

    const one = repeatPage(manyForms(2_001)).section;
    expect(one).toContain("1 older question was not compared.");

    const exactly = repeatPage(manyForms(2_000)).section;
    expect(exactly).not.toContain("not compared");
  });

  it("says how many older questions were not compared when no group is left", () => {
    const over = repeatPage(manyForms(2_020, false)).section;
    expect(over).toContain("<h4>Similar questions</h4>");
    expect(over).toContain(
      "No group among the newest 2,000 questions. 20 older questions were not compared.",
    );

    const one = repeatPage(manyForms(2_001, false)).section;
    expect(one).toContain(
      "No group among the newest 2,000 questions. 1 older question was not compared.",
    );

    const exactly = repeatPage(manyForms(2_000, false)).section;
    expect(exactly).not.toContain("Similar questions");
  });

  it("uses table numbers in the group links when forms without text stand between", () => {
    const { html, section } = repeatPage([
      { text: "text-off" },
      {
        questions: [
          {
            key: "field-1",
            question: "Deploy the database",
            options: [{ label: "Alpha", chosen: true }],
          },
        ],
      },
      { text: "text-off" },
      {
        questions: [
          {
            key: "field-2",
            question: "Deploy database",
            options: [{ label: "Zeta", chosen: true }],
          },
        ],
      },
    ]);
    expect(section).toContain('<li><a href="#sec-form-2">Form 2</a>');
    expect(section).toContain('<li><a href="#sec-form-4">Form 4</a>');
    expect(html).toContain('id="sec-form-2"');
    expect(html).toContain('id="sec-form-4"');
    expect(html).not.toContain('id="sec-form-1"');
    expect(html).not.toContain('id="sec-form-3"');
  });

  it("shows the attempt count only for the question that came back", () => {
    const back = { key: "field-1", question: "Deploy the database" };
    const { section } = repeatPage([
      { status: "cancelled", questions: [back] },
      { questions: [back] },
      {
        questions: [
          {
            key: "field-2",
            question: "Deploy the database",
            options: [{ label: "Alpha", chosen: true }],
          },
        ],
      },
    ]);
    expect((section.match(/· 2 attempts/g) ?? []).length).toBe(1);
    const repeated = section.slice(
      section.indexOf('<li><a href="#sec-form-2">'),
    );
    expect(repeated.slice(0, repeated.indexOf("</li>"))).toContain(
      "· 2 attempts",
    );
    const single = section.slice(section.indexOf('<li><a href="#sec-form-3">'));
    expect(single.slice(0, single.indexOf("</li>"))).not.toContain("attempts");
  });

  it("keeps the options and notes of a folded question", () => {
    const { section } = repeatPage([
      {
        status: "cancelled",
        questions: [
          {
            key: "field-1",
            question: "Deploy the database",
            options: [{ label: "Alpha", chosen: true }],
            typed: "keep this",
          },
        ],
      },
      {
        questions: [
          {
            key: "field-1",
            question: "Deploy the database",
            options: [{ label: "Alpha", chosen: true }],
          },
        ],
      },
    ]);
    const start = section.indexOf("<details>");
    const details = section.slice(start, section.indexOf("</details>", start));
    expect(details).toContain("<summary>");
    expect(details).toContain("<strong>Alpha</strong>");
    expect(details).toContain(
      'Own answer: <span class="q-text">keep this</span>',
    );
    expect(details).not.toContain("<strong>Deploy the database</strong>");
  });

  it("folds only the question of a form that came back", () => {
    const back = { key: "field-2", question: "Deploy the database" };
    const { section } = repeatPage([
      {
        status: "cancelled",
        questions: [{ key: "field-1", question: "Alpha question" }, back],
      },
      {
        questions: [{ key: "field-1", question: "Zeta question" }, back],
      },
    ]);
    expect((section.match(/2 attempts/g) ?? []).length).toBe(1);
    expect((section.match(/asked again, last in/g) ?? []).length).toBe(1);
    const form1 = section.slice(
      section.indexOf('id="sec-form-1"'),
      section.indexOf('id="sec-form-2"'),
    );
    const open = form1.slice(0, form1.indexOf("<details>"));
    expect(open).toContain("<strong>Alpha question</strong>");
    expect(open).not.toContain("attempts");
    const summary = form1.slice(
      form1.indexOf("<summary>"),
      form1.indexOf("</summary>"),
    );
    expect(summary).toContain("Deploy the database");
    expect(summary).not.toContain("Alpha question");

    const form2 = section.slice(section.indexOf('id="sec-form-2"'));
    const openBlock = form2.slice(
      form2.indexOf("<strong>Zeta question</strong>"),
      form2.indexOf("</div>", form2.indexOf("<strong>Zeta question</strong>")),
    );
    expect(openBlock).not.toContain("attempts");
    const hintBlock = form2.slice(
      form2.indexOf("<strong>Deploy the database</strong>"),
      form2.indexOf(
        "</div>",
        form2.indexOf("<strong>Deploy the database</strong>"),
      ),
    );
    expect(hintBlock).toContain("2 attempts");
  });

  it("shows none of the new parts when text is off", () => {
    const { html, section } = repeatPage([
      { text: "text-off" },
      { text: "text-off" },
    ]);
    expect(section).not.toContain("questions in the forms with text");
    expect(section).not.toContain("Similar questions");
    expect(section).not.toContain("attempts");
    expect(html).not.toContain('href="#sec-form-');
    expect(html).not.toContain('id="sec-form-');
  });
});
