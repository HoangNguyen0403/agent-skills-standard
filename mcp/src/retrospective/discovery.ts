import crypto from "node:crypto";
import type { Stats } from "node:fs";
import path from "node:path";
import {
  readAgentRecords,
  SUPPORTED_HOST_SESSION_PROVIDER,
  type AgentRecord,
  type AgentRecordAccess,
} from "./agent-records";
import type { ConsentRecord } from "./consent";
import {
  DEFAULT_LIMITS,
  EVIDENCE_SEMANTICS_REVISION,
  localManifestSchema,
  type LocalManifest,
} from "./contracts";
import { RetrospectiveError } from "./errors";
import { sessionOriginOf } from "./session-origin";
import type { SessionOrigin } from "./session-origin";
import {
  loadNativeIngress,
  type NativeCursor,
  type NativeDirectory,
  type NativeIngressApi,
} from "./native-ingress";
import {
  createReadSource,
  guardReadSource,
  type ReadGuard,
  type ReadSource,
} from "./read-source";
import {
  SERVER_HOUSEKEEPING_TOOLS,
  extractServerToolName,
} from "./server-tools";
import { createCopiedRows } from "./copied-rows";

export type ServerObservation = {
  workspace: string;
  toolCalls: Array<{ tool: string; at: string }>;
  /** Explicit root selection; host environment is read separately when absent. */
  selection?: SessionSelection;
};

/** How the requested root was selected. Neither form authenticates identity. */
export type SessionSelection =
  | {
      kind: "host";
      sessionFile?: string;
      sessionId?: string;
      agentId?: string;
    }
  | { kind: "explicit"; absolutePath: string };

/** The trusted-host environment fields a local stdio server may inherit. */
export const HOST_SESSION_FILE_ENV = "PI_SESSION_FILE";
export const HOST_SESSION_ID_ENV = "PI_SESSION_ID";
export const HOST_AGENT_ID_ENV = "PASEO_AGENT_ID";

function nonEmptyEnv(value: string | undefined): string | null {
  // A host that reads .mcp.json but does not fill in ${...} hands over the
  // placeholder itself; that names no agent, so treat it as missing.
  if (typeof value !== "string" || value.length === 0) return null;
  return value.startsWith("${") ? null : value;
}

/**
 * Reads the host-supplied selection fields. They are selectors, not
 * authentication: every resolved source still has to pass the consent-root,
 * regular-file and native-header checks before any content is read.
 */
export function hostSessionSelection(
  env: NodeJS.ProcessEnv,
): SessionSelection | null {
  const sessionFile = nonEmptyEnv(env[HOST_SESSION_FILE_ENV]);
  const sessionId = nonEmptyEnv(env[HOST_SESSION_ID_ENV]);
  const agentId = nonEmptyEnv(env[HOST_AGENT_ID_ENV]);
  if (sessionFile === null && sessionId === null && agentId === null) {
    return null;
  }
  return {
    kind: "host",
    ...(sessionFile === null ? {} : { sessionFile }),
    ...(sessionId === null ? {} : { sessionId }),
    ...(agentId === null ? {} : { agentId }),
  };
}

export type CollectionNodeState =
  | "readable"
  | "missing"
  | "restricted"
  | "unavailable"
  | "remote-not-authorized";

/** One known member of the requested session tree, read or not. */
export type CollectionNode = {
  key: { hostId: string; sessionId: string };
  parent: { hostId: string; sessionId: string } | null;
  disposition: LocalManifest["nodes"][number]["disposition"];
  label: string | null;
  state: CollectionNodeState;
  absolutePath: string | null;
};

/**
 * Frozen collection contract shared with report integration. `enumeration`
 * describes whether every spawn edge could be followed; `readable`/gaps
 * describe how many known members were actually read. They are deliberately
 * separate: complete enumeration never implies every member was read.
 */
export type CollectionCoverage = {
  enumeration: "complete" | "partial" | "not-measured";
  expected: number;
  readable: number;
  missing: number;
  restricted: number;
  unavailable: number;
  ambiguous: number;
  truncatedBranches: number;
  source: "agent-records" | "header-links" | "call-count" | "none";
  selection: "host-provided" | "explicit-local";
};

export type Discovery =
  | {
      state: "bound";
      manifest: LocalManifest;
      mainFile: string;
      childFiles: string[];
      /** Linked children with the session id proven by their own header. */
      childSessions: Array<{
        absolutePath: string;
        sessionId: string;
        size: number;
        mtimeMs: number;
        origin: SessionOrigin;
      }>;
      mainOrigin: SessionOrigin;
      /** Observed task/create_agent call counts; not confirmation of success. */
      createdAgentsCount: number;
      taskAgentsCreatedCount: number;
      hostAgentsCreatedCount: number;
      taskAgentsReadCount: number;
      hostAgentsReadCount: number;
      skippedRows: number;
      hostAgentsSource: "agent-records" | "call-count";
      hostAgentsTruncated: boolean;
      sourceHandles: ReadonlyMap<string, ReadSource>;
      agentRecordAccess: AgentRecordAccess;
      unlinkedAgents: number;
      rootVerification: "unverified-root";
      nodes: CollectionNode[];
      coverage: CollectionCoverage;
    }
  | { state: "ambiguous-session"; candidates: number }
  | { state: "child-session" }
  | { state: "no-evidence" }
  | { state: "source-too-large" }
  | {
      state: "unavailable-session";
      agentRecords?: Exclude<AgentRecordAccess, "read">;
    };

const MAX_TRACKED_CALL_IDS = 10_000;
const ABORT_CHECK_LINES = 1_000;
const READ_CHUNK_BYTES = 64 * 1024;
const DEFAULT_MAX_CALLS_PER_FILE = 200_000;
const DEFAULT_MAX_CHILD_FILES = 256;
const MAX_DISCOVERY_ENTRIES = 24_096;
export type DiscoveryLimits = {
  maxCandidateFiles: number;
  maxCandidateBytes: number;
  maxTotalBytes: number;
  maxCallsPerFile: number;
  maxChildFiles: number;
};

export const DEFAULT_DISCOVERY_LIMITS: Readonly<DiscoveryLimits> =
  Object.freeze({
    maxCandidateFiles: 200,
    maxCandidateBytes: 512 * 1024 * 1024,
    maxTotalBytes: 2 * 1024 * 1024 * 1024,
    maxCallsPerFile: DEFAULT_MAX_CALLS_PER_FILE,
    maxChildFiles: DEFAULT_MAX_CHILD_FILES,
  });
const HOUSEKEEPING_TOOLS: Record<string, true> = {};
for (const tool of SERVER_HOUSEKEEPING_TOOLS) {
  HOUSEKEEPING_TOOLS[tool] = true;
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new RetrospectiveError("ABORTED", "Session discovery was aborted");
  }
}

function rethrowConsentRevoked(error: unknown): void {
  if (error instanceof RetrospectiveError && error.code === "CONSENT_REVOKED") {
    throw error;
  }
}

