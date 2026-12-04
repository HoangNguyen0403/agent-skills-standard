import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { HOST_SESSION_ID_ENV } from "./discovery";
import {
  OUTCOME_EVIDENCE_REVISION,
  projectOutcomeRecords,
  type OutcomeEvidence,
  type TrustedOutcomeRecord,
} from "./outcome-evidence";
import {
  NOFOLLOW_FLAG,
  StoreError,
  ensurePrivateRoot,
  readPrivateFileOptional,
  verifyWindowsPrivatePath,
} from "./platform-private";

/** Append-only local store for typed agent-declared check outcomes. */
export const OUTCOME_STORE_SCHEMA_VERSION = 2;
export const OUTCOME_STORE_DIRECTORY = "outcomes";
export const OUTCOME_STORE_FILE = "records.v2.jsonl";
export const MAX_OUTCOME_STORE_BYTES = 2 * 1024 * 1024;
export const MAX_OUTCOME_LINE_BYTES = 4 * 1024;

const HASH_REF = /^[0-9a-f]{32}$/;
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const uuidV4Schema = z.string().regex(UUID_V4, "Expected a canonical UUID v4");

/**
 * Producer input. There is no actor, source, label, approval or verdict field:
 * the actor comes from the trusted host environment, and the recorded source
 * is always an agent declaration.
 */
export const outcomeInputSchema = z
  .strictObject({
    check_id: uuidV4Schema,
    attempt_id: uuidV4Schema,
    outcome: z.enum(["passed", "failed"]),
    retry_of: uuidV4Schema.optional(),
    verifies: uuidV4Schema.optional(),
  })
  .superRefine((value, context) => {
    if (value.retry_of !== undefined && value.verifies !== undefined) {
      context.addIssue({
        code: "custom",
        path: ["verifies"],
        message: "A record may declare a retry or a verification, not both",
      });
    }
    if (value.retry_of === value.attempt_id) {
      context.addIssue({
        code: "custom",
        path: ["retry_of"],
        message: "An attempt cannot retry itself",
      });
    }
    if (value.verifies === value.attempt_id) {
      context.addIssue({
        code: "custom",
        path: ["verifies"],
        message: "An attempt cannot verify itself",
      });
    }
  });

export type OutcomeInput = z.infer<typeof outcomeInputSchema>;

function isoTimestamp(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value) &&
    !Number.isNaN(Date.parse(value))
  );
}

/** Stored shape: hashed refs only, no raw UUIDs, paths, labels or free text. */
export const storedOutcomeRecordSchema = z
  .strictObject({
    schemaVersion: z.literal(OUTCOME_STORE_SCHEMA_VERSION),
    recordedAt: z.string().refine(isoTimestamp),
    actorRef: z.string().regex(HASH_REF),
    checkRef: z.string().regex(HASH_REF),
    attemptRef: z.string().regex(HASH_REF),
    outcome: z.enum(["passed", "failed"]),
    retryOf: z.string().regex(HASH_REF).nullable(),
    verifies: z.string().regex(HASH_REF).nullable(),
  })
  .superRefine((value, context) => {
    if (value.retryOf !== null && value.verifies !== null) {
      context.addIssue({
        code: "custom",
        path: ["verifies"],
        message: "A record may declare a retry or a verification, not both",
      });
    }
    if (value.retryOf === value.attemptRef) {
      context.addIssue({
        code: "custom",
        path: ["retryOf"],
        message: "An attempt cannot retry itself",
      });
    }
    if (value.verifies === value.attemptRef) {
      context.addIssue({
        code: "custom",
        path: ["verifies"],
        message: "An attempt cannot verify itself",
      });
    }
  });

export type StoredOutcomeRecord = z.infer<typeof storedOutcomeRecordSchema>;

function hashRef(kind: string, value: string): string {
  return crypto
    .createHash("sha256")
    .update(`${kind}\u0000${value}`, "utf8")
    .digest("hex")
    .slice(0, 32);
}

