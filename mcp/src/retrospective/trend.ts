import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { z } from "zod";
import type { Ledger, LedgerFolder } from "./ledger";
import { listPublished, resolveArtifact, type PublishedEntry } from "./store";

/**
 * Evidence provenance of a stored ledger, as far as cross-session comparison
 * may rely on it. `unknown` covers legacy ledgers that never recorded it.
 */
export type SessionEvidenceMode = "native-files" | "tracker-only" | "unknown";
export type SessionCoverage = "complete" | "partial" | "unknown";
export type SessionTreeState =
  "complete" | "partial" | "not-measured" | "unknown";
export type SessionEvidenceState =
  "complete" | "partial" | "not-measured" | "unknown";

export type SessionRates = {
  /** The first 8 characters of the session id: for display only. */
  session: string | null;
  /** The store key of the session, which alone tells two sessions apart. */
  sessionToken?: string;
  to: string;
  turns: number | null;
  costCentsPer100Turns: number | null;
  permissionAnswersPer100TurnsTenths: number | null;
  errorStopsPer100TurnsTenths: number | null;
  toolErrorsPer100CallsTenths: number | null;
  lookupMissPercent: number | null;
  compactionsPer100TurnsTenths: number | null;
  unguardedEditPercent: number | null;
  /** Evidence mode recorded by the ledger; `unknown` means it cannot be compared. */
  evidenceMode: SessionEvidenceMode;
  /** Session-level evidence coverage recorded by the ledger. */
  coverage: SessionCoverage;
  /** Ledger-v2 tree enumeration state, which qualifies tree-wide counts. */
  treeState: SessionTreeState;
  /** Frozen evidence-coverage state; `unknown` covers legacy ledgers. */
  evidenceState: SessionEvidenceState;
  /** True only when the evidence record certifies a known inventory. */
  evidenceKnown: boolean;
  reportHref?: string | null;
};

export type ReportContext = {
  previous: SessionRates[];
  indexHref?: string | null;
};

export type ComputableLedger = {
  session: string | null;
  claims: ReadonlyArray<{
    template: string;
    values: Record<string, number | string>;
    scope?: { to?: string };
  }>;
  agents: ReadonlyArray<{
    turns?: number;
  }>;
  evidenceMode?: string | null;
  coverage?: string | null;
  treeCoverage?: { state?: string | null } | null;
  evidenceCoverage?: { state?: string | null; known?: boolean } | null;
};

/**
 * Cross-session rates are only actionable when both reports measured the same
 * population. Coverage labels alone are not enough: two `partial` runs may have
 * different gaps, so both reports must carry a complete, known evidence record.
 * Tracker-only runs, legacy ledgers without the evidence record, and partial
 * populations stay unmeasured rather than becoming a comparable zero.
 */
export function isComparableTrend(
  current: SessionRates,
  previous: SessionRates,
): boolean {
  return (
    current.evidenceMode === "native-files" &&
    current.coverage === "complete" &&
    current.treeState === "complete" &&
    current.evidenceState === "complete" &&
    current.evidenceKnown === true &&
    previous.evidenceMode === "native-files" &&
    previous.coverage === "complete" &&
    previous.treeState === "complete" &&
    previous.evidenceState === "complete" &&
    previous.evidenceKnown === true
  );
}

const CONTROL_CHARS = new RegExp(
  `[${String.fromCharCode(0)}-${String.fromCharCode(0x1f)}${String.fromCharCode(
    0x7f,
  )}]`,
);

function isSafeStoreSegment(segment: string): boolean {
  return (
    typeof segment === "string" &&
    segment.length > 0 &&
    segment !== "." &&
    segment !== ".." &&
    !segment.includes("..") &&
    !segment.includes("/") &&
    !segment.includes("\\") &&
    !CONTROL_CHARS.test(segment)
  );
}

const MAX_LEDGER_FILE_BYTES = 2 * 1024 * 1024; // 2 MiB

