import { realpath } from "node:fs/promises";
import path from "node:path";
import {
  collectPreparedSessionJournal,
  prepareSessionManifest,
  readBoundedRegularFile,
  type AttemptOutcome,
  type JournalIngestBudget,
  type JournalSnapshot,
  type PreparedSessionManifest,
  type SessionJournalReport,
  type SessionRole,
  type SessionUsageGroup,
} from "./SessionJournal";

export type RunMode = "A" | "B" | "C" | "D";
export type RecordKind = "task" | "auxiliary";
export type RateCardCurrency = "USD" | "EUR" | "GBP" | "JPY" | "cost-units";
export type QuotaUnit = "percent" | "credits" | "requests";
export type QuotaScope = "personal-plan" | "workspace" | "account";

export interface ModelRateCard {
  uncachedInputPerMillion: number;
  cachedInputPerMillion: number;
  cacheWritePerMillion?: number;
  outputPerMillion: number;
}

export interface CohortQuotaInput {
  unit: QuotaUnit;
  used: number;
  scope: QuotaScope;
}

export interface CohortRecordInput {
  mode: RunMode;
  recordKind?: RecordKind;
  workRef: string;
  revision: string;
  /** Operator final acceptance of this `(mode, workRef, revision)` unit. */
  accepted: boolean;
  /** Declared attempt identity for a task window (never emitted). */
  attemptRef?: string;
  /** Declared terminal outcome of that attempt (never emitted). */
  outcome?: AttemptOutcome;
  manifestPath: string;
  quota?: CohortQuotaInput;
}

export interface CohortComparisonInput {
  baselineMode?: RunMode;
  rateCardCurrency?: RateCardCurrency;
  rateCards?: Record<string, ModelRateCard>;
  records: CohortRecordInput[];
}

export interface MissingActorRoleSummary {
  role: SessionRole;
  count: number;
}

export interface ArmTokenSummary {
  uncachedInput: number | null;
  cachedInput: number | null;
  cacheWrite: number | null;
  output: number;
  reasoning: number | null;
  observedSubtotal: number | null;
  total: number | null;
  backgroundObservedSubtotal: number | null;
  background: number | null;
  backgroundFraction: number | null;
  orchestrationInput: number | null;
  orchestrationCacheRead: number | null;
  orchestrationOutput: number | null;
}

export interface ArmCostSummary {
  provenance: "native-recorded" | "rate-card" | "unavailable";
  currency: RateCardCurrency | "unknown-native" | null;
  groupPricingCoverage: "complete" | "partial" | "unavailable";
  coverage: "complete" | "partial" | "unavailable";
  knownSubtotal: number | null;
  total: number | null;
  unavailableGroups: number;
}

export interface ArmSummary {
  mode: RunMode;
  records: number;
  attemptedTasks: number;
  acceptedUnits: number;
  failedOrCancelledTasks: number;
  lineageComplete: boolean;
  missingActorsCount: number;
  missingActorRoles: MissingActorRoleSummary[];
  missingSessionsCount: number;
  tokens: ArmTokenSummary;
  cost: ArmCostSummary;
  perAccepted: {
    totalTokens: number | null;
    cost: number | null;
  };
  quota: CohortQuotaInput[];
  limitations: string[];
}

export interface ArmComparison {
  baselineMode: RunMode;
  targetMode: RunMode;
  pairedWorkRefs: number;
  unpairedWorkRefs: number;
  sameWorkUniverse: boolean;
  matchedOutcomeEquivalent: boolean;
  lineageComplete: boolean;
  pricingComplete: boolean;
  acceptableComparison: boolean;
  matchedDelta: {
    totalTokens: number | null;
    perAcceptedTokens: number | null;
    totalCost: number | null;
    perAcceptedCost: number | null;
  };
  wholeArmDelta: {
    totalTokens: number | null;
    totalCost: number | null;
  };
  savings: {
    eligible: boolean;
    costSavingsClaimed: boolean;
    tokenSavingsClaimed: boolean;
    reason: string;
  };
}

export interface SessionCohortComparisonReport {
  schemaVersion: "1";
  baselineMode: RunMode;
  arms: ArmSummary[];
  comparisons: ArmComparison[];
  limitations: string[];
}

interface ParsedRecord {
  mode: RunMode;
  recordKind: RecordKind;
  workRef: string;
  revision: string;
  accepted: boolean;
  attemptRef: string | null;
  outcome: AttemptOutcome | null;
  manifestPath: string;
  quota?: CohortQuotaInput;
}

interface ParsedInput {
  baselineMode: RunMode;
  rateCardCurrency: RateCardCurrency | null;
  rateCards: Map<string, ModelRateCard> | null;
  records: ParsedRecord[];
}