/** Deterministic actor reference bound to the collector's host and session. */
export function outcomeActorRef(hostId: string, sessionId: string): string {
  return hashRef("actor", `${hostId}\u0000${sessionId}`);
}

/** Deterministic tree reference from the bound main session id. */
export function outcomeTreeRef(mainSessionId: string): string {
  return hashRef("tree", mainSessionId);
}

export function boundOutcomeActorRefs(
  boundSessions: ReadonlyArray<{ hostId: string; sessionId: string }>,
): Set<string> {
  return new Set(
    boundSessions.map(({ hostId, sessionId }) =>
      outcomeActorRef(hostId, sessionId),
    ),
  );
}

/**
 * OMP collection currently assigns native local session files hostId "local".
 * The actor is host-bound; a malformed or absent session id means no trusted
 * context. Callers cannot supply either identity value.
 */
export function trustedOutcomeActor(env: NodeJS.ProcessEnv): string | null {
  const sessionId = env[HOST_SESSION_ID_ENV];
  if (typeof sessionId !== "string" || !SESSION_ID.test(sessionId)) {
    return null;
  }
  return outcomeActorRef("local", sessionId);
}

export function outcomeStoreDirectory(storeRoot: string): string {
  return path.join(storeRoot, OUTCOME_STORE_DIRECTORY);
}

export function outcomeStoreFile(storeRoot: string): string {
  return path.join(outcomeStoreDirectory(storeRoot), OUTCOME_STORE_FILE);
}

function assertPrivateAppendTarget(stats: fs.BigIntStats): void {
  if (!stats.isFile() || stats.isSymbolicLink() || stats.nlink !== 1n) {
    throw new StoreError(
      "UNSAFE_PATH",
      "Outcome store is not a private regular file.",
    );
  }
  if (process.platform === "win32") return;
  if ((stats.mode & 0o077n) !== 0n) {
    throw new StoreError("PERMISSIVE", "Outcome store has group/other access.");
  }
  const uid = typeof process.getuid === "function" ? process.getuid() : null;
  if (uid !== null && stats.uid !== BigInt(uid)) {
    throw new StoreError("OWNER_MISMATCH", "Outcome store has another owner.");
  }
}

function parseStoredLine(line: string): StoredOutcomeRecord | null {
  if (line.trim().length === 0) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }
  const result = storedOutcomeRecordSchema.safeParse(parsed);
  return result.success ? result.data : null;
}

function storedActorRef(line: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }
  if (
    typeof parsed === "object" &&
    parsed !== null &&
    "actorRef" in parsed &&
    typeof parsed.actorRef === "string" &&
    HASH_REF.test(parsed.actorRef)
  ) {
    return parsed.actorRef;
  }
  return null;
}
function storedRecordedAt(line: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }
  if (
    typeof parsed === "object" &&
    parsed !== null &&
    "recordedAt" in parsed &&
    isoTimestamp(parsed.recordedAt)
  ) {
    return parsed.recordedAt;
  }
  return null;
}

function readStoredLines(buffer: Buffer): StoredOutcomeRecord[] {
  const records: StoredOutcomeRecord[] = [];
  for (const line of buffer.toString("utf8").split("\n")) {
    const record = parseStoredLine(line);
    if (record !== null) records.push(record);
  }
  return records;
}

function sameRecord(
  left: StoredOutcomeRecord,
  right: StoredOutcomeRecord,
): boolean {
  return (
    left.actorRef === right.actorRef &&
    left.checkRef === right.checkRef &&
    left.attemptRef === right.attemptRef &&
    left.outcome === right.outcome &&
    left.retryOf === right.retryOf &&
    left.verifies === right.verifies
  );
}

export type OutcomeAppendResult =
  | { state: "recorded" }
  | { state: "duplicate" }
  | { state: "conflict" }
  | { state: "invalid" }
  | { state: "no-trusted-context" }
  | { state: "consent-revoked" }
  | { state: "unavailable" };

