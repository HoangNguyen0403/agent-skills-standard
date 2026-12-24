import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NodeKey } from "../src/retrospective/contracts";
import type { LedgerFolder } from "../src/retrospective/ledger";
import {
  claimRun,
  publishRun,
  resolveArtifact,
  sessionToken,
  type PublishArtifact,
} from "../src/retrospective/store";
import {
  computeRates,
  isComparableTrend,
  loadPreviousReports,
  type ComputableLedger,
  type SessionRates,
} from "../src/retrospective/trend";

const roots: string[] = [];

async function newRoot(): Promise<string> {
  const realTmp = await fs.realpath(os.tmpdir());
  const dir = await fs.mkdtemp(path.join(realTmp, "ags-trend-"));
  roots.push(dir);
  return dir;
}

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const dir of roots.splice(0)) {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

const OTHER_SESSION = sessionToken({
  hostId: "test-host",
  sessionId: "sess-elsewhere",
});

function makeSampleLedger(
  session: string | null,
  folder: LedgerFolder | null,
  to: string,
  extra: {
    turnsMain?: number;
    turnsOthers?: number;
    costCentsMain?: number;
    costCentsOthers?: number;
    compactionsMain?: number;
    answers?: number;
    errorStops?: number;
    toolCalls?: number;
    failedToolCalls?: number;
    lookupCalls?: number;
    lookupNoMatch?: number;
    editEpisodesMain?: number;
    editEpisodesOthers?: number;
    unguardedEditsMain?: number;
    unguardedEditsOthers?: number;
    agents?: Array<{ turns: number }>;
  } = {},
) {
  const claims: Array<{
    template: string;
    values: Record<string, number | string>;
    scope: { nodes: NodeKey[]; from: string; to: string };
  }> = [
    {
      template: "coverage",
      values: {},
      scope: {
        nodes: [{ hostId: "h", sessionId: "s" }],
        from: "2026-10-01T00:00:00Z",
        to,
      },
    },
  ];

  if (
    extra.turnsMain !== undefined ||
    extra.costCentsMain !== undefined ||
    extra.compactionsMain !== undefined
  ) {
    claims.push({
      template: "cost-drivers",
      values: {
        turnsMain: extra.turnsMain ?? 50,
        turnsOthers: extra.turnsOthers ?? 50,
        costCentsMain: extra.costCentsMain ?? 100,
        costCentsOthers: extra.costCentsOthers ?? 100,
        compactionsMain: extra.compactionsMain ?? 0,
      },
      scope: {
        nodes: [{ hostId: "h", sessionId: "s" }],
        from: "2026-10-01T00:00:00Z",
        to,
      },
    });
  }

  if (extra.answers !== undefined) {
    claims.push({
      template: "permission-answers",
      values: { answers: extra.answers, answersBasis: "successful-responses" },
      scope: {
        nodes: [{ hostId: "h", sessionId: "s" }],
        from: "2026-10-01T00:00:00Z",
        to,
      },
    });
  }

  if (extra.errorStops !== undefined) {
    claims.push({
      template: "error-stop-exposure",
      values: { errorStops: extra.errorStops },
      scope: {
        nodes: [{ hostId: "h", sessionId: "s" }],
        from: "2026-10-01T00:00:00Z",
        to,
      },
    });
  }

  if (extra.toolCalls !== undefined || extra.failedToolCalls !== undefined) {
    claims.push({
      template: "tool-errors",
      values: {
        toolCalls: extra.toolCalls ?? 0,
        failedToolCalls: extra.failedToolCalls ?? 0,
      },
      scope: {
        nodes: [{ hostId: "h", sessionId: "s" }],
        from: "2026-10-01T00:00:00Z",
        to,
      },
    });
  }

  if (extra.lookupCalls !== undefined || extra.lookupNoMatch !== undefined) {
    claims.push({
      template: "ags-lookups",
      values: {
        calls: extra.lookupCalls ?? 0,
        noMatchCalls: extra.lookupNoMatch ?? 0,
      },
      scope: {
        nodes: [{ hostId: "h", sessionId: "s" }],
        from: "2026-10-01T00:00:00Z",
        to,
      },
    });
  }

  if (
    extra.editEpisodesMain !== undefined ||
    extra.unguardedEditsMain !== undefined
  ) {
    claims.push({
      template: "routing-order",
      values: {
        editEpisodesMain: extra.editEpisodesMain ?? 0,
        editEpisodesOthers: extra.editEpisodesOthers ?? 0,
        unguardedEditsMain: extra.unguardedEditsMain ?? 0,
        unguardedEditsOthers: extra.unguardedEditsOthers ?? 0,
      },
      scope: {
        nodes: [{ hostId: "h", sessionId: "s" }],
        from: "2026-10-01T00:00:00Z",
        to,
      },
    });
  }

  return {
    schemaVersion: 1,
    session,
    folder,
    claims,
    agents: extra.agents ?? [{ turns: 100 }],
  };
}

async function publishTestLedger(
  root: string,
  sessionId: string,
  checkpointId: string,
  ledgerContent: string,
  hostId = "test-host",
) {
  const main: NodeKey = { hostId, sessionId };
  const claim = await claimRun(root, main, checkpointId, { layout: "v2" });
  const summaryId = `${claim.runId}.summary`;
  const ledgerId = `${claim.runId}.ledger`;
  const htmlId = `${claim.runId}.html`;
  const artifacts: PublishArtifact[] = [
    { artifactId: summaryId, kind: "summary", content: "# Summary" },
    { artifactId: ledgerId, kind: "ledger", content: ledgerContent },
    {
      artifactId: htmlId,
      kind: "html",
      content: "<!doctype html><html></html>",
    },
  ];
  return await publishRun(claim, artifacts, {
    status: "complete",
    layout: "v2",
    schemaVersion: 2,
  });
}

describe("computeRates", () => {
  it("calculates all rate metrics with positive values and rounds appropriately", () => {
    const ledger: ComputableLedger = {
      session: "sess-1234",
      claims: [
        {
          template: "coverage",
          values: {},
          scope: { to: "2026-10-01T15:30:00Z" },
        },
        {
          template: "cost-drivers",
          values: {
            turnsMain: 60,
            turnsOthers: 40,
            costCentsMain: 120,
            costCentsOthers: 80,
            compactionsMain: 2,
          },
        },
        {
          template: "permission-answers",
          values: {
            answers: 5,
            answersBasis: "successful-responses",
          },
        },
        {
          template: "error-stop-exposure",
          values: {
            errorStops: 3,
          },
        },
        {
          template: "tool-errors",
          values: {
            failedToolCalls: 4,
            toolCalls: 50,
          },
        },
        {
          template: "ags-lookups",
          values: {
            noMatchCalls: 6,
            calls: 20,
          },
        },
        {
          template: "routing-order",
          values: {
            editEpisodesMain: 12,
            editEpisodesOthers: 8,
            unguardedEditsMain: 3,
            unguardedEditsOthers: 2,
          },
        },
      ],
      agents: [{ turns: 100 }],
    };

    const rates = computeRates(ledger);
    expect(rates).toEqual({
      session: "sess-1234",
      to: "2026-10-01T15:30:00Z",
      turns: 100,
      costCentsPer100Turns: 200,
      permissionAnswersPer100TurnsTenths: 50,
      errorStopsPer100TurnsTenths: 30,
      toolErrorsPer100CallsTenths: 80,
      lookupMissPercent: 30,
      compactionsPer100TurnsTenths: 20,
      unguardedEditPercent: 25,
      evidenceMode: "unknown",
      coverage: "unknown",
      treeState: "unknown",
      evidenceState: "unknown",
      evidenceKnown: false,
    });
  });

  it("returns turns 0 and all null rates when total assistant turns is 0", () => {
    const ledger: ComputableLedger = {
      session: "sess-zero",
      claims: [
        {
          template: "coverage",
          values: {},
          scope: { to: "2026-10-02T10:00:00Z" },
        },
        {
          template: "cost-drivers",
          values: {
            turnsMain: 0,
            turnsOthers: 0,
            costCentsMain: 500,
            costCentsOthers: 0,
            compactionsMain: 1,
          },
        },
        {
          template: "permission-answers",
          values: { answers: 10, answersBasis: "successful-responses" },
        },
        {
          template: "error-stop-exposure",
          values: { errorStops: 5 },
        },
      ],
      agents: [{ turns: 0 }],
    };

    const rates = computeRates(ledger);
    expect(rates).toEqual({
      session: "sess-zero",
      to: "2026-10-02T10:00:00Z",
      turns: 0,
      costCentsPer100Turns: null,
      permissionAnswersPer100TurnsTenths: null,
      errorStopsPer100TurnsTenths: null,
      toolErrorsPer100CallsTenths: null,
      lookupMissPercent: null,
      compactionsPer100TurnsTenths: null,
      unguardedEditPercent: null,
      evidenceMode: "unknown",
      coverage: "unknown",
      treeState: "unknown",
      evidenceState: "unknown",
      evidenceKnown: false,
    });
  });

  it("falls back to summing agents turns when cost-drivers claim is absent", () => {
    const ledger: ComputableLedger = {
      session: "sess-no-cost-drivers",
      claims: [
        {
          template: "coverage",
          values: {},
          scope: { to: "2026-10-03T12:00:00Z" },
        },
        {
          template: "permission-answers",
          values: { answers: 2, answersBasis: "successful-responses" },
        },
      ],
      agents: [{ turns: 25 }, { turns: 15 }],
    };

    const rates = computeRates(ledger);
    expect(rates.turns).toBe(40);
    expect(rates.costCentsPer100Turns).toBeNull();
    expect(rates.compactionsPer100TurnsTenths).toBeNull();
    expect(rates.permissionAnswersPer100TurnsTenths).toBe(50);
  });
  it("does not compare a legacy attempt count with successful-response counts", () => {
    const legacy = computeRates({
      session: "sess-legacy-permission",
      claims: [
        {
          template: "permission-answers",
          values: { answers: 2 },
          scope: { to: "2026-10-03T12:00:00Z" },
        },
      ],
      agents: [{ turns: 25 }, { turns: 15 }],
    });
    expect(legacy.turns).toBe(40);
    expect(legacy.permissionAnswersPer100TurnsTenths).toBeNull();

    const measured = computeRates({
      session: "sess-measured-permission",
      claims: [
        {
          template: "permission-answers",
          values: { answers: 2, answersBasis: "successful-responses" },
          scope: { to: "2026-10-03T12:00:00Z" },
        },
      ],
      agents: [{ turns: 25 }, { turns: 15 }],
    });
    expect(measured.permissionAnswersPer100TurnsTenths).toBe(50);
  });

  it("keeps missing legacy values unknown and preserves explicit zeros", () => {
    const missing = computeRates({
      session: "sess-legacy-missing",
      claims: [
        {
          template: "routing-order",
          values: { editEpisodesMain: 4 },
        },
      ],
      agents: [],
    });
    expect(missing.turns).toBeNull();
    expect(missing.unguardedEditPercent).toBeNull();

    const zeros = computeRates({
      session: "sess-explicit-zero",
      claims: [
        {
          template: "cost-drivers",
          values: {
            turnsMain: 100,
            turnsOthers: 0,
            costCentsMain: 0,
            costCentsOthers: 0,
            compactionsMain: 0,
          },
        },
        {
          template: "permission-answers",
          values: { answers: 0, answersBasis: "successful-responses" },
        },
        {
          template: "routing-order",
          values: { editEpisodes: 4, unguarded: 0 },
        },
      ],
      agents: [{ turns: 100 }],
    });
    expect(zeros).toMatchObject({
      turns: 100,
      costCentsPer100Turns: 0,
      permissionAnswersPer100TurnsTenths: 0,
      compactionsPer100TurnsTenths: 0,
      unguardedEditPercent: 0,
    });
  });

  it("returns null for individual rates when their claims are absent", () => {
    const ledger: ComputableLedger = {
      session: "sess-minimal",
      claims: [
        {
          template: "coverage",
          values: {},
          scope: { to: "2026-10-04T12:00:00Z" },
        },
        {
          template: "cost-drivers",
          values: {
            turnsMain: 50,
            turnsOthers: 50,
            costCentsMain: 200,
            costCentsOthers: 100,
          },
        },
      ],
      agents: [{ turns: 100 }],
    };

    const rates = computeRates(ledger);
    expect(rates.costCentsPer100Turns).toBe(300);
    expect(rates.permissionAnswersPer100TurnsTenths).toBeNull();
    expect(rates.errorStopsPer100TurnsTenths).toBeNull();
    expect(rates.toolErrorsPer100CallsTenths).toBeNull();
    expect(rates.lookupMissPercent).toBeNull();
    expect(rates.compactionsPer100TurnsTenths).toBeNull();
    expect(rates.unguardedEditPercent).toBeNull();
  });

  it("returns null for rate metrics when denominators are zero", () => {
    const ledger: ComputableLedger = {
      session: "sess-zero-denominators",
      claims: [
        {
          template: "coverage",
          values: {},
          scope: { to: "2026-10-05T12:00:00Z" },
        },
        {
          template: "cost-drivers",
          values: {
            turnsMain: 20,
            turnsOthers: 0,
          },
        },
        {
          template: "tool-errors",
          values: {
            failedToolCalls: 0,
            toolCalls: 0,
          },
        },
        {
          template: "ags-lookups",
          values: {
            noMatchCalls: 0,
            calls: 0,
          },
        },
        {
          template: "routing-order",
          values: {
            editEpisodesMain: 0,
            editEpisodesOthers: 0,
            unguardedEditsMain: 0,
            unguardedEditsOthers: 0,
          },
        },
      ],
      agents: [{ turns: 20 }],
    };

    const rates = computeRates(ledger);
    expect(rates.turns).toBe(20);
    expect(rates.toolErrorsPer100CallsTenths).toBeNull();
    expect(rates.lookupMissPercent).toBeNull();
    expect(rates.unguardedEditPercent).toBeNull();
  });

  it("falls back to empty string when coverage claim is absent", () => {
    const ledger: ComputableLedger = {
      session: "sess-no-coverage",
      claims: [
        {
          template: "cost-drivers",
          values: { turnsMain: 10, turnsOthers: 0 },
        },
      ],
      agents: [{ turns: 10 }],
    };

    const rates = computeRates(ledger);
    expect(rates.to).toBe("");
  });
});

describe("trend comparability", () => {
  const base: SessionRates = {
    session: "sess-base",
    to: "2026-10-01T10:00:00Z",
    turns: 100,
    costCentsPer100Turns: 100,
    permissionAnswersPer100TurnsTenths: 50,
    errorStopsPer100TurnsTenths: 10,
    toolErrorsPer100CallsTenths: 20,
    lookupMissPercent: 5,
    compactionsPer100TurnsTenths: 0,
    unguardedEditPercent: 0,
    evidenceMode: "native-files",
    coverage: "complete",
    treeState: "complete",
    evidenceState: "complete",
    evidenceKnown: true,
  };

  it("carries evidence metadata from the computed ledger", () => {
    const rates = computeRates({
      session: "sess-meta",
      claims: [
        {
          template: "coverage",
          values: {},
          scope: { to: "2026-10-01T10:00:00Z" },
        },
      ],
      agents: [{ turns: 10 }],
      evidenceMode: "tracker-only",
      coverage: "partial",
      treeCoverage: { state: "not-measured" },
      evidenceCoverage: { state: "not-measured", known: false },
    });
    expect(rates.evidenceMode).toBe("tracker-only");
    expect(rates.coverage).toBe("partial");
    expect(rates.treeState).toBe("not-measured");
    expect(rates.evidenceState).toBe("not-measured");
    expect(rates.evidenceKnown).toBe(false);
  });

  it("compares only complete known native populations", () => {
    expect(isComparableTrend(base, { ...base })).toBe(true);
    expect(
      isComparableTrend(base, { ...base, evidenceMode: "tracker-only" }),
    ).toBe(false);
    expect(isComparableTrend(base, { ...base, evidenceMode: "unknown" })).toBe(
      false,
    );
    expect(isComparableTrend(base, { ...base, coverage: "partial" })).toBe(
      false,
    );
    expect(isComparableTrend(base, { ...base, treeState: "partial" })).toBe(
      false,
    );
    expect(isComparableTrend(base, { ...base, evidenceState: "partial" })).toBe(
      false,
    );
    expect(isComparableTrend(base, { ...base, evidenceKnown: false })).toBe(
      false,
    );
    expect(isComparableTrend({ ...base, evidenceMode: "unknown" }, base)).toBe(
      false,
    );
  });

  it("refuses two partial runs even when their coverage labels match", () => {
    const partialRates: SessionRates = {
      ...base,
      coverage: "partial",
      treeState: "partial",
      evidenceState: "partial",
    };
    expect(isComparableTrend(partialRates, { ...partialRates })).toBe(false);
  });

  it("loads stored evidence provenance for later comparability checks", async () => {
    const root = await newRoot();
    const trackerLedger = {
      ...makeSampleLedger(
        "sess-tracker",
        { name: "my-repo", parent: "workspace-a" },
        "2026-10-02T10:00:00Z",
      ),
      schemaVersion: 2,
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
    };
    await publishTestLedger(
      root,
      "sess-tracker",
      "cp-tracker",
      JSON.stringify(trackerLedger),
    );

    const reports = await loadPreviousReports(
      root,
      { name: "my-repo", parent: "workspace-a" },
      OTHER_SESSION,
      10,
    );
    expect(reports).toHaveLength(1);
    expect(reports[0].evidenceMode).toBe("tracker-only");
    expect(reports[0].coverage).toBe("partial");
    expect(reports[0].treeState).toBe("not-measured");
    expect(reports[0].evidenceState).toBe("unknown");
    expect(reports[0].evidenceKnown).toBe(false);
  });
});

describe("loadPreviousReports", () => {
  const TARGET_FOLDER: LedgerFolder = {
    name: "my-repo",
    parent: "workspace-a",
  };

  it("returns empty array when folder is null or limit is non-positive", async () => {
    const root = await newRoot();
    expect(await loadPreviousReports(root, null, OTHER_SESSION, 5)).toEqual([]);
    expect(
      await loadPreviousReports(root, TARGET_FOLDER, OTHER_SESSION, 0),
    ).toEqual([]);
    expect(
      await loadPreviousReports(root, TARGET_FOLDER, OTHER_SESSION, -1),
    ).toEqual([]);
  });
  it("reads version 1 and 2 ledgers while skipping unknown versions", async () => {
    const root = await newRoot();
    const version1 = makeSampleLedger(
      "sess-v1",
      TARGET_FOLDER,
      "2026-10-01T08:00:00Z",
    );
    const version2 = {
      ...makeSampleLedger("sess-v2", TARGET_FOLDER, "2026-10-01T10:00:00Z"),
      schemaVersion: 2,
    };
    const unknown = {
      ...makeSampleLedger("sess-v99", TARGET_FOLDER, "2026-10-01T12:00:00Z"),
      schemaVersion: 99,
    };
    await publishTestLedger(root, "sess-v1", "cp-1", JSON.stringify(version1));
    await publishTestLedger(root, "sess-v2", "cp-1", JSON.stringify(version2));
    await publishTestLedger(root, "sess-v99", "cp-1", JSON.stringify(unknown));

    const reports = await loadPreviousReports(
      root,
      TARGET_FOLDER,
      OTHER_SESSION,
      10,
    );

    expect(reports.map((report) => report.session)).toEqual([
      "sess-v2",
      "sess-v1",
    ]);
  });

  it("filters reports by same folder name and parent", async () => {
    const root = await newRoot();
    const matchingLedger = makeSampleLedger(
      "sess-match",
      TARGET_FOLDER,
      "2026-10-01T10:00:00Z",
      {
        turnsMain: 50,
        turnsOthers: 50,
        costCentsMain: 100,
        costCentsOthers: 100,
      },
    );
    const differentNameLedger = makeSampleLedger(
      "sess-diff-name",
      { name: "other-repo", parent: "workspace-a" },
      "2026-10-01T11:00:00Z",
    );
    const differentParentLedger = makeSampleLedger(
      "sess-diff-parent",
      { name: "my-repo", parent: "workspace-b" },
      "2026-10-01T12:00:00Z",
    );

    await publishTestLedger(
      root,
      "sess-match",
      "cp-1",
      JSON.stringify(matchingLedger),
    );
    await publishTestLedger(
      root,
      "sess-diff-name",
      "cp-1",
      JSON.stringify(differentNameLedger),
    );
    await publishTestLedger(
      root,
      "sess-diff-parent",
      "cp-1",
      JSON.stringify(differentParentLedger),
    );

    const reports = await loadPreviousReports(
      root,
      TARGET_FOLDER,
      OTHER_SESSION,
      10,
    );
    expect(reports).toHaveLength(1);
    expect(reports[0].session).toBe("sess-match");
  });

  it("excludes the current session by its full ID", async () => {
    const root = await newRoot();
    const currentLedger = makeSampleLedger(
      "01a2a1b5",
      TARGET_FOLDER,
      "2026-10-01T10:00:00Z",
    );
    const olderLedger = makeSampleLedger(
      "sess-older",
      TARGET_FOLDER,
      "2026-10-01T08:00:00Z",
    );

    await publishTestLedger(
      root,
      "01a2a1b5-d04b-71dc-b90c-000000000001",
      "cp-1",
      JSON.stringify(currentLedger),
    );
    await publishTestLedger(
      root,
      "sess-older",
      "cp-1",
      JSON.stringify(olderLedger),
    );

    const reports = await loadPreviousReports(
      root,
      TARGET_FOLDER,
      "01a2a1b5-d04b-71dc-b90c-000000000001",
      10,
    );
    expect(reports).toHaveLength(1);
    expect(reports[0].session).toBe("sess-older");
  });

  it("keeps two sessions whose short ids are equal", async () => {
    const root = await newRoot();
    // A record holds only the first eight characters of the id, so both say
    // "2026-10-"; only the full id tells the two sessions apart.
    const shared = "2026-10-";
    await publishTestLedger(
      root,
      "2026-10-01T10:00:00.000Z-first",
      "cp-1",
      JSON.stringify(
        makeSampleLedger(shared, TARGET_FOLDER, "2026-10-01T10:00:00Z"),
      ),
    );
    await publishTestLedger(
      root,
      "2026-10-01T10:00:00.000Z-second",
      "cp-1",
      JSON.stringify(
        makeSampleLedger(shared, TARGET_FOLDER, "2026-10-01T11:00:00Z"),
      ),
    );
    const reports = await loadPreviousReports(
      root,
      TARGET_FOLDER,
      "current-session",
      10,
    );
    expect(reports).toHaveLength(2);
    expect(reports.map((rate) => rate.to)).toEqual([
      "2026-10-01T11:00:00Z",
      "2026-10-01T10:00:00Z",
    ]);
  });

  it("counts two hosts of one session as one earlier session", async () => {
    const root = await newRoot();
    const ledger = makeSampleLedger(
      "two-hosts",
      TARGET_FOLDER,
      "2026-10-02T10:00:00Z",
    );
    await publishTestLedger(
      root,
      "two-hosts",
      "cp-1",
      JSON.stringify(ledger),
      "local",
    );
    await publishTestLedger(
      root,
      "two-hosts",
      "cp-2",
      JSON.stringify(ledger),
      "my-laptop",
    );
    const others = await loadPreviousReports(root, TARGET_FOLDER, null, 10);
    expect(others).toHaveLength(1);
    const none = await loadPreviousReports(
      root,
      TARGET_FOLDER,
      "two-hosts",
      10,
    );
    expect(none).toEqual([]);
  });

  it("keeps each report without a session file as its own earlier session", async () => {
    const root = await newRoot();
    // One workspace, so both share the synthetic session id of its tracker.
    const first = makeSampleLedger(null, TARGET_FOLDER, "2026-10-02T10:00:00Z");
    const second = makeSampleLedger(
      null,
      TARGET_FOLDER,
      "2026-10-03T10:00:00Z",
    );
    await publishTestLedger(root, "tracker-abc", "cp-1", JSON.stringify(first));
    await publishTestLedger(
      root,
      "tracker-abc",
      "cp-2",
      JSON.stringify(second),
    );

    const reports = await loadPreviousReports(root, TARGET_FOLDER, null, 10);
    expect(reports.map((report) => report.to)).toEqual([
      "2026-10-03T10:00:00Z",
      "2026-10-02T10:00:00Z",
    ]);
  });

  it("keeps one rate for two records of one session", async () => {
    const root = await newRoot();
    const ledger = makeSampleLedger(
      "sess-twice",
      TARGET_FOLDER,
      "2026-10-02T10:00:00Z",
    );
    await publishTestLedger(root, "sess-twice", "cp-1", JSON.stringify(ledger));
    await publishTestLedger(root, "sess-twice", "cp-2", JSON.stringify(ledger));
    const reports = await loadPreviousReports(root, TARGET_FOLDER, null, 10);
    expect(reports).toHaveLength(1);
  });

  it("orders reports by coverage to descending", async () => {
    const root = await newRoot();
    const ledgerA = makeSampleLedger(
      "sess-a",
      TARGET_FOLDER,
      "2026-10-01T10:00:00Z",
    );
    const ledgerB = makeSampleLedger(
      "sess-b",
      TARGET_FOLDER,
      "2026-10-05T10:00:00Z",
    );
    const ledgerC = makeSampleLedger(
      "sess-c",
      TARGET_FOLDER,
      "2026-10-03T10:00:00Z",
    );

    await publishTestLedger(root, "sess-a", "cp-1", JSON.stringify(ledgerA));
    await publishTestLedger(root, "sess-b", "cp-1", JSON.stringify(ledgerB));
    await publishTestLedger(root, "sess-c", "cp-1", JSON.stringify(ledgerC));

    const reports = await loadPreviousReports(
      root,
      TARGET_FOLDER,
      OTHER_SESSION,
      10,
    );
    expect(reports.map((r) => r.to)).toEqual([
      "2026-10-05T10:00:00Z",
      "2026-10-03T10:00:00Z",
      "2026-10-01T10:00:00Z",
    ]);
  });

  it("respects the limit argument", async () => {
    const root = await newRoot();
    const ledgerA = makeSampleLedger(
      "sess-a",
      TARGET_FOLDER,
      "2026-10-01T10:00:00Z",
    );
    const ledgerB = makeSampleLedger(
      "sess-b",
      TARGET_FOLDER,
      "2026-10-05T10:00:00Z",
    );
    const ledgerC = makeSampleLedger(
      "sess-c",
      TARGET_FOLDER,
      "2026-10-03T10:00:00Z",
    );

    await publishTestLedger(root, "sess-a", "cp-1", JSON.stringify(ledgerA));
    await publishTestLedger(root, "sess-b", "cp-1", JSON.stringify(ledgerB));
    await publishTestLedger(root, "sess-c", "cp-1", JSON.stringify(ledgerC));

    const reports = await loadPreviousReports(
      root,
      TARGET_FOLDER,
      OTHER_SESSION,
      2,
    );
    expect(reports).toHaveLength(2);
    expect(reports.map((r) => r.session)).toEqual(["sess-b", "sess-c"]);
  });

  it("keeps the later record when two of a session end at the same time", async () => {
    const root = await newRoot();
    const earlier = makeSampleLedger(
      "sess-tie",
      TARGET_FOLDER,
      "2026-10-04T10:00:00Z",
      {
        turnsMain: 3,
        turnsOthers: 3,
      },
    );
    const later = makeSampleLedger(
      "sess-tie",
      TARGET_FOLDER,
      "2026-10-04T10:00:00Z",
      {
        turnsMain: 9,
        turnsOthers: 9,
      },
    );
    await publishTestLedger(
      root,
      "sess-tie",
      "cp-earlier",
      JSON.stringify(earlier),
    );
    await publishTestLedger(
      root,
      "sess-tie",
      "cp-later",
      JSON.stringify(later),
    );

    const reports = await loadPreviousReports(
      root,
      TARGET_FOLDER,
      "sess-current",
      10,
    );
    expect(reports).toHaveLength(1);
    expect(reports[0]?.to).toBe("2026-10-04T10:00:00Z");
    expect(reports[0]?.turns).toBe(18);
  });

  it("keeps two sessions whose ids share their first eight characters apart", async () => {
    const root = await newRoot();
    const first = makeSampleLedger(
      "01a2a1b5",
      TARGET_FOLDER,
      "2026-10-01T10:00:00Z",
    );
    const second = makeSampleLedger(
      "01a2a1b5",
      TARGET_FOLDER,
      "2026-10-02T10:00:00Z",
    );

    await publishTestLedger(
      root,
      "01a2a1b5-d04b-71dc-b90c-000000000001",
      "cp-1",
      JSON.stringify(first),
    );
    await publishTestLedger(
      root,
      "01a2a1b5-d04b-71dc-b90c-000000000002",
      "cp-2",
      JSON.stringify(second),
    );

    const reports = await loadPreviousReports(
      root,
      TARGET_FOLDER,
      OTHER_SESSION,
      10,
    );
    expect(reports.map((report) => report.to)).toEqual([
      "2026-10-02T10:00:00Z",
      "2026-10-01T10:00:00Z",
    ]);
  });

  it("deduplicates reports by session keeping only the newest", async () => {
    const root = await newRoot();
    const olderRepeat = makeSampleLedger(
      "sess-repeat",
      TARGET_FOLDER,
      "2026-10-01T10:00:00Z",
    );
    const newerRepeat = makeSampleLedger(
      "sess-repeat",
      TARGET_FOLDER,
      "2026-10-04T10:00:00Z",
    );
    const otherSession = makeSampleLedger(
      "sess-other",
      TARGET_FOLDER,
      "2026-10-02T10:00:00Z",
    );

    await publishTestLedger(
      root,
      "sess-repeat",
      "cp-older",
      JSON.stringify(olderRepeat),
    );
    await publishTestLedger(
      root,
      "sess-repeat",
      "cp-newer",
      JSON.stringify(newerRepeat),
    );
    await publishTestLedger(
      root,
      "sess-other",
      "cp-other",
      JSON.stringify(otherSession),
    );

    const reports = await loadPreviousReports(
      root,
      TARGET_FOLDER,
      OTHER_SESSION,
      10,
    );
    expect(reports).toHaveLength(2);
    expect(reports.map((r) => ({ session: r.session, to: r.to }))).toEqual([
      { session: "sess-repeat", to: "2026-10-04T10:00:00Z" },
      { session: "sess-other", to: "2026-10-02T10:00:00Z" },
    ]);
  });

  it("skips corrupt, oversized, and older-shape entries", async () => {
    const root = await newRoot();
    const validLedger = makeSampleLedger(
      "sess-valid",
      TARGET_FOLDER,
      "2026-10-01T10:00:00Z",
    );
    const olderShape = { legacy: true, status: "complete" };
    const corruptJson = "{ malformed json content ...";
    const oversizedPayload = JSON.stringify({
      ...makeSampleLedger(
        "sess-oversized",
        TARGET_FOLDER,
        "2026-10-02T10:00:00Z",
      ),
      padding: "x".repeat(2.1 * 1024 * 1024),
    });

    await publishTestLedger(
      root,
      "sess-valid",
      "cp-1",
      JSON.stringify(validLedger),
    );
    await publishTestLedger(
      root,
      "sess-older-shape",
      "cp-1",
      JSON.stringify(olderShape),
    );
    await publishTestLedger(root, "sess-corrupt", "cp-1", corruptJson);
    await publishTestLedger(root, "sess-oversized", "cp-1", oversizedPayload);

    const reports = await loadPreviousReports(
      root,
      TARGET_FOLDER,
      OTHER_SESSION,
      10,
    );
    expect(reports).toHaveLength(1);
    expect(reports[0].session).toBe("sess-valid");
  });

  it("reads the index once however many reports are stored", async () => {
    const root = await newRoot();
    for (const id of ["sess-a", "sess-b", "sess-c"]) {
      await publishTestLedger(
        root,
        id,
        "cp-1",
        JSON.stringify(
          makeSampleLedger(id, TARGET_FOLDER, "2026-10-01T10:00:00Z"),
        ),
      );
    }

    const indexDir = path.join(root, "index");
    const pointer = path.join(indexDir, "current");
    const generations = path.join(indexDir, "generations");
    const opened: string[] = [];
    const realOpen = fs.open.bind(fs);
    const open = vi.spyOn(fs, "open").mockImplementation((async (
      target: Parameters<typeof fs.open>[0],
      flags?: Parameters<typeof fs.open>[1],
      mode?: Parameters<typeof fs.open>[2],
    ) => {
      const name = String(target);
      if (name.startsWith(indexDir)) opened.push(name);
      return await realOpen(target as never, flags as never, mode as never);
    }) as typeof fs.open);

    let reports: SessionRates[];
    try {
      reports = await loadPreviousReports(
        root,
        TARGET_FOLDER,
        OTHER_SESSION,
        10,
      );
    } finally {
      open.mockRestore();
    }

    expect(reports).toHaveLength(3);
    expect(opened.filter((name) => name === pointer)).toHaveLength(1);
    expect(opened.filter((name) => name.startsWith(generations))).toHaveLength(
      1,
    );
  });

  it("never throws on a missing root directory", async () => {
    const missingRoot = path.join(
      os.tmpdir(),
      "ags-missing-root-" + Date.now(),
    );
    await expect(
      loadPreviousReports(missingRoot, TARGET_FOLDER, OTHER_SESSION, 5),
    ).resolves.toEqual([]);
  });
  it("computes relative reportHref when sibling report.html exists and omits or nulls when absent", async () => {
    const root = await newRoot();
    const withHtml = makeSampleLedger(
      "sess-with-html",
      TARGET_FOLDER,
      "2026-10-02T10:00:00Z",
    );
    const withoutHtml = makeSampleLedger(
      "sess-without-html",
      TARGET_FOLDER,
      "2026-10-01T10:00:00Z",
    );

    await publishTestLedger(
      root,
      "sess-with-html",
      "cp-1",
      JSON.stringify(withHtml),
    );
    const pubWithout = await publishTestLedger(
      root,
      "sess-without-html",
      "cp-1",
      JSON.stringify(withoutHtml),
    );
    // Remove sibling report.html from the second session's published generation
    const htmlArtifactId = pubWithout.artifactIds.find((id) =>
      id.endsWith(".html"),
    );
    expect(htmlArtifactId).toBeDefined();
    if (htmlArtifactId) {
      const resolvedHtml = await resolveArtifact(root, htmlArtifactId);
      await fs.unlink(resolvedHtml.absolutePath);
    }

    const reports = await loadPreviousReports(
      root,
      TARGET_FOLDER,
      OTHER_SESSION,
      10,
    );
    expect(reports).toHaveLength(2);
    expect(reports[0].session).toBe("sess-with-html");
    expect(reports[0].reportHref).toMatch(
      /^\.\.\/\.\.\/\.\.\/[0-9a-f]{32}\/generations\/[^/]+\/report\.html$/,
    );
    // Verify the relative href resolves from a sibling session's report.html to the published report.html
    const fakeCurrentReportDir = path.join(
      root,
      "sessions",
      "00000000000000000000000000000000",
      "generations",
      "gen-current",
    );
    const resolvedTarget = path.resolve(
      fakeCurrentReportDir,
      reports[0].reportHref ?? "",
    );
    await expect(fs.stat(resolvedTarget)).resolves.toMatchObject({
      size: expect.any(Number),
    });

    expect(reports[1].session).toBe("sess-without-html");
    expect(reports[1].reportHref ?? null).toBeNull();
  });
});