interface PreflightRecord {
  record: ParsedRecord;
  prepared: PreparedSessionManifest;
}

interface LoadedRecord extends PreflightRecord {
  journalSnapshots: JournalSnapshot[];
  report: SessionJournalReport;
}

const VALID_MODES: readonly RunMode[] = ["A", "B", "C", "D"];
const VALID_CURRENCIES: readonly RateCardCurrency[] = [
  "USD",
  "EUR",
  "GBP",
  "JPY",
  "cost-units",
];
const VALID_QUOTA_UNITS: readonly QuotaUnit[] = [
  "percent",
  "credits",
  "requests",
];
const VALID_QUOTA_SCOPES: readonly QuotaScope[] = [
  "personal-plan",
  "workspace",
  "account",
];
const VALID_OUTCOMES: readonly AttemptOutcome[] = [
  "completed",
  "failed",
  "retried",
  "interrupted",
  "cancelled",
];
const SAFE_LABEL = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

const MAX_COMPARISON_BYTES = 1_048_576;
const MAX_RECORDS = 200;
const MAX_TOTAL_SESSIONS = 500;
const MAX_TOTAL_GROUPS = 2_000;
const MAX_COHORT_BYTES = 512 * 1024 * 1024;
const MAX_COHORT_ROWS = 200_000;

function assertEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string,
): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new Error(`${field} has an unsupported value.`);
  }
  return value as T;
}

function assertLabel(value: unknown, field: string): string {
  if (typeof value !== "string" || !SAFE_LABEL.test(value)) {
    throw new Error(`${field} must be a valid opaque label.`);
  }
  return value;
}

function assertFiniteNonNegative(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`${field} must be a non-negative finite number.`);
  }
  return value;
}

function assertFiniteResult(value: number, field: string): number {
  if (!Number.isFinite(value)) {
    throw new Error(`${field} overflowed finite numeric bounds.`);
  }
  return value;
}