function normalizeForPlatform(target: string, isWin: boolean): string {
  if (isWin) {
    return path.win32.normalize(target).replace(/\//g, "\\");
  }
  return path.resolve(target);
}

export function isPathInside(
  targetPath: string,
  rootPath: string,
  isWin: boolean,
): boolean {
  const normTarget = normalizeForPlatform(targetPath, isWin);
  const normRoot = normalizeForPlatform(rootPath, isWin);
  if (isWin) {
    const lowerTarget = normTarget.toLowerCase();
    const lowerRoot = normRoot.toLowerCase();
    const prefix = lowerRoot.endsWith("\\") ? lowerRoot : `${lowerRoot}\\`;
    return lowerTarget === lowerRoot || lowerTarget.startsWith(prefix);
  }
  const prefix = normRoot.endsWith("/") ? normRoot : `${normRoot}/`;
  return normTarget === normRoot || normTarget.startsWith(prefix);
}

function isInsideAllowedRoots(
  targetPath: string,
  allowedRoots: readonly string[],
  isWin: boolean,
): boolean {
  return allowedRoots.some((root) => isPathInside(targetPath, root, isWin));
}
type NativeEntryView = {
  name: string;
  kind: "file" | "directory" | "symlink" | "other" | "unknown";
  isFile(): boolean;
  isDirectory(): boolean;
  isSymbolicLink(): boolean;
};

type NativeEntryListing = NativeEntryView[] & { visited: number };
function emptyNativeEntryListing(): NativeEntryListing {
  const entries: NativeEntryView[] = [];
  return Object.assign(entries, { visited: 0 });
}

/** Adopts a native fd only after its pending open completes, then checks abort. */
export async function adoptNativeReadSource(
  open: () => Promise<number>,
  signal: AbortSignal | undefined,
): Promise<ReadSource> {
  const source = createReadSource(await open());
  try {
    throwIfAborted(signal);
    return source;
  } catch (error) {
    await source.close().catch(() => undefined);
    throw error;
  }
}

/** Owns a newly opened source until its regular-file check succeeds. */
export async function openRegularReadSource(
  open: () => Promise<ReadSource | null>,
  signal: AbortSignal | undefined,
): Promise<ReadSource | null> {
  let source: ReadSource | null = null;
  let transferred = false;
  let failure: unknown;
  try {
    source = await open();
    if (!source) return null;
    throwIfAborted(signal);
    if (!(await source.stat()).isFile()) return null;
    throwIfAborted(signal);
    transferred = true;
    return source;
  } catch (error) {
    failure = error;
  } finally {
    if (source && !transferred) {
      await source.close().catch(() => undefined);
    }
  }
  throwIfAborted(signal);
  throw failure;
}

type NativePathStat = {
  size: number;
  mtimeMs: number;
  isFile(): boolean;
  isDirectory(): boolean;
  isSymbolicLink(): boolean;
};

class NativeTree {
  private readonly rootCapabilities = new Map<string, NativeDirectory>();
  private entriesVisited = 0;

  constructor(
    private readonly api: NativeIngressApi,
    private readonly roots: readonly string[],
    private readonly isWin: boolean,
    private readonly signal: AbortSignal | undefined,
    private readonly guard: ReadGuard | undefined,
  ) {}

  async close(): Promise<void> {
    await Promise.all(
      [...this.rootCapabilities.values()].map((directory) =>
        this.api.closeDirectory(directory).catch(() => undefined),
      ),
    );
    this.rootCapabilities.clear();
  }

  async stat(
    target: string,
  ): Promise<
    | { kind: "ok"; stat: NativePathStat }
    | { kind: "missing" }
    | { kind: "failed" }
  > {
    let opened: NativeDirectory[] = [];
    try {
      const directory = await this.openDirectory(target);
      opened = directory.owned;
      return {
        kind: "ok",
        stat: {
          size: 0,
          mtimeMs: 0,
          isFile: () => false,
          isDirectory: () => true,
          isSymbolicLink: () => false,
        },
      };
    } catch (directoryError) {
      rethrowConsentRevoked(directoryError);
      throwIfAborted(this.signal);
      await this.closeOwnedDirectories(opened);
      try {
        const source = await this.openFile(target);
        if (!source) return { kind: "failed" };
        try {
          const stat = await source.stat();
          return {
            kind: "ok",
            stat: {
              size: stat.size,
              mtimeMs: stat.mtimeMs,
              isFile: () => stat.isFile(),
              isDirectory: () => false,
              isSymbolicLink: () => false,
            },
          };
        } finally {
          await source.close().catch(() => undefined);
        }
      } catch (fileError) {
        rethrowConsentRevoked(fileError);
        throwIfAborted(this.signal);
        return this.isMissing(fileError)
          ? { kind: "missing" }
          : { kind: "failed" };
      }
    } finally {
      await this.closeOwnedDirectories(opened);
    }
  }

  async readDirectory(
    target: string,
    maxEntries = MAX_DISCOVERY_ENTRIES,
  ): Promise<NativeEntryListing | null> {
    let opened: NativeDirectory[] = [];
    let cursor: NativeCursor | undefined;
    try {
      await this.guard?.();
      const directory = await this.openDirectory(target);
      opened = directory.owned;
      cursor = await this.api.openDirectoryStream(directory.capability);
      await this.guard?.();
      const entries = emptyNativeEntryListing();
      while (true) {
        throwIfAborted(this.signal);
        await this.guard?.();
        const requested = Math.min(
          64,
          MAX_DISCOVERY_ENTRIES - this.entriesVisited,
          maxEntries - entries.visited,
        );
        if (requested <= 0) return null;
        const batch = await this.api.readDirectoryBatch(cursor, requested);
        await this.guard?.();
        throwIfAborted(this.signal);
        if (
          !Number.isSafeInteger(batch.visited) ||
          batch.visited < batch.entries.length ||
          batch.visited > requested
        ) {
          return null;
        }
        this.entriesVisited += batch.visited;
        entries.visited += batch.visited;
        for (const entry of batch.entries) {
          entries.push({
            name: entry.name,
            kind: entry.kind,
            isFile: () => entry.kind === "file" || entry.kind === "unknown",
            isDirectory: () =>
              entry.kind === "directory" || entry.kind === "unknown",
            isSymbolicLink: () => entry.kind === "symlink",
          });
        }
        if (batch.done) return entries;
        if (batch.visited === 0) return null;
      }
    } catch (error) {
      rethrowConsentRevoked(error);
      throwIfAborted(this.signal);
      if (this.isMissing(error)) return emptyNativeEntryListing();
      return null;
    } finally {
      if (cursor) await this.api.closeCursor(cursor).catch(() => undefined);
      await this.closeOwnedDirectories(opened);
    }
  }

  async openFile(target: string): Promise<ReadSource | null> {
    let opened: NativeDirectory[] = [];
    let source: ReadSource | null = null;
    let transferred = false;
    let failure: unknown;
    try {
      await this.guard?.();
      const parsed = this.resolve(target);
      const parent = await this.openDirectory(parsed.parent);
      opened = parent.owned;
      source = await adoptNativeReadSource(
        () => this.api.openRegularFile(parent.capability, parsed.name),
        this.signal,
      );
      source = guardReadSource(source, this.guard);
      await this.guard?.();
      transferred = true;
      return source;
    } catch (error) {
      failure = error;
    } finally {
      if (source && !transferred) {
        await source.close().catch(() => undefined);
      }
      await this.closeOwnedDirectories(opened);
    }
    throwIfAborted(this.signal);
    if (this.isMissing(failure)) return null;
    throw failure;
  }

  private isMissing(error: unknown): boolean {
    return (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "NATIVE_NOT_FOUND"
    );
  }

  private resolve(target: string): { parent: string; name: string } {
    const absolute = path.resolve(target);
    const root = [...this.roots]
      .filter((candidate) => isPathInside(absolute, candidate, this.isWin))
      .sort((left, right) => right.length - left.length)[0];
    if (!root) throw new Error("Path is outside approved roots");
    const relative = path.relative(root, absolute);
    const components = relative.split(path.sep).filter(Boolean);
    const name = components.pop();
    if (!name) throw new Error("A root directory is not a file");
    return {
      parent: path.join(root, ...components),
      name,
    };
  }

  private async openDirectory(
    target: string,
  ): Promise<{ capability: NativeDirectory; owned: NativeDirectory[] }> {
    await this.guard?.();
    const absolute = path.resolve(target);
    const root = [...this.roots]
      .filter((candidate) => isPathInside(absolute, candidate, this.isWin))
      .sort((left, right) => right.length - left.length)[0];
    if (!root) throw new Error("Path is outside approved roots");
    let capability = this.rootCapabilities.get(root);
    if (!capability) {
      throwIfAborted(this.signal);
      capability = await this.api.openRoot(root);
      this.rootCapabilities.set(root, capability);
      if (this.signal?.aborted) {
        await this.close();
        throw new RetrospectiveError(
          "ABORTED",
          "Session discovery was aborted",
        );
      }
    }
    const owned: NativeDirectory[] = [];
    try {
      const relative = path.relative(root, absolute);
      for (const component of relative.split(path.sep).filter(Boolean)) {
        throwIfAborted(this.signal);
        const child = await this.api.openChildDirectory(capability, component);
        owned.push(child);
        capability = child;
        if (this.signal?.aborted) {
          throw new RetrospectiveError(
            "ABORTED",
            "Session discovery was aborted",
          );
        }
      }
      return { capability, owned };
    } catch (error) {
      await this.closeOwnedDirectories(owned);
      throw error;
    }
  }

  private async closeOwnedDirectories(
    directories: readonly NativeDirectory[],
  ): Promise<void> {
    await Promise.all(
      [...directories]
        .reverse()
        .map((directory) =>
          this.api.closeDirectory(directory).catch(() => undefined),
        ),
    );
  }
}

type CandidateCall = {
  tool: string;
  callTs: number;
  resultTs: number | null;
};

type ParsedCandidate = {
  filePath: string;
  sessionId: string;
  sessionIdentity: string | null;
  parentSession: string | null;
  calls: CandidateCall[];
  createdAgentsCount: number;
  taskAgentsCreatedCount: number;
  hostAgentsCreatedCount: number;
  lastSubstantiveEventId: string | null;
  lastEventTimestamp: string | null;
  score: number;
};

type ParseOptions = {
  signal: AbortSignal | undefined;
  lineBytes: number;
  maxCallsPerFile: number;
  maxCandidateBytes: number;
  remainingTotalBytes: number;
};

type ParseOutcome =
  | {
      kind: "parsed";
      candidate: ParsedCandidate;
      bytes: number;
      skippedRows: number;
    }
  | { kind: "not-session"; skippedRows?: number }
  | { kind: "skipped"; skippedRows?: number };

const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Streams one candidate through a single descriptor, bounded by the `fstat`
 * size captured after opening. Lines longer than `lineBytes` are dropped
 * without being buffered whole. Returns `skipped` when the file cannot be
 * inspected or exceeds a byte budget; the caller counts that as unscorable.
 */
async function parseCandidateFile(
  filePath: string,
  source: ReadSource,
  options: ParseOptions,
): Promise<ParseOutcome> {
  const stats = await source.stat().catch((error) => {
    rethrowConsentRevoked(error);
    return null;
  });
  if (!stats || !stats.isFile()) return { kind: "skipped" };
  try {
    const size = stats.size;
    if (
      size > options.maxCandidateBytes ||
      size > options.remainingTotalBytes
    ) {
      return { kind: "skipped" };
    }

    let sessionId: string | null = null;
    let parentSession: string | null = null;
    let firstRowSeen = false;
    let headerValid = false;
    let titlePreambleSeen = false;
    let headerConflict = false;
    let lastSubstantiveEventId: string | null = null;
    let lastEventTimestamp: string | null = null;
    let createdAgentsCount = 0;
    let taskAgentsCreatedCount = 0;
    let hostAgentsCreatedCount = 0;

    const calls: CandidateCall[] = [];
    const pendingCalls = new Map<string, CandidateCall>();
    const housekeepingCallIds = new Set<string>();
    const nonHousekeepingCallIds = new Set<string>();
    const copiedRows = createCopiedRows();
    // Creation claims awaiting a result row, so an errored spawn is not counted.
    const pendingCreationCalls = new Map<
      string,
      { host: number; task: number }
    >();
    let skippedRows = 0;

    // Spawns performed inside an `eval` cell or a `bash` command are recorded
    // structurally in the tool-result details, not as top-level tool calls.
    // They are counted so the inventory stays honest; without a readable child
    // record the count stays unresolved and coverage stays partial.
    const recordEmbeddedSpawn = (name: unknown): void => {
      if (name === "create_agent") {
        createdAgentsCount += 1;
        hostAgentsCreatedCount += 1;
      } else if (name === "task") {
        createdAgentsCount += 1;
        taskAgentsCreatedCount += 1;
      }
    };
    const recordEmbeddedSpawns = (details: unknown): void => {
      if (!isObjectRecord(details)) return;
      if (Array.isArray(details.cells)) {
        for (const cell of details.cells.slice(0, 1024)) {
          if (!isObjectRecord(cell) || !Array.isArray(cell.statusEvents)) {
            continue;
          }
          for (const event of cell.statusEvents.slice(0, 256)) {
            if (isObjectRecord(event)) recordEmbeddedSpawn(event.op);
          }
        }
      }
      if (Array.isArray(details.toolCommands)) {
        for (const command of details.toolCommands.slice(0, 1024)) {
          if (!isObjectRecord(command) || command.mode !== "execute") continue;
          recordEmbeddedSpawn(command.tool);
          if (isObjectRecord(command.inner)) {
            recordEmbeddedSpawn(command.inner.mcpToolName);
          }
        }
      }
    };

    const processLine = (buffer: Buffer): void => {
      const line = buffer.toString("utf8");
      if (!line.trim()) return;

      let row: Record<string, unknown>;
      try {
        const parsed = JSON.parse(line);
        if (
          typeof parsed !== "object" ||
          parsed === null ||
          Array.isArray(parsed)
        ) {
          skippedRows += 1;
          return;
        }
        row = parsed as Record<string, unknown>;
      } catch {
        skippedRows += 1;
        return;
      }

      const rowIsCopied = copiedRows.isCopied(row);

      if (!firstRowSeen) {
        if (row.type === "title" && row.v === 1 && !titlePreambleSeen) {
          titlePreambleSeen = true;
          return;
        }
        firstRowSeen = true;
        if (
          row.type === "session" &&
          typeof row.id === "string" &&
          SESSION_ID_PATTERN.test(row.id)
        ) {
          headerValid = true;
          sessionId = row.id;
          parentSession =
            typeof row.parentSession === "string" ? row.parentSession : null;
        }
      } else if (row.type === "session") {
        const rowParent =
          typeof row.parentSession === "string" ? row.parentSession : null;
        if (row.id !== sessionId || rowParent !== parentSession) {
          headerConflict = true;
        }
      }

      if (rowIsCopied) return;
      copiedRows.noteCounted(row);

      let rowTs = NaN;
      if (typeof row.timestamp === "string") {
        rowTs = Date.parse(row.timestamp);
        if (!Number.isNaN(rowTs)) {
          lastEventTimestamp = row.timestamp;
        }
      }

      const rowId = typeof row.id === "string" ? row.id : null;

      if (
        row.type === "message" &&
        typeof row.message === "object" &&
        row.message !== null
      ) {
        const msg = row.message as Record<string, unknown>;
        if (msg.role === "assistant" && Array.isArray(msg.content)) {
          let hasNonHousekeepingToolCall = false;
          for (const item of msg.content) {
            if (
              typeof item === "object" &&
              item !== null &&
              item.type === "toolCall"
            ) {
              const toolName = extractServerToolName(item.name, item.arguments);
              const isHousekeeping =
                toolName !== null && toolName in HOUSEKEEPING_TOOLS;

              if (typeof item.id === "string") {
                if (isHousekeeping) {
                  if (housekeepingCallIds.size < MAX_TRACKED_CALL_IDS) {
                    housekeepingCallIds.add(item.id);
                  }
                } else {
                  hasNonHousekeepingToolCall = true;
                  if (nonHousekeepingCallIds.size < MAX_TRACKED_CALL_IDS) {
                    nonHousekeepingCallIds.add(item.id);
                  }
                }
              } else if (!isHousekeeping) {
                hasNonHousekeepingToolCall = true;
              }

              if (toolName) {
                if (calls.length < options.maxCallsPerFile) {
                  const callRecord: CandidateCall = {
                    tool: toolName,
                    callTs: rowTs,
                    resultTs: null,
                  };
                  calls.push(callRecord);
                  if (
                    typeof item.id === "string" &&
                    pendingCalls.size < MAX_TRACKED_CALL_IDS
                  ) {
                    pendingCalls.set(item.id, callRecord);
                  }
                }
              }
              const hostToolName =
                typeof item.name === "string" ? item.name : null;
              if (
                toolName === "create_agent" ||
                hostToolName === "create_agent"
              ) {
                createdAgentsCount += 1;
                hostAgentsCreatedCount += 1;
                if (typeof item.id === "string") {
                  pendingCreationCalls.set(item.id, { host: 1, task: 0 });
                }
              } else if (toolName === "task" || hostToolName === "task") {
                const taskCount =
                  typeof item.arguments === "object" &&
                  item.arguments !== null &&
                  "tasks" in item.arguments &&
                  Array.isArray(item.arguments.tasks)
                    ? item.arguments.tasks.length
                    : 1;
                createdAgentsCount += taskCount;
                taskAgentsCreatedCount += taskCount;
                if (typeof item.id === "string") {
                  pendingCreationCalls.set(item.id, {
                    host: 0,
                    task: taskCount,
                  });
                }
              }
            }
          }

          if (hasNonHousekeepingToolCall && rowId !== null) {
            lastSubstantiveEventId = rowId;
          }
        } else if (msg.role === "toolResult") {
          const toolCallId =
            typeof msg.toolCallId === "string" ? msg.toolCallId : null;
          if (toolCallId && pendingCalls.has(toolCallId)) {
            pendingCalls.get(toolCallId)!.resultTs = rowTs;
          }

          if (isObjectRecord(msg.details)) {
            recordEmbeddedSpawns(msg.details);
          }

          if (toolCallId !== null && pendingCreationCalls.has(toolCallId)) {
            const pendingCreation = pendingCreationCalls.get(toolCallId)!;
            pendingCreationCalls.delete(toolCallId);
            // A failed spawn created no agent; drop the optimistic count so the
            // inventory and its unlinked residual stay accurate.
            if (msg.isError === true) {
              hostAgentsCreatedCount -= pendingCreation.host;
              taskAgentsCreatedCount -= pendingCreation.task;
              createdAgentsCount -= pendingCreation.host + pendingCreation.task;
            }
          }

          if (
            toolCallId !== null &&
            nonHousekeepingCallIds.has(toolCallId) &&
            !housekeepingCallIds.has(toolCallId) &&
            rowId !== null
          ) {
            lastSubstantiveEventId = rowId;
          }
        }
      }
    };

    const lineLimit = options.lineBytes;
    const lineBuffer = Buffer.allocUnsafe(lineLimit);
    let lineLength = 0;
    let tooLong = false;
    let lineCount = 0;
    const chunk = Buffer.allocUnsafe(Math.min(READ_CHUNK_BYTES, size));
    let position = 0;

    while (position < size) {
      throwIfAborted(options.signal);
      const { bytesRead } = await source.read(
        chunk,
        0,
        Math.min(chunk.length, size - position),
        position,
      );
      if (bytesRead <= 0) break;
      for (let index = 0; index < bytesRead; index += 1) {
        const byte = chunk[index];
        if (byte === 0x0a) {
          lineCount += 1;
          if (lineCount % ABORT_CHECK_LINES === 0) {
            throwIfAborted(options.signal);
          }
          if (!tooLong) {
            processLine(lineBuffer.subarray(0, lineLength));
          } else {
            skippedRows += 1;
          }
          lineLength = 0;
          tooLong = false;
        } else if (!tooLong) {
          if (lineLength === lineLimit) {
            tooLong = true;
            lineLength = 0;
          } else {
            lineBuffer[lineLength] = byte;
            lineLength += 1;
          }
        }
      }
      position += bytesRead;
    }

    if (position !== size) return { kind: "skipped", skippedRows };
    throwIfAborted(options.signal);
    if (tooLong) {
      skippedRows += 1;
    } else if (lineLength > 0) {
      processLine(lineBuffer.subarray(0, lineLength));
    }

    if (!headerValid) return { kind: "not-session", skippedRows };
    if (headerConflict || sessionId === null) {
      return { kind: "skipped", skippedRows };
    }

    return {
      kind: "parsed",
      candidate: {
        filePath,
        sessionId,
        sessionIdentity: sessionId,
        parentSession,
        calls,
        createdAgentsCount,
        taskAgentsCreatedCount,
        hostAgentsCreatedCount,
        lastSubstantiveEventId,
        lastEventTimestamp,
        score: 0,
      },
      bytes: size,
      skippedRows,
    };
  } catch (error) {
    rethrowConsentRevoked(error);
    throwIfAborted(options.signal);
    return { kind: "skipped" };
  }
}

type OpenedAgentSession = {
  readonly filePath: string;
  readonly handle: ReadSource;
};

const MAX_AGENT_RECORD_DIRECTORIES = 4_096;
const MAX_AGENT_RECORDS = 20_000;
const MAX_AGENT_DESCENDANTS = 256;
const MAX_AGENT_DEPTH = 16;
const AGENT_SESSION_SUFFIX = /(?:^|_)([A-Za-z0-9-]{8,128})\.jsonl$/;
const MAX_AGENT_SESSION_ENTRIES = 24_096;

async function findAgentSessionFiles(
  tree: NativeTree,
  sessionIds: ReadonlySet<string>,
  allowedRoots: readonly string[],
  isWin: boolean,
  signal: AbortSignal | undefined,
): Promise<{
  files: Map<string, OpenedAgentSession>;
  ambiguousIds: Set<string>;
  truncated: boolean;
}> {
  const files = new Map<string, OpenedAgentSession>();
  const ambiguousIds = new Set<string>();
  let entriesVisited = 0;
  let directoriesRead = 0;
  let truncated = false;

  const recordMatch = async (
    directory: string,
    entry: NativeEntryView,
  ): Promise<void> => {
    const sessionId = AGENT_SESSION_SUFFIX.exec(entry.name)?.[1];
    if (
      !sessionId ||
      !sessionIds.has(sessionId) ||
      ambiguousIds.has(sessionId)
    ) {
      return;
    }
    const filePath = path.join(directory, entry.name);
    if (
      !isInsideAllowedRoots(filePath, allowedRoots, isWin) ||
      entry.isSymbolicLink() ||
      !entry.isFile()
    ) {
      truncated = true;
      return;
    }
    let handle: ReadSource | null;
    try {
      handle = await openRegularReadSource(
        () => tree.openFile(filePath),
        signal,
      );
    } catch (error) {
      rethrowConsentRevoked(error);
      throwIfAborted(signal);
      truncated = true;
      return;
    }
    if (!handle) {
      truncated = true;
      return;
    }
    const previous = files.get(sessionId);
    if (previous) {
      await previous.handle.close().catch(() => undefined);
      await handle.close().catch(() => undefined);
      files.delete(sessionId);
      ambiguousIds.add(sessionId);
      return;
    }
    files.set(sessionId, { filePath, handle });
  };

  try {
    for (const root of allowedRoots) {
      throwIfAborted(signal);
      const listing = await tree.readDirectory(
        root,
        MAX_AGENT_SESSION_ENTRIES - entriesVisited,
      );
      if (!listing) {
        truncated = true;
        break;
      }
      entriesVisited += listing.visited;
      for (const entry of listing) {
        throwIfAborted(signal);
        await recordMatch(root, entry);
        if (entry.isDirectory() && !entry.isSymbolicLink()) {
          if (directoriesRead >= MAX_AGENT_RECORD_DIRECTORIES) {
            truncated = true;
            break;
          }
          directoriesRead += 1;
          const bucketPath = path.join(root, entry.name);
          const bucket = await tree.readDirectory(
            bucketPath,
            MAX_AGENT_SESSION_ENTRIES - entriesVisited,
          );
          if (!bucket) {
            truncated = true;
            break;
          }
          entriesVisited += bucket.visited;
          for (const child of bucket) {
            throwIfAborted(signal);
            await recordMatch(bucketPath, child);
          }
        }
        if (truncated || entriesVisited >= MAX_AGENT_SESSION_ENTRIES) {
          truncated = true;
          break;
        }
      }
      if (truncated) break;
    }
  } catch (error) {
    await Promise.all(
      [...files.values()].map(({ handle }) =>
        handle.close().catch(() => undefined),
      ),
    );
    files.clear();
    throw error;
  }

  if (truncated) {
    await Promise.all(
      [...files.values()].map(({ handle }) =>
        handle.close().catch(() => undefined),
      ),
    );
    files.clear();
    for (const sessionId of sessionIds) ambiguousIds.add(sessionId);
  }
  return { files, ambiguousIds, truncated };
}

const MAX_SESSION_HEADER_BYTES = 65_536;

type SessionHeader = {
  id: string;
  parentSession: string | null;
  origin: SessionOrigin;
};

/** Reads only enough of one opened source to prove its native session header. */
async function readSessionHeader(
  source: ReadSource,
): Promise<SessionHeader | null> {
  const stats = await source.stat().catch((error) => {
    rethrowConsentRevoked(error);
    return null;
  });
  if (!stats || !stats.isFile() || stats.size === 0) return null;
  const length = Math.min(stats.size, MAX_SESSION_HEADER_BYTES);
  const buffer = Buffer.alloc(Number(length));
  const { bytesRead } = await source.read(buffer, 0, buffer.length, 0);
  const text = buffer.subarray(0, bytesRead).toString("utf8");
  for (const line of text.split("\n")) {
    if (line.trim().length === 0) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return null;
    }
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return null;
    }
    const row = parsed as Record<string, unknown>;
    if (row.type === "title" && row.v === 1) continue;
    if (
      row.type !== "session" ||
      typeof row.id !== "string" ||
      !SESSION_ID_PATTERN.test(row.id)
    ) {
      return null;
    }
    return {
      id: row.id,
      parentSession:
        typeof row.parentSession === "string" ? row.parentSession : null,
      origin: sessionOriginOf(row),
    };
  }
  return null;
}

