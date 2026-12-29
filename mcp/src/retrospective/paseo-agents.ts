import { lstatSync } from "node:fs";
import type * as NodeSqlite from "node:sqlite";
import { pathToFileURL } from "node:url";

export const PASEO_DATABASE_NAME = "paseo.db";

/** Highest Paseo agents schema min_reader_version this AGS build can read. */
const MAX_AGENT_SCHEMA_READER_VERSION = 2;

/** "links": the four fields a person consents to. "transcripts": what the usage import needs. */
export type PaseoAgentFields = "links" | "transcripts";

/** A key of the record, or a key of one of the objects in it. */
type Field = readonly [key: string] | readonly [container: string, key: string];

const FIELDS: Record<PaseoAgentFields, readonly Field[]> = {
  links: [
    ["id"],
    ["provider"],
    ["persistence", "sessionId"],
    ["labels", "paseo.parent-agent-id"],
  ],
  transcripts: [
    ["id"],
    ["createdAt"],
    ["persistence", "sessionId"],
    ["persistence", "nativeHandle"],
  ],
};

const jsonPath = (keys: readonly string[]): string =>
  `$${keys.map((key) => `."${key}"`).join("")}`;

function loadSqlite() {
  // Node 22 warns that SQLite is experimental; only this one warning is held back.
  const emitWarning = process.emitWarning;
  process.emitWarning = () => undefined;
  try {
    return process.getBuiltinModule?.("node:sqlite") ?? null;
  } finally {
    process.emitWarning = emitWarning;
  }
}

function close(db: NodeSqlite.DatabaseSync | undefined): void {
  try {
    db?.close();
  } catch {
    // Never leak database errors.
  }
}

/** Opens the database read-only, if its files, tables and version mark allow reading. */
function openDatabase(
  file: string,
): NodeSqlite.DatabaseSync | "missing" | "unreadable" {
  const look = (suffix: string) =>
    lstatSync(`${file}${suffix}`, { throwIfNoEntry: false });
  const main = look("");
  if (!main) return "missing";
  const sidecars = [look("-wal"), look("-shm")].filter(Boolean).length;
  if (!main.isFile() || sidecars === 1) return "unreadable";

  const sqlite = loadSqlite();
  if (!sqlite) return "unreadable";
  // A normal opening of a database without these two files would create them.
  const unchangeable = pathToFileURL(file);
  unchangeable.searchParams.set("immutable", "1");
  const db = new sqlite.DatabaseSync(sidecars === 0 ? unchangeable : file, {
    readOnly: true,
    timeout: 1000,
  });

  let readable = false;
  try {
    // Only normal tables: a view or a virtual table can compute without an end.
    // The statement, not `pragma_table_list`: a table of that name would hide it.
    const isTable = (name: string) =>
      db.prepare(`PRAGMA main.table_list('${name}')`).get()?.type === "table";
    if (!isTable("agents") || !isTable("schema_versions")) return "unreadable";
    const version = db
      .prepare(
        "SELECT min_reader_version FROM schema_versions WHERE module = 'agents'",
      )
      .get()?.min_reader_version;
    readable =
      typeof version === "number" && version <= MAX_AGENT_SCHEMA_READER_VERSION;
    return readable ? db : "unreadable";
  } finally {
    if (!readable) close(db);
  }
}

/** The record in its stored shape, with only the wanted fields of a row. */
function reducedRecord(
  row: Record<string, unknown>,
  wanted: readonly Field[],
  containers: readonly string[],
): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  const nested = new Map<string, Record<string, unknown>>();
  containers.forEach((name, n) => {
    if (row[`c${n}`] !== "object") return;
    const object: Record<string, unknown> = {};
    nested.set(name, object);
    record[name] = object;
  });
  wanted.forEach((field, n) => {
    const json = row[`f${n}`];
    const target = field.length === 2 ? nested.get(field[0]) : record;
    const key = field.length === 2 ? field[1] : field[0];
    if (target && typeof json === "string") target[key] = JSON.parse(json);
  });
  return record;
}

export function readPaseoAgents(
  file: string,
  fields: PaseoAgentFields,
  limits: { maxRecords: number; maxRecordBytes: number },
  /** Gets each agent's record, reduced to the chosen fields. */
  visit: (id: unknown, record: Record<string, unknown>) => void,
): { state: "read"; truncated: boolean } | { state: "missing" | "unreadable" } {
  let db: NodeSqlite.DatabaseSync | undefined;
  try {
    const opened = openDatabase(file);
    if (typeof opened === "string") return { state: opened };
    db = opened;

    const wanted = FIELDS[fields];
    const containers = [
      ...new Set(
        wanted.flatMap((field) => (field.length === 2 ? [field[0]] : [])),
      ),
    ];
    const columns = [
      ...wanted.map((_, n) => `record_json -> ? AS f${n}`),
      ...containers.map((_, n) => `json_type(record_json, ?) AS c${n}`),
    ];
    const rows = db
      .prepare(
        `SELECT CASE WHEN typeof(id) = 'text' AND octet_length(id) <= 128
            THEN id END AS id, ${columns.join(", ")}
        FROM (
          SELECT id, CASE WHEN typeof(record_json) = 'text'
              AND octet_length(record_json) BETWEEN 1 AND ? AND json_valid(record_json)
            THEN record_json END AS record_json
          FROM agents ORDER BY id LIMIT ?
        )`,
      )
      .iterate(
        ...wanted.map(jsonPath),
        ...containers.map((name) => jsonPath([name])),
        limits.maxRecordBytes,
        limits.maxRecords + 1,
      );

    let count = 0;
    for (const row of rows) {
      if (count === limits.maxRecords) {
        return { state: "read", truncated: true };
      }
      count += 1;
      visit(row.id, reducedRecord(row, wanted, containers));
    }
    return { state: "read", truncated: false };
  } catch (error) {
    // A path below a normal file is a file that does not exist.
    return {
      state:
        (error as NodeJS.ErrnoException).code === "ENOTDIR"
          ? "missing"
          : "unreadable",
    };
  } finally {
    close(db);
  }
}