function parseInput(raw: unknown): ParsedInput {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("Cohort comparison input must be a JSON object.");
  }
  const obj = raw as Record<string, unknown>;
  const baselineMode =
    obj.baselineMode === undefined
      ? "A"
      : assertEnum(obj.baselineMode, VALID_MODES, "baselineMode");

  let rateCards: Map<string, ModelRateCard> | null = null;
  if (obj.rateCards !== undefined) {
    if (
      typeof obj.rateCards !== "object" ||
      obj.rateCards === null ||
      Array.isArray(obj.rateCards)
    ) {
      throw new Error("rateCards must be a JSON object.");
    }
    rateCards = new Map<string, ModelRateCard>();
    const entries = Object.entries(obj.rateCards as Record<string, unknown>);
    for (let idx = 0; idx < entries.length; idx += 1) {
      const [model, cardRaw] = entries[idx];
      if (
        typeof cardRaw !== "object" ||
        cardRaw === null ||
        Array.isArray(cardRaw)
      ) {
        throw new Error(`rateCards[${idx}] must be an object.`);
      }
      const card = cardRaw as Record<string, unknown>;
      rateCards.set(model, {
        uncachedInputPerMillion: assertFiniteNonNegative(
          card.uncachedInputPerMillion,
          `rateCards[${idx}].uncachedInputPerMillion`,
        ),
        cachedInputPerMillion: assertFiniteNonNegative(
          card.cachedInputPerMillion,
          `rateCards[${idx}].cachedInputPerMillion`,
        ),
        cacheWritePerMillion:
          card.cacheWritePerMillion === undefined
            ? undefined
            : assertFiniteNonNegative(
                card.cacheWritePerMillion,
                `rateCards[${idx}].cacheWritePerMillion`,
              ),
        outputPerMillion: assertFiniteNonNegative(
          card.outputPerMillion,
          `rateCards[${idx}].outputPerMillion`,
        ),
      });
    }
  }

  let rateCardCurrency: RateCardCurrency | null = null;
  if (obj.rateCardCurrency !== undefined) {
    if (rateCards === null) {
      throw new Error(
        "rateCardCurrency cannot be specified without rateCards.",
      );
    }
    rateCardCurrency = assertEnum(
      obj.rateCardCurrency,
      VALID_CURRENCIES,
      "rateCardCurrency",
    );
  } else if (rateCards !== null) {
    rateCardCurrency = "USD";
  }

  if (!Array.isArray(obj.records) || obj.records.length === 0) {
    throw new Error("records must be a non-empty array.");
  }
  if (obj.records.length > MAX_RECORDS) {
    throw new Error("records exceeds the maximum allowed cohort size.");
  }

  const records = obj.records.map((entry, idx): ParsedRecord => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw new Error(`records[${idx}] must be an object.`);
    }
    const rec = entry as Record<string, unknown>;
    const recordKind: RecordKind =
      rec.recordKind === undefined
        ? "task"
        : assertEnum(
            rec.recordKind,
            ["task", "auxiliary"] as const,
            `records[${idx}].recordKind`,
          );
    if (typeof rec.accepted !== "boolean") {
      throw new Error(`records[${idx}].accepted must be an explicit boolean.`);
    }
    if (recordKind === "auxiliary" && rec.accepted) {
      throw new Error(
        `records[${idx}] auxiliary overhead cannot be marked accepted.`,
      );
    }
    if (
      recordKind === "auxiliary" &&
      (rec.attemptRef !== undefined || rec.outcome !== undefined)
    ) {
      throw new Error(
        `records[${idx}] auxiliary overhead cannot declare an attempt.`,
      );
    }
    if (typeof rec.manifestPath !== "string" || rec.manifestPath.length === 0) {
      throw new Error(
        `records[${idx}].manifestPath must be a non-empty string.`,
      );
    }
    let quota: CohortQuotaInput | undefined;
    if (rec.quota !== undefined) {
      if (
        typeof rec.quota !== "object" ||
        rec.quota === null ||
        Array.isArray(rec.quota)
      ) {
        throw new Error(`records[${idx}].quota must be an object.`);
      }
      const q = rec.quota as Record<string, unknown>;
      quota = {
        unit: assertEnum(
          q.unit,
          VALID_QUOTA_UNITS,
          `records[${idx}].quota.unit`,
        ),
        used: assertFiniteNonNegative(q.used, `records[${idx}].quota.used`),
        scope: assertEnum(
          q.scope,
          VALID_QUOTA_SCOPES,
          `records[${idx}].quota.scope`,
        ),
      };
    }
    const taskFields =
      recordKind === "task"
        ? {
            attemptRef: assertLabel(
              rec.attemptRef,
              `records[${idx}].attemptRef`,
            ),
            outcome: assertEnum(
              rec.outcome,
              VALID_OUTCOMES,
              `records[${idx}].outcome`,
            ),
          }
        : { attemptRef: null, outcome: null };
    return {
      mode: assertEnum(rec.mode, VALID_MODES, `records[${idx}].mode`),
      recordKind,
      workRef: assertLabel(rec.workRef, `records[${idx}].workRef`),
      revision: assertLabel(rec.revision, `records[${idx}].revision`),
      accepted: rec.accepted,
      ...taskFields,
      manifestPath: rec.manifestPath,
      quota,
    };
  });

  return { baselineMode, rateCardCurrency, rateCards, records };
}

function windowsOverlap(a: PreflightRecord, b: PreflightRecord): boolean {
  return (
    a.prepared.startMs < b.prepared.endMs &&
    b.prepared.startMs < a.prepared.endMs
  );
}

function sharesAny(a: readonly string[], b: readonly string[]): boolean {
  const setA = new Set(a);
  return b.some((item) => setA.has(item));
}

function sumNullable(
  groups: readonly SessionUsageGroup[],
  pick: (g: SessionUsageGroup) => number | null,
): number | null {
  if (groups.length === 0) return null;
  let total = 0;
  for (const g of groups) {
    const val = pick(g);
    if (val === null || !Number.isFinite(val)) return null;
    total = assertFiniteResult(total + val, "token sum");
  }
  return total;
}

function isBackgroundGroup(g: SessionUsageGroup): boolean {
  return (
    g.role === "auxiliary" ||
    g.usageKind === "auxiliary" ||
    g.phase === "auxiliary"
  );
}

function computeRateCardGroupCost(
  group: SessionUsageGroup,
  rateCards: ReadonlyMap<string, ModelRateCard>,
): number | null {
  const card = rateCards.get(group.model);
  if (!card) return null;
  if (
    group.uncachedInputTokens === null ||
    group.cachedInputTokens === null ||
    group.cacheWriteTokens === null
  ) {
    return null;
  }
  if (group.cacheWriteTokens > 0 && card.cacheWritePerMillion === undefined) {
    return null;
  }
  const cacheWriteRate = card.cacheWritePerMillion ?? 0;
  const cost =
    (group.uncachedInputTokens * card.uncachedInputPerMillion +
      group.cachedInputTokens * card.cachedInputPerMillion +
      group.cacheWriteTokens * cacheWriteRate +
      group.outputTokens * card.outputPerMillion) /
    1_000_000;
  return Number.isFinite(cost) ? cost : null;
}