/**
 * Appends one validated declaration. The actor is derived from the trusted
 * local host identity and `PI_SESSION_ID`; the input cannot override it.
 * Duplicate detection and append are not atomic across concurrent writers.
 * Conflicting reuse of one attempt reference is refused when observed.
 */
export async function appendOutcomeRecord(input: {
  storeRoot: string;
  env: NodeJS.ProcessEnv;
  outcome: unknown;
  now?: Date;
  /**
   * Re-reads consent before each store mutation. The caller must confirm that
   * the complete grant still matches the one that authorized this append.
   */
  revalidateConsent: () => Promise<boolean>;
}): Promise<OutcomeAppendResult> {
  const parsed = outcomeInputSchema.safeParse(input.outcome);
  if (!parsed.success) return { state: "invalid" };
  const actorRef = trustedOutcomeActor(input.env);
  if (actorRef === null) return { state: "no-trusted-context" };

  const value = parsed.data;
  const checkRef = hashRef("check", value.check_id.toLowerCase());
  const attemptRef = hashRef("attempt", value.attempt_id.toLowerCase());
  const retryOf =
    value.retry_of === undefined
      ? null
      : hashRef("attempt", value.retry_of.toLowerCase());
  const verifies =
    value.verifies === undefined
      ? null
      : hashRef("attempt", value.verifies.toLowerCase());

  const record: StoredOutcomeRecord = {
    schemaVersion: OUTCOME_STORE_SCHEMA_VERSION,
    recordedAt: (input.now ?? new Date()).toISOString(),
    actorRef,
    checkRef,
    attemptRef,
    outcome: value.outcome,
    retryOf,
    verifies,
  };
  const serialized = `${JSON.stringify(record)}\n`;
  const serializedBytes = Buffer.byteLength(serialized, "utf8");

  try {
    if (!(await input.revalidateConsent())) {
      return { state: "consent-revoked" };
    }

    const directory = outcomeStoreDirectory(input.storeRoot);
    await ensurePrivateRoot(directory);
    const target = path.join(directory, OUTCOME_STORE_FILE);
    const existing = await readPrivateFileOptional(
      target,
      MAX_OUTCOME_STORE_BYTES,
    );
    if (existing !== null) {
      for (const prior of readStoredLines(existing)) {
        if (prior.actorRef !== actorRef || prior.attemptRef !== attemptRef) {
          continue;
        }
        return sameRecord(prior, record)
          ? { state: "duplicate" }
          : { state: "conflict" };
      }
      if (existing.length + serializedBytes > MAX_OUTCOME_STORE_BYTES) {
        return { state: "unavailable" };
      }
    }

    if (!(await input.revalidateConsent())) {
      return { state: "consent-revoked" };
    }

    const flags =
      fs.constants.O_WRONLY |
      fs.constants.O_CREAT |
      fs.constants.O_APPEND |
      NOFOLLOW_FLAG;
    const handle = await fsp.open(target, flags, 0o600);
    try {
      const stats = await handle.stat({ bigint: true });
      assertPrivateAppendTarget(stats);
      if (Number(stats.size) + serializedBytes > MAX_OUTCOME_STORE_BYTES) {
        return { state: "unavailable" };
      }
      if (!(await input.revalidateConsent())) {
        return { state: "consent-revoked" };
      }
      await handle.write(serialized);
    } finally {
      await handle.close();
    }
    if (process.platform === "win32") {
      await verifyWindowsPrivatePath(target);
    }
    return { state: "recorded" };
  } catch (error) {
    if (error instanceof StoreError) return { state: "unavailable" };
    return { state: "unavailable" };
  }
}

export type OutcomeStoreRead =
  | { state: "empty" }
  | { state: "unavailable" }
  | {
      state: "ok";
      records: StoredOutcomeRecord[];
      omitted: number;
      /** Invalid lines are store health, separate from tree-local projection. */
      storeHealth: { corruptLines: number };
    };