type SpawnEdge = "agent-record" | "header-link";

type KnownSession = {
  readonly sessionId: string;
  readonly filePath: string;
  readonly handle: ReadSource;
  readonly origin: SessionOrigin;
  readonly stat: Stats;
  readonly parentSession: string | null;
  readonly parentSessionId: string | null;
  readonly edge: "root" | SpawnEdge;
};

type GapSession = {
  readonly sessionId: string;
  readonly parentSessionId: string;
  readonly edge: SpawnEdge;
  readonly state: "missing" | "restricted" | "unavailable";
};

function isSafeSelectionPath(
  target: string,
  allowedRoots: readonly string[],
  isWin: boolean,
): boolean {
  return (
    path.isAbsolute(target) &&
    !target.includes("\0") &&
    isInsideAllowedRoots(target, allowedRoots, isWin)
  );
}

type OpenedChosenFile = {
  readonly filePath: string;
  readonly handle: ReadSource;
  readonly stat: Stats;
};

/**
 * Opens one explicitly named file with the checks an explicit selection gets:
 * inside an allowed root, no link at the last component, a regular file. Null
 * means "not usable"; on success the caller owns the handle.
 */
async function openChosenFile(
  tree: NativeTree,
  file: string,
  allowedRoots: readonly string[],
  isWin: boolean,
): Promise<OpenedChosenFile | null> {
  if (!isSafeSelectionPath(file, allowedRoots, isWin)) return null;
  const filePath = path.resolve(file);
  const handle = await tree.openFile(filePath).catch((error) => {
    rethrowConsentRevoked(error);
    return null;
  });
  if (handle === null) return null;
  try {
    const stat = await handle.stat().catch((error) => {
      rethrowConsentRevoked(error);
      return null;
    });
    if (stat === null || !stat.isFile()) {
      await handle.close().catch(() => undefined);
      return null;
    }
    return { filePath, handle, stat };
  } catch (error) {
    await handle.close().catch(() => undefined);
    throw error;
  }
}