function aggregateRecords(
  loaded: readonly LoadedRecord[],
  rateCards: ReadonlyMap<string, ModelRateCard> | null,
  rateCardCurrency: RateCardCurrency | null,
): {
  lineageComplete: boolean;
  tokens: ArmTokenSummary;
  cost: ArmCostSummary;
  acceptedUnits: number;
  attemptedTasks: number;
  failedOrCancelledTasks: number;
  missingActorsCount: number;
  missingActorRoles: MissingActorRoleSummary[];
  missingSessionsCount: number;
  quota: CohortQuotaInput[];
  limitations: string[];
} {
  const allGroups = loaded.flatMap((item) => item.report.groups);
  const unitAcceptance = new Map<string, boolean>();
  const attemptOutcomes = new Map<string, AttemptOutcome>();
  let lineageComplete = loaded.length > 0;
  let missingSessionsCount = 0;
  const missingRoleCounts = new Map<SessionRole, number>();
  const quota: CohortQuotaInput[] = [];
  const limitationsSet = new Set<string>();

  for (const item of loaded) {
    if (!item.report.coverage.complete) lineageComplete = false;
    missingSessionsCount += item.report.coverage.missingSessions;
    for (const actor of item.report.coverage.missingActors) {
      missingRoleCounts.set(
        actor.role,
        (missingRoleCounts.get(actor.role) ?? 0) + 1,
      );
    }
    if (item.record.recordKind === "task") {
      const unitKey = `${item.record.workRef}\u0000${item.record.revision}`;
      const prevAcceptance = unitAcceptance.get(unitKey);
      if (
        prevAcceptance !== undefined &&
        prevAcceptance !== item.record.accepted
      ) {
        throw new Error(
          "Conflicting acceptance declarations for a task revision unit.",
        );
      }
      unitAcceptance.set(unitKey, item.record.accepted);
      const attemptKey = `${unitKey}\u0000${item.record.attemptRef}`;
      const prevOutcome = attemptOutcomes.get(attemptKey);
      if (prevOutcome !== undefined && prevOutcome !== item.record.outcome) {
        throw new Error(
          "Conflicting outcome declarations for one declared attempt.",
        );
      }
      attemptOutcomes.set(attemptKey, item.record.outcome!);
    }
    if (item.record.quota) quota.push(item.record.quota);
    for (const lim of item.report.limitations) limitationsSet.add(lim);
  }

  let acceptedUnits = 0;
  for (const accepted of unitAcceptance.values()) {
    if (accepted) acceptedUnits += 1;
  }
  let failedOrCancelledTasks = 0;
  for (const outcome of attemptOutcomes.values()) {
    if (outcome === "failed" || outcome === "cancelled")
      failedOrCancelledTasks += 1;
  }

  const uncachedInput = sumNullable(allGroups, (g) => g.uncachedInputTokens);
  const cachedInput = sumNullable(allGroups, (g) => g.cachedInputTokens);
  const cacheWrite = sumNullable(allGroups, (g) => g.cacheWriteTokens);
  let output = 0;
  for (const g of allGroups) {
    if (!Number.isFinite(g.outputTokens)) {
      throw new Error("Non-finite output token count encountered.");
    }
    output = assertFiniteResult(output + g.outputTokens, "output tokens");
  }
  const reasoning = sumNullable(allGroups, (g) => g.reasoningTokens);
  const orchestrationInput = sumNullable(
    allGroups,
    (g) => g.orchestrationInputTokens,
  );
  const orchestrationCacheRead = sumNullable(
    allGroups,
    (g) => g.orchestrationCacheReadTokens,
  );
  const orchestrationOutput = sumNullable(
    allGroups,
    (g) => g.orchestrationOutputTokens,
  );

  const observedSubtotal =
    uncachedInput !== null && cachedInput !== null && cacheWrite !== null
      ? assertFiniteResult(
          uncachedInput + cachedInput + cacheWrite + output,
          "observed token subtotal",
        )
      : null;

  const bgGroups = allGroups.filter(isBackgroundGroup);
  let backgroundObservedSubtotal: number | null = 0;
  if (bgGroups.length > 0) {
    const bgU = sumNullable(bgGroups, (g) => g.uncachedInputTokens);
    const bgC = sumNullable(bgGroups, (g) => g.cachedInputTokens);
    const bgW = sumNullable(bgGroups, (g) => g.cacheWriteTokens);
    const bgO = bgGroups.reduce((acc, g) => acc + g.outputTokens, 0);
    backgroundObservedSubtotal =
      bgU !== null && bgC !== null && bgW !== null
        ? assertFiniteResult(bgU + bgC + bgW + bgO, "background subtotal")
        : null;
  }

  const totalTokens = lineageComplete ? observedSubtotal : null;
  const background = lineageComplete ? backgroundObservedSubtotal : null;
  const backgroundFraction =
    lineageComplete &&
    background !== null &&
    totalTokens !== null &&
    totalTokens > 0
      ? background / totalTokens
      : null;

  let knownCostSum = 0;
  let knownCostGroups = 0;
  let unavailableGroups = 0;
  for (const group of allGroups) {
    const groupCost = rateCards
      ? computeRateCardGroupCost(group, rateCards)
      : group.recordedCostEstimate;
    if (groupCost === null || !Number.isFinite(groupCost)) {
      unavailableGroups += 1;
    } else {
      knownCostSum = assertFiniteResult(
        knownCostSum + groupCost,
        "cost accumulation",
      );
      knownCostGroups += 1;
    }
  }

  const provenance: ArmCostSummary["provenance"] = rateCards
    ? "rate-card"
    : knownCostGroups > 0
      ? "native-recorded"
      : "unavailable";
  const currency: ArmCostSummary["currency"] = rateCards
    ? rateCardCurrency
    : knownCostGroups > 0
      ? "unknown-native"
      : null;
  const groupPricingCoverage: ArmCostSummary["groupPricingCoverage"] =
    allGroups.length === 0
      ? "unavailable"
      : unavailableGroups === 0
        ? "complete"
        : knownCostGroups > 0
          ? "partial"
          : "unavailable";
  const coverage: ArmCostSummary["coverage"] =
    lineageComplete && groupPricingCoverage === "complete"
      ? "complete"
      : knownCostGroups > 0
        ? "partial"
        : "unavailable";
  const knownSubtotal = knownCostGroups > 0 ? knownCostSum : null;
  const totalCost =
    lineageComplete && groupPricingCoverage === "complete"
      ? knownSubtotal
      : null;

  const missingActorRoles: MissingActorRoleSummary[] = [
    ...missingRoleCounts.entries(),
  ]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([role, count]) => ({ role, count }));
  const missingActorsCount = missingActorRoles.reduce(
    (acc, r) => acc + r.count,
    0,
  );

  return {
    lineageComplete,
    tokens: {
      uncachedInput,
      cachedInput,
      cacheWrite,
      output,
      reasoning,
      observedSubtotal,
      total: totalTokens,
      backgroundObservedSubtotal,
      background,
      backgroundFraction,
      orchestrationInput,
      orchestrationCacheRead,
      orchestrationOutput,
    },
    cost: {
      provenance,
      currency,
      groupPricingCoverage,
      coverage,
      knownSubtotal,
      total: totalCost,
      unavailableGroups,
    },
    acceptedUnits,
    attemptedTasks: attemptOutcomes.size,
    failedOrCancelledTasks,
    missingActorsCount,
    missingActorRoles,
    missingSessionsCount,
    quota,
    limitations: [...limitationsSet],
  };
}