const looseClaimSchema = z
  .object({
    template: z.string(),
    values: z.record(z.string(), z.union([z.number(), z.string()])),
    scope: z
      .object({
        to: z.string().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const looseAgentSchema = z
  .object({
    turns: z.number().optional(),
  })
  .passthrough();

const looseLedgerSchema = z
  .object({
    schemaVersion: z.union([z.literal(1), z.literal(2)]),
    session: z.string().nullable(),
    folder: z
      .object({
        name: z.string(),
        parent: z.string().nullable(),
      })
      .nullable(),
    claims: z.array(looseClaimSchema),
    agents: z.array(looseAgentSchema),
    evidenceMode: z.enum(["native-files", "tracker-only"]).optional(),
    coverage: z.enum(["complete", "partial"]).optional(),
    treeCoverage: z
      .object({
        state: z.enum(["complete", "partial", "not-measured"]).optional(),
      })
      .passthrough()
      .optional(),
    evidenceCoverage: z
      .object({
        state: z.enum(["complete", "partial", "not-measured"]).optional(),
        known: z.boolean().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return null;
}

export function computeRates(
  ledger: Pick<Ledger, "session" | "claims" | "agents"> | ComputableLedger,
): SessionRates {
  const session = ledger.session ?? null;
  const claims = Array.isArray(ledger.claims) ? ledger.claims : [];
  const claimsByTemplate = new Map(claims.map((c) => [c.template, c]));
  const metadata = ledger as ComputableLedger;
  const evidenceMode: SessionEvidenceMode =
    metadata.evidenceMode === "native-files" ||
    metadata.evidenceMode === "tracker-only"
      ? metadata.evidenceMode
      : "unknown";
  const coverage: SessionCoverage =
    metadata.coverage === "complete" || metadata.coverage === "partial"
      ? metadata.coverage
      : "unknown";
  const treeRecorded = metadata.treeCoverage?.state;
  const treeState: SessionTreeState =
    treeRecorded === "complete" ||
    treeRecorded === "partial" ||
    treeRecorded === "not-measured"
      ? treeRecorded
      : "unknown";
  const evidenceRecorded = metadata.evidenceCoverage?.state;
  const evidenceState: SessionEvidenceState =
    evidenceRecorded === "complete" ||
    evidenceRecorded === "partial" ||
    evidenceRecorded === "not-measured"
      ? evidenceRecorded
      : "unknown";
  const evidenceKnown = metadata.evidenceCoverage?.known === true;

  const coverageClaim = claimsByTemplate.get("coverage");
  const to =
    typeof coverageClaim?.scope?.to === "string" ? coverageClaim.scope.to : "";

  const costDriversClaim = claimsByTemplate.get("cost-drivers");
  let turns: number | null = null;
  if (costDriversClaim && costDriversClaim.values) {
    const tm = asNumber(costDriversClaim.values.turnsMain);
    const toth = asNumber(costDriversClaim.values.turnsOthers);
    if (tm !== null && toth !== null) {
      turns = tm + toth;
    }
  }

  if (turns === null) {
    const agents = Array.isArray(ledger.agents) ? ledger.agents : [];
    if (
      agents.length > 0 &&
      agents.every((agent) => asNumber(agent.turns) !== null)
    ) {
      turns = agents.reduce((sum, agent) => sum + asNumber(agent.turns)!, 0);
    }
  }

  const effectiveTurns =
    turns !== null && Number.isFinite(turns) && turns > 0 ? turns : 0;
  if (effectiveTurns === 0) {
    return {
      session,
      to,
      turns,
      costCentsPer100Turns: null,
      permissionAnswersPer100TurnsTenths: null,
      errorStopsPer100TurnsTenths: null,
      toolErrorsPer100CallsTenths: null,
      lookupMissPercent: null,
      compactionsPer100TurnsTenths: null,
      unguardedEditPercent: null,
      evidenceMode,
      coverage,
      treeState,
      evidenceState,
      evidenceKnown,
    };
  }

  let costCentsPer100Turns: number | null = null;
  if (costDriversClaim && costDriversClaim.values) {
    const costMain = asNumber(costDriversClaim.values.costCentsMain);
    const costOthers = asNumber(costDriversClaim.values.costCentsOthers);
    if (costMain !== null && costOthers !== null) {
      costCentsPer100Turns = Math.round(
        ((costMain + costOthers) * 100) / effectiveTurns,
      );
    }
  }

  let permissionAnswersPer100TurnsTenths: number | null = null;
  const permClaim = claimsByTemplate.get("permission-answers");
  if (permClaim && permClaim.values) {
    const answers = asNumber(permClaim.values.answers);
    if (answers !== null) {
      permissionAnswersPer100TurnsTenths = Math.round(
        (answers * 1000) / effectiveTurns,
      );
    }
  }

  let errorStopsPer100TurnsTenths: number | null = null;
  const errorStopClaim = claimsByTemplate.get("error-stop-exposure");
  if (errorStopClaim && errorStopClaim.values) {
    const errorStops = asNumber(errorStopClaim.values.errorStops);
    if (errorStops !== null) {
      errorStopsPer100TurnsTenths = Math.round(
        (errorStops * 1000) / effectiveTurns,
      );
    }
  }

  let toolErrorsPer100CallsTenths: number | null = null;
  const toolErrorsClaim = claimsByTemplate.get("tool-errors");
  if (toolErrorsClaim && toolErrorsClaim.values) {
    const failed = asNumber(toolErrorsClaim.values.failedToolCalls);
    const calls = asNumber(toolErrorsClaim.values.toolCalls);
    if (failed !== null && calls !== null && calls > 0) {
      toolErrorsPer100CallsTenths = Math.round((failed * 1000) / calls);
    }
  }

  let lookupMissPercent: number | null = null;
  const agsLookupsClaim = claimsByTemplate.get("ags-lookups");
  if (agsLookupsClaim && agsLookupsClaim.values) {
    const noMatch = asNumber(agsLookupsClaim.values.noMatchCalls);
    const calls = asNumber(agsLookupsClaim.values.calls);
    if (noMatch !== null && calls !== null && calls > 0) {
      lookupMissPercent = Math.round((noMatch * 100) / calls);
    }
  }

  let compactionsPer100TurnsTenths: number | null = null;
  if (costDriversClaim && costDriversClaim.values) {
    const compactionsMain = asNumber(costDriversClaim.values.compactionsMain);
    if (compactionsMain !== null) {
      compactionsPer100TurnsTenths = Math.round(
        (compactionsMain * 1000) / effectiveTurns,
      );
    }
  }

  let unguardedEditPercent: number | null = null;
  const routingClaim = claimsByTemplate.get("routing-order");
  if (routingClaim && routingClaim.values) {
    const values = routingClaim.values;
    const directEpisodes = asNumber(values.editEpisodes);
    const mainEpisodes = asNumber(values.editEpisodesMain);
    const otherEpisodes = asNumber(values.editEpisodesOthers);
    const editEpisodes =
      directEpisodes ??
      (mainEpisodes !== null && otherEpisodes !== null
        ? mainEpisodes + otherEpisodes
        : null);

    const directUnguarded =
      asNumber(values.unguarded) ?? asNumber(values.unguardedEdits);
    const mainUnguarded = asNumber(values.unguardedEditsMain);
    const otherUnguarded = asNumber(values.unguardedEditsOthers);
    const unguarded =
      directUnguarded ??
      (mainUnguarded !== null && otherUnguarded !== null
        ? mainUnguarded + otherUnguarded
        : null);

    if (editEpisodes !== null && unguarded !== null && editEpisodes > 0) {
      unguardedEditPercent = Math.round((unguarded * 100) / editEpisodes);
    }
  }

  return {
    session,
    to,
    turns,
    costCentsPer100Turns,
    permissionAnswersPer100TurnsTenths,
    errorStopsPer100TurnsTenths,
    toolErrorsPer100CallsTenths,
    lookupMissPercent,
    compactionsPer100TurnsTenths,
    unguardedEditPercent,
    evidenceMode,
    coverage,
    treeState,
    evidenceState,
    evidenceKnown,
  };
}

export async function loadPreviousReports(
  root: string,
  folder: LedgerFolder | null,
  currentSessionToken: string | null,
  limit: number,
): Promise<SessionRates[]> {
  if (
    !folder ||
    typeof folder.name !== "string" ||
    limit <= 0 ||
    !Number.isFinite(limit)
  ) {
    return [];
  }

  try {
    let cursor: string | undefined = undefined;
    const ledgerEntries: PublishedEntry[] = [];
    while (true) {
      const page = await listPublished(
        root,
        cursor !== undefined ? { cursor } : {},
      );
      for (const entry of page.entries) {
        if (entry.kind === "ledger") {
          ledgerEntries.push(entry);
        }
      }
      if (!page.nextCursor) {
        break;
      }
      cursor = page.nextCursor;
    }

    // A stored report always has its store key, so the key is not optional
    // where candidates are collected.
    const candidates: Array<SessionRates & { sessionToken: string }> = [];
    for (const entry of ledgerEntries) {
      try {
        if (entry.bytes > MAX_LEDGER_FILE_BYTES) {
          continue;
        }
        const resolved = await resolveArtifact(root, entry.artifactId);
        if (resolved.kind !== "ledger") {
          continue;
        }
        if (resolved.bytes > MAX_LEDGER_FILE_BYTES) {
          continue;
        }
        const stats = await fsp.stat(resolved.absolutePath);
        if (stats.size > MAX_LEDGER_FILE_BYTES) {
          continue;
        }
        const text = await fsp.readFile(resolved.absolutePath, "utf8");
        const rawJson: unknown = JSON.parse(text);
        const parsed = looseLedgerSchema.safeParse(rawJson);
        if (!parsed.success) {
          continue;
        }
        const data = parsed.data;
        if (
          !data.folder ||
          data.folder.name !== folder.name ||
          data.folder.parent !== folder.parent
        ) {
          continue;
        }
        if (resolved.sessionToken === currentSessionToken) {
          continue;
        }
        let reportHref: string | null = null;
        if (
          isSafeStoreSegment(resolved.sessionToken) &&
          isSafeStoreSegment(resolved.generationId)
        ) {
          const htmlPath = path.join(
            path.dirname(resolved.absolutePath),
            "report.html",
          );
          try {
            const htmlStats = await fsp.stat(htmlPath);
            if (htmlStats.isFile()) {
              reportHref = `../../../${encodeURIComponent(resolved.sessionToken)}/generations/${encodeURIComponent(resolved.generationId)}/report.html`;
            }
          } catch {
            reportHref = null;
          }
        }

        candidates.push({
          ...computeRates(data),
          sessionToken: resolved.sessionToken,
          reportHref,
        });
      } catch {
        continue;
      }
    }

    candidates.sort((a, b) => {
      if (b.to < a.to) return -1;
      if (b.to > a.to) return 1;
      return 0;
    });

    // Two OMP sessions often show the same first eight characters of their id;
    // only the store key tells them apart, and two reports of one session are
    // one session.
    const seenSessions = new Set<string>();
    const results: SessionRates[] = [];
    for (const rate of candidates) {
      if (seenSessions.has(rate.sessionToken)) {
        continue;
      }
      seenSessions.add(rate.sessionToken);
      results.push(rate);
      if (results.length >= limit) {
        break;
      }
    }

    return results;
  } catch {
    return [];
  }
}