/**
 * Reads only records belonging to actors bound to one session tree. Valid
 * records from other actors do not affect this tree's counts or replay.
 */
export async function readOutcomeStore(input: {
  storeRoot: string;
  boundActorRefs: ReadonlySet<string>;
  cutoff?: string | null;
}): Promise<OutcomeStoreRead> {
  const cutoffMs = input.cutoff == null ? null : Date.parse(input.cutoff);
  try {
    const buffer = await readPrivateFileOptional(
      outcomeStoreFile(input.storeRoot),
      MAX_OUTCOME_STORE_BYTES,
    );
    if (buffer === null) return { state: "empty" };
    const records: StoredOutcomeRecord[] = [];
    let omitted = 0;
    let corruptLines = 0;
    for (const line of buffer.toString("utf8").split("\n")) {
      const overlong = line.length > MAX_OUTCOME_LINE_BYTES;
      const record = overlong ? null : parseStoredLine(line);
      if (record === null) {
        if (line.trim().length === 0) continue;
        corruptLines += 1;
        const actorRef = overlong ? null : storedActorRef(line);
        const recordedAt = overlong ? null : storedRecordedAt(line);
        if (
          actorRef !== null &&
          input.boundActorRefs.has(actorRef) &&
          (cutoffMs === null ||
            recordedAt === null ||
            Date.parse(recordedAt) <= cutoffMs)
        ) {
          omitted += 1;
        }
        continue;
      }
      if (!input.boundActorRefs.has(record.actorRef)) continue;
      if (
        cutoffMs !== null &&
        !(Date.parse(record.recordedAt) <= cutoffMs)
      ) {
        continue;
      }
      records.push(record);
    }
    return {
      state: "ok",
      records,
      omitted,
      storeHealth: { corruptLines },
    };
  } catch {
    return { state: "unavailable" };
  }
}

export function projectOutcomeStoreRead(input: {
  treeRef: string;
  read: OutcomeStoreRead;
}): OutcomeEvidence {
  if (input.read.state === "unavailable") {
    return {
      revision: OUTCOME_EVIDENCE_REVISION,
      treeRef: input.treeRef,
      capture: "unavailable",
      attempts: [],
      invocationCounts: { ok: 0, error: 0, missing: 0 },
      omitted: 0,
    };
  }
  if (input.read.state === "empty") {
    return {
      revision: OUTCOME_EVIDENCE_REVISION,
      treeRef: input.treeRef,
      capture: "empty",
      attempts: [],
      invocationCounts: { ok: 0, error: 0, missing: 0 },
      omitted: 0,
    };
  }
  const trusted: TrustedOutcomeRecord[] = input.read.records.map((record) => ({
    actorRef: record.actorRef,
    checkRef: record.checkRef,
    attemptRef: record.attemptRef,
    outcome: record.outcome,
    retryOf: record.retryOf,
    verifies: record.verifies,
  }));
  const projected = projectOutcomeRecords({
    treeRef: input.treeRef,
    records: trusted,
  });
  return { ...projected, omitted: projected.omitted + input.read.omitted };
}

/**
 * Task 3 entry point: one bounded read plus projection for a bound tree. Store
 * health is separate from tree evidence so unrelated corruption cannot alter
 * tree replay identity.
 */
export async function loadOutcomeEvidence(input: {
  storeRoot: string;
  treeRef: string;
  boundSessions: ReadonlyArray<{ hostId: string; sessionId: string }>;
  cutoff: string | null;
}): Promise<{
  evidence: OutcomeEvidence;
  storeHealth: { corruptLines: number } | null;
}> {
  const read = await readOutcomeStore({
    storeRoot: input.storeRoot,
    boundActorRefs: boundOutcomeActorRefs(input.boundSessions),
    cutoff: input.cutoff,
  });
  return {
    evidence: projectOutcomeStoreRead({
      treeRef: input.treeRef,
      read,
    }),
    storeHealth: read.state === "ok" ? read.storeHealth : null,
  };
}