function buildComparison(
  baselineArm: ArmSummary,
  targetArm: ArmSummary,
  baselineRecords: readonly LoadedRecord[],
  targetRecords: readonly LoadedRecord[],
  rateCards: ReadonlyMap<string, ModelRateCard> | null,
): ArmComparison {
  const unitMap = (list: readonly LoadedRecord[]): Map<string, boolean> => {
    const map = new Map<string, boolean>();
    for (const item of list) {
      if (item.record.recordKind !== "task") continue;
      map.set(
        `${item.record.workRef}\u0000${item.record.revision}`,
        item.record.accepted,
      );
    }
    return map;
  };
  const baseUnits = unitMap(baselineRecords);
  const targUnits = unitMap(targetRecords);
  const matchedKeys = new Set<string>();
  let matchedOutcomeEquivalent = true;
  for (const [key, acc] of targUnits.entries()) {
    if (baseUnits.has(key)) {
      matchedKeys.add(key);
      if (baseUnits.get(key) !== acc) matchedOutcomeEquivalent = false;
    }
  }
  const allKeys = new Set([...baseUnits.keys(), ...targUnits.keys()]);
  const pairedWorkRefs = matchedKeys.size;
  const unpairedWorkRefs = allKeys.size - pairedWorkRefs;
  const sameWorkUniverse =
    baseUnits.size === targUnits.size &&
    pairedWorkRefs === baseUnits.size &&
    pairedWorkRefs > 0;

  const lineageComplete =
    baselineArm.lineageComplete &&
    targetArm.lineageComplete &&
    pairedWorkRefs > 0;
  const acceptableComparison =
    sameWorkUniverse &&
    matchedOutcomeEquivalent &&
    baselineArm.acceptedUnits > 0 &&
    targetArm.acceptedUnits > 0;

  // Native recorded estimates keep an unknown denomination; only a declared
  // rate card establishes one comparable monetary basis for both arms.
  const comparableCostBasis = rateCards !== null;
  const pricingComplete =
    comparableCostBasis &&
    baselineArm.cost.coverage === "complete" &&
    targetArm.cost.coverage === "complete" &&
    baselineArm.cost.total !== null &&
    targetArm.cost.total !== null;

  const tokensComparable =
    baselineArm.tokens.total !== null && targetArm.tokens.total !== null;
  const matchedTotalTokens =
    acceptableComparison && tokensComparable
      ? assertFiniteResult(
          targetArm.tokens.total! - baselineArm.tokens.total!,
          "matched token delta",
        )
      : null;
  const matchedPerAcceptedTokens =
    acceptableComparison && tokensComparable
      ? assertFiniteResult(
          targetArm.tokens.total! / targetArm.acceptedUnits -
            baselineArm.tokens.total! / baselineArm.acceptedUnits,
          "matched per-accepted token delta",
        )
      : null;
  const matchedTotalCost =
    acceptableComparison && pricingComplete
      ? assertFiniteResult(
          targetArm.cost.total! - baselineArm.cost.total!,
          "matched cost delta",
        )
      : null;
  const matchedPerAcceptedCost =
    acceptableComparison && pricingComplete
      ? assertFiniteResult(
          targetArm.cost.total! / targetArm.acceptedUnits -
            baselineArm.cost.total! / baselineArm.acceptedUnits,
          "matched per-accepted cost delta",
        )
      : null;

  const wholeArmTotalTokens =
    tokensComparable &&
    baselineArm.tokens.total !== null &&
    targetArm.tokens.total !== null
      ? assertFiniteResult(
          targetArm.tokens.total - baselineArm.tokens.total,
          "whole-arm token delta",
        )
      : null;
  const wholeArmTotalCost =
    comparableCostBasis &&
    baselineArm.cost.total !== null &&
    targetArm.cost.total !== null
      ? assertFiniteResult(
          targetArm.cost.total - baselineArm.cost.total,
          "whole-arm cost delta",
        )
      : null;

  const eligible = lineageComplete && acceptableComparison && pricingComplete;
  const costSavingsClaimed =
    eligible && matchedPerAcceptedCost !== null && matchedPerAcceptedCost < 0;
  const tokenSavingsClaimed =
    eligible &&
    matchedPerAcceptedTokens !== null &&
    matchedPerAcceptedTokens < 0;

  let reason = "no-savings";
  if (!lineageComplete) reason = "partial-lineage";
  else if (!sameWorkUniverse) reason = "asymmetric-work-universe";
  else if (!matchedOutcomeEquivalent) reason = "outcome-mismatch";
  else if (!acceptableComparison) reason = "zero-acceptances";
  else if (!pricingComplete) reason = "unavailable-pricing";
  else if (costSavingsClaimed && !tokenSavingsClaimed)
    reason = "cost-down-tokens-up";
  else if (costSavingsClaimed && tokenSavingsClaimed) reason = "complete";

  return {
    baselineMode: baselineArm.mode,
    targetMode: targetArm.mode,
    pairedWorkRefs,
    unpairedWorkRefs,
    sameWorkUniverse,
    matchedOutcomeEquivalent,
    lineageComplete,
    pricingComplete,
    acceptableComparison,
    matchedDelta: {
      totalTokens: matchedTotalTokens,
      perAcceptedTokens: matchedPerAcceptedTokens,
      totalCost: matchedTotalCost,
      perAcceptedCost: matchedPerAcceptedCost,
    },
    wholeArmDelta: {
      totalTokens: wholeArmTotalTokens,
      totalCost: wholeArmTotalCost,
    },
    savings: {
      eligible,
      costSavingsClaimed,
      tokenSavingsClaimed,
      reason,
    },
  };
}