/**
 * A session is somebody's worker when any of these holds: its first row names a
 * parent session, it sits in a session's folder, or an allowed agent record
 * names a parent agent for it.
 *
 * The run refuses each of these three facts on its own, at the moment it learns
 * it; this function is for the list, which knows all three before it asks.
 */
export function belongsToAnotherSession(input: {
  readonly parentSession: string | null;
  readonly nestedLocation: boolean;
  readonly parentAgentId: string | null;
}): boolean {
  return (
    input.parentSession !== null ||
    input.nestedLocation ||
    input.parentAgentId !== null
  );
}

/**
 * The parent agent of every session an allowed agent record names, or null when
 * the record names none. Read once with the run's own limits, so the list sees
 * what the run will refuse.
 */
export async function readAgentParentBySession(
  consent: ConsentRecord,
  signal?: AbortSignal,
): Promise<ReadonlyMap<string, string | null>> {
  const roots = consent.allowedAgentRecordRoots ?? [];
  const parents = new Map<string, string | null>();
  if (roots.length === 0) return parents;
  const read = await readAgentRecords(roots, {
    ...(signal === undefined ? {} : { signal }),
    maxDirectories: MAX_AGENT_RECORD_DIRECTORIES,
    maxRecords: MAX_AGENT_RECORDS,
    maxRecordBytes: 65_536,
  });
  for (const record of read.records) {
    // A session named twice is ambiguous for the run; keep the mark if any of
    // its records has a parent, so the list never promises what the run refuses.
    if (record.parentAgentId !== null || !parents.has(record.sessionId)) {
      parents.set(record.sessionId, record.parentAgentId);
    }
  }
  return parents;
}

export type ChosenSessionHeader = {
  readonly sessionId: string;
  readonly origin: SessionOrigin;
  /** A worker or a fork; the run refuses it as its own record. */
  readonly fromOtherSession: boolean;
};

/**
 * The first-row facts of one chosen file: its session ID, its origin, and
 * whether another session owns it.
 *
 * Used to list files before a person confirms them; it reads the header only
 * and never any question row. Null when the file cannot be used.
 */
