import path from "node:path";
import { z } from "zod";
import { RetrospectiveError } from "./errors";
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

/** The host whose sessions AGS reads; other providers' sessions are not read. */
export const SUPPORTED_HOST_SESSION_PROVIDER = "omp";

export type AgentRecord = {
  readonly id: string;
  readonly provider: string;
  readonly sessionId: string;
  readonly parentAgentId: string | null;
};

/**
 * An agent of another host whose session AGS cannot read; its session name is
 * dropped, because AGS never opens that session.
 */
export type UnreadableAgentRecord = Omit<AgentRecord, "sessionId">;

/** A record while reading; a null session ID means AGS cannot read it. */
type ReadAgentRecord = Omit<AgentRecord, "sessionId"> & {
  readonly sessionId: string | null;
};

export type AgentRecordRead = {
  readonly records: readonly AgentRecord[];
  readonly unreadable: readonly UnreadableAgentRecord[];
  readonly directoriesRead: number;
  readonly recordsRead: number;
  readonly entriesVisited: number;
  readonly gaps: number;
  readonly truncated: boolean;
};

export type AgentRecordReadOptions = {
  readonly signal?: AbortSignal;
  readonly maxDirectories?: number;
  readonly maxRecords?: number;
  readonly maxRecordBytes?: number;
  readonly maxEntries?: number;
  readonly nativeIngress?: NativeIngressApi;
  readonly guard?: ReadGuard;
};
const AGENT_ID = /^[A-Za-z0-9-]{8,128}$/;
const PROVIDER = /^[A-Za-z0-9._-]{1,32}$/;
const DEFAULT_MAX_DIRECTORIES = 4_096;
const DEFAULT_MAX_RECORDS = 20_000;
const DEFAULT_MAX_RECORD_BYTES = 65_536;
const DIRECTORY_BATCH_SIZE = 64;

const agentRecordSchema = z.object({
  id: z.string().regex(AGENT_ID),
  provider: z.string().regex(PROVIDER),
  persistence: z.unknown().optional(),
  labels: z.record(z.string(), z.unknown()),
});

/** The session ID only when the record names it in a form AGS can open. */
function usableSessionId(persistence: unknown): string | null {
  if (typeof persistence !== "object" || persistence === null) return null;
  const sessionId = (persistence as Record<string, unknown>)["sessionId"];
  return typeof sessionId === "string" && AGENT_ID.test(sessionId)
    ? sessionId
    : null;
}

function parseRecord(raw: string, expectedId: string): ReadAgentRecord | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = agentRecordSchema.safeParse(value);
  if (!parsed.success || parsed.data.id !== expectedId) return null;
  const parent = parsed.data.labels["paseo.parent-agent-id"];
  if (parent !== undefined && (typeof parent !== "string" || !AGENT_ID.test(parent))) {
    return null;
  }
  const id = parsed.data.id;
  const provider = parsed.data.provider;
  const parentAgentId = typeof parent === "string" ? parent : null;
  const sessionId = usableSessionId(parsed.data.persistence);
  // A session of another host is never read, so any other name is no gap.
  // An OMP record without a usable session may belong to this session instead.
  if (sessionId === null && provider === SUPPORTED_HOST_SESSION_PROVIDER) {
    return null;
  }
  return { id, provider, sessionId, parentAgentId };
}


function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new RetrospectiveError("ABORTED", "Agent record scan was aborted");
  }
}

function rethrowRevocation(error: unknown): void {
  if (error instanceof RetrospectiveError && error.code === "CONSENT_REVOKED") {
    throw error;
  }
}

async function loadIngress(
  supplied: NativeIngressApi | undefined,
): Promise<NativeIngressApi> {
  if (supplied) return supplied;
  const result = await loadNativeIngress();
  if (result.state !== "available") {
    throw new RetrospectiveError(result.code, result.message);
  }
  return result.api;
}