export async function compareSessionCohorts(
  comparisonPath: string,
): Promise<SessionCohortComparisonReport> {
  const realCompPath = await realpath(comparisonPath).catch(() => null);
  if (!realCompPath)
    throw new Error("Cohort comparison file could not be opened.");
  const text = await readBoundedRegularFile(realCompPath, MAX_COMPARISON_BYTES);
  let rawJson: unknown;
  try {
    rawJson = JSON.parse(text);
  } catch {
    throw new Error("Cohort comparison input is not valid JSON.");
  }

  const input = parseInput(rawJson);
  const baseDir = path.dirname(realCompPath);

  const budget: JournalIngestBudget = {
    bytes: MAX_COHORT_BYTES,
    rows: MAX_COHORT_ROWS,
    groups: MAX_TOTAL_GROUPS,
  };
  const preflighted: PreflightRecord[] = [];
  let totalSessions = 0;

  for (const record of input.records) {
    const resolvedManifest = path.resolve(baseDir, record.manifestPath);
    const prepared = await prepareSessionManifest(resolvedManifest, {
      strict: true,
    });
    totalSessions += prepared.sessionRealPaths.length;
    if (totalSessions > MAX_TOTAL_SESSIONS) {
      throw new Error("Cohort exceeds maximum allowed session file count.");
    }
    const candidate: PreflightRecord = { record, prepared };
    for (const existing of preflighted) {
      if (!windowsOverlap(existing, candidate)) continue;
      if (
        existing.prepared.manifestRealPath ===
        candidate.prepared.manifestRealPath
      ) {
        throw new Error(
          "Duplicate or overlapping accounting windows for one manifest are not allowed.",
        );
      }
      if (
        existing.prepared.workspaceRealPath ===
        candidate.prepared.workspaceRealPath
      ) {
        throw new Error(
          "Overlapping accounting windows detected on the same workspace.",
        );
      }
      if (
        sharesAny(
          existing.prepared.sessionRealPaths,
          candidate.prepared.sessionRealPaths,
        )
      ) {
        throw new Error(
          "Overlapping accounting windows share a selected journal.",
        );
      }
      if (
        sharesAny(
          existing.prepared.manifest.expectedSessionIds,
          candidate.prepared.manifest.expectedSessionIds,
        )
      ) {
        throw new Error(
          "Overlapping accounting windows share a native session identity.",
        );
      }
    }
    preflighted.push(candidate);
  }

  const loadedByMode = new Map<RunMode, LoadedRecord[]>();
  const pathDigests = new Map<string, string>();
  const identitySnapshots = new Map<string, JournalSnapshot>();

  for (const item of preflighted) {
    const { report, journalSnapshots } = await collectPreparedSessionJournal(
      item.prepared,
      { strict: true, budget },
    );
    for (const snapshot of journalSnapshots) {
      const pathDigest = pathDigests.get(snapshot.realPath);
      if (pathDigest !== undefined && pathDigest !== snapshot.digest) {
        throw new Error("A shared journal changed between accounting windows.");
      }
      pathDigests.set(snapshot.realPath, snapshot.digest);
      // One verified native identity may span adjacent windows or appear as a
      // copy at another path, but every verified byte set must be identical.
      const identityKey = `${snapshot.format}\u0000${snapshot.sessionId}`;
      const existing = identitySnapshots.get(identityKey);
      if (!existing) identitySnapshots.set(identityKey, snapshot);
      else if (existing.digest !== snapshot.digest) {
        throw new Error(
          "Native session copies for one identity have differing verified bytes.",
        );
      }
    }
    const loaded: LoadedRecord = { ...item, journalSnapshots, report };
    const list = loadedByMode.get(item.record.mode) ?? [];
    list.push(loaded);
    loadedByMode.set(item.record.mode, list);
  }

  const arms: ArmSummary[] = VALID_MODES.filter((m) => loadedByMode.has(m)).map(
    (mode) => {
      const list = loadedByMode.get(mode) ?? [];
      const agg = aggregateRecords(
        list,
        input.rateCards,
        input.rateCardCurrency,
      );
      const perAcceptedTokens =
        agg.acceptedUnits > 0 && agg.tokens.total !== null
          ? agg.tokens.total / agg.acceptedUnits
          : null;
      const perAcceptedCost =
        agg.acceptedUnits > 0 && agg.cost.total !== null
          ? agg.cost.total / agg.acceptedUnits
          : null;
      return {
        mode,
        records: list.length,
        attemptedTasks: agg.attemptedTasks,
        acceptedUnits: agg.acceptedUnits,
        failedOrCancelledTasks: agg.failedOrCancelledTasks,
        lineageComplete: agg.lineageComplete,
        missingActorsCount: agg.missingActorsCount,
        missingActorRoles: agg.missingActorRoles,
        missingSessionsCount: agg.missingSessionsCount,
        tokens: agg.tokens,
        cost: agg.cost,
        perAccepted: { totalTokens: perAcceptedTokens, cost: perAcceptedCost },
        quota: agg.quota,
        limitations: agg.limitations,
      };
    },
  );

  const baselineArm = arms.find((a) => a.mode === input.baselineMode);
  const comparisons: ArmComparison[] = [];
  if (baselineArm) {
    const baseRecords = loadedByMode.get(input.baselineMode) ?? [];
    for (const arm of arms) {
      if (arm.mode === input.baselineMode) continue;
      comparisons.push(
        buildComparison(
          baselineArm,
          arm,
          baseRecords,
          loadedByMode.get(arm.mode) ?? [],
          input.rateCards,
        ),
      );
    }
  }

  return {
    schemaVersion: "1",
    baselineMode: input.baselineMode,
    arms,
    comparisons,
    limitations: [
      "Cohort comparison aggregates explicit synthetic native-usage manifests only; raw prompts, paths, attempt labels, work labels, and native IDs are excluded.",
      "Reasoning tokens are a non-additive submetric included within output tokens; cache-read tokens use cache-read rates.",
      "Subscription quota metrics are reported separately and never converted to currency; native estimates keep unknown-native denomination.",
      "Native recorded estimates are descriptive and never establish a comparable pricing basis; monetary deltas and savings claims require declared rate cards.",
      "Savings claims require identical work universes, equivalent accepted outcomes, complete lineage, and complete comparable pricing.",
    ],
  };
}