export async function readChosenSession(
  file: string,
  consent: ConsentRecord,
  platform: NodeJS.Platform = process.platform,
  signal?: AbortSignal,
  guard?: ReadGuard,
  agentParents?: ReadonlyMap<string, string | null>,
): Promise<ChosenSessionHeader | null> {
  throwIfAborted(signal);
  const loaded = await loadNativeIngress();
  if (loaded.state !== "available") {
    throw new RetrospectiveError(loaded.code, loaded.message);
  }
  const isWin = platform === "win32";
  const tree = new NativeTree(
    loaded.api,
    consent.allowedSourceRoots,
    isWin,
    signal,
    guard,
  );
  try {
    const opened = await openChosenFile(
      tree,
      file,
      consent.allowedSourceRoots,
      isWin,
    );
    if (opened === null) return null;
    try {
      const header = await readSessionHeader(opened.handle).catch((error) => {
        rethrowConsentRevoked(error);
        return null;
      });
      if (header === null) return null;
      return {
        sessionId: header.id,
        origin: header.origin,
        // The same two facts the run refuses on, so the list can say so first.
        fromOtherSession: belongsToAnotherSession({
          parentSession: header.parentSession,
          nestedLocation: await isNestedSessionLocation(
            tree,
            opened.filePath,
            consent.allowedSourceRoots,
            isWin,
          ),
          parentAgentId: agentParents?.get(header.id) ?? null,
        }),
      };
    } finally {
      await opened.handle.close().catch(() => undefined);
    }
  } finally {
    await tree.close();
  }
}

async function headerMatchesParent(
  declared: string | null,
  knownBySession: ReadonlyMap<string, KnownSession>,
  knownByPath: ReadonlyMap<string, KnownSession>,
): Promise<string | null> {
  if (declared === null || declared.length === 0) return null;
  if (!/[\\/]/.test(declared)) {
    return knownBySession.has(declared) ? declared : null;
  }
  const absolute = path.isAbsolute(declared) ? path.resolve(declared) : null;
  if (absolute !== null) {
    return knownByPath.get(absolute)?.sessionId ?? null;
  }
  // A relative or path-like value may not establish ancestry by basename:
  // another directory's file can share the stem.
  return null;
}

/**
 * A worker file may be stored under a directory named after its parent session
 * stamp (`<stamp>.jsonl` beside `<stamp>/`). That location is bounded metadata,
 * not a title or timestamp identity, and is enough to refuse promoting a worker
 * whose own header omits `parentSession`.
 */
export async function isNestedSessionLocation(
  tree: NativeTree,
  filePath: string,
  allowedRoots: readonly string[],
  isWin: boolean,
): Promise<boolean> {
  const directory = path.dirname(filePath);
  const parent = path.dirname(directory);
  if (path.resolve(parent) === path.resolve(directory)) return false;
  const sibling = path.join(parent, `${path.basename(directory)}.jsonl`);
  if (!isInsideAllowedRoots(sibling, allowedRoots, isWin)) return false;
  const info = await tree.stat(sibling);
  return info.kind === "ok" && info.stat.isFile();
}

/**
 * Recovers one requested root and then follows evidenced spawn edges. The root
 * comes from host-supplied selection or an explicit local path; a title,
 * workspace folder or timing heuristic is never used as identity.
 */
