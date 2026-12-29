/** A made-up `paseo.db`, with the tables that Paseo 0.23.0 writes. */
import type { DatabaseSync } from "node:sqlite";

export const sqlite = process.getBuiltinModule("node:sqlite");

export type PaseoMarks = {
  /** `min_reader_version` of the part `agents`; null writes no mark. */
  minReader?: number | null;
  version?: number;
};

/** A record as its JSON value, or as the exact text of the column. */
export type PaseoRow = readonly [id: string, record: unknown];

/** The record of an OMP agent; a parent makes it a helper. */
export function paseoRecord(
  id: string,
  sessionId: string,
  parentAgentId?: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    provider: "omp",
    persistence: { sessionId },
    labels:
      parentAgentId === undefined
        ? {}
        : { "paseo.parent-agent-id": parentAgentId },
    ...extra,
  };
}

/** Writes the database and leaves it open, as a running Paseo does. */
export function openPaseoDatabase(
  file: string,
  rows: readonly PaseoRow[],
  { minReader = 2, version = 2 }: PaseoMarks = {},
): DatabaseSync {
  const db = new sqlite.DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA wal_autocheckpoint = 0;
    CREATE TABLE agents (id TEXT PRIMARY KEY, title TEXT, record_json TEXT NOT NULL);
    CREATE TABLE schema_versions (module TEXT, version INTEGER, min_reader_version INTEGER);
  `);
  if (minReader !== null) {
    db.prepare("INSERT INTO schema_versions VALUES ('agents', ?, ?)").run(
      version,
      minReader,
    );
  }
  const insert = db.prepare(
    "INSERT INTO agents (id, record_json) VALUES (?, ?)",
  );
  for (const [id, record] of rows) {
    insert.run(
      id,
      typeof record === "string" ? record : JSON.stringify(record),
    );
  }
  return db;
}

/** Writes the database and closes it, as after a clean stop of Paseo. */
export function writePaseoDatabase(
  file: string,
  rows: readonly PaseoRow[],
  marks?: PaseoMarks,
): void {
  openPaseoDatabase(file, rows, marks).close();
}
