import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NodeKey } from "../src/retrospective/contracts";
import {
  collectIndex,
  prepareIndexPage,
  scanIndex,
  INDEX_MAX_ROWS,
  parseIndexQuery,
  renderIndexHtml,
  writeIndex,
  type IndexQuery,
  type IndexResult,
} from "../src/retrospective/index-report";
import {
  CONSENT_TEXT_VERSION,
  readConsent,
  writeConsent,
} from "../src/retrospective/consent";
import {
  assertStoreCapacity,
  claimRun,
  listPublished,
  publishRun,
  resolveArtifact,
  type PublishArtifact,
} from "../src/retrospective/store";

const roots: string[] = [];

async function newRoot(): Promise<string> {
  const realTmp = await fs.realpath(os.tmpdir());
  const dir = await fs.mkdtemp(path.join(realTmp, "ags-retro-index-"));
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

function makeMinimalLedger(options: {
  session?: string | null;
  label?: string | null;
  folder?: { name: string; parent: string | null } | null;
  from?: string;
  to?: string;
  schemaVersion?: 1 | 2;
  treeCoverage?: {
    state: "complete" | "partial" | "not-measured";
    agentsCreated: number;
    agentsRead: number;
  };
  outcome?:
    | {
        source: "git";
        branch: string | null;
        commits: number;
      }
    | {
        source: "unavailable";
        reason: "folder-missing" | "not-a-repo" | "git-error" | "not-measured";
      };
  turns?: number;
  costCents?: number;
  denied?: number;
  /** Adds the frozen complete/known evidence record used for comparable grouping. */
  comparablePopulation?: boolean;
  /** Stored form counts; omitted entirely when the record predates them. */
  questionForms?: {
    state: "measured" | "not-measured";
    sessionsNotMeasured?: number;
    counts?: {
      total: number;
      answered: number;
      cancelled: number;
      unreadable: number;
    };
  };
  /** Descendant totals already include the host-agent subset. */
  evidenceCounts?: {
    created: number;
    read: number;
    hostCreated: number;
    hostRead: number;
  };
  improvements?: Array<{
    rule: string;
    level: "act" | "watch";
    destination?: string;
    audience?: "manager" | "maintainer";
  }>;
}) {
  const from = options.from ?? "2026-10-01T00:00:00.000Z";
  const to = options.to ?? "2026-10-05T12:00:00.000Z";
  const session = options.session !== undefined ? options.session : "sess-001";
  const turns = options.turns ?? 10;
  const costCents = options.costCents ?? 150;

  const claims: Array<{
    template: string;
    values: Record<string, number | string>;
    scope: { nodes: NodeKey[]; from: string; to: string };
  }> = [
    {
      template: "coverage",
      values: options.treeCoverage
        ? {
            agentsCreated: options.treeCoverage.agentsCreated,
            agentsRead: options.treeCoverage.agentsRead,
            unlinkedAgents:
              options.treeCoverage.agentsCreated -
              options.treeCoverage.agentsRead,
          }
        : {},
      scope: {
        nodes: [{ hostId: "test-host", sessionId: session ?? "anon" }],
        from,
        to,
      },
    },
    {
      template: "cost-drivers",
      values: {
        turnsMain: turns,
        turnsOthers: 0,
        costCentsMain: costCents,
        costCentsOthers: 0,
      },
      scope: {
        nodes: [{ hostId: "test-host", sessionId: session ?? "anon" }],
        from,
        to,
      },
    },
  ];

  if (options.denied !== undefined) {
    claims.push({
      template: "permission-answers",
      values: {
        answers: options.denied + 5,
        deny: options.denied,
      },
      scope: {
        nodes: [{ hostId: "test-host", sessionId: session ?? "anon" }],
        from,
        to,
      },
    });
  }

  return {
    schemaVersion: options.schemaVersion ?? 1,
    cutoff: to,
    session,
    label: options.label ?? null,
    folder:
      options.folder !== undefined
        ? options.folder
        : { name: "test-repo", parent: "workspace" },
    claims,
    agents: [{ turns, costCents }],
    improvements: options.improvements ?? [],
    outcome: options.outcome ?? {
      source: "git",
      branch: "main",
      commits: 2,
    },
    ...(options.questionForms === undefined
      ? {}
      : {
          questionForms: {
            ...options.questionForms,
            sessionsNotMeasured: options.questionForms.sessionsNotMeasured ?? 0,
            counts: options.questionForms.counts ?? {
              total: 0,
              answered: 0,
              cancelled: 0,
              unreadable: 0,
            },
          },
        }),
    ...(options.treeCoverage
      ? {
          treeCoverage: {
            ...options.treeCoverage,
            unlinked:
              options.treeCoverage.agentsCreated -
              options.treeCoverage.agentsRead,
            task: {
              created: options.treeCoverage.agentsCreated,
              read: options.treeCoverage.agentsRead,
            },
            hostAgents: {
              created: 0,
              read: 0,
              source: "call-count",
              truncated: false,
            },
          },
        }
      : {}),
    ...(options.comparablePopulation
      ? {
          evidenceMode: "native-files",
          coverage: "complete",
          treeCoverage: {
            state:
              options.evidenceCounts !== undefined &&
              options.evidenceCounts.created > options.evidenceCounts.read
                ? "partial"
                : "complete",
            agentsCreated: options.evidenceCounts?.created ?? 0,
            agentsRead: options.evidenceCounts?.read ?? 0,
            unlinked: Math.max(
              0,
              (options.evidenceCounts?.created ?? 0) -
                (options.evidenceCounts?.read ?? 0),
            ),
            task: {
              created: options.evidenceCounts?.created ?? 0,
              read: options.evidenceCounts?.read ?? 0,
            },
            hostAgents: {
              created: options.evidenceCounts?.hostCreated ?? 0,
              read: options.evidenceCounts?.hostRead ?? 0,
              source: "call-count",
              truncated: false,
            },
          },
          evidenceCoverage: {
            root: "unverified-root",
            confidence: "complete",
            provenance: "observed-native",
            known: true,
            state:
              options.evidenceCounts !== undefined &&
              options.evidenceCounts.created > options.evidenceCounts.read
                ? "partial"
                : "complete",
            descendants: {
              created: options.evidenceCounts?.created ?? 0,
              read: options.evidenceCounts?.read ?? 0,
              gapped: Math.max(
                0,
                (options.evidenceCounts?.created ?? 0) -
                  (options.evidenceCounts?.read ?? 0),
              ),
              unlinked: 0,
              restricted: 0,
              unavailable: 0,
              missing: 0,
              remote: 0,
            },
            hostAgents: {
              created: options.evidenceCounts?.hostCreated ?? 0,
              read: options.evidenceCounts?.hostRead ?? 0,
              gapped: Math.max(
                0,
                (options.evidenceCounts?.hostCreated ?? 0) -
                  (options.evidenceCounts?.hostRead ?? 0),
              ),
              source: "call-count",
              truncated: false,
            },
            partialReasons:
              options.evidenceCounts !== undefined &&
              options.evidenceCounts.created > options.evidenceCounts.read
                ? ["inventory-gap"]
                : [],
            captureFailures: {
              restrictedActors: 0,
              unavailableActors: 0,
              missingActors:
                options.evidenceCounts !== undefined
                  ? Math.max(
                      0,
                      options.evidenceCounts.created -
                        options.evidenceCounts.read,
                    )
                  : 0,
              remoteActors: 0,
              unlinkedActors: 0,
              truncatedHostInventory: false,
              skippedLines: 0,
            },
          },
        }
      : {}),
  };
}
const emptyDecisionTotals = {
  decisionsMeasuredSessions: 0,
  decisionsNotMeasuredSessions: 0,
  decisionsByBasis: { rule: 0, defaultPendingReview: 0 },
  decisionsByImpact: {
    high: { rule: 0, defaultPendingReview: 0 },
    medium: { rule: 0, defaultPendingReview: 0 },
    low: { rule: 0, defaultPendingReview: 0 },
  },
};

async function publishTestLedger(
  root: string,
  sessionId: string,
  checkpointId: string,
  ledgerContent: string,
  htmlContent: string = "<!doctype html><html><body>Report</body></html>",
  publishedAt?: string,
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
    { artifactId: htmlId, kind: "html", content: htmlContent },
  ];
  return await publishRun(claim, artifacts, {
    status: "complete",
    layout: "v2",
    schemaVersion: 2,
    ...(publishedAt !== undefined ? { publishedAt } : {}),
  });
}

// These save many records with real disk writes, so the global 5 s default is
// too tight on shared CI runners.
vi.setConfig({ testTimeout: 30_000 });

describe("parseIndexQuery", () => {
  const fixedNow = new Date("2026-10-15T12:00:00.000Z");

  it("applies defaults when input is empty or fields are omitted", () => {
    const result = parseIndexQuery({}, fixedNow);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.query.until).toBe("2026-10-15");
    expect(result.query.since).toBe("2026-09-16");
    expect(result.query.folder).toBeNull();
  });

  it("uses fixed now for until when only since is provided", () => {
    const result = parseIndexQuery({ since: "2026-10-01" }, fixedNow);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.query.since).toBe("2026-10-01");
    expect(result.query.until).toBe("2026-10-15");
    expect(result.query.folder).toBeNull();
  });

  it("derives since 29 days before until when only until is provided", () => {
    const result = parseIndexQuery({ until: "2026-05-30" }, fixedNow);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.query.until).toBe("2026-05-30");
    expect(result.query.since).toBe("2026-05-01");
  });

  it("accepts both since and until when valid", () => {
    const result = parseIndexQuery(
      { since: "2026-01-01", until: "2026-01-10", folder: "  my-app  " },
      fixedNow,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.query.since).toBe("2026-01-01");
    expect(result.query.until).toBe("2026-01-10");
    expect(result.query.folder).toBe("my-app");
  });

  describe("table-test: date validity, leap days, and month ends", () => {
    const cases: Array<{
      desc: string;
      since?: unknown;
      until?: unknown;
      expectedOk: boolean;
      expectedCode?: string;
    }> = [
      {
        desc: "valid leap day Feb 29 in leap year 2024",
        since: "2024-02-29",
        until: "2024-03-01",
        expectedOk: true,
      },
      {
        desc: "invalid leap day Feb 29 in non-leap year 2025",
        since: "2025-02-29",
        expectedOk: false,
        expectedCode: "INVALID_DATE",
      },
      {
        desc: "invalid Feb 30",
        since: "2026-02-30",
        expectedOk: false,
        expectedCode: "INVALID_DATE",
      },
      {
        desc: "valid month end April 30",
        since: "2026-04-30",
        until: "2026-05-01",
        expectedOk: true,
      },
      {
        desc: "invalid month end April 31",
        since: "2026-04-31",
        expectedOk: false,
        expectedCode: "INVALID_DATE",
      },
      {
        desc: "bad format single-digit month 2026-2-1",
        since: "2026-2-1",
        expectedOk: false,
        expectedCode: "INVALID_DATE",
      },
      {
        desc: "bad format invalid month 13 2026-13-01",
        since: "2026-13-01",
        expectedOk: false,
        expectedCode: "INVALID_DATE",
      },
      {
        desc: "bad format non-date string",
        since: "not-a-date",
        expectedOk: false,
        expectedCode: "INVALID_DATE",
      },
      {
        desc: "non-string type for since",
        since: 20261015,
        expectedOk: false,
        expectedCode: "INVALID_DATE",
      },
      {
        desc: "non-string type for until",
        until: true,
        expectedOk: false,
        expectedCode: "INVALID_DATE",
      },
    ];

    for (const c of cases) {
      it(c.desc, () => {
        const result = parseIndexQuery(
          { since: c.since, until: c.until },
          fixedNow,
        );
        expect(result.ok).toBe(c.expectedOk);
        if (!result.ok && c.expectedCode) {
          expect(result.code).toBe(c.expectedCode);
        }
      });
    }
  });

  describe("table-test: window length and range order", () => {
    it("rejects since > until as INVALID_RANGE", () => {
      const result = parseIndexQuery(
        { since: "2026-10-15", until: "2026-10-14" },
        fixedNow,
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe("INVALID_RANGE");
      }
    });

    it("accepts a window of exactly 366 days in a leap year", () => {
      const result = parseIndexQuery(
        { since: "2024-01-01", until: "2024-12-31" },
        fixedNow,
      );
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.query.since).toBe("2024-01-01");
        expect(result.query.until).toBe("2024-12-31");
      }
    });

    it("rejects a window of 367 days as INVALID_RANGE", () => {
      const result = parseIndexQuery(
        { since: "2023-01-01", until: "2024-01-02" },
        fixedNow,
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe("INVALID_RANGE");
      }
    });

    it("handles non-leap month-end rollbacks correctly", () => {
      const nowMarch = new Date("2026-03-01T00:00:00.000Z");
      const result = parseIndexQuery({}, nowMarch);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.query.until).toBe("2026-03-01");
        expect(result.query.since).toBe("2026-01-31");
      }
    });

    it("handles leap year month-end rollbacks across Feb 29 correctly", () => {
      const nowMarchLeap = new Date("2024-03-01T00:00:00.000Z");
      const result = parseIndexQuery({}, nowMarchLeap);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.query.until).toBe("2024-03-01");
        expect(result.query.since).toBe("2024-02-01");
      }
    });
  });

  describe("folder validation", () => {
    it("treats undefined and empty string as null folder", () => {
      expect(parseIndexQuery({ folder: undefined }, fixedNow)).toEqual({
        ok: true,
        query: { since: "2026-09-16", until: "2026-10-15", folder: null },
      });
      expect(parseIndexQuery({ folder: "" }, fixedNow)).toEqual({
        ok: true,
        query: { since: "2026-09-16", until: "2026-10-15", folder: null },
      });
      expect(parseIndexQuery({ folder: null }, fixedNow)).toEqual({
        ok: true,
        query: { since: "2026-09-16", until: "2026-10-15", folder: null },
      });
    });

    it("rejects non-string folder", () => {
      const res = parseIndexQuery({ folder: 123 }, fixedNow);
      expect(res).toEqual({ ok: false, code: "INVALID_FOLDER" });
    });

    it("rejects whitespace-only folder", () => {
      const res = parseIndexQuery({ folder: "   " }, fixedNow);
      expect(res).toEqual({ ok: false, code: "INVALID_FOLDER" });
    });

    it("rejects folder with control characters", () => {
      const resNull = parseIndexQuery({ folder: "proj\x00ect" }, fixedNow);
      expect(resNull).toEqual({ ok: false, code: "INVALID_FOLDER" });
      const resEsc = parseIndexQuery({ folder: "proj\x1fpad" }, fixedNow);
      expect(resEsc).toEqual({ ok: false, code: "INVALID_FOLDER" });
      const resDel = parseIndexQuery({ folder: "proj\x7fpad" }, fixedNow);
      expect(resDel).toEqual({ ok: false, code: "INVALID_FOLDER" });
    });

    it("rejects folder exceeding 120 characters after trim", () => {
      const longName = "a".repeat(121);
      const res = parseIndexQuery({ folder: longName }, fixedNow);
      expect(res).toEqual({ ok: false, code: "INVALID_FOLDER" });
    });

    it("accepts valid folder up to 120 characters and trims leading/trailing spaces", () => {
      const name = "  valid-proj/nested  ";
      const res = parseIndexQuery({ folder: name }, fixedNow);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.query.folder).toBe("valid-proj/nested");
      }
    });
  });
});