async function collectSelectedTree(args: {
  consent: ConsentRecord;
  selection: SessionSelection;
  clock: () => Date;
  platform: NodeJS.Platform;
  limits: DiscoveryLimits;
  signal: AbortSignal | undefined;
  tree: NativeTree;
  nativeIngress: NativeIngressApi;
  registry: Set<ReadSource>;
  guard: ReadGuard | undefined;
}): Promise<Discovery> {
  const {
    consent,
    selection,
    clock,
    limits,
    signal,
    tree,
    nativeIngress,
    registry,
    guard,
  } = args;
  const isWin = args.platform === "win32";
  const allowedRoots = consent.allowedSourceRoots;
  const sourceBudget = DEFAULT_LIMITS.sourceBytes;
  const maxTreeMembers = Math.max(
    1,
    Math.min(MAX_AGENT_DESCENDANTS, limits.maxChildFiles, DEFAULT_LIMITS.nodes),
  );
  let bytesRead = 0;

  const closeDropped = async (handle: ReadSource): Promise<void> => {
    registry.delete(handle);
    await handle.close().catch(() => undefined);
  };

  const parseOptions = (
    maxBytes: number,
  ): {
    signal: AbortSignal | undefined;
    lineBytes: number;
    maxCallsPerFile: number;
    maxCandidateBytes: number;
    remainingTotalBytes: number;
  } => ({
    signal,
    lineBytes: DEFAULT_LIMITS.lineBytes,
    maxCallsPerFile: limits.maxCallsPerFile,
    maxCandidateBytes: Math.min(maxBytes, limits.maxCandidateBytes),
    remainingTotalBytes: Math.max(0, sourceBudget - bytesRead),
  });

  const agentRecordRoots = consent.allowedAgentRecordRoots ?? [];
  const agentRecords = await readAgentRecords(agentRecordRoots, {
    signal,
    guard,
    maxDirectories: MAX_AGENT_RECORD_DIRECTORIES,
    maxRecords: MAX_AGENT_RECORDS,
    maxRecordBytes: 65_536,
    nativeIngress,
  });

  const declaredAgentId =
    selection.kind === "host" ? (selection.agentId ?? null) : null;
  const root = await (async (): Promise<
    | {
        kind: "ok";
        known: KnownSession;
        candidate: ParsedCandidate;
        skippedRows: number;
      }
    | {
        kind: "refused";
        result:
          | {
              state: "unavailable-session";
              agentRecords?: Exclude<AgentRecordAccess, "read">;
            }
          | { state: "ambiguous-session"; candidates: number }
          | { state: "child-session" }
          | { state: "source-too-large" };
      }
  > => {
    const selectedFile =
      selection.kind === "explicit"
        ? selection.absolutePath
        : selection.sessionFile;
    const declaredId =
      selection.kind === "host" ? (selection.sessionId ?? null) : null;

    let record: AgentRecord | null = null;
    const hasDirectSelection =
      selectedFile !== undefined || declaredId !== null;
    if (declaredAgentId !== null) {
      const matches =
        agentRecordRoots.length === 0
          ? []
          : agentRecords.records.filter(
              (candidate) => candidate.id === declaredAgentId,
            );
      if (matches.length > 1) {
        return {
          kind: "refused",
          result: { state: "ambiguous-session", candidates: matches.length },
        };
      }
      record = matches[0] ?? null;
      // An agent-record root that was not consented is not an identity
      // failure when the host also supplied a direct file or session id.
      if (record === null && !hasDirectSelection) {
        return {
          kind: "refused",
          result: {
            state: "unavailable-session",
            ...(agentRecords.access === "read"
              ? {}
              : { agentRecords: agentRecords.access }),
          },
        };
      }
      if (record) {
        if (declaredId !== null && declaredId !== record.sessionId) {
          return {
            kind: "refused",
            result: { state: "ambiguous-session", candidates: 2 },
          };
        }
        if (record.parentAgentId !== null) {
          return { kind: "refused", result: { state: "child-session" } };
        }
      }
    }
    const sessionId = record?.sessionId ?? declaredId;

    let filePath: string | null = null;
    let handle: ReadSource | null = null;
    let openedStat: Stats | null = null;
    if (selectedFile !== undefined) {
      const opened = await openChosenFile(
        tree,
        selectedFile,
        allowedRoots,
        isWin,
      );
      if (opened === null) {
        return { kind: "refused", result: { state: "unavailable-session" } };
      }
      filePath = opened.filePath;
      handle = opened.handle;
      openedStat = opened.stat;
    } else if (sessionId !== null) {
      const found = await findAgentSessionFiles(
        tree,
        new Set([sessionId]),
        allowedRoots,
        isWin,
        signal,
      );
      if (found.ambiguousIds.has(sessionId) || found.truncated) {
        return {
          kind: "refused",
          result: { state: "ambiguous-session", candidates: 2 },
        };
      }
      const opened = found.files.get(sessionId);
      if (opened) {
        filePath = opened.filePath;
        handle = opened.handle;
      }
    }
    const nestedLocation =
      filePath !== null
        ? await isNestedSessionLocation(tree, filePath, allowedRoots, isWin)
        : false;
    if (nestedLocation) {
      if (handle) await handle.close().catch(() => undefined);
      return { kind: "refused", result: { state: "child-session" } };
    }
    if (handle === null || filePath === null) {
      return { kind: "refused", result: { state: "unavailable-session" } };
    }
    registry.add(handle);
    const stat =
      openedStat ??
      (await handle.stat().catch((error) => {
        rethrowConsentRevoked(error);
        return null;
      }));
    if (!stat || !stat.isFile()) {
      await closeDropped(handle);
      return { kind: "refused", result: { state: "unavailable-session" } };
    }
    const header = await readSessionHeader(handle).catch((error) => {
      rethrowConsentRevoked(error);
      return null;
    });
    if (header === null) {
      await closeDropped(handle);
      return { kind: "refused", result: { state: "unavailable-session" } };
    }
    if (sessionId !== null && header.id !== sessionId) {
      await closeDropped(handle);
      return {
        kind: "refused",
        result: { state: "ambiguous-session", candidates: 2 },
      };
    }
    if (header.parentSession !== null) {
      await closeDropped(handle);
      return { kind: "refused", result: { state: "child-session" } };
    }
    if (record === null && agentRecordRoots.length > 0) {
      const bySession = agentRecords.records.filter(
        (candidate) => candidate.sessionId === header.id,
      );
      if (bySession.length > 1) {
        await closeDropped(handle);
        return {
          kind: "refused",
          result: { state: "ambiguous-session", candidates: bySession.length },
        };
      }
      const boundRecord = bySession[0] ?? null;
      if (boundRecord && boundRecord.parentAgentId !== null) {
        await closeDropped(handle);
        return { kind: "refused", result: { state: "child-session" } };
      }
    }
    if (stat.size > sourceBudget) {
      await closeDropped(handle);
      return { kind: "refused", result: { state: "source-too-large" } };
    }
    const parsed = await parseCandidateFile(
      filePath,
      handle,
      parseOptions(limits.maxCandidateBytes),
    );
    if (
      parsed.kind !== "parsed" ||
      parsed.candidate.sessionIdentity === null ||
      parsed.candidate.sessionIdentity !== header.id
    ) {
      await closeDropped(handle);
      return { kind: "refused", result: { state: "unavailable-session" } };
    }
    bytesRead += parsed.bytes;
    if (bytesRead > sourceBudget) {
      await closeDropped(handle);
      return { kind: "refused", result: { state: "unavailable-session" } };
    }
    return {
      kind: "ok",
      known: {
        sessionId: header.id,
        filePath: path.resolve(filePath),
        handle,
        stat,
        origin: header.origin,
        parentSession: header.parentSession,
        parentSessionId: null,
        edge: "root",
      },
      candidate: parsed.candidate,
      skippedRows: parsed.skippedRows,
    };
  })();

  if (root.kind === "refused") return root.result;

  const mainSessionId = root.known.sessionId;
  const rootRecord =
    agentRecords.records.find(
      (candidate) => candidate.sessionId === mainSessionId,
    ) ?? null;
  if (rootRecord && rootRecord.parentAgentId !== null) {
    return { state: "child-session" };
  }

  const knownBySession = new Map<string, KnownSession>([
    [mainSessionId, root.known],
  ]);
  const knownByPath = new Map<string, KnownSession>([
    [root.known.filePath, root.known],
  ]);
  const gaps: GapSession[] = [];
  const gapIds = new Set<string>();
  let truncatedBranches = 0;
  let ambiguous = 0;
  let headerTruncated = false;

  const addGap = (gap: GapSession): void => {
    if (gap.sessionId === mainSessionId || gapIds.has(gap.sessionId)) return;
    gapIds.add(gap.sessionId);
    gaps.push(gap);
  };
  const quarantineDescendants = async (
    parentSessionId: string,
  ): Promise<void> => {
    const queue = [parentSessionId];
    const visited = new Set<string>();
    while (queue.length > 0) {
      const parent = queue.shift();
      if (parent === undefined || visited.has(parent)) continue;
      visited.add(parent);
      const children = [...knownBySession.values()].filter(
        (known) => known.parentSessionId === parent,
      );
      for (const child of children) {
        if (child.sessionId === mainSessionId) continue;
        quarantinedSessionIds.add(child.sessionId);
        queue.push(child.sessionId);
        knownBySession.delete(child.sessionId);
        knownByPath.delete(child.filePath);
        await closeDropped(child.handle);
        addGap({
          sessionId: child.sessionId,
          parentSessionId: parent,
          edge: child.edge === "agent-record" ? "agent-record" : "header-link",
          state: "unavailable",
        });
        truncatedBranches += 1;
      }
    }
  };
  const quarantinedSessionIds = new Set<string>();

  // An agent of another host whose session AGS cannot read still has a place
  // in the tree: its own ID stands in for the session, and the provider check
  // below marks it as a member that cannot be read.
  const treeAgents: readonly AgentRecord[] = [
    ...agentRecords.records,
    ...agentRecords.unreadable.map((agent) => ({
      ...agent,
      sessionId: agent.id,
    })),
  ];
  const recordParents = new Map<string, Set<string | null>>();
  for (const record of treeAgents) {
    const parents =
      recordParents.get(record.sessionId) ?? new Set<string | null>();
    parents.add(record.parentAgentId);
    recordParents.set(record.sessionId, parents);
  }
  for (const [sessionId, parents] of recordParents) {
    if (parents.size > 1) {
      quarantinedSessionIds.add(sessionId);
      ambiguous += 1;
    }
  }
  // 1. Follow host agent-record edges recursively when the root has a record.
  const byParentAgent = new Map<string, AgentRecord[]>();
  const sessionIdsByAgent = new Map<string, Set<string>>();
  for (const record of treeAgents) {
    const ids = sessionIdsByAgent.get(record.id) ?? new Set<string>();
    ids.add(record.sessionId);
    sessionIdsByAgent.set(record.id, ids);
    if (record.parentAgentId === null) continue;
    const siblings = byParentAgent.get(record.parentAgentId) ?? [];
    siblings.push(record);
    byParentAgent.set(record.parentAgentId, siblings);
  }
  for (const siblings of byParentAgent.values()) {
    siblings.sort((left, right) => left.id.localeCompare(right.id));
  }
  if (rootRecord && sessionIdsByAgent.get(rootRecord.id)?.size !== 1) {
    truncatedBranches += 1;
  }

  const agentQueue: Array<{
    record: AgentRecord;
    parentSessionId: string;
    parentAgentId: string;
    depth: number;
  }> = [];
  const seenAgents = new Set<string>(
    rootRecord === null ? [] : [rootRecord.id],
  );
  if (rootRecord) {
    for (const child of byParentAgent.get(rootRecord.id) ?? []) {
      if (seenAgents.has(child.id)) {
        truncatedBranches += 1;
        continue;
      }
      if (agentQueue.length >= maxTreeMembers) {
        truncatedBranches += 1;
        break;
      }
      seenAgents.add(child.id);
      agentQueue.push({
        record: child,
        parentSessionId: mainSessionId,
        parentAgentId: rootRecord.id,
        depth: 1,
      });
    }
  } else if (declaredAgentId !== null) {
    // The host named an agent with no record of its own. Agents that name it
    // as their parent may still be helpers of this session, so they are known
    // but cannot be followed.
    truncatedBranches += (byParentAgent.get(declaredAgentId) ?? []).length;
  }

  // Expand the whole recorded lineage before opening any file, so a
  // grandchild record is never mistaken for a header-only child.
  for (let index = 0; index < agentQueue.length; index += 1) {
    const item = agentQueue[index];
    if (!item) continue;
    const children = byParentAgent.get(item.record.id) ?? [];
    if (children.length === 0) continue;
    if (item.depth >= MAX_AGENT_DEPTH) {
      truncatedBranches += children.length;
      continue;
    }
    for (const child of children) {
      if (seenAgents.has(child.id)) {
        truncatedBranches += 1;
        continue;
      }
      if (agentQueue.length >= maxTreeMembers) {
        truncatedBranches += 1;
        continue;
      }
      seenAgents.add(child.id);
      agentQueue.push({
        record: child,
        parentSessionId: item.record.sessionId,
        parentAgentId: item.record.id,
        depth: item.depth + 1,
      });
    }
  }

  const agentSessionIds = new Set<string>();
  for (const item of agentQueue) agentSessionIds.add(item.record.sessionId);
  const agentFiles = await findAgentSessionFiles(
    tree,
    agentSessionIds,
    allowedRoots,
    isWin,
    signal,
  );
  headerTruncated ||= agentFiles.truncated;

  for (const item of agentQueue) {
    throwIfAborted(signal);
    const record = item.record;
    if (record.sessionId === mainSessionId) {
      truncatedBranches += 1;
      continue;
    }
    if (knownBySession.has(record.sessionId) || gapIds.has(record.sessionId)) {
      if (record.parentAgentId !== item.parentAgentId) {
        ambiguous += 1;
      }
      continue;
    }
    const children = byParentAgent.get(record.id) ?? [];
    if (quarantinedSessionIds.has(record.sessionId)) {
      addGap({
        sessionId: record.sessionId,
        parentSessionId: item.parentSessionId,
        edge: "agent-record",
        state: "unavailable",
      });
      truncatedBranches += children.length;
      continue;
    }
    if (quarantinedSessionIds.has(item.parentSessionId)) {
      quarantinedSessionIds.add(record.sessionId);
      addGap({
        sessionId: record.sessionId,
        parentSessionId: item.parentSessionId,
        edge: "agent-record",
        state: "unavailable",
      });
      truncatedBranches += 1 + children.length;
      continue;
    }
    if (
      record.provider !== SUPPORTED_HOST_SESSION_PROVIDER ||
      sessionIdsByAgent.get(record.id)?.size !== 1
    ) {
      quarantinedSessionIds.add(record.sessionId);
      addGap({
        sessionId: record.sessionId,
        parentSessionId: item.parentSessionId,
        edge: "agent-record",
        state: "unavailable",
      });
      truncatedBranches += children.length;
      continue;
    }
    if (agentFiles.ambiguousIds.has(record.sessionId)) {
      quarantinedSessionIds.add(record.sessionId);
      ambiguous += 1;
      addGap({
        sessionId: record.sessionId,
        parentSessionId: item.parentSessionId,
        edge: "agent-record",
        state: "unavailable",
      });
      truncatedBranches += children.length;
      continue;
    }
    const opened = agentFiles.files.get(record.sessionId);
    if (!opened) {
      quarantinedSessionIds.add(record.sessionId);
      addGap({
        sessionId: record.sessionId,
        parentSessionId: item.parentSessionId,
        edge: "agent-record",
        state: "missing",
      });
      truncatedBranches += children.length;
      continue;
    }
    if (knownByPath.has(path.resolve(opened.filePath))) {
      await closeDropped(opened.handle);
      continue;
    }
    const stat = await opened.handle.stat().catch((error) => {
      rethrowConsentRevoked(error);
      return null;
    });
    const header = await readSessionHeader(opened.handle).catch((error) => {
      rethrowConsentRevoked(error);
      return null;
    });
    if (!stat || !stat.isFile() || header === null) {
      quarantinedSessionIds.add(record.sessionId);
      await closeDropped(opened.handle);
      addGap({
        sessionId: record.sessionId,
        parentSessionId: item.parentSessionId,
        edge: "agent-record",
        state: "unavailable",
      });
      truncatedBranches += children.length;
      continue;
    }
    if (header.id !== record.sessionId) {
      quarantinedSessionIds.add(record.sessionId);
      await closeDropped(opened.handle);
      addGap({
        sessionId: record.sessionId,
        parentSessionId: item.parentSessionId,
        edge: "agent-record",
        state: "unavailable",
      });
      truncatedBranches += children.length;
      continue;
    }
    if (header.parentSession !== null) {
      const declaredParent = await headerMatchesParent(
        header.parentSession,
        knownBySession,
        knownByPath,
      );
      if (declaredParent !== item.parentSessionId) {
        quarantinedSessionIds.add(record.sessionId);
        await closeDropped(opened.handle);
        addGap({
          sessionId: record.sessionId,
          parentSessionId: item.parentSessionId,
          edge: "agent-record",
          state: "unavailable",
        });
        ambiguous += 1;
        truncatedBranches += children.length;
        continue;
      }
    }
    if (knownBySession.size >= maxTreeMembers) {
      quarantinedSessionIds.add(record.sessionId);
      await closeDropped(opened.handle);
      truncatedBranches += 1 + children.length;
      continue;
    }
    registry.add(opened.handle);
    const known: KnownSession = {
      sessionId: header.id,
      filePath: path.resolve(opened.filePath),
      handle: opened.handle,
      stat,
      origin: header.origin,
      parentSession: header.parentSession,
      parentSessionId: item.parentSessionId,
      edge: "agent-record",
    };
    knownBySession.set(header.id, known);
    knownByPath.set(known.filePath, known);
  }

  // 2. Follow declared parent headers from known members, including nested
  // reviewers and background workers that have no agent record.
  const scannedDirs = new Set<string>();
  const seenHeaderPaths = new Set<string>();
  const dirQueue: string[] = [];
  const queueDirsFor = (known: KnownSession): void => {
    const dir = path.dirname(known.filePath);
    const stem = path.basename(known.filePath, ".jsonl");
    for (const candidate of [
      dir,
      path.join(dir, stem),
      path.join(dir, known.sessionId),
    ]) {
      if (
        isSafeSelectionPath(candidate, allowedRoots, isWin) &&
        !scannedDirs.has(candidate)
      ) {
        dirQueue.push(candidate);
      }
    }
  };
  for (const known of knownBySession.values()) queueDirsFor(known);

  while (dirQueue.length > 0) {
    throwIfAborted(signal);
    const dir = dirQueue.shift();
    if (dir === undefined || scannedDirs.has(dir)) continue;
    scannedDirs.add(dir);
    const entries = await tree.readDirectory(dir, MAX_AGENT_SESSION_ENTRIES);
    if (entries === null) {
      headerTruncated = true;
      truncatedBranches += 1;
      continue;
    }
    for (const entry of entries) {
      throwIfAborted(signal);
      if (!entry.isFile() || entry.isSymbolicLink()) continue;
      if (!entry.name.endsWith(".jsonl")) continue;
      const filePath = path.resolve(path.join(dir, entry.name));
      const headerFileSessionId = AGENT_SESSION_SUFFIX.exec(entry.name)?.[1];
      if (
        seenHeaderPaths.has(filePath) ||
        knownByPath.has(filePath) ||
        (headerFileSessionId !== undefined &&
          quarantinedSessionIds.has(headerFileSessionId))
      )
        continue;
      if (knownBySession.size >= maxTreeMembers) {
        headerTruncated = true;
        truncatedBranches += 1;
        break;
      }
      const handle = await tree.openFile(filePath).catch((error) => {
        rethrowConsentRevoked(error);
        return null;
      });
      if (handle === null) {
        headerTruncated = true;
        truncatedBranches += 1;
        continue;
      }
      const header = await readSessionHeader(handle).catch((error) => {
        rethrowConsentRevoked(error);
        return null;
      });
      if (header === null) {
        await handle.close().catch(() => undefined);
        continue;
      }
      if (quarantinedSessionIds.has(header.id) || gapIds.has(header.id)) {
        await handle.close().catch(() => undefined);
        continue;
      }
      const existing = knownBySession.get(header.id);
      if (existing) {
        await handle.close().catch(() => undefined);
        if (existing.filePath === filePath) continue;
        if (existing.edge === "root") {
          return { state: "ambiguous-session", candidates: 2 };
        }
        quarantinedSessionIds.add(header.id);
        ambiguous += 1;
        headerTruncated = true;
        await closeDropped(existing.handle);
        knownBySession.delete(header.id);
        knownByPath.delete(existing.filePath);
        if (existing.parentSessionId !== null) {
          addGap({
            sessionId: header.id,
            parentSessionId: existing.parentSessionId,
            edge: existing.edge,
            state: "unavailable",
          });
        }
        await quarantineDescendants(header.id);
        truncatedBranches += 1;
        continue;
      }
      const parentSessionId = await headerMatchesParent(
        header.parentSession,
        knownBySession,
        knownByPath,
      );
      if (parentSessionId === null) {
        await handle.close().catch(() => undefined);
        continue;
      }
      const stat = await handle.stat().catch((error) => {
        rethrowConsentRevoked(error);
        return null;
      });
      if (!stat || !stat.isFile()) {
        await handle.close().catch(() => undefined);
        headerTruncated = true;
        truncatedBranches += 1;
        continue;
      }
      registry.add(handle);
      const known: KnownSession = {
        sessionId: header.id,
        filePath,
        handle,
        stat,
        origin: header.origin,
        parentSession: header.parentSession,
        parentSessionId,
        edge: "header-link",
      };
      knownBySession.set(header.id, known);
      knownByPath.set(filePath, known);
      queueDirsFor(known);
    }
  }

  for (const [sessionId, opened] of agentFiles.files) {
    if (knownBySession.get(sessionId)?.handle === opened.handle) continue;
    await closeDropped(opened.handle);
  }
  agentFiles.files.clear();

  // 3. Build one roster ordered from main downward; gaps stay visible.
  const orderedKnown: KnownSession[] = [];
  const seenOrdered = new Set<string>();
  const orderQueue = [mainSessionId];
  while (orderQueue.length > 0) {
    const id = orderQueue.shift();
    if (id === undefined || seenOrdered.has(id)) continue;
    seenOrdered.add(id);
    const known = knownBySession.get(id);
    if (known) orderedKnown.push(known);
    const children = [...knownBySession.values()]
      .filter((candidate) => candidate.parentSessionId === id)
      .sort((left, right) => left.sessionId.localeCompare(right.sessionId));
    for (const child of children) orderQueue.push(child.sessionId);
  }
  for (const known of [...knownBySession.values()]) {
    if (seenOrdered.has(known.sessionId)) continue;
    quarantinedSessionIds.add(known.sessionId);
    knownBySession.delete(known.sessionId);
    knownByPath.delete(known.filePath);
    await closeDropped(known.handle);
    headerTruncated = true;
    truncatedBranches += 1;
  }
  const orderedGaps: GapSession[] = [];
  const reachableSessions = new Set(seenOrdered);
  const pendingGaps = gaps
    .filter((gap) => !knownBySession.has(gap.sessionId))
    .sort((left, right) => left.sessionId.localeCompare(right.sessionId));
  while (pendingGaps.length > 0) {
    let progressed = false;
    for (let index = pendingGaps.length - 1; index >= 0; index -= 1) {
      const gap = pendingGaps[index];
      if (!gap || !reachableSessions.has(gap.parentSessionId)) continue;
      orderedGaps.push(gap);
      reachableSessions.add(gap.sessionId);
      pendingGaps.splice(index, 1);
      progressed = true;
    }
    if (!progressed) {
      truncatedBranches += pendingGaps.length;
      headerTruncated = true;
      break;
    }
  }

  const hostId = "local";
  const mainNode = {
    key: { hostId, sessionId: mainSessionId },
    parent: null,
    disposition: "local-allowed" as const,
    label: null,
    state: "readable" as const,
    absolutePath: root.known.filePath,
  };
  const nodes: CollectionNode[] = [mainNode];
  const manifestNodes: LocalManifest["nodes"] = [
    {
      key: mainNode.key,
      parent: null,
      disposition: "local-allowed",
      source: { format: "omp", absolutePath: root.known.filePath },
    },
  ];
  for (const known of orderedKnown) {
    if (known.sessionId === mainSessionId) continue;
    if (
      known.parentSessionId === null ||
      !seenOrdered.has(known.parentSessionId)
    ) {
      throw new RetrospectiveError(
        "UNSAFE_SESSION_LINEAGE",
        "Readable session is not linked to the selected root",
      );
    }
    const parentSessionId = known.parentSessionId;
    const node: CollectionNode = {
      key: { hostId, sessionId: known.sessionId },
      parent: { hostId, sessionId: parentSessionId },
      disposition: "local-allowed",
      label: null,
      state: "readable",
      absolutePath: known.filePath,
    };
    nodes.push(node);
    manifestNodes.push({
      key: node.key,
      parent: node.parent,
      disposition: node.disposition,
      source: { format: "omp", absolutePath: known.filePath },
    });
  }
  for (const gap of orderedGaps) {
    const parentSessionId = gap.parentSessionId;
    const disposition =
      gap.state === "restricted"
        ? ("restricted" as const)
        : ("unavailable" as const);
    const node: CollectionNode = {
      key: { hostId, sessionId: gap.sessionId },
      parent: { hostId, sessionId: parentSessionId },
      disposition,
      label: null,
      state: gap.state,
      absolutePath: null,
    };
    nodes.push(node);
    manifestNodes.push({
      key: node.key,
      parent: node.parent,
      disposition,
      source: null,
    });
  }

  const readableCount = nodes.filter(
    (node) => node.state === "readable",
  ).length;
  const countState = (state: CollectionNodeState): number =>
    nodes.filter((node) => node.state === state).length;
  type EdgeCounts = { linked: number; read: number };
  type SettledChildren = Record<SpawnEdge, EdgeCounts>;
  const settledChildrenByParent = new Map<string, SettledChildren>();
  const childrenForParent = (parentSessionId: string): SettledChildren => {
    let children = settledChildrenByParent.get(parentSessionId);
    if (!children) {
      children = {
        "agent-record": { linked: 0, read: 0 },
        "header-link": { linked: 0, read: 0 },
      };
      settledChildrenByParent.set(parentSessionId, children);
    }
    return children;
  };
  for (const known of orderedKnown) {
    if (known.parentSessionId === null || known.edge === "root") continue;
    const edgeCounts = childrenForParent(known.parentSessionId)[known.edge];
    edgeCounts.linked += 1;
    edgeCounts.read += 1;
  }
  for (const gap of orderedGaps) {
    childrenForParent(gap.parentSessionId)[gap.edge].linked += 1;
  }

  let taskRead = 0;
  let hostRead = 0;
  let knownHostIdentities = 0;
  let headerLinked = 0;
  for (const children of settledChildrenByParent.values()) {
    taskRead += children["header-link"].read;
    headerLinked += children["header-link"].linked;
    hostRead += children["agent-record"].read;
    knownHostIdentities += children["agent-record"].linked;
  }
  const launchCandidates = new Map<string, ParsedCandidate>([
    [mainSessionId, root.candidate],
  ]);
  let launchDataComplete = root.skippedRows === 0;
  let skippedRows = root.skippedRows;
  for (const known of orderedKnown) {
    if (known === root.known) continue;
    const parsed = await parseCandidateFile(
      known.filePath,
      known.handle,
      parseOptions(limits.maxCandidateBytes),
    );
    skippedRows += parsed.skippedRows ?? 0;
    if (parsed.skippedRows !== 0) launchDataComplete = false;
    if (
      parsed.kind !== "parsed" ||
      parsed.candidate.sessionId !== known.sessionId
    ) {
      launchDataComplete = false;
      continue;
    }
    bytesRead += parsed.bytes;
    if (bytesRead > sourceBudget) {
      launchDataComplete = false;
      break;
    }
    launchCandidates.set(known.sessionId, parsed.candidate);
  }
  let observedHostCreated = 0;
  let taskCreated = 0;
  let hostUnresolved = 0;
  let taskUnresolved = 0;
  for (const parent of orderedKnown) {
    const candidate = launchCandidates.get(parent.sessionId);
    if (!candidate) {
      launchDataComplete = false;
      continue;
    }
    observedHostCreated += candidate.hostAgentsCreatedCount;
    taskCreated += candidate.taskAgentsCreatedCount;
    const children = settledChildrenByParent.get(parent.sessionId);
    const taskLinked = children?.["header-link"].linked ?? 0;
    const hostLinked = children?.["agent-record"].linked ?? 0;
    taskUnresolved += Math.max(
      0,
      candidate.taskAgentsCreatedCount - taskLinked,
    );
    hostUnresolved += Math.max(
      0,
      candidate.hostAgentsCreatedCount - hostLinked,
    );
  }
  const hostCreated = Math.max(knownHostIdentities, observedHostCreated);
  const unlinked = taskUnresolved + hostUnresolved;
  const selectionKind =
    selection.kind === "explicit" ? "explicit-local" : "host-provided";
  // Complete enumeration means every known spawn edge was followed. A known
  // member may still be missing or unreadable: that is a read gap, not an
  // enumeration gap, and stays visible as `readable < expected`.
  const completeEnumeration =
    !headerTruncated &&
    agentRecords.gaps === 0 &&
    !agentRecords.truncated &&
    ambiguous === 0 &&
    truncatedBranches === 0 &&
    launchDataComplete &&
    taskUnresolved === 0 &&
    hostUnresolved === 0 &&
    (hostCreated === 0 || agentRecords.records.length > 0);
  const source: CollectionCoverage["source"] =
    rootRecord !== null
      ? "agent-records"
      : headerLinked > 0
        ? "header-links"
        : root.candidate.taskAgentsCreatedCount > 0
          ? "call-count"
          : "none";
  const coverage: CollectionCoverage = {
    enumeration: completeEnumeration ? "complete" : "partial",
    expected: nodes.length,
    readable: readableCount,
    missing: countState("missing"),
    restricted: countState("restricted"),
    unavailable: countState("unavailable"),
    ambiguous,
    truncatedBranches,
    source,
    selection: selectionKind,
  };

  const lastSubId = root.candidate.lastSubstantiveEventId ?? mainSessionId;
  const checkpointId = crypto
    .createHash("sha256")
    .update(`${EVIDENCE_SEMANTICS_REVISION}:${mainSessionId}:${lastSubId}`)
    .digest("hex")
    .slice(0, 32);
  const manifest: LocalManifest = {
    schemaVersion: 1,
    provenance: selection.kind === "explicit" ? "user-supplied" : "host-local",
    main: { hostId, sessionId: mainSessionId },
    checkpointId,
    cutoff: clock().toISOString(),
    nodes: manifestNodes,
  };
  localManifestSchema.parse(manifest);

  const childKnown = orderedKnown.filter(
    (known) => known.sessionId !== mainSessionId,
  );
  childKnown.sort((left, right) => left.filePath.localeCompare(right.filePath));
  const sourceHandles = new Map<string, ReadSource>([
    [root.known.filePath, root.known.handle],
  ]);
  const childSessions = childKnown.map((known) => {
    sourceHandles.set(known.filePath, known.handle);
    return {
      absolutePath: known.filePath,
      sessionId: known.sessionId,
      size: known.stat.size,
      mtimeMs: known.stat.mtimeMs,
      origin: known.origin,
    };
  });

  return {
    state: "bound",
    manifest,
    mainFile: root.known.filePath,
    childFiles: childKnown.map((known) => known.filePath),
    childSessions,
    mainOrigin: root.known.origin,
    createdAgentsCount: taskCreated + hostCreated,
    taskAgentsCreatedCount: taskCreated,
    hostAgentsCreatedCount: hostCreated,
    taskAgentsReadCount: taskRead,
    hostAgentsReadCount: hostRead,
    skippedRows,
    hostAgentsSource: rootRecord === null ? "call-count" : "agent-records",
    sourceHandles,
    agentRecordAccess: agentRecords.access,
    hostAgentsTruncated: !completeEnumeration || headerTruncated,
    unlinkedAgents: unlinked,
    rootVerification: "unverified-root",
    nodes,
    coverage,
  };
}