export function formatCohortComparisonMarkdown(
  report: SessionCohortComparisonReport,
): string {
  const fmt = (val: number | null): string =>
    val === null || !Number.isFinite(val) ? "unavailable" : String(val);
  const lines = [
    "# Native Session Cohort Comparison (opt-in)",
    "",
    `Baseline mode: ${report.baselineMode}`,
    "",
    "| Mode | Records | Attempts | Accepted units | Failed/cancelled attempts | Lineage | Observed tokens | Total tokens | Reasoning (submetric) | Background tokens | Provenance | Currency | Pricing coverage | Known cost subtotal | Total cost | Per-accepted tokens | Per-accepted cost |",
    "|---|---:|---:|---:|---:|---|---:|---:|---:|---:|---|---|---|---|---:|---:|---:|---:|",
    ...report.arms.map(
      (arm) =>
        `| ${arm.mode} | ${arm.records} | ${arm.attemptedTasks} | ${arm.acceptedUnits} | ${arm.failedOrCancelledTasks} | ${arm.lineageComplete ? "complete" : "incomplete"} | ${arm.tokens.observedSubtotal ?? "unknown"} | ${arm.tokens.total ?? "unknown"} | ${arm.tokens.reasoning ?? "unknown"} | ${arm.tokens.background ?? "unknown"} | ${arm.cost.provenance} | ${arm.cost.currency ?? "unavailable"} | ${arm.cost.coverage} | ${fmt(arm.cost.knownSubtotal)} | ${fmt(arm.cost.total)} | ${arm.perAccepted.totalTokens === null ? "undefined" : fmt(arm.perAccepted.totalTokens)} | ${arm.perAccepted.cost === null ? "undefined" : fmt(arm.perAccepted.cost)} |`,
    ),
    "",
  ];

  const quotaRows = report.arms.flatMap((arm) =>
    arm.quota.map(
      (q) => `| ${arm.mode} | ${q.scope} | ${q.used} | ${q.unit} |`,
    ),
  );
  if (quotaRows.length > 0) {
    lines.push(
      "## Quota (non-monetary)",
      "",
      "| Mode | Scope | Used | Unit |",
      "|---|---|---:|---|",
      ...quotaRows,
      "",
    );
  }

  if (report.comparisons.length > 0) {
    lines.push(
      "## Matched-Work Comparisons",
      "",
      "| Target | Paired work | Same universe | Lineage | Pricing | Matched token delta | Matched cost delta | Cost savings claimed | Token savings claimed | Reason |",
      "|---|---:|---|---|---|---:|---:|---|---|---|",
      ...report.comparisons.map(
        (cmp) =>
          `| ${cmp.targetMode} vs ${cmp.baselineMode} | ${cmp.pairedWorkRefs} | ${cmp.sameWorkUniverse ? "yes" : "no"} | ${cmp.lineageComplete ? "yes" : "no"} | ${cmp.pricingComplete ? "yes" : "no"} | ${cmp.matchedDelta.totalTokens ?? "unknown"} | ${cmp.matchedDelta.totalCost === null ? "unknown" : fmt(cmp.matchedDelta.totalCost)} | ${cmp.savings.costSavingsClaimed ? "yes" : "no"} | ${cmp.savings.tokenSavingsClaimed ? "yes" : "no"} | ${cmp.savings.reason} |`,
      ),
      "",
    );
  }

  lines.push(
    "## Limits",
    ...report.limitations.map((limitation) => `- ${limitation}`),
  );
  return lines.join("\n");
}