describe("scanIndex", () => {
  it("keeps every session of the range for the questions above the row cap", async () => {
    const root = await newRoot();
    for (const [index, session] of [
      "first-session",
      "second-session",
    ].entries()) {
      await publishTestLedger(
        root,
        session,
        "cp-1",
        JSON.stringify(
          makeMinimalLedger({
            session,
            label: `Session ${index}`,
            to: `2026-10-0${index + 2}T12:00:00.000Z`,
          }),
        ),
      );
    }
    const { result, records } = await scanIndex(
      root,
      { since: "2026-10-01", until: "2026-10-10", folder: null },
      { maxRows: 1 },
    );
    expect(result.rows).toHaveLength(1);
    expect(result.matched).toBe(2);
    expect(records).toHaveLength(2);
    // Both sessions are kept for the questions, though only one is a row.
    expect(records.map((record) => record.session)).toEqual([
      "first-se",
      "second-s",
    ]);
    expect(records.map((record) => record.session)).toContain(
      result.rows[0]?.sessionShort,
    );
  });
});

describe("collectIndex", () => {
  it("uses the record saved last when two records of a session have the same end time", async () => {
    const root = await newRoot();
    for (let index = 0; index < 6; index += 1) {
      const session = `same-end-${index}`;
      // Half the sessions have the clock set back before the second save.
      const clockSetBack = index % 2 === 1;
      const savedFirst = makeMinimalLedger({
        session,
        label: "saved first",
        to: "2026-10-05T12:00:00.000Z",
      });
      const savedLast = makeMinimalLedger({
        session,
        label: "saved last",
        to: "2026-10-05T12:00:00.000Z",
      });
      await publishTestLedger(
        root,
        session,
        `checkpoint-first-${index}`,
        JSON.stringify(savedFirst),
        undefined,
        clockSetBack ? "2026-10-05T12:10:00.000Z" : "2026-10-05T12:20:00.000Z",
      );
      await publishTestLedger(
        root,
        session,
        `checkpoint-last-${index}`,
        JSON.stringify(savedLast),
        undefined,
        clockSetBack ? "2026-10-05T12:05:00.000Z" : "2026-10-05T12:30:00.000Z",
      );
    }
    const result = await collectIndex(root, {
      since: "2026-10-01",
      until: "2026-10-10",
      folder: null,
    });
    expect(result.rows).toHaveLength(6);
    expect(result.rows.every((row) => row.title === "saved last")).toBe(true);
  });

  it("counts one session prepared on two hosts once", async () => {
    const root = await newRoot();
    const session = "two-hosts-session";
    for (const hostId of ["local", "my-laptop"]) {
      await publishTestLedger(
        root,
        session,
        `cp-${hostId}`,
        JSON.stringify(
          makeMinimalLedger({
            session,
            label: `Prepared on ${hostId}`,
            to: "2026-10-05T12:00:00.000Z",
          }),
        ),
        undefined,
        undefined,
        hostId,
      );
    }
    const result = await collectIndex(root, {
      since: "2026-10-01",
      until: "2026-10-10",
      folder: null,
    });
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.generations).toBe(2);
    expect(result.rows[0]?.title).toBe("Prepared on my-laptop");
    expect(result.totals.sessions).toBe(1);
    expect(result.matched).toBe(1);
  });

  it("uses the record with the latest end time, even if an older one is saved later", async () => {
    const root = await newRoot();
    const session = "session-later-older";
    await publishTestLedger(
      root,
      session,
      "checkpoint-latest",
      JSON.stringify(
        makeMinimalLedger({
          session,
          label: "latest end saved first",
          to: "2026-10-05T12:00:00.000Z",
        }),
      ),
    );
    await publishTestLedger(
      root,
      session,
      "checkpoint-older",
      JSON.stringify(
        makeMinimalLedger({
          session,
          label: "older end saved later",
          to: "2026-10-01T12:00:00.000Z",
        }),
      ),
    );
    const result = await collectIndex(root, {
      since: "2026-09-01",
      until: "2026-10-31",
      folder: null,
    });
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].title).toBe("latest end saved first");
    expect(result.rows[0].generations).toBe(2);
  });

  it("shows question form counts in the index and marks mixed-session counts incomplete", async () => {
    const root = await newRoot();
    const mixed = makeMinimalLedger({
      session: "mixed-question-count",
      to: "2026-10-05T12:00:00.000Z",
      comparablePopulation: true,
      questionForms: {
        state: "measured",
        sessionsNotMeasured: 1,
        counts: { total: 39, answered: 23, cancelled: 16, unreadable: 0 },
      },
    });
    await publishTestLedger(
      root,
      "mixed-question-count",
      "checkpoint-mixed",
      JSON.stringify(mixed),
    );
    const measured = makeMinimalLedger({
      session: "measured-question-count",
      to: "2026-10-06T12:00:00.000Z",
      comparablePopulation: true,
      questionForms: {
        state: "measured",
        sessionsNotMeasured: 0,
        counts: { total: 39, answered: 23, cancelled: 16, unreadable: 0 },
      },
    });
    const markedMeasured = {
      ...measured,
      questionForms: {
        ...measured.questionForms,
        project: { id: "a".repeat(64), name: "PROJECT-MARKER" },
        items: [
          {
            text: "included",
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
    };
    await publishTestLedger(
      root,
      "measured-question-count",
      "checkpoint-measured",
      JSON.stringify(markedMeasured),
    );
    const result = await collectIndex(root, {
      since: "2026-10-01",
      until: "2026-10-10",
      folder: null,
    });
    const mixedRow = result.rows.find(
      (row) => row.session === "mixed-question-count",
    );
    const measuredRow = result.rows.find(
      (row) => row.session === "measured-question-count",
    );
    expect(mixedRow?.questionForms?.mayBeIncomplete).toBe(true);
    expect(measuredRow?.questionForms?.mayBeIncomplete).toBe(false);
    const html = renderIndexHtml(result);
    expect(html).toContain("Question forms");
    expect(html).toContain("23 answered, 16 cancelled (may be incomplete)");
    expect(html).toContain("23 answered, 16 cancelled</td>");
    expect(html).toContain("This page shows no question or answer text.");
    expect(html).toContain("Question forms leave out sessions nobody prepared");
    expect(html).not.toContain("PROJECT-MARKER");
    expect(html).not.toContain("QUESTION-MARKER");
    expect(html).not.toContain("OPTION-MARKER");
    expect(html).not.toContain("ANSWER-MARKER");
  });

  it("keeps two sessions whose ids share their first eight characters apart", async () => {
    const root = await newRoot();
    const first = makeMinimalLedger({
      session: "01a2a1b5",
      label: "First",
      to: "2026-10-02T10:00:00.000Z",
    });
    const second = makeMinimalLedger({
      session: "01a2a1b5",
      label: "Second",
      to: "2026-10-03T10:00:00.000Z",
    });
    await publishTestLedger(
      root,
      "01a2a1b5-d04b-71dc-b90c-000000000001",
      "cp-1",
      JSON.stringify(first),
    );
    await publishTestLedger(
      root,
      "01a2a1b5-d04b-71dc-b90c-000000000002",
      "cp-1",
      JSON.stringify(second),
    );

    const result = await collectIndex(root, {
      since: "2026-09-01",
      until: "2026-10-31",
      folder: null,
    });

    expect(result.rows).toHaveLength(2);
    expect(result.matched).toBe(2);
    expect(result.storeSessions).toBe(2);
    expect(result.rows.map((row) => row.title)).toEqual(["Second", "First"]);
    // The short id stays on the row for display only.
    expect(result.rows.map((row) => row.sessionShort)).toEqual([
      "01a2a1b5",
      "01a2a1b5",
    ]);
  });

  it("reads the index once however many reports are stored", async () => {
    const root = await newRoot();
    for (const id of ["sess-a", "sess-b", "sess-c"]) {
      await publishTestLedger(
        root,
        id,
        "cp-1",
        JSON.stringify(makeMinimalLedger({ session: id })),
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

    let result: IndexResult | undefined;
    try {
      result = await collectIndex(root, {
        since: "2026-09-01",
        until: "2026-10-31",
        folder: null,
      });
    } finally {
      open.mockRestore();
    }

    expect(result?.matched).toBe(3);
    expect(opened.filter((name) => name === pointer)).toHaveLength(1);
    expect(opened.filter((name) => name.startsWith(generations))).toHaveLength(
      1,
    );
  });

  it("keeps each report without a session file as a session of its own", async () => {
    const root = await newRoot();
    const first = makeMinimalLedger({
      session: null,
      label: "Tracker A",
      to: "2026-10-02T10:00:00.000Z",
    });
    const second = makeMinimalLedger({
      session: null,
      label: "Tracker B",
      to: "2026-10-03T10:00:00.000Z",
    });
    // One workspace, so both share the synthetic store key of its tracker.
    await publishTestLedger(root, "tracker-abc", "cp-1", JSON.stringify(first));
    await publishTestLedger(
      root,
      "tracker-abc",
      "cp-2",
      JSON.stringify(second),
    );

    const result = await collectIndex(root, {
      since: "2026-09-01",
      until: "2026-10-31",
      folder: null,
    });

    expect(result.rows).toHaveLength(2);
    expect(result.matched).toBe(2);
    expect(result.storeSessions).toBe(2);
    expect(result.rows.map((row) => row.title)).toEqual([
      "Tracker B",
      "Tracker A",
    ]);
    expect(result.rows.map((row) => row.sessionShort)).toEqual([
      "unknown",
      "unknown",
    ]);
  });

  it("keeps only the latest generation for a session and counts total generations", async () => {
    const root = await newRoot();
    const sessionId = "session-multi-gen";

    const ledgerGen1 = makeMinimalLedger({
      session: sessionId,
      label: "Gen 1 Title",
      to: "2026-10-01T10:00:00.000Z",
      turns: 15,
      costCents: 200,
    });
    await publishTestLedger(
      root,
      sessionId,
      "cp-1",
      JSON.stringify(ledgerGen1),
    );

    const ledgerGen2 = makeMinimalLedger({
      session: sessionId,
      label: "Gen 2 Title",
      to: "2026-10-05T12:00:00.000Z",
      turns: 30,
      costCents: 450,
    });
    await publishTestLedger(
      root,
      sessionId,
      "cp-2",
      JSON.stringify(ledgerGen2),
    );

    const query: IndexQuery = {
      since: "2026-09-01",
      until: "2026-10-31",
      folder: null,
    };
    const result = await collectIndex(root, query);

    expect(result.rows).toHaveLength(1);
    expect(result.matched).toBe(1);
    expect(result.omitted).toBe(0);
    expect(result.storeSessions).toBe(1);

    const row = result.rows[0];
    expect(row.session).toBe(sessionId);
    expect(row.title).toBe("Gen 2 Title");
    expect(row.to).toBe("2026-10-05T12:00:00.000Z");
    expect(row.day).toBe("2026-10-05");
    expect(row.turns).toBe(30);
    expect(row.costCents).toBe(450);
    expect(row.generations).toBe(2);
  });

  it("keeps two sessions whose stored short ids are equal", async () => {
    const root = await newRoot();
    // A record holds only the first eight characters of the session id, so two
    // sessions that started in the same minute say the same; the full ID in the
    // store tells them apart.
    const shared = "2026-10-";
    await publishTestLedger(
      root,
      "2026-10-01T10:00:00.000Z-first",
      "cp-1",
      JSON.stringify(
        makeMinimalLedger({
          session: shared,
          label: "First",
          to: "2026-10-02T10:00:00.000Z",
        }),
      ),
    );
    await publishTestLedger(
      root,
      "2026-10-01T10:00:00.000Z-second",
      "cp-2",
      JSON.stringify(
        makeMinimalLedger({
          session: shared,
          label: "Second",
          to: "2026-10-03T10:00:00.000Z",
        }),
      ),
    );

    const result = await collectIndex(root, {
      since: "2026-09-01",
      until: "2026-10-31",
      folder: null,
    });
    expect(result.rows).toHaveLength(2);
    expect(result.matched).toBe(2);
    expect(result.storeSessions).toBe(2);
    expect(result.rows.map((row) => row.title)).toEqual(["Second", "First"]);
    expect(result.rows.map((row) => row.generations)).toEqual([1, 1]);
  });
  it("keeps missing and blank legacy values unknown while preserving observed zero buckets", async () => {
    const root = await newRoot();
    const legacy = JSON.parse(
      JSON.stringify(makeMinimalLedger({ session: "legacy-unknown" })),
    ) as {
      claims: Array<{ template: string; values: Record<string, unknown> }>;
      agents?: unknown;
      candidates?: unknown;
      decisions?: unknown;
    };
    const costDrivers = legacy.claims.find(
      (claim) => claim.template === "cost-drivers",
    );
    if (!costDrivers) throw new Error("fixture cost claim missing");
    costDrivers.values.turnsMain = " ";
    costDrivers.values.turnsOthers = "0";
    costDrivers.values.costCentsMain = " ";
    costDrivers.values.costCentsOthers = "0";
    delete legacy.agents;
    delete legacy.candidates;
    legacy.decisions = {
      byBasis: { rule: 1, defaultPendingReview: 0 },
      byImpact: { high: { rule: 0, defaultPendingReview: 0 } },
    };

    const zero = JSON.parse(
      JSON.stringify(
        makeMinimalLedger({
          session: "legacy-zero",
          turns: 0,
          costCents: 0,
          denied: 0,
        }),
      ),
    ) as Record<string, unknown>;
    zero.candidates = [];
    zero.decisions = {
      byBasis: { rule: 0, defaultPendingReview: 0 },
      byImpact: {
        high: { rule: 0, defaultPendingReview: 0 },
        medium: { rule: 0, defaultPendingReview: 0 },
        low: { rule: 0, defaultPendingReview: 0 },
      },
    };
    await publishTestLedger(
      root,
      "legacy-unknown",
      "cp-unknown",
      JSON.stringify(legacy),
    );
    await publishTestLedger(
      root,
      "legacy-zero",
      "cp-zero",
      JSON.stringify(zero),
    );

    const result = await collectIndex(root, {
      since: "2026-09-01",
      until: "2026-10-31",
      folder: null,
    });
    const unknown = result.rows.find((row) => row.session === "legacy-unknown");
    const zeroRow = result.rows.find((row) => row.session === "legacy-zero");
    expect(unknown).toMatchObject({
      turns: null,
      costCents: null,
      costMeasured: false,
      denied: null,
      deniedMeasured: false,
      candidatesMeasured: null,
      candidatesPartial: null,
      candidatesNotMeasured: null,
      decisions: null,
      decisionsHighPending: 0,
    });
    expect(zeroRow).toMatchObject({
      turns: 0,
      costCents: 0,
      costMeasured: true,
      denied: 0,
      deniedMeasured: true,
      candidatesMeasured: 0,
      candidatesPartial: 0,
      candidatesNotMeasured: 0,
      decisions: {
        byBasis: { rule: 0, defaultPendingReview: 0 },
        byImpact: {
          high: { rule: 0, defaultPendingReview: 0 },
          medium: { rule: 0, defaultPendingReview: 0 },
          low: { rule: 0, defaultPendingReview: 0 },
        },
      },
      decisionsHighPending: 0,
    });
    const html = renderIndexHtml(result);
    expect(html).toContain("Agent-declared and unverified decision counts");
    expect(result.totals).toMatchObject({
      turnsMeasuredSessions: 1,
      turnsNotMeasuredSessions: 1,
      costMeasuredSessions: 1,
      costNotMeasuredSessions: 1,
      deniedMeasuredSessions: 1,
      deniedNotMeasuredSessions: 1,
      turns: 0,
      costCents: 0,
      denied: 0,
      decisionsMeasuredSessions: 1,
      decisionsNotMeasuredSessions: 1,
    });
  });

  it("treats every null-session report as its own distinct row with generations 1", async () => {
    const root = await newRoot();

    const ledger1 = makeMinimalLedger({
      session: null,
      label: "Null Session 1",
      to: "2026-10-02T10:00:00.000Z",
    });
    await publishTestLedger(
      root,
      "host-sess-a",
      "cp-1",
      JSON.stringify(ledger1),
    );

    const ledger2 = makeMinimalLedger({
      session: null,
      label: "Null Session 2",
      to: "2026-10-03T10:00:00.000Z",
    });
    await publishTestLedger(
      root,
      "host-sess-b",
      "cp-2",
      JSON.stringify(ledger2),
    );

    const query: IndexQuery = {
      since: "2026-09-01",
      until: "2026-10-31",
      folder: null,
    };
    const result = await collectIndex(root, query);

    expect(result.rows).toHaveLength(2);
    expect(result.storeSessions).toBe(2);
    expect(result.rows[0].session).toBeNull();
    expect(result.rows[0].sessionShort).toBe("unknown");
    expect(result.rows[0].generations).toBe(1);
    expect(result.rows[1].session).toBeNull();
    expect(result.rows[1].sessionShort).toBe("unknown");
    expect(result.rows[1].generations).toBe(1);
  });

  it("enforces window inclusive edges strictly", async () => {
    const root = await newRoot();

    const ledgerBefore = makeMinimalLedger({
      session: "sess-before",
      to: "2026-09-30T23:59:59.000Z",
    });
    await publishTestLedger(
      root,
      "sess-before",
      "cp-1",
      JSON.stringify(ledgerBefore),
    );

    const ledgerSince = makeMinimalLedger({
      session: "sess-since",
      to: "2026-10-01T00:00:00.000Z",
    });
    await publishTestLedger(
      root,
      "sess-since",
      "cp-2",
      JSON.stringify(ledgerSince),
    );

    const ledgerMid = makeMinimalLedger({
      session: "sess-mid",
      to: "2026-10-05T12:00:00.000Z",
    });
    await publishTestLedger(
      root,
      "sess-mid",
      "cp-3",
      JSON.stringify(ledgerMid),
    );

    const ledgerUntil = makeMinimalLedger({
      session: "sess-until",
      to: "2026-10-10T23:59:59.000Z",
    });
    await publishTestLedger(
      root,
      "sess-until",
      "cp-4",
      JSON.stringify(ledgerUntil),
    );

    const ledgerAfter = makeMinimalLedger({
      session: "sess-after",
      to: "2026-10-11T00:00:00.000Z",
    });
    await publishTestLedger(
      root,
      "sess-after",
      "cp-5",
      JSON.stringify(ledgerAfter),
    );

    const query: IndexQuery = {
      since: "2026-10-01",
      until: "2026-10-10",
      folder: null,
    };
    const result = await collectIndex(root, query);

    expect(result.storeSessions).toBe(5);
    expect(result.newestDay).toBe("2026-10-11");
    expect(result.matched).toBe(3);
    const sessionIds = result.rows.map((r) => r.session);
    expect(sessionIds).toContain("sess-since");
    expect(sessionIds).toContain("sess-mid");
    expect(sessionIds).toContain("sess-until");
    expect(sessionIds).not.toContain("sess-before");
    expect(sessionIds).not.toContain("sess-after");
  });

  it("filters folders matching folder.name or parent/name exactly", async () => {
    const root = await newRoot();

    const ledgerA = makeMinimalLedger({
      session: "sess-a",
      folder: { name: "frontend", parent: "web" },
      to: "2026-10-05T10:00:00.000Z",
    });
    await publishTestLedger(root, "sess-a", "cp-1", JSON.stringify(ledgerA));

    const ledgerB = makeMinimalLedger({
      session: "sess-b",
      folder: { name: "backend", parent: "api" },
      to: "2026-10-05T10:00:00.000Z",
    });
    await publishTestLedger(root, "sess-b", "cp-2", JSON.stringify(ledgerB));

    const queryByName: IndexQuery = {
      since: "2026-10-01",
      until: "2026-10-10",
      folder: "frontend",
    };
    const resByName = await collectIndex(root, queryByName);
    expect(resByName.rows).toHaveLength(1);
    expect(resByName.rows[0].session).toBe("sess-a");

    const queryByParentName: IndexQuery = {
      since: "2026-10-01",
      until: "2026-10-10",
      folder: "web/frontend",
    };
    const resByParentName = await collectIndex(root, queryByParentName);
    expect(resByParentName.rows).toHaveLength(1);
    expect(resByParentName.rows[0].session).toBe("sess-a");

    const queryMismatched: IndexQuery = {
      since: "2026-10-01",
      until: "2026-10-10",
      folder: "other/frontend",
    };
    const resMismatched = await collectIndex(root, queryMismatched);
    expect(resMismatched.rows).toHaveLength(0);
  });

  it("handles unreadable stored reports (corrupted JSON, oversized, wrong schema)", async () => {
    const root = await newRoot();

    const validLedger = makeMinimalLedger({
      session: "sess-valid",
      to: "2026-10-05T10:00:00.000Z",
      treeCoverage: {
        state: "partial",
        agentsRead: 5,
        agentsCreated: 24,
      },
    });
    await publishTestLedger(
      root,
      "sess-valid",
      "cp-valid",
      JSON.stringify(validLedger),
    );
    const version2Ledger = makeMinimalLedger({
      session: "sess-v2",
      to: "2026-10-05T11:00:00.000Z",
      schemaVersion: 2,
      treeCoverage: {
        state: "complete",
        agentsRead: 2,
        agentsCreated: 2,
      },
    });
    await publishTestLedger(
      root,
      "sess-v2",
      "cp-v2",
      JSON.stringify(version2Ledger),
    );

    await publishTestLedger(
      root,
      "sess-bad-json",
      "cp-bad-json",
      "not valid json {{{",
    );

    const badSchema = {
      schemaVersion: 99,
      session: "sess-old",
    };
    await publishTestLedger(
      root,
      "sess-bad-schema",
      "cp-bad-schema",
      JSON.stringify(badSchema),
    );

    const query: IndexQuery = {
      since: "2026-10-01",
      until: "2026-10-10",
      folder: null,
    };
    const result = await collectIndex(root, query);

    expect(result.unreadable).toBe(2);
    expect(result.rows).toHaveLength(2);
    expect(
      result.rows.find((row) => row.session === "sess-valid")?.treeCoverage,
    ).toEqual({ state: "partial", agentsRead: 5, agentsCreated: 24 });
    expect(
      result.rows.find((row) => row.session === "sess-v2")?.treeCoverage,
    ).toEqual({ state: "complete", agentsRead: 2, agentsCreated: 2 });
  });

  it("counts ledgers without a usable end date or without a schema version as unreadable", async () => {
    const root = await newRoot();
    await publishTestLedger(
      root,
      "sess-valid-shape",
      "cp-1",
      JSON.stringify(
        makeMinimalLedger({
          session: "sess-valid-shape",
          to: "2026-10-05T10:00:00.000Z",
        }),
      ),
    );
    await publishTestLedger(
      root,
      "sess-bad-shape",
      "cp-2",
      JSON.stringify({ schemaVersion: 1 }),
    );
    await publishTestLedger(
      root,
      "sess-no-version",
      "cp-3",
      JSON.stringify({ hello: "world" }),
    );

    const result = await collectIndex(root, {
      since: "2026-09-01",
      until: "2026-10-31",
      folder: null,
    });

    expect(result.unreadable).toBe(2);
    expect(result.matched).toBe(1);
    expect(result.rows.map((r) => r.session)).toEqual(["sess-valid-shape"]);
    expect(result.storeSessions).toBe(1);
  });

  it("orders rows newest first and breaks equal end times by session id", async () => {
    const root = await newRoot();
    const entries: Array<[string, string]> = [
      ["sess-b", "2026-10-03T10:00:00.000Z"],
      ["sess-c", "2026-10-05T10:00:00.000Z"],
      ["sess-a", "2026-10-03T10:00:00.000Z"],
      ["sess-d", "2026-10-01T10:00:00.000Z"],
    ];
    let n = 0;
    for (const [session, to] of entries) {
      n += 1;
      await publishTestLedger(
        root,
        session,
        `cp-${n}`,
        JSON.stringify(makeMinimalLedger({ session, to })),
      );
    }

    const result = await collectIndex(root, {
      since: "2026-09-01",
      until: "2026-10-31",
      folder: null,
    });

    expect(result.rows.map((r) => r.session)).toEqual([
      "sess-c",
      "sess-a",
      "sess-b",
      "sess-d",
    ]);
  });

  it("lists recurring rules with equal counts in alphabetical order", async () => {
    const root = await newRoot();
    await publishTestLedger(
      root,
      "sess-r1",
      "cp-1",
      JSON.stringify(
        makeMinimalLedger({
          session: "sess-r1",
          to: "2026-10-02T10:00:00.000Z",
          comparablePopulation: true,
          improvements: [
            { rule: "lookup-misses", level: "watch" },
            { rule: "coverage-gap", level: "watch" },
          ],
        }),
      ),
    );

    const result = await collectIndex(root, {
      since: "2026-09-01",
      until: "2026-10-31",
      folder: null,
    });

    expect(result.recurring.map((r) => r.rule)).toEqual([
      "coverage-gap",
      "lookup-misses",
    ]);
  });

  it("shows at most the row cap newest first, reports the rest as omitted, and totals cover every match", async () => {
    expect(INDEX_MAX_ROWS).toBe(200);
    const root = await newRoot();
    const total = 5;
    for (let i = 0; i < total; i++) {
      const session = `sess-cap-${i}`;
      await publishTestLedger(
        root,
        session,
        `cp-${i}`,
        JSON.stringify(
          makeMinimalLedger({
            session,
            to: `2026-10-0${i + 1}T10:00:00.000Z`,
            turns: 10,
          }),
        ),
      );
    }

    const result = await collectIndex(
      root,
      { since: "2026-09-01", until: "2026-10-31", folder: null },
      { maxRows: 3 },
    );

    expect(result.matched).toBe(total);
    expect(result.rows.map((r) => r.session)).toEqual([
      "sess-cap-4",
      "sess-cap-3",
      "sess-cap-2",
    ]);
    expect(result.omitted).toBe(2);
    expect(result.totals.sessions).toBe(total);
    expect(result.totals.turns).toBe(50);
  });

  it("counts recurring improvement rules once per session and tracks act levels", async () => {
    const root = await newRoot();

    const ledger1 = makeMinimalLedger({
      session: "sess-1",
      to: "2026-10-02T10:00:00.000Z",
      comparablePopulation: true,
      improvements: [
        {
          rule: "cost-concentration",
          level: "watch",
          destination: "orchestration-config",
        },
        {
          rule: "cost-concentration",
          level: "act",
          destination: "orchestration-config",
        },
        {
          rule: "guardrail-answers",
          level: "watch",
          destination: "permission-setup",
        },
      ],
    });
    await publishTestLedger(root, "sess-1", "cp-1", JSON.stringify(ledger1));

    const ledger2 = makeMinimalLedger({
      session: "sess-2",
      to: "2026-10-03T10:00:00.000Z",
      comparablePopulation: true,
      improvements: [
        {
          rule: "cost-concentration",
          level: "watch",
          destination: "orchestration-config",
        },
      ],
    });
    await publishTestLedger(root, "sess-2", "cp-2", JSON.stringify(ledger2));

    const query: IndexQuery = {
      since: "2026-10-01",
      until: "2026-10-10",
      folder: null,
    };
    const result = await collectIndex(root, query);

    expect(result.recurring).toHaveLength(2);
    expect(result.recurring[0]).toEqual({
      rule: "cost-concentration",
      destination: "orchestration-config",
      sessions: 2,
      actSessions: 1,
    });
    expect(result.recurring[1]).toEqual({
      rule: "guardrail-answers",
      destination: "permission-setup",
      sessions: 1,
      actSessions: 0,
    });
  });

  it("groups recurring rules only across comparable populations", async () => {
    const root = await newRoot();
    const comparable = makeMinimalLedger({
      session: "sess-comparable",
      to: "2026-10-02T10:00:00.000Z",
      comparablePopulation: true,
      improvements: [{ rule: "cost-concentration", level: "watch" }],
    });
    const partial = makeMinimalLedger({
      session: "sess-partial",
      to: "2026-10-03T10:00:00.000Z",
      comparablePopulation: true,
      improvements: [{ rule: "cost-concentration", level: "watch" }],
    });
    if (
      partial.evidenceCoverage === undefined ||
      partial.treeCoverage === undefined
    ) {
      throw new Error("fixture must include evidence coverage");
    }
    partial.evidenceCoverage.state = "partial";
    partial.evidenceCoverage.partialReasons = ["inventory-gap"];
    partial.evidenceCoverage.descendants.gapped = 1;
    partial.evidenceCoverage.descendants.missing = 1;
    partial.evidenceCoverage.captureFailures.missingActors = 1;
    partial.treeCoverage.state = "partial";

    await publishTestLedger(
      root,
      "sess-comparable",
      "cp-comparable",
      JSON.stringify(comparable),
    );
    await publishTestLedger(
      root,
      "sess-partial",
      "cp-partial",
      JSON.stringify(partial),
    );

    const result = await collectIndex(root, {
      since: "2026-10-01",
      until: "2026-10-10",
      folder: null,
    });

    expect(result.recurring).toHaveLength(1);
    expect(result.recurring[0]).toMatchObject({
      rule: "cost-concentration",
      sessions: 1,
    });
    expect(result.recurringExcludedSessions).toBe(1);
    expect(
      result.rows.find((row) => row.session === "sess-comparable")
        ?.comparablePopulation,
    ).toBe(true);
    expect(
      result.rows.find((row) => row.session === "sess-partial")
        ?.comparablePopulation,
    ).toBe(false);

    const html = renderIndexHtml(result);
    expect(html).toContain(
      "1 matched session excluded as partial or not measured",
    );
    expect(html).toContain("(complete, complete, observed-native)");
    expect(html).toContain("(partial, complete, observed-native");
  });

  it("calculates totals over all matched sessions before row cap", async () => {
    const root = await newRoot();

    const ledger1 = makeMinimalLedger({
      session: "sess-t1",
      to: "2026-10-02T10:00:00.000Z",
      turns: 20,
      costCents: 300,
      denied: 2,
      improvements: [{ rule: "guardrail-answers", level: "act" }],
    });
    await publishTestLedger(root, "sess-t1", "cp-1", JSON.stringify(ledger1));

    const ledger2 = makeMinimalLedger({
      session: "sess-t2",
      to: "2026-10-03T10:00:00.000Z",
      turns: 15,
      costCents: 250,
      denied: 1,
      improvements: [
        { rule: "guardrail-answers", level: "act" },
        { rule: "cost-concentration", level: "watch" },
      ],
    });
    await publishTestLedger(root, "sess-t2", "cp-2", JSON.stringify(ledger2));

    const query: IndexQuery = {
      since: "2026-10-01",
      until: "2026-10-10",
      folder: null,
    };
    const result = await collectIndex(root, query);

    expect(result.totals).toEqual({
      sessions: 2,
      turns: 35,
      costCents: 550,
      act: 2,
      denied: 3,
      decisionsMeasuredSessions: 0,
      decisionsNotMeasuredSessions: 2,
      decisionsByBasis: { rule: 0, defaultPendingReview: 0 },
      decisionsByImpact: {
        high: { rule: 0, defaultPendingReview: 0 },
        medium: { rule: 0, defaultPendingReview: 0 },
        low: { rule: 0, defaultPendingReview: 0 },
      },
      costMeasuredSessions: 2,
      costNotMeasuredSessions: 0,
      turnsMeasuredSessions: 2,
      turnsNotMeasuredSessions: 0,
      deniedMeasuredSessions: 2,
      deniedNotMeasuredSessions: 0,
    });
  });

  it("excludes tracker-only sessions from measured cost and denial totals", async () => {
    const root = await newRoot();
    const from = "2026-10-01T00:00:00.000Z";
    const to = "2026-10-05T12:00:00.000Z";
    const trackerLedger = {
      schemaVersion: 2,
      evidenceMode: "tracker-only",
      cutoff: to,
      session: null,
      label: null,
      folder: { name: "test-repo", parent: "workspace" },
      claims: [
        {
          template: "coverage",
          values: { agentsCreated: 0, agentsRead: 0, unlinkedAgents: 0 },
          scope: {
            nodes: [{ hostId: "local", sessionId: "tracker-abc" }],
            from,
            to,
          },
        },
      ],
      agents: [],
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
      improvements: [],
      outcome: { source: "unavailable", reason: "not-measured" },
    };

    await publishTestLedger(
      root,
      "tracker-synthetic",
      "cp-tracker",
      JSON.stringify(trackerLedger),
    );

    const result = await collectIndex(root, {
      since: "2026-10-01",
      until: "2026-10-10",
      folder: null,
    });

    expect(result.totals.costMeasuredSessions).toBe(0);
    expect(result.totals.costNotMeasuredSessions).toBe(1);
    expect(result.totals.turnsMeasuredSessions).toBe(0);
    expect(result.totals.turnsNotMeasuredSessions).toBe(1);
    expect(result.totals.turns).toBe(0);
    expect(result.totals.deniedMeasuredSessions).toBe(0);
    expect(result.totals.deniedNotMeasuredSessions).toBe(1);
    expect(result.totals.costCents).toBe(0);
    expect(result.totals.denied).toBe(0);

    const html = renderIndexHtml(result);
    expect(html).toContain("Estimated cost</span><b>not measured</b>");
    expect(html).toContain("Permission denials</span><b>not measured</b>");
    expect(html).toContain("their absent counts are unknown, not zero");
    expect(html).not.toContain("Permission denials</span><b>0</b>");
  });

  it("keeps declared and declared-verification failures separate and never zero-fills unknown", async () => {
    const root = await newRoot();
    const declared = {
      ...makeMinimalLedger({
        session: "sess-declared",
        to: "2026-10-02T10:00:00.000Z",
        comparablePopulation: true,
      }),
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
    };
    const empty = {
      ...makeMinimalLedger({
        session: "sess-empty-outcome",
        to: "2026-10-03T10:00:00.000Z",
        comparablePopulation: true,
      }),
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
    };
    const legacy = makeMinimalLedger({
      session: "sess-legacy-outcome",
      to: "2026-10-04T10:00:00.000Z",
    });

    await publishTestLedger(
      root,
      "sess-declared",
      "cp-declared",
      JSON.stringify(declared),
    );
    await publishTestLedger(
      root,
      "sess-empty-outcome",
      "cp-empty-outcome",
      JSON.stringify(empty),
    );
    await publishTestLedger(
      root,
      "sess-legacy-outcome",
      "cp-legacy-outcome",
      JSON.stringify(legacy),
    );

    const result = await collectIndex(root, {
      since: "2026-10-01",
      until: "2026-10-10",
      folder: null,
    });
    const bySession = new Map(result.rows.map((row) => [row.session, row]));

    const declaredRow = bySession.get("sess-declared");
    expect(declaredRow?.outcomeEvidenceState).toBe("declared");
    expect(declaredRow?.outcomeEvidenceComplete).toBe(false);
    expect(declaredRow?.declaredFailed).toBe(2);
    expect(declaredRow?.verificationDeclaredFailed).toBe(1);

    const emptyRow = bySession.get("sess-empty-outcome");
    expect(emptyRow?.outcomeEvidenceState).toBe("measured-empty");
    expect(emptyRow?.declaredFailed).toBeNull();
    expect(emptyRow?.verificationDeclaredFailed).toBeNull();

    const legacyRow = bySession.get("sess-legacy-outcome");
    expect(legacyRow?.outcomeEvidenceState).toBe("unknown");
    expect(legacyRow?.declaredFailed).toBeNull();
    expect(legacyRow?.verificationDeclaredFailed).toBeNull();
    // Without explicit permission evidence, even a comparable tree cannot
    // certify missing denial values as measured zeroes.
    expect(legacyRow?.deniedMeasured).toBe(false);
    expect(legacyRow?.costMeasured).toBe(true);
    expect(result.totals.deniedNotMeasuredSessions).toBe(3);
    expect(result.totals.deniedMeasuredSessions).toBe(0);
  });

  it("counts host agents inside descendant totals without adding them twice", async () => {
    const root = await newRoot();
    const ledger = makeMinimalLedger({
      session: "sess-nested",
      to: "2026-10-02T10:00:00.000Z",
      comparablePopulation: true,
      evidenceCounts: {
        created: 4,
        read: 3,
        hostCreated: 2,
        hostRead: 2,
      },
    });
    await publishTestLedger(
      root,
      "sess-nested",
      "cp-nested",
      JSON.stringify(ledger),
    );

    const result = await collectIndex(root, {
      since: "2026-10-01",
      until: "2026-10-10",
      folder: null,
    });
    const row = result.rows[0];
    expect(row.evidenceCreated).toBe(4);
    expect(row.evidenceRead).toBe(3);
    expect(row.evidenceGapped).toBe(1);
    expect(row.comparablePopulation).toBe(false);

    const html = renderIndexHtml(result);
    expect(html).toContain("3/4 (partial, complete, observed-native");
  });

  it("resolves relative reportHref safely without path traversal", async () => {
    const root = await newRoot();
    const ledger = makeMinimalLedger({
      session: "sess-href",
      to: "2026-10-05T10:00:00.000Z",
    });
    await publishTestLedger(
      root,
      "sess-href",
      "cp-1",
      JSON.stringify(ledger),
      "<!doctype html><html><body>Report Body</body></html>",
    );

    const query: IndexQuery = {
      since: "2026-10-01",
      until: "2026-10-10",
      folder: null,
    };
    const result = await collectIndex(root, query);
    expect(result.rows).toHaveLength(1);
    const row = result.rows[0];
    expect(row.reportHref).not.toBeNull();
    expect(row.reportHref).toMatch(
      /^sessions\/[a-f0-9]{32}\/generations\/[0-9]{6}-[a-f0-9]{12}\/report\.html$/,
    );
    expect(row.reportHref?.includes("..")).toBe(false);
  });
});

describe("renderIndexHtml", () => {
  it("escapes hostile titles, folders, and inputs against XSS and prohibits script tags and external URLs", () => {
    const hostileResult: IndexResult = {
      query: {
        since: "2026-10-01",
        until: "2026-10-10",
        folder: "<script>alert('folder')</script>",
      },
      rows: [
        {
          session: "sess-hostile-12345",
          sessionShort: "sess-hos",
          day: "2026-10-05",
          from: "2026-10-01T00:00:00Z",
          to: "2026-10-05T12:00:00Z",
          folderName: "<img src=x onerror=alert(1)>",
          folderParent: "<script>hack()</script>",
          branch: "feat/<xss>",
          title: "<script>alert('title')</script>",
          outcome: "2 commits",
          turns: 10,
          costCents: 100,
          act: 1,
          watch: 0,
          denied: 0,
          generations: 3,
          reportHref: "sessions/abc/generations/000001/report.html",
        },
      ],
      matched: 1,
      omitted: 0,
      storeSessions: 1,
      newestDay: "2026-10-05",
      unreadable: 0,
      totals: {
        ...emptyDecisionTotals,
        sessions: 1,
        turns: 10,
        costCents: 100,
        act: 1,
        denied: 0,
      },
      recurring: [
        {
          rule: "guardrail-answers",
          destination: "permission-setup",
          sessions: 1,
          actSessions: 1,
        },
      ],
    };

    const html = renderIndexHtml(hostileResult);

    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("http://");
    expect(html).not.toContain("https://");

    expect(html).toContain(
      "&lt;script&gt;alert(&#39;title&#39;)&lt;/script&gt;",
    );
    expect(html).toContain(
      "&lt;script&gt;hack()&lt;/script&gt;/&lt;img src=x onerror=alert(1)&gt;",
    );
    expect(html).toContain("feat/&lt;xss&gt;");
    expect(html).toContain(
      "<i>&lt;script&gt;alert(&#39;title&#39;)&lt;/script&gt;</i> (+2 earlier)",
    );
    expect(html).toContain(
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'\">",
    );
  });

  it("renders only the newest month as open and older months collapsed", () => {
    const multiMonthResult: IndexResult = {
      query: { since: "2026-08-01", until: "2026-10-31", folder: null },
      rows: [
        {
          session: "s-oct",
          sessionShort: "s-oct",
          day: "2026-10-02",
          from: "2026-10-01",
          to: "2026-10-02T12:00:00Z",
          folderName: "repo",
          folderParent: null,
          branch: "main",
          title: "Oct Session",
          outcome: "1 commit",
          turns: 5,
          costCents: 50,
          act: 0,
          watch: 0,
          denied: 0,
          generations: 1,
          reportHref: null,
        },
        {
          session: "s-sep",
          sessionShort: "s-sep",
          day: "2026-09-15",
          from: "2026-09-01",
          to: "2026-09-15T12:00:00Z",
          folderName: "repo",
          folderParent: null,
          branch: "main",
          title: "Sep Session",
          outcome: "1 commit",
          turns: 5,
          costCents: 50,
          act: 0,
          watch: 0,
          denied: 0,
          generations: 1,
          reportHref: null,
        },
      ],
      matched: 2,
      omitted: 0,
      storeSessions: 2,
      newestDay: "2026-10-02",
      unreadable: 0,
      totals: {
        ...emptyDecisionTotals,
        sessions: 2,
        turns: 10,
        costCents: 100,
        act: 0,
        denied: 0,
      },
      recurring: [],
    };

    const html = renderIndexHtml(multiMonthResult);

    expect(html).toContain(
      '<details class="sec" open>\n<summary><h3>2026-10</h3>',
    );
    expect(html).toContain('<details class="sec">\n<summary><h3>2026-09</h3>');
    expect(html).not.toContain(
      '<details class="sec" open>\n<summary><h3>2026-09</h3>',
    );
  });

  it("renders empty range text with store status when no rows match", () => {
    const emptyResult: IndexResult = {
      query: { since: "2026-10-01", until: "2026-10-10", folder: null },
      rows: [],
      matched: 0,
      omitted: 0,
      storeSessions: 4,
      newestDay: "2026-09-20",
      unreadable: 1,
      totals: {
        ...emptyDecisionTotals,
        sessions: 0,
        turns: 0,
        costCents: 0,
        act: 0,
        denied: 0,
      },
      recurring: [],
    };

    const html = renderIndexHtml(emptyResult);

    expect(html).toContain(
      "No reports in this range. The store holds 4 sessions; the newest ended on 2026-09-20.",
    );
    expect(html).toContain("<b>0</b>");
    expect(html).toContain("<b>$0.00 est.</b>");
    expect(html).toContain(
      "1 stored report could not be read (older format or damaged).",
    );
    expect(html).toContain(
      "Narrow or widen with: ags retrospective index --since YYYY-MM-DD --until YYYY-MM-DD --folder NAME",
    );
    expect(html).not.toContain('<details class="sec"');
  });

  it("displays omitted notice when matched exceeds displayed rows", () => {
    const omittedResult: IndexResult = {
      query: { since: "2026-10-01", until: "2026-10-10", folder: null },
      rows: [
        {
          session: "s1",
          sessionShort: "s1",
          day: "2026-10-05",
          from: "2026-10-01",
          to: "2026-10-05T12:00:00Z",
          folderName: "repo",
          folderParent: null,
          branch: "main",
          title: "S1",
          outcome: "1 commit",
          turns: 5,
          costCents: 50,
          act: 0,
          watch: 0,
          denied: 0,
          generations: 1,
          reportHref: null,
        },
      ],
      matched: 250,
      omitted: 249,
      storeSessions: 300,
      newestDay: "2026-10-05",
      unreadable: 0,
      totals: {
        ...emptyDecisionTotals,
        sessions: 250,
        turns: 1000,
        costCents: 50000,
        act: 10,
        denied: 5,
      },
      recurring: [],
    };

    const html = renderIndexHtml(omittedResult);
    expect(html).toContain(
      "Showing 1 of 250 sessions in this range, newest first. Narrow the range to see the rest.",
    );
  });

  it("is purely deterministic given identical inputs", () => {
    const sampleResult: IndexResult = {
      query: { since: "2026-10-01", until: "2026-10-10", folder: "repo" },
      rows: [
        {
          session: "sess-abc",
          sessionShort: "sess-abc",
          day: "2026-10-05",
          from: "2026-10-01T00:00:00Z",
          to: "2026-10-05T12:00:00Z",
          folderName: "repo",
          folderParent: "workspace",
          branch: "feat",
          title: "My Feature",
          outcome: "3 commits",
          turns: 12,
          costCents: 240,
          act: 1,
          watch: 2,
          denied: 1,
          generations: 2,
          reportHref: "sessions/abc/generations/000002/report.html",
        },
      ],
      matched: 1,
      omitted: 0,
      storeSessions: 1,
      newestDay: "2026-10-05",
      unreadable: 0,
      totals: {
        ...emptyDecisionTotals,
        sessions: 1,
        turns: 12,
        costCents: 240,
        act: 1,
        denied: 1,
      },
      recurring: [
        {
          rule: "cost-concentration",
          destination: "orchestration-config",
          sessions: 1,
          actSessions: 1,
        },
      ],
    };

    const run1 = renderIndexHtml(sampleResult);
    const run2 = renderIndexHtml(sampleResult);
    expect(run1).toBe(run2);
  });

  it("wraps wide tables and protects date, money, count, outcome, and action cells from mid-token wrapping", () => {
    const longTextResult: IndexResult = {
      query: { since: "2026-10-01", until: "2026-10-31", folder: null },
      rows: [
        {
          session: "sess-long-12345678",
          sessionShort: "sess-lon",
          day: "2026-10-28",
          from: "2026-10-28T09:00:00Z",
          to: "2026-10-28T11:30:00Z",
          folderName: "very-long-workspace-folder-name-without-spaces",
          folderParent: "organizations-and-projects-parent-directory",
          branch: "feature/very-long-branch-name-that-might-overflow-table",
          title:
            "Investigate very-long-session-title-with-continuous-tokens-and-extra-context",
          outcome: "not measured",
          treeCoverage: {
            state: "not-measured",
            agentsRead: 0,
            agentsCreated: 0,
          },
          turns: 42,
          costCents: 1566,
          act: 2,
          watch: 1,
          denied: 3,
          generations: 1,
          reportHref: "sessions/abc/generations/000001/report.html",
        },
      ],
      matched: 1,
      omitted: 0,
      storeSessions: 1,
      newestDay: "2026-10-28",
      unreadable: 0,
      totals: {
        ...emptyDecisionTotals,
        sessions: 1,
        turns: 42,
        costCents: 1566,
        act: 2,
        denied: 3,
      },
      recurring: [
        {
          rule: "guardrail-answers",
          destination: "permission-setup",
          sessions: 1,
          actSessions: 1,
        },
      ],
    };

    const html = renderIndexHtml(longTextResult);

    expect(html).toContain(".wrap{max-width:1280px}");
    expect(html).toContain(".table-wrap{overflow-x:auto;");
    expect(html).toContain("white-space:nowrap");
    expect(html).toContain(
      "table td.col-session,table td.col-folder,table td.col-branch{white-space:normal;",
    );
    const nowrapIdx = html.indexOf("td:not(:first-child){white-space:nowrap}");
    const resetIdx = html.indexOf(
      "table td.col-session,table td.col-folder,table td.col-branch{white-space:normal;",
    );
    expect(nowrapIdx).toBeGreaterThan(-1);
    expect(resetIdx).toBeGreaterThan(nowrapIdx);
    expect(html).toContain("@media(max-width:820px){");
    expect(html).toContain('<div class="table-wrap">\n<table>');
    expect(html).toContain('<td class="date">2026-10-28</td>');
    expect(html).toContain('<td class="col-session">');
    expect(html).toContain('<td class="col-folder">');
    expect(html).toContain('<td class="col-branch">');
    expect(html).toContain('<td class="outcome left">not measured</td>');
    expect(html).toContain('<td class="num">not measured</td>');
    expect(html).not.toContain('<td class="num">0/0</td>');
    expect(html).toContain('<td class="money">$15.66 est.</td>');
    expect(html).toContain(
      '<td class="action"><a class="open-btn" href="sessions/abc/generations/000001/report.html">Open report</a></td>',
    );
  });

  it("prioritizes ACT rules over WATCH-only rules, badges counts, and renders pure-CSS ACT-only filter", () => {
    const prioritizedResult: IndexResult = {
      query: { since: "2026-10-01", until: "2026-10-31", folder: null },
      rows: [
        {
          session: "sess-watch",
          sessionShort: "sess-wat",
          day: "2026-10-29",
          from: "2026-10-29T09:00:00Z",
          to: "2026-10-29T10:00:00Z",
          folderName: "repo",
          folderParent: null,
          branch: "main",
          title: "Clean Watch Session",
          outcome: "1 commit",
          turns: 10,
          costCents: 120,
          act: 0,
          watch: 2,
          denied: 0,
          generations: 1,
          reportHref: "sessions/w1/generations/000001/report.html",
        },
        {
          session: "sess-act",
          sessionShort: "sess-act",
          day: "2026-10-28",
          from: "2026-10-28T09:00:00Z",
          to: "2026-10-28T10:00:00Z",
          folderName: "repo",
          folderParent: null,
          branch: "fix/guard",
          title: "Flagged ACT Session",
          outcome: "2 commits",
          turns: 18,
          costCents: 450,
          act: 2,
          watch: 1,
          denied: 1,
          generations: 1,
          reportHref: "sessions/a1/generations/000001/report.html",
        },
      ],
      matched: 2,
      omitted: 0,
      storeSessions: 2,
      newestDay: "2026-10-29",
      unreadable: 0,
      totals: {
        ...emptyDecisionTotals,
        sessions: 2,
        turns: 28,
        costCents: 570,
        act: 2,
        denied: 1,
      },
      recurring: [
        {
          rule: "lookup-misses",
          destination: "lookup-setup",
          sessions: 2,
          actSessions: 0,
        },
        {
          rule: "guardrail-answers",
          destination: "permission-setup",
          sessions: 1,
          actSessions: 1,
        },
      ],
    };

    const html = renderIndexHtml(prioritizedResult);

    // Recurring problems sorts ACT rules (actSessions > 0) ahead of WATCH-only rules
    const actRuleIdx = html.indexOf("Permission answers");
    const watchRuleIdx = html.indexOf("Lookups that matched nothing");
    expect(actRuleIdx).toBeGreaterThan(-1);
    expect(watchRuleIdx).toBeGreaterThan(-1);
    expect(actRuleIdx).toBeLessThan(watchRuleIdx);
    expect(html).toContain('<span class="badge act">ACT</span>');
    expect(html).toContain('<span class="badge mute">WATCH only</span>');
    expect(html).toContain('<tr class="has-act">');
    expect(html).toContain('<tr class="watch-only">');

    // The question part stands after the recurring table and before the months.
    const withPart = renderIndexHtml(prioritizedResult, {
      html: "<p>PART-MARKER</p>",
      hasText: true,
    });
    expect(withPart.indexOf("Recurring problems")).toBeLessThan(
      withPart.indexOf("PART-MARKER"),
    );
    expect(withPart.indexOf("PART-MARKER")).toBeLessThan(
      withPart.indexOf("<h3>2026-10</h3>"),
    );

    // Pure-CSS zero-JS filter toggle directly preceding monthly details.sec siblings
    expect(html).toContain(
      '<input type="checkbox" id="act-only" class="act-filter">',
    );
    expect(html).toContain(
      '<label for="act-only" class="act-filter-label">Show ACT sessions only</label>',
    );
    expect(html).toContain(
      "#act-only:checked ~ details.sec tr.no-act{display:none}",
    );
    expect(html).toContain(
      '<tr class="no-act"><td class="date">2026-10-29</td>',
    );
    expect(html).toContain(
      '<tr class="has-act"><td class="date">2026-10-28</td>',
    );
    expect(html).toContain('<span class="badge act">2</span>');
    expect(html).toContain('<span class="badge watch">2</span>');
    expect(html).toContain('<span class="badge act">1</span>');
    expect(html).toContain('<span class="badge mute">0</span>');
    expect(html).not.toContain("<script");
  });
});

describe("decision index aggregation", () => {
  it("aggregates and renders the published agent-declared decision matrix", async () => {
    const root = await newRoot();
    const ledger = {
      ...makeMinimalLedger({
        session: "decision-session",
        schemaVersion: 2,
        to: "2026-10-05T10:00:00.000Z",
        treeCoverage: {
          state: "complete" as const,
          agentsRead: 1,
          agentsCreated: 1,
        },
      }),
      decisions: {
        total: 2,
        byBasis: { rule: 1, defaultPendingReview: 1 },
        byImpact: {
          high: { rule: 0, defaultPendingReview: 1 },
          medium: { rule: 1, defaultPendingReview: 0 },
          low: { rule: 0, defaultPendingReview: 0 },
        },
        irreversible: 1,
        rejected: 0,
        unconfirmed: 0,
        ruleRefs: [{ ref: "safe-change", count: 1 }],
        otherRuleRefs: 0,
        items: [],
        itemsOmitted: 0,
      },
    };
    await publishTestLedger(
      root,
      "decision-session",
      "cp-decision",
      JSON.stringify(ledger),
    );

    const result = await collectIndex(root, {
      since: "2026-10-01",
      until: "2026-10-10",
      folder: null,
    });
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].decisions).toEqual({
      byBasis: ledger.decisions.byBasis,
      byImpact: ledger.decisions.byImpact,
    });
    expect(result.rows[0].decisionsHighPending).toBe(1);
    expect(result.totals.decisionsByBasis).toEqual({
      rule: 1,
      defaultPendingReview: 1,
    });
    expect(result.totals.decisionsByImpact.high.defaultPendingReview).toBe(1);
    expect(result.totals.decisionsMeasuredSessions).toBe(1);
    expect(result.totals.decisionsNotMeasuredSessions).toBe(0);
    const html = renderIndexHtml(result);
    expect(html).toContain("pending-review default 1");
    expect(html).toContain(
      '<th class="num">High-impact default pending review</th>',
    );
    expect(html).toContain('<td class="num">1</td>');
  });
  it("keeps missing legacy decision data distinct from measured zero", async () => {
    const root = await newRoot();
    await publishTestLedger(
      root,
      "legacy-unmeasured-decisions",
      "cp-legacy-unmeasured",
      JSON.stringify(
        makeMinimalLedger({
          session: "legacy-unmeasured-decisions",
          schemaVersion: 1,
        }),
      ),
    );
    const result = await collectIndex(root, {
      since: "2026-10-01",
      until: "2026-10-10",
      folder: null,
    });
    expect(result.rows[0].decisions).toBeNull();
    expect(result.rows[0].decisionsHighPending).toBeNull();
    expect(result.totals.decisionsMeasuredSessions).toBe(0);
    expect(result.totals.decisionsNotMeasuredSessions).toBe(1);
    expect(result.totals.decisionsByBasis).toEqual({
      rule: 0,
      defaultPendingReview: 0,
    });
    const html = renderIndexHtml(result);
    expect(html).toContain(
      "Decision totals: not measured (1 session unmeasured)",
    );
    expect(html).toContain('<td class="num">not measured</td>');
  });
  it("qualifies mixed decision totals by their measured subset", async () => {
    const root = await newRoot();
    await publishTestLedger(
      root,
      "mixed-legacy",
      "cp-mixed-legacy",
      JSON.stringify(
        makeMinimalLedger({ session: "mixed-legacy", schemaVersion: 1 }),
      ),
    );
    const measured = {
      ...makeMinimalLedger({
        session: "mixed-v2",
        schemaVersion: 2,
        treeCoverage: {
          state: "not-measured",
          agentsCreated: 0,
          agentsRead: 0,
        },
      }),
      activity: null,
      failureRuns: {
        minLength: 2,
        runs: 0,
        longest: null,
        tools: [],
        truncated: false,
      },
      time: null,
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
      },
    };
    await publishTestLedger(
      root,
      "mixed-v2",
      "cp-mixed-v2",
      JSON.stringify(measured),
    );

    const result = await collectIndex(root, {
      since: "2026-10-01",
      until: "2026-10-10",
      folder: null,
    });

    expect(result.totals.decisionsMeasuredSessions).toBe(1);
    expect(result.totals.decisionsNotMeasuredSessions).toBe(1);
    expect(renderIndexHtml(result)).toContain(
      "(1 measured of 2 sessions; 1 unmeasured, excluded)",
    );
  });
});