async function readRecord(
  api: NativeIngressApi,
  parent: NativeDirectory,
  entryName: string,
  expectedId: string,
  maxBytes: number,
  signal: AbortSignal | undefined,
  guard: ReadGuard | undefined,
): Promise<ReadAgentRecord | null> {
  let source: ReadSource | undefined;
  try {
    const fd = await api.openRegularFile(parent, entryName);
    source = guardReadSource(createReadSource(fd), guard);
    await guard?.();
    throwIfAborted(signal);
    const stats = await source.stat();
    if (!stats.isFile() || stats.size <= 0 || stats.size > maxBytes) {
      return null;
    }
    const buffer = Buffer.alloc(stats.size);
    let offset = 0;
    while (offset < buffer.length) {
      throwIfAborted(signal);
      const { bytesRead } = await source.read(
        buffer,
        offset,
        buffer.length - offset,
        offset,
      );
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    throwIfAborted(signal);
    await guard?.();
    return offset === buffer.length
      ? parseRecord(buffer.toString("utf8"), expectedId)
      : null;
  } catch (error) {
    throwIfAborted(signal);
    if (error instanceof RetrospectiveError && error.code === "CONSENT_REVOKED") {
      throw error;
    }
    return null;
  } finally {
    await source?.close().catch(() => undefined);
  }
}

/**
 * Reads only <root>/<directory>/<identifier>.json files. A normal record keeps
 * four fields; an agent of another host keeps three, because its session is
 * never read.
 */
export async function readAgentRecords(
  roots: readonly string[],
  options: AgentRecordReadOptions = {},
): Promise<AgentRecordRead> {
  const maxDirectories = options.maxDirectories ?? DEFAULT_MAX_DIRECTORIES;
  const maxRecords = options.maxRecords ?? DEFAULT_MAX_RECORDS;
  const maxRecordBytes = options.maxRecordBytes ?? DEFAULT_MAX_RECORD_BYTES;
  const maxEntries = options.maxEntries ?? maxDirectories + maxRecords;
  const recordsById = new Map<string, ReadAgentRecord>();
  let directoriesRead = 0;
  let recordsRead = 0;
  let entriesVisited = 0;
  let gaps = 0;
  let truncated = false;
  const seen = new Set<string>();
  const ambiguousIds = new Set<string>();
  if (roots.length === 0) {
    return {
      records: [],
      unreadable: [],
      directoriesRead,
      recordsRead,
      entriesVisited,
      gaps,
      truncated,
    };
  }

  const api = await loadIngress(options.nativeIngress);
  const processRecords = async (directory: NativeDirectory): Promise<void> => {
    let cursor: NativeCursor | undefined;
    try {
      await options.guard?.();
      cursor = await api.openDirectoryStream(directory);
      await options.guard?.();
      while (true) {
        if (entriesVisited >= maxEntries || recordsRead >= maxRecords) {
          truncated = true;
          return;
        }
        throwIfAborted(options.signal);
        await options.guard?.();
        const limit = Math.min(DIRECTORY_BATCH_SIZE, maxEntries - entriesVisited);
        const batch = await api.readDirectoryBatch(cursor, limit);
        await options.guard?.();
        throwIfAborted(options.signal);
        if (
          !Number.isSafeInteger(batch.visited) ||
          batch.visited < batch.entries.length ||
          batch.visited > limit
        ) {
          gaps += 1;
          truncated = true;
          return;
        }
        entriesVisited += batch.visited;
        for (const entry of batch.entries) {
          const match = /^([A-Za-z0-9-]{8,128})\.json$/.exec(entry.name);
          if (!match) continue;
          if (recordsRead >= maxRecords) {
            truncated = true;
            break;
          }
          const id = match[1];
          if (!id) continue;
          const duplicate = seen.has(id);
          seen.add(id);
          recordsRead += 1;
          if (entry.kind === "symlink") {
            gaps += 1;
            if (duplicate) {
              recordsById.delete(id);
              ambiguousIds.add(id);
            }
          } else if (!ambiguousIds.has(id)) {
            if (duplicate && !recordsById.has(id)) {
              gaps += 1;
              ambiguousIds.add(id);
            } else {
              const record = await readRecord(
                api,
                directory,
                entry.name,
                id,
                maxRecordBytes,
                options.signal,
                options.guard,
              );
              if (!record) {
                gaps += 1;
                if (duplicate) {
                  recordsById.delete(id);
                  ambiguousIds.add(id);
                }
              } else if (!duplicate) {
                recordsById.set(id, record);
              } else {
                const previous = recordsById.get(id);
                if (
                  !previous ||
                  previous.provider !== record.provider ||
                  previous.sessionId !== record.sessionId ||
                  previous.parentAgentId !== record.parentAgentId
                ) {
                  recordsById.delete(id);
                  ambiguousIds.add(id);
                  gaps += 1;
                }
              }
            }
          }
          if (recordsRead >= maxRecords) {
            truncated = true;
            break;
          }
        }
        if (truncated) return;
        if (batch.done) return;
        if (entriesVisited >= maxEntries) {
          truncated = true;
          return;
        }
      }
    } catch (error) {
      throwIfAborted(options.signal);
      rethrowRevocation(error);
      gaps += 1;
    } finally {
      if (cursor) await api.closeCursor(cursor).catch(() => undefined);
    }
  };

  for (const root of roots) {
    if (options.signal?.aborted) {
      truncated = true;
      break;
    }
    if (!path.isAbsolute(root) || root.includes("\\0")) {
      gaps += 1;
      continue;
    }
    let rootDirectory: NativeDirectory | undefined;
    let cursor: NativeCursor | undefined;
    try {
      await options.guard?.();
      rootDirectory = await api.openRoot(root);
      await options.guard?.();
      throwIfAborted(options.signal);
      cursor = await api.openDirectoryStream(rootDirectory);
      await options.guard?.();
      throwIfAborted(options.signal);
      while (true) {
        if (
          entriesVisited >= maxEntries ||
          directoriesRead >= maxDirectories ||
          recordsRead >= maxRecords
        ) {
          truncated = true;
          break;
        }
        throwIfAborted(options.signal);
        await options.guard?.();
        const limit = Math.min(DIRECTORY_BATCH_SIZE, maxEntries - entriesVisited);
        const batch = await api.readDirectoryBatch(cursor, limit);
        await options.guard?.();
        throwIfAborted(options.signal);
        if (
          !Number.isSafeInteger(batch.visited) ||
          batch.visited < batch.entries.length ||
          batch.visited > limit
        ) {
          gaps += 1;
          truncated = true;
          break;
        }
        entriesVisited += batch.visited;
        for (const entry of batch.entries) {
          if (directoriesRead >= maxDirectories || recordsRead >= maxRecords) {
            truncated = true;
            break;
          }
          if (entry.kind === "unknown") {
            gaps += 1;
            continue;
          }
          if (entry.kind === "symlink") {
            gaps += 1;
            continue;
          }
          if (entry.kind !== "directory") continue;
          directoriesRead += 1;
          let childDirectory: NativeDirectory | undefined;
          try {
            childDirectory = await api.openChildDirectory(
              rootDirectory,
              entry.name,
            );
            throwIfAborted(options.signal);
            await processRecords(childDirectory);
          } catch (error) {
            throwIfAborted(options.signal);
            rethrowRevocation(error);
            gaps += 1;
          } finally {
            if (childDirectory) {
              await api.closeDirectory(childDirectory).catch(() => undefined);
            }
          }
          if (truncated) break;
        }
        if (truncated || batch.done) break;
        if (
          entriesVisited >= maxEntries ||
          directoriesRead >= maxDirectories ||
          recordsRead >= maxRecords
        ) {
          truncated = true;
          break;
        }
      }
    } catch (error) {
      throwIfAborted(options.signal);
      rethrowRevocation(error);
      if (
        typeof error !== "object" ||
        error === null ||
        !("code" in error) ||
        error.code !== "NATIVE_NOT_FOUND"
      ) {
        gaps += 1;
      }
    } finally {
      if (cursor) await api.closeCursor(cursor).catch(() => undefined);
      if (rootDirectory) {
        await api.closeDirectory(rootDirectory).catch(() => undefined);
      }
    }
    if (truncated) break;
  }
  const records: AgentRecord[] = [];
  const unreadable: UnreadableAgentRecord[] = [];
  for (const record of recordsById.values()) {
    const { id, provider, parentAgentId, sessionId } = record;
    if (sessionId === null) unreadable.push({ id, provider, parentAgentId });
    else records.push({ id, provider, parentAgentId, sessionId });
  }
  return {
    records,
    unreadable,
    directoriesRead,
    recordsRead,
    entriesVisited,
    gaps,
    truncated,
  };
}