async function collectWithDefaults(
  consent: ConsentRecord,
  observation: ServerObservation,
  clock: () => Date,
  platform: NodeJS.Platform,
  limits: Partial<DiscoveryLimits> | undefined,
  signal: AbortSignal | undefined,
  tree: NativeTree,
  nativeIngress: NativeIngressApi,
  sourceHandleRegistry: Set<ReadSource>,
  guard: ReadGuard | undefined,
): Promise<Discovery> {
  throwIfAborted(signal);
  if (
    !consent ||
    !Array.isArray(consent.allowedSourceRoots) ||
    consent.allowedSourceRoots.length === 0 ||
    !observation ||
    typeof observation.workspace !== "string" ||
    observation.selection === undefined
  ) {
    return { state: "no-evidence" };
  }
  return collectSelectedTree({
    consent,
    selection: observation.selection,
    clock,
    platform,
    limits: { ...DEFAULT_DISCOVERY_LIMITS, ...(limits ?? {}) },
    signal,
    tree,
    nativeIngress,
    registry: sourceHandleRegistry,
    guard,
  });
}

export async function discoverSession(
  consent: ConsentRecord,
  observation: ServerObservation,
  clock: () => Date = () => new Date(),
  platform: NodeJS.Platform = process.platform,
  limits?: Partial<DiscoveryLimits>,
  signal?: AbortSignal,
  sourceHandleRegistry?: Set<ReadSource>,
  guard?: ReadGuard,
): Promise<Discovery> {
  throwIfAborted(signal);
  if (
    !consent ||
    !Array.isArray(consent.allowedSourceRoots) ||
    consent.allowedSourceRoots.length === 0 ||
    !observation ||
    typeof observation.workspace !== "string"
  ) {
    return { state: "no-evidence" };
  }
  const loaded = await loadNativeIngress();
  if (loaded.state !== "available") {
    throw new RetrospectiveError(loaded.code, loaded.message);
  }
  const isWin = platform === "win32";
  const tree = new NativeTree(
    loaded.api,
    consent.allowedSourceRoots,
    isWin,
    signal,
    guard,
  );
  const localSources = new Set<ReadSource>();
  let completed = false;
  try {
    const result = await collectWithDefaults(
      consent,
      observation,
      clock,
      platform,
      limits,
      signal,
      tree,
      loaded.api,
      localSources,
      guard,
    );
    await guard?.();
    const retained =
      result.state === "bound"
        ? new Set(result.sourceHandles.values())
        : new Set<ReadSource>();
    for (const source of localSources) {
      if (retained.has(source) && sourceHandleRegistry) {
        sourceHandleRegistry.add(source);
      } else {
        await source.close().catch(() => undefined);
      }
    }
    completed = true;
    if (result.state === "bound" && !sourceHandleRegistry) {
      return { ...result, sourceHandles: new Map() };
    }
    return result;
  } finally {
    if (!completed) {
      await Promise.all(
        [...localSources].map((source) =>
          source.close().catch(() => undefined),
        ),
      );
    }
    await tree.close();
  }
}