describe("legacy ledger read preservation", () => {
  it("indexes a published schema-v1 ledger without rewriting its bytes", async () => {
    const root = await newRoot();
    const original = JSON.stringify(
      makeMinimalLedger({
        session: "legacy-v1",
        schemaVersion: 1,
        to: "2026-10-05T10:00:00.000Z",
      }),
    );
    await publishTestLedger(root, "legacy-v1", "cp-legacy", original);

    const page = await listPublished(root);
    const ledgerEntry = page.entries.find((entry) => entry.kind === "ledger");
    expect(ledgerEntry).toBeDefined();
    if (!ledgerEntry) return;
    const artifact = await resolveArtifact(root, ledgerEntry.artifactId);
    const before = await fs.readFile(artifact.absolutePath, "utf8");

    const result = await collectIndex(root, {
      since: "2026-10-01",
      until: "2026-10-10",
      folder: null,
    });

    const after = await fs.readFile(artifact.absolutePath, "utf8");
    expect(before).toBe(original);
    expect(after).toBe(before);
    expect(result.rows.map((row) => row.session)).toContain("legacy-v1");
  });
});

describe("writeIndex", () => {
  it("writes index.html privately and atomically without disturbing store listings or limits", async () => {
    const root = await newRoot();
    const ledger = makeMinimalLedger({
      session: "sess-write-check",
      to: "2026-10-05T10:00:00.000Z",
    });
    await publishTestLedger(
      root,
      "sess-write-check",
      "cp-1",
      JSON.stringify(ledger),
    );

    const beforeListing = await listPublished(root);
    expect(beforeListing.entries).toHaveLength(3); // summary, ledger, html

    await assertStoreCapacity(root, 0);

    const htmlContent = "<!doctype html><html><body>Index File</body></html>";
    const writtenPath = await writeIndex(root, htmlContent);

    expect(path.isAbsolute(writtenPath)).toBe(true);
    expect(writtenPath).toBe(path.join(root, "index.html"));

    const content = await fs.readFile(writtenPath, "utf8");
    expect(content).toBe(htmlContent);

    const stats = await fs.stat(writtenPath);
    if (process.platform !== "win32") {
      const mode = stats.mode & 0o777;
      expect(mode & 0o077).toBe(0); // owner-only
    }

    const afterListing = await listPublished(root);
    expect(afterListing.entries).toEqual(beforeListing.entries);

    // Generations count and store operations remain unaffected
    await assertStoreCapacity(root, 0);

    // Overwriting atomically works
    const newHtml = "<!doctype html><html><body>Updated Index</body></html>";
    const rewrittenPath = await writeIndex(root, newHtml);
    expect(rewrittenPath).toBe(writtenPath);
    expect(await fs.readFile(rewrittenPath, "utf8")).toBe(newHtml);
  });
});

async function snapshotTree(root: string): Promise<Map<string, string>> {
  const snapshot = new Map<string, string>();
  async function walk(dir: string): Promise<void> {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const absolute = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(absolute);
      } else if (entry.isFile()) {
        snapshot.set(
          path.relative(root, absolute),
          (await fs.readFile(absolute)).toString("base64"),
        );
      }
    }
  }
  await walk(root);
  return snapshot;
}

describe("question forms on the cross-session page", () => {
  const QUERY: IndexQuery = {
    since: "2026-09-01",
    until: "2026-10-31",
    folder: null,
  };

  it("shows the stored counts in a Question forms column after Cost", async () => {
    const root = await newRoot();
    await publishTestLedger(
      root,
      "session-forms",
      "cp-forms",
      JSON.stringify(
        makeMinimalLedger({
          session: "session-forms",
          comparablePopulation: true,
          questionForms: {
            state: "measured",
            counts: { total: 41, answered: 23, cancelled: 16, unreadable: 2 },
          },
        }),
      ),
    );
    const index = await collectIndex(root, QUERY);
    expect(index.rows[0]?.questionForms).toEqual({
      state: "measured",
      answered: 23,
      cancelled: 16,
      unreadable: 2,
      mayBeIncomplete: false,
    });
    const html = renderIndexHtml(index);
    expect(html).toContain('<th class="forms">Question forms</th>');
    expect(html).toContain(
      '<td class="forms">23 answered, 16 cancelled, 2 not readable</td>',
    );
    expect(html.indexOf(">Cost</th>")).toBeLessThan(
      html.indexOf(">Question forms</th>"),
    );
    expect(html).toContain(
      "th.forms,td.forms{text-align:left;white-space:normal",
    );
    expect(html).toContain("min-width:120px;max-width:170px");
    expect(
      html.lastIndexOf(">Question forms leave out sessions nobody prepared"),
    ).toBeGreaterThan(html.lastIndexOf("</table>"));
    expect(
      html.lastIndexOf(">Question forms leave out sessions nobody prepared"),
    ).toBeLessThan(html.indexOf("Narrow or widen with"));
  });

  it("marks a count that may be incomplete when the stored evidence is partial", async () => {
    const root = await newRoot();
    await publishTestLedger(
      root,
      "session-forms-partial",
      "cp-forms-partial",
      JSON.stringify(
        makeMinimalLedger({
          session: "session-forms-partial",
          comparablePopulation: true,
          evidenceCounts: { created: 2, read: 1, hostCreated: 1, hostRead: 0 },
          questionForms: {
            state: "measured",
            counts: { total: 2, answered: 2, cancelled: 0, unreadable: 0 },
          },
        }),
      ),
    );
    const index = await collectIndex(root, QUERY);
    expect(index.rows[0]?.questionForms?.mayBeIncomplete).toBe(true);
    expect(renderIndexHtml(index)).toContain(
      '<td class="forms">2 answered, 0 cancelled (may be incomplete)</td>',
    );
  });

  it("writes not measured and not recorded, never a zero", async () => {
    const root = await newRoot();
    await publishTestLedger(
      root,
      "session-forms-measured-empty",
      "cp-forms-empty",
      JSON.stringify(
        makeMinimalLedger({
          session: "session-forms-measured-empty",
          questionForms: { state: "not-measured" },
        }),
      ),
    );
    const index = await collectIndex(root, QUERY);
    expect(index.rows[0]?.questionForms).toEqual({
      state: "not-measured",
      answered: 0,
      cancelled: 0,
      unreadable: 0,
      mayBeIncomplete: false,
    });
    const html = renderIndexHtml(index);
    expect(html).toContain('<td class="forms">not measured</td>');

    const olderRoot = await newRoot();
    await publishTestLedger(
      olderRoot,
      "session-forms-absent",
      "cp-forms-absent",
      JSON.stringify(makeMinimalLedger({ session: "session-forms-absent" })),
    );
    const older = await collectIndex(olderRoot, QUERY);
    expect(older.rows[0]?.questionForms).toBeNull();
    expect(renderIndexHtml(older)).toContain(
      '<td class="forms">not recorded</td>',
    );
  });

  it("treats a stored part without counts as an unreadable record", async () => {
    const root = await newRoot();
    await publishTestLedger(
      root,
      "session-forms-damaged",
      "cp-forms-damaged",
      JSON.stringify({
        ...makeMinimalLedger({ session: "session-forms-damaged" }),
        questionForms: { state: "measured", items: [], itemsOmitted: 0 },
      }),
    );
    const index = await collectIndex(root, QUERY);
    expect(index.unreadable).toBe(1);
    expect(index.rows).toHaveLength(0);
  });

  it("writes the page into the same store without changing the older record", async () => {
    const storeRoot = await newRoot();
    await publishTestLedger(
      storeRoot,
      "session-forms-older",
      "cp-forms-older",
      JSON.stringify(makeMinimalLedger({ session: "session-forms-older" })),
    );
    const before = await snapshotTree(storeRoot);
    const index = await collectIndex(storeRoot, QUERY);
    expect(index.rows[0]?.questionForms).toBeNull();
    const indexPath = await writeIndex(storeRoot, renderIndexHtml(index));
    expect(path.basename(indexPath)).toBe("index.html");
    const after = await snapshotTree(storeRoot);
    after.delete("index.html");
    expect(after).toEqual(before);
    expect(await fs.readFile(indexPath, "utf8")).toContain(
      '<td class="forms">not recorded</td>',
    );

    const emptyRoot = await newRoot();
    const empty = await collectIndex(emptyRoot, QUERY);
    expect(empty.rows).toHaveLength(0);
    expect(renderIndexHtml(empty)).toContain(
      "Question forms leave out sessions nobody prepared",
    );
  });
});

describe("questions that came back on the cross-session page", () => {
  const QUERY: IndexQuery = {
    since: "2026-09-01",
    until: "2026-10-31",
    folder: null,
  };
  const PROJECT = "a".repeat(64);
  const OTHER = "b".repeat(64);
  const AT = "2026-10-05T10:00:00.000Z";

  /** One made-up question with one chosen option. */
  function formQuestion(key: string, question: string) {
    return {
      key,
      question,
      options: [
        { label: "Yes", preselected: null, recommended: false, chosen: true },
      ],
      typed: null,
      shortened: false,
    };
  }

  /** One listed form that holds text. */
  function withText(at: string, text: string) {
    return {
      at,
      node: 0,
      status: "answered",
      openSeconds: null,
      text: "included",
      questions: [formQuestion("deploy", text)],
    };
  }

  /** One listed form that holds no text, with its mark. */
  function mark(text: string) {
    return { at: AT, node: 0, status: "answered", openSeconds: null, text };
  }

  /** One stored part with the given items. */
  function part(
    items: unknown[],
    project: { id: string; name: string } | null = { id: PROJECT, name: "ags" },
  ) {
    return {
      state: "measured",
      sessionsNotMeasured: 0,
      counts: {
        total: items.length,
        answered: items.length,
        cancelled: 0,
        unreadable: 0,
      },
      items,
      itemsOmitted: 0,
      project,
    };
  }

  /** One stored part of a nightly record: the part itself says nobody was asked. */
  function nightly(items: unknown[]) {
    return { ...part(items), nobodyAsked: true };
  }

  /** Publishes one record with the given stored part. */
  async function publish(
    root: string,
    session: string,
    checkpoint: string,
    to: string,
    questionForms: unknown,
    host = "test-host",
    turns?: number,
  ) {
    await publishTestLedger(
      root,
      session,
      checkpoint,
      JSON.stringify({
        ...makeMinimalLedger(
          turns === undefined ? { session, to } : { session, to, turns },
        ),
        ...(questionForms === undefined ? {} : { questionForms }),
      }),
      undefined,
      undefined,
      host,
    );
  }

  /** The stored records of the page, with the numbers of its table. */
  async function scanned(root: string) {
    return await scanIndex(root, QUERY);
  }

  /** A store with the given text choices, and the consent file that names it. */
  async function setup(
    choices: ReadonlyArray<readonly [string, string, "on" | "off"]>,
  ) {
    const root = await newRoot();
    const consentPath = path.join(
      await newRoot(),
      "retrospective-consent.json",
    );
    await writeConsent(
      {
        schemaVersion: 1,
        consentTextVersion: CONSENT_TEXT_VERSION,
        grantedAt: "2026-10-01T00:00:00Z",
        storeRoot: root,
        allowedSourceRoots: [root],
        storageRiskAcknowledged: true,
        grantId: "1".repeat(32),
        textChoices: choices.map(([projectId, name, text], at) => ({
          projectId,
          name,
          text,
          choiceId: (at + 1).toString(16).padStart(32, "0"),
          onSince: text === "on" ? "2026-10-01T00:00:00Z" : null,
          changedAt: "2026-10-01T00:00:00Z",
        })),
      },
      consentPath,
    );
    return { root, consentPath };
  }

  /** Turns question text on for the project, writing the choices again. */
  async function writeTextOn(consentPath: string): Promise<void> {
    const consent = await readConsent(consentPath);
    if (consent.state !== "enabled") {
      throw new Error("expected enabled consent");
    }
    await writeConsent(
      {
        ...consent.record,
        textChoices: [
          {
            projectId: PROJECT,
            name: "ags",
            text: "on",
            choiceId: "2".padStart(32, "0"),
            onSince: "2026-10-02T00:00:00Z",
            changedAt: "2026-10-02T00:00:00Z",
          },
        ],
      },
      consentPath,
    );
  }

  /** The page as it was written, or a failure when it was not. */
  async function writtenPage(consentPath: string): Promise<string> {
    const page = await prepareIndexPage(consentPath, QUERY);
    if (page.state !== "written") throw new Error(page.reason);
    return fs.readFile(page.path, "utf8");
  }

  it("puts a question of two sessions into one group", async () => {
    const { root, consentPath } = await setup([[PROJECT, "ags", "on"]]);
    await publish(
      root,
      "session-one",
      "cp-1",
      AT,
      part([withText(AT, "Deploy the database today?")]),
    );
    await publish(
      root,
      "session-two",
      "cp-1",
      "2026-10-06T12:00:00.000Z",
      part([
        withText("2026-10-06T10:00:00.000Z", "Deploy the database today?"),
      ]),
    );
    const html = await writtenPage(consentPath);
    expect(html).toContain("Questions that came back");
    expect(html).toContain("Deploy the database today?");
    expect(html).toContain("2 questions · 2 sessions");
  });

  it("keeps the same question of two projects apart", async () => {
    const { root, consentPath } = await setup([
      [PROJECT, "ags", "on"],
      [OTHER, "other", "on"],
    ]);
    for (const [session, project, at] of [
      ["one-a", PROJECT, AT],
      ["two-a", PROJECT, "2026-10-06T10:00:00.000Z"],
      ["one-b", OTHER, AT],
      ["two-b", OTHER, "2026-10-06T10:00:00.000Z"],
    ] as const) {
      await publish(
        root,
        session,
        "cp-1",
        "2026-10-07T12:00:00.000Z",
        part(
          [withText(at, "Deploy the database today?")],
          project === PROJECT
            ? { id: PROJECT, name: "ags" }
            : { id: OTHER, name: "other" },
        ),
      );
    }
    const html = await writtenPage(consentPath);
    expect(html).toContain("Project: ags");
    expect(html).toContain("Project: other");
    expect(html.match(/2 questions · 2 sessions/g)).toHaveLength(2);
  });

  it("counts several records of one session once, from the later record", async () => {
    const { root, consentPath } = await setup([[PROJECT, "ags", "on"]]);
    // Equal evidence: the later record in the store's list is the one used.
    await publish(
      root,
      "same-session",
      "cp-1",
      AT,
      part([withText(AT, "Rotate the vault keys")]),
    );
    await publish(
      root,
      "same-session",
      "cp-2",
      AT,
      part([withText(AT, "Deploy the database today?")]),
    );
    await publish(
      root,
      "other-session",
      "cp-1",
      AT,
      // Another first time, so this is a session file of its own.
      part([
        withText("2026-10-06T10:00:00.000Z", "Deploy the database today?"),
      ]),
    );
    const html = await writtenPage(consentPath);
    expect(html).toContain("Deploy the database today?");
    expect(html).not.toContain("Rotate the vault keys");
    expect(html).toContain("2 questions · 2 sessions");
  });

  it("reads a record with the newer fields of both sides and keeps its questions", async () => {
    const { root, consentPath } = await setup([[PROJECT, "ags", "on"]]);
    await publishTestLedger(
      root,
      "session-both",
      "cp-1",
      JSON.stringify({
        ...makeMinimalLedger({
          session: "session-both",
          to: AT,
          turns: 12,
          costCents: 250,
        }),
        questionForms: part([withText(AT, "Deploy the database today?")]),
        providerFailures: [
          { provider: "anthropic", turns: 2, errorStops: 1, abortedStops: 1 },
        ],
        providerFailuresTruncated: true,
        providerFailuresUnattributedTurns: 1,
        permissionRequests: {
          asked: 2,
          answered: 1,
          unanswered: 1,
          answeredWithoutRequest: 0,
          agentsAsked: 1,
          tools: [],
          programs: [],
          distinctPrograms: 0,
          commands: [],
          distinctCommands: 0,
          commandsOmitted: 0,
          requestCountsBasis: "deduplicated-events",
          commandCountsBasis: "raw-observations-may-duplicate",
          sources: { notifications: 1, toolApprovals: 1, joined: 0 },
          approvers: { local: 1, extension: 0, unknown: 0 },
          overlapUnresolved: true,
        },
        decisions: {
          total: 3,
          byBasis: { rule: 2, defaultPendingReview: 1 },
          byImpact: {
            high: { rule: 1, defaultPendingReview: 0 },
            medium: { rule: 1, defaultPendingReview: 0 },
            low: { rule: 0, defaultPendingReview: 1 },
          },
          irreversible: 1,
          rejected: 0,
          unconfirmed: 1,
          unmeasuredEvalDecisions: 2,
        },
      }),
    );

    // A second session asks the same thing, so the page has a group to show.
    await publish(
      root,
      "session-two",
      "cp-1",
      "2026-10-06T12:00:00.000Z",
      part([
        withText("2026-10-06T10:00:00.000Z", "Deploy the database today?"),
      ]),
    );

    const { result } = await scanned(root);
    expect(result.rows).toHaveLength(2);
    const first = result.rows.find((row) => row.session === "session-both");
    expect(first?.turns).toBe(12);
    expect(first?.costCents).toBe(250);

    const html = await writtenPage(consentPath);
    expect(html).toContain("Deploy the database today?");
    expect(html).toContain("2 questions · 2 sessions");
  });

  it("follows the text choice and leaves the stored records as they were", async () => {
    const { root, consentPath } = await setup([[PROJECT, "ags", "off"]]);
    await publish(
      root,
      "session-one",
      "cp-1",
      AT,
      part([withText(AT, "Deploy the database today?")]),
    );
    await publish(
      root,
      "session-two",
      "cp-1",
      "2026-10-06T12:00:00.000Z",
      part([
        withText("2026-10-06T10:00:00.000Z", "Deploy the database today?"),
      ]),
    );
    const stored = await snapshotTree(root);
    const off = await writtenPage(consentPath);
    expect(off).toBe(renderIndexHtml(await collectIndex(root, QUERY)));
    expect(off).not.toContain("Questions that came back");
    expect(off).toContain("This page shows no question or answer text.");

    await writeTextOn(consentPath);
    const on = await writtenPage(consentPath);
    expect(on).toContain("Deploy the database today?");
    expect(on).toContain(
      "The questions and answers above are copied from stored records.",
    );
    expect(on).toContain(
      "After text-off, or after you delete a record, they stay on this page until it is built again.",
    );
    const after = await snapshotTree(root);
    after.delete("index.html");
    const withoutIndex = new Map(stored);
    withoutIndex.delete("index.html");
    expect(after).toEqual(withoutIndex);
  });

  it("gives every left-out reason once", async () => {
    const { root, consentPath } = await setup([[PROJECT, "ags", "on"]]);
    const rows: Array<[string, unknown]> = [
      ["no-part", undefined],
      [
        "not-measured",
        {
          state: "not-measured",
          sessionsNotMeasured: 1,
          counts: { total: 0, answered: 0, cancelled: 0, unreadable: 0 },
          items: [],
          itemsOmitted: 0,
        },
      ],
      ["text-off", part([mark("text-off")], null)],
      ["started-earlier", part([mark("started-earlier")], null)],
      [
        "project-unknown",
        part([withText(AT, "Deploy the database today?")], null),
      ],
      ["another-project", part([mark("another-project")], null)],
      ["folder-changed", part([mark("folder-changed")], null)],
      ["moved", part([mark("moved")], null)],
      ["unreadable", part([mark("unreadable")], null)],
      ["limit", part([mark("limit")], null)],
      [
        "text-is-off",
        part([withText(AT, "Deploy the database today?")], {
          id: OTHER,
          name: "other",
        }),
      ],
    ];
    for (const [session, questionForms] of rows) {
      await publish(root, session, "cp-1", AT, questionForms);
    }
    const html = await writtenPage(consentPath);
    for (const label of [
      "text is off for the project",
      "text was off when the record was made",
      "started before text was turned on",
      "project unknown",
      "another project",
      "folder changed",
      "session was moved",
      "text not readable",
      "over a size limit",
      "not measured",
      "not recorded",
    ]) {
      expect(html).toContain(`1 (${label})`);
    }
  });

  it("writes the page when one record is damaged", async () => {
    const { root, consentPath } = await setup([[PROJECT, "ags", "on"]]);
    // A damaged part: its items are no list, so it names no reason by itself.
    await publish(root, "damaged", "cp-1", AT, {
      state: "measured",
      sessionsNotMeasured: 0,
      counts: { total: 1, answered: 1, cancelled: 0, unreadable: 0 },
      items: 7,
      itemsOmitted: 0,
      project: { id: PROJECT, name: "ags" },
    });
    await publish(
      root,
      "session-one",
      "cp-1",
      AT,
      part([withText(AT, "Deploy the database today?")]),
    );
    await publish(
      root,
      "session-two",
      "cp-1",
      "2026-10-06T12:00:00.000Z",
      part([
        withText("2026-10-06T10:00:00.000Z", "Deploy the database today?"),
      ]),
    );
    const html = await writtenPage(consentPath);
    expect(html).toContain("Deploy the database today?");
    expect(html).toContain("1 (text not readable)");
  });

  it("does not fall back to the text of an older record on another host", async () => {
    const { root, consentPath } = await setup([[PROJECT, "ags", "on"]]);
    // One session, two hosts: the store key differs, the session does not.
    await publish(
      root,
      "same-session",
      "cp-1",
      "2026-10-04T12:00:00.000Z",
      part([
        withText("2026-10-04T10:00:00.000Z", "Deploy the database today?"),
      ]),
      "local",
    );
    await publish(
      root,
      "same-session",
      "cp-2",
      "2026-10-06T12:00:00.000Z",
      part([mark("text-off")]),
      "my-laptop",
    );
    await publish(
      root,
      "other-session",
      "cp-1",
      AT,
      part([withText(AT, "Deploy the database today?")]),
    );
    const html = await writtenPage(consentPath);
    expect(html).not.toContain("Deploy the database today?");
    expect(html).toContain("No question came back in two or more sessions.");
    expect(html).toContain("1 (text was off when the record was made)");
  });

  it("returns no question text and writes an owner-only page", async () => {
    const { root, consentPath } = await setup([[PROJECT, "ags", "on"]]);
    await publish(
      root,
      "session-one",
      "cp-1",
      AT,
      part([withText(AT, "Deploy the database today?")]),
    );
    await publish(
      root,
      "session-two",
      "cp-1",
      "2026-10-06T12:00:00.000Z",
      part([
        withText("2026-10-06T10:00:00.000Z", "Deploy the database today?"),
      ]),
    );
    const page = await prepareIndexPage(consentPath, QUERY);
    expect(page.state).toBe("written");
    if (page.state !== "written") return;
    expect(JSON.stringify(page.result)).not.toContain(
      "Deploy the database today?",
    );
    const stats = await fs.stat(page.path);
    expect(stats.mode & 0o777).toBe(0o600);
    expect(await fs.readFile(page.path, "utf8")).toContain(
      "Deploy the database today?",
    );
  });

  it("writes the page it wrote before when text is on for no project", async () => {
    const { root, consentPath } = await setup([]);
    await publish(
      root,
      "session-one",
      "cp-1",
      AT,
      part([withText(AT, "Deploy the database today?")]),
    );
    await publish(
      root,
      "session-two",
      "cp-1",
      "2026-10-06T12:00:00.000Z",
      part([
        withText("2026-10-06T10:00:00.000Z", "Deploy the database today?"),
      ]),
    );
    const page = await prepareIndexPage(consentPath, QUERY);
    expect(page.state).toBe("written");
    if (page.state !== "written") return;
    expect(await fs.readFile(page.path, "utf8")).toBe(
      renderIndexHtml(await collectIndex(root, QUERY)),
    );
  });

  it("keeps no text of a nightly report and says why", async () => {
    const { root, consentPath } = await setup([[PROJECT, "ags", "on"]]);
    await publish(
      root,
      "session-one",
      "cp-1",
      AT,
      nightly([mark("nobody-asked")]),
    );
    const html = await writtenPage(consentPath);
    expect(html).toContain(
      '1 (only prepared by "prepare --finished", which asks nobody)',
    );
    expect(html).not.toContain("Deploy the database today?");
  });

  it("takes the numbers from the nightly report and the questions from the older one", async () => {
    const { root, consentPath } = await setup([[PROJECT, "ags", "on"]]);
    for (const [session, at, turns] of [
      ["session-one", AT, 10],
      ["session-two", "2026-10-06T10:00:00.000Z", 20],
    ] as const) {
      await publish(
        root,
        session,
        "cp-1",
        "2026-10-05T12:00:00.000Z",
        part([withText(at, "Deploy the database today?")]),
        "test-host",
        turns,
      );
      await publish(
        root,
        session,
        "cp-2",
        "2026-10-07T12:00:00.000Z",
        nightly([mark("nobody-asked"), mark("nobody-asked")]),
        "test-host",
        turns + 30,
      );
    }
    const { result, records } = await scanned(root);
    expect(result.rows.map((row) => row.turns).sort()).toEqual([40, 50]);
    // The newest report counted one form more than the one that gives the text.
    expect(records.map((record) => record.newerForms)).toEqual([true, true]);
    // The links follow the records that give the questions, not the newest ones,
    // and so does the end of the evidence.
    expect(records[0]?.href).not.toBe(result.rows[0]?.reportHref);
    expect(records[1]?.href).not.toBe(result.rows[1]?.reportHref);
    expect(records.map((record) => record.to)).toEqual([
      "2026-10-05T12:00:00.000Z",
      "2026-10-05T12:00:00.000Z",
    ]);
    expect(result.rows.map((row) => row.to)).toEqual([
      "2026-10-07T12:00:00.000Z",
      "2026-10-07T12:00:00.000Z",
    ]);
    const html = await writtenPage(consentPath);
    expect(html).toContain("Deploy the database today?");
    expect(html).toContain("2 questions · 2 sessions");
    expect(html).toContain(`${records[0]?.href}#sec-form-1`);
    expect(html).toContain(
      'For 2 sessions, newer questions can be missing: "prepare --finished" made their last report, and it keeps no question text. To add them, prepare these sessions with: ags retrospective prepare --session &lt;file&gt;',
    );
  });

  it("keeps the questions when the nightly list of forms was dropped", async () => {
    const { root, consentPath } = await setup([[PROJECT, "ags", "on"]]);
    await publish(
      root,
      "session-one",
      "cp-1",
      "2026-10-05T12:00:00.000Z",
      part([
        withText("2026-10-05T10:00:00.000Z", "Deploy the database today?"),
      ]),
    );
    await publish(root, "session-one", "cp-2", "2026-10-07T12:00:00.000Z", {
      ...part([]),
      counts: { total: 2, answered: 2, cancelled: 0, unreadable: 0 },
      itemsOmitted: 2,
      nobodyAsked: true,
    });
    await publish(
      root,
      "session-two",
      "cp-1",
      "2026-10-06T12:00:00.000Z",
      part([
        withText("2026-10-06T10:00:00.000Z", "Deploy the database today?"),
      ]),
    );
    const { records } = await scanned(root);
    expect(records.map((record) => record.to)).toContain(
      "2026-10-05T12:00:00.000Z",
    );
    const html = await writtenPage(consentPath);
    expect(html).toContain("Deploy the database today?");
    expect(html).not.toContain("nobody asked");
  });

  it("names a nightly report whose list was dropped when it stands alone", async () => {
    const { root, consentPath } = await setup([[PROJECT, "ags", "on"]]);
    await publish(root, "session-one", "cp-1", AT, {
      ...part([]),
      counts: { total: 2, answered: 2, cancelled: 0, unreadable: 0 },
      itemsOmitted: 2,
      nobodyAsked: true,
    });
    const html = await writtenPage(consentPath);
    expect(html).toContain('1 (only prepared by "prepare --finished"');
    expect(html).not.toContain("over a size limit");
  });

  it("keeps the questions when a nightly report counted no form", async () => {
    const { root, consentPath } = await setup([[PROJECT, "ags", "on"]]);
    await publish(
      root,
      "session-one",
      "cp-1",
      "2026-10-05T12:00:00.000Z",
      part([
        withText("2026-10-05T10:00:00.000Z", "Deploy the database today?"),
      ]),
    );
    await publish(root, "session-one", "cp-3", "2026-10-08T12:00:00.000Z", {
      ...part([], null),
      counts: { total: 0, answered: 0, cancelled: 0, unreadable: 0 },
      nobodyAsked: true,
    });
    await publish(
      root,
      "session-two",
      "cp-1",
      "2026-10-06T12:00:00.000Z",
      part([
        withText("2026-10-06T10:00:00.000Z", "Deploy the database today?"),
      ]),
    );
    const html = await writtenPage(consentPath);
    expect(html).toContain("Deploy the database today?");
    expect(html).not.toContain("nobody asked");
  });

  it("takes the questions from the earlier record even when it ends later", async () => {
    const { root, consentPath } = await setup([[PROJECT, "ags", "on"]]);
    // The agent's report ends later, but the nightly one was saved first: the
    // newest by end time is the agent's, the store order is the other way round.
    await publish(
      root,
      "session-one",
      "cp-1",
      "2026-10-07T12:00:00.000Z",
      nightly([mark("nobody-asked")]),
      "test-host",
    );
    await publish(
      root,
      "session-one",
      "cp-2",
      "2026-10-06T12:00:00.000Z",
      part([
        withText("2026-10-06T10:00:00.000Z", "Deploy the database today?"),
      ]),
      "test-host",
    );
    await publish(
      root,
      "session-two",
      "cp-1",
      "2026-10-07T12:00:00.000Z",
      part([
        withText("2026-10-07T10:00:00.000Z", "Deploy the database today?"),
      ]),
      "test-host",
    );
    const { result, records } = await scanned(root);
    expect(records[0]?.href).not.toBe(result.rows[0]?.reportHref);
    expect(records[0]?.to).toBe("2026-10-06T12:00:00.000Z");
    expect(await writtenPage(consentPath)).toContain(
      "Deploy the database today?",
    );
  });

  it("keeps the title of the newest report that has one", async () => {
    const { root } = await setup([[PROJECT, "ags", "on"]]);
    await publishTestLedger(
      root,
      "session-one",
      "cp-1",
      JSON.stringify({
        ...makeMinimalLedger({ session: "session-one", to: AT }),
        label: "Ship the deploy",
        questionForms: part([withText(AT, "Deploy the database today?")]),
      }),
    );
    await publish(
      root,
      "session-one",
      "cp-2",
      "2026-10-07T12:00:00.000Z",
      nightly([mark("nobody-asked")]),
      "test-host",
    );
    const { result } = await scanned(root);
    expect(result.rows[0]?.title).toBe("Ship the deploy");
  });

  it("calls a daily report with forms 'nobody asked', not 'no question forms'", async () => {
    const { root, consentPath } = await setup([[PROJECT, "ags", "on"]]);
    await publish(
      root,
      "session-one",
      "cp-1",
      AT,
      part([], { id: PROJECT, name: "ags" }),
    );
    await publish(
      root,
      "session-one",
      "cp-2",
      "2026-10-06T12:00:00.000Z",
      nightly([mark("nobody-asked")]),
    );
    const html = await writtenPage(consentPath);
    expect(html).toContain('1 (only prepared by "prepare --finished"');
    expect(html).not.toContain("has no question forms");
  });

  it("falls back to the nightly report when the older part was not measured", async () => {
    const { root, consentPath } = await setup([[PROJECT, "ags", "on"]]);
    await publish(root, "session-one", "cp-1", AT, {
      state: "not-measured",
      sessionsNotMeasured: 0,
      counts: { total: 0, answered: 0, cancelled: 0, unreadable: 0 },
      items: [],
      itemsOmitted: 0,
    });
    await publish(
      root,
      "session-one",
      "cp-2",
      "2026-10-06T12:00:00.000Z",
      nightly([mark("nobody-asked")]),
    );
    const html = await writtenPage(consentPath);
    expect(html).toContain('1 (only prepared by "prepare --finished"');
  });

  it("keeps the text rule of the newest report made by hand", async () => {
    const { root, consentPath } = await setup([[PROJECT, "ags", "on"]]);
    await publish(
      root,
      "session-one",
      "cp-1",
      "2026-10-05T12:00:00.000Z",
      part([withText(AT, "Deploy the database today?")]),
    );
    await publish(
      root,
      "session-one",
      "cp-2",
      "2026-10-06T12:00:00.000Z",
      part([mark("text-off")]),
    );
    await publish(
      root,
      "session-one",
      "cp-3",
      "2026-10-07T12:00:00.000Z",
      nightly([mark("nobody-asked")]),
      "test-host",
      40,
    );
    const { result, records } = await scanned(root);
    expect(result.rows[0]?.turns).toBe(40);
    // Text was off in the last report a person made: it hides the older text.
    expect(records[0]?.newerForms).toBe(false);
    const html = await writtenPage(consentPath);
    expect(html).toContain("text was off when the record was made");
    expect(html).not.toContain("Deploy the database today?");
  });

  it("does not go back past a report made by hand that kept no text", async () => {
    const { root, consentPath } = await setup([[PROJECT, "ags", "on"]]);
    await publish(
      root,
      "session-one",
      "cp-1",
      "2026-10-05T12:00:00.000Z",
      part([withText(AT, "Deploy the database today?")]),
    );
    // The person answered "none": nothing was confirmed, so the part says
    // project unknown and the older text stays out.
    await publish(
      root,
      "session-one",
      "cp-2",
      "2026-10-06T12:00:00.000Z",
      part([mark("project-unknown")], null),
    );
    await publish(
      root,
      "session-one",
      "cp-3",
      "2026-10-07T12:00:00.000Z",
      nightly([mark("nobody-asked")]),
      "test-host",
      40,
    );
    const { result } = await scanned(root);
    expect(result.rows[0]?.turns).toBe(40);
    const html = await writtenPage(consentPath);
    expect(html).toContain("project unknown");
    expect(html).not.toContain("Deploy the database today?");
  });

  it("keeps the later record of the store when two end at the same time", async () => {
    const { root, consentPath } = await setup([[PROJECT, "ags", "on"]]);
    for (const [session, at, turns] of [
      ["session-one", AT, 10],
      ["session-two", "2026-10-06T10:00:00.000Z", 20],
    ] as const) {
      await publish(
        root,
        session,
        "cp-1",
        AT,
        part([withText(at, "Deploy the database today?")]),
        "test-host",
        turns,
      );
      await publish(
        root,
        session,
        "cp-2",
        AT,
        nightly([mark("nobody-asked")]),
        "test-host",
        turns + 30,
      );
    }
    const { result, records } = await scanned(root);
    expect(result.rows.map((row) => row.turns).sort()).toEqual([40, 50]);
    // Both end at the same time: the later one in the store's list gives the
    // numbers, and the last report with a person behind it gives the text.
    expect(records.map((record) => record.newerForms)).toEqual([false, false]);
    const html = await writtenPage(consentPath);
    expect(html).toContain("Deploy the database today?");
    expect(html).not.toContain('only prepared by "prepare --finished"');
  });

  it("writes the page it wrote before when no session is in the range", async () => {
    const { root, consentPath } = await setup([[PROJECT, "ags", "on"]]);
    await publish(
      root,
      "session-one",
      "cp-1",
      AT,
      part([withText(AT, "Deploy the database today?")]),
    );
    const elsewhere: IndexQuery = {
      since: "2020-01-01",
      until: "2020-01-31",
      folder: null,
    };
    const page = await prepareIndexPage(consentPath, elsewhere);
    expect(page.state).toBe("written");
    if (page.state !== "written") return;
    expect(await fs.readFile(page.path, "utf8")).toBe(
      renderIndexHtml(await collectIndex(root, elsewhere)),
    );
  });
});
