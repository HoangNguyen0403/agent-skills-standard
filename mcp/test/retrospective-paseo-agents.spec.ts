/**
 * Paseo's agent records in its database (SRS-014, C-27). Every database here is
 * made up and lives in a temporary folder.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { StatementSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  readAgentRecords,
  type AgentRecordRead,
} from "../src/retrospective/agent-records";
import { RetrospectiveError } from "../src/retrospective/errors";
import {
  readPaseoAgents,
  type PaseoAgentFields,
} from "../src/retrospective/paseo-agents";
import {
  openPaseoDatabase,
  paseoRecord,
  sqlite,
  writePaseoDatabase,
  type PaseoRow,
} from "./helpers/paseo-database";

const temporaryRoots: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    temporaryRoots
      .splice(0)
      .map((root) => fs.rm(root, { recursive: true, force: true })),
  );
});

async function temporaryDirectory(): Promise<string> {
  const base = await fs.realpath(os.tmpdir());
  const directory = await fs.mkdtemp(path.join(base, "ags-paseo-"));
  temporaryRoots.push(directory);
  return directory;
}

const LIMITS = { maxRecords: 100, maxRecordBytes: 65_536 };

function read(
  file: string,
  fields: PaseoAgentFields = "links",
  limits = LIMITS,
) {
  const visited: Array<{ id: unknown; record: Record<string, unknown> }> = [];
  const result = readPaseoAgents(file, fields, limits, (id, record) => {
    visited.push({ id, record });
  });
  return { result, visited };
}

const two: readonly PaseoRow[] = [
  ["agent-one", paseoRecord("agent-one", "session-one-0001")],
  ["agent-two", paseoRecord("agent-two", "session-two-0001", "agent-one")],
];

const base = (id: string) => ({
  ...paseoRecord(id, `session-${id}`),
  title: "made up",
});

/** Records that are easy to read differently; a string is the exact text. */
const awkward: readonly PaseoRow[] = [
  ["agent-plain", base("agent-plain")],
  [
    "agent-child",
    {
      ...base("agent-child"),
      labels: { "paseo.parent-agent-id": "agent-plain", x: 1 },
    },
  ],
  [
    "agent-nullparent",
    {
      ...base("agent-nullparent"),
      labels: { "paseo.parent-agent-id": null },
    },
  ],
  [
    "agent-numparent",
    {
      ...base("agent-numparent"),
      labels: { "paseo.parent-agent-id": 12345678 },
    },
  ],
  [
    "agent-objparent",
    {
      ...base("agent-objparent"),
      labels: { "paseo.parent-agent-id": { a: 1 } },
    },
  ],
  [
    "agent-shortparent",
    { ...base("agent-shortparent"), labels: { "paseo.parent-agent-id": "a" } },
  ],
  ["agent-nolabels", { ...base("agent-nolabels"), labels: undefined }],
  ["agent-listlabels", { ...base("agent-listlabels"), labels: [] }],
  ["agent-textlabels", { ...base("agent-textlabels"), labels: "x" }],
  ["agent-otherid", base("agent-another")],
  ["agent-numid", { ...base("agent-numid"), id: 12345678 }],
  ["agent-noprovider", { ...base("agent-noprovider"), provider: undefined }],
  ["agent-badprovider", { ...base("agent-badprovider"), provider: "a b" }],
  ["agent-emptyprovider", { ...base("agent-emptyprovider"), provider: "" }],
  ["agent-nosession", { ...base("agent-nosession"), persistence: undefined }],
  [
    "agent-numsession",
    { ...base("agent-numsession"), persistence: { sessionId: 1234567890 } },
  ],
  ["agent-true", { ...base("agent-true"), persistence: { sessionId: true } }],
  ["agent-codexok", { ...base("agent-codexok"), provider: "codex" }],
  [
    "agent-codextext",
    {
      ...base("agent-codextext"),
      provider: "codex",
      persistence: { sessionId: '{"a":"b"}' },
    },
  ],
  [
    "agent-codexnone",
    { ...base("agent-codexnone"), provider: "codex", persistence: null },
  ],
  [
    "agent-codexnum",
    {
      ...base("agent-codexnum"),
      provider: "codex",
      persistence: { sessionId: 1234567890 },
    },
  ],
  [
    "agent-codexlist",
    { ...base("agent-codexlist"), provider: "codex", persistence: ["x"] },
  ],
  // SQLite's json_extract would cut this text at the zero character.
  [
    "agent-nul",
    {
      ...base("agent-nul"),
      persistence: { sessionId: "session-0001\u0000x" },
    },
  ],
  [
    "agent-newline",
    { ...base("agent-newline"), persistence: { sessionId: "session-0001\n" } },
  ],
  ["agent-array", [1, 2]],
  ["agent-broken", "{ not json"],
  [
    "agent-json5",
    "{id:'agent-json5',provider:'omp',labels:{},persistence:{sessionId:'session-0001'}}",
  ],
  ["agent-large", { ...base("agent-large"), title: "x".repeat(70_000) }],
  ["agent-emoji", { ...base("agent-emoji"), title: "🙂".repeat(16_000) }],
];

async function writeFolder(
  root: string,
  rows: readonly PaseoRow[],
): Promise<void> {
  const bucket = path.join(root, "bucket");
  await fs.mkdir(bucket, { recursive: true });
  for (const [id, record] of rows) {
    await fs.writeFile(
      path.join(bucket, `${id}.json`),
      typeof record === "string" ? record : JSON.stringify(record),
    );
  }
}

const byId = (left: { id: string }, right: { id: string }) =>
  left.id.localeCompare(right.id);

function agentsOf(result: AgentRecordRead) {
  return {
    records: [...result.records].sort(byId),
    unreadable: [...result.unreadable].sort(byId),
    gaps: result.gaps,
    access: result.access,
  };
}

describe("the two forms of Paseo's records", () => {
  it("gives the same agents, helpers of other hosts and gaps", async () => {
    const root = await temporaryDirectory();
    const folder = path.join(root, "agents");
    const database = path.join(root, "paseo.db");
    await writeFolder(folder, awkward);
    writePaseoDatabase(database, awkward);

    const fromFiles = agentsOf(await readAgentRecords([folder]));
    const fromTable = agentsOf(await readAgentRecords([database]));

    expect(fromTable).toEqual(fromFiles);
    // Both forms did take some and refuse some.
    expect(fromTable.records.length).toBeGreaterThan(0);
    expect(fromTable.unreadable.length).toBeGreaterThan(0);
    expect(fromTable.gaps).toBeGreaterThan(0);
  });

  it.each([
    ["the same agent in both", "session-one-0001", undefined, 1, 0],
    ["another session under one ID", "session-other-01", undefined, 0, 1],
    ["another parent under one ID", "session-one-0001", "agent-up-01", 0, 1],
  ])("handles %s", async (_, sessionId, parent, records, gaps) => {
    const root = await temporaryDirectory();
    const folder = path.join(root, "agents");
    const database = path.join(root, "paseo.db");
    await writeFolder(folder, [two[0]!]);
    writePaseoDatabase(database, [
      ["agent-one", paseoRecord("agent-one", sessionId, parent)],
    ]);

    const result = await readAgentRecords([folder, database]);

    expect(result.records).toHaveLength(records);
    expect(result.gaps).toBe(gaps);
  });

  it("holds maxRecords for all places together", async () => {
    const root = await temporaryDirectory();
    const folder = path.join(root, "agents");
    const database = path.join(root, "paseo.db");
    await writeFolder(folder, [
      ["agent-file", paseoRecord("agent-file", "session-file-001")],
    ]);
    writePaseoDatabase(database, two);

    const result = await readAgentRecords([folder, database], {
      maxRecords: 2,
    });

    expect(result.records.map((record) => record.id).sort()).toEqual([
      "agent-file",
      "agent-one",
    ]);
    expect(result.truncated).toBe(true);
  });

  it("reads a database without a single agent: no gap", async () => {
    const database = path.join(await temporaryDirectory(), "paseo.db");
    writePaseoDatabase(database, []);

    expect(await readAgentRecords([database])).toMatchObject({
      access: "read",
      gaps: 0,
      records: [],
    });
  });

  it.each([
    ["no place", [], "not-allowed", 0],
    ["a place that is read", ["ok"], "read", 0],
    ["a folder that is gone", ["no-folder"], "not-found", 0],
    ["a folder that cannot be opened", ["link"], "not-readable", 1],
    ["a database that is gone", ["ok", "gone/paseo.db"], "not-found", 0],
    [
      "a database that cannot be read, beside a gone one",
      ["gone/paseo.db", "bad/paseo.db", "ok"],
      "not-readable",
      1,
    ],
  ] as const)("says for %s: %s", async (_, names, access, gaps) => {
    const root = await temporaryDirectory();
    await writeFolder(path.join(root, "ok"), []);
    await fs.symlink(path.join(root, "ok"), path.join(root, "link"));
    await fs.mkdir(path.join(root, "bad"));
    await fs.writeFile(path.join(root, "bad", "paseo.db"), "no database");

    const result = await readAgentRecords(
      names.map((name) => path.join(root, name)),
    );

    expect(result.access).toBe(access);
    expect(result.gaps).toBe(gaps);
  });

  it("uses no row of a database that fails while it is read", async () => {
    const database = path.join(await temporaryDirectory(), "paseo.db");
    writePaseoDatabase(database, two);
    const iterate = sqlite.StatementSync.prototype.iterate;
    vi.spyOn(sqlite.StatementSync.prototype, "iterate").mockImplementation(
      function* (this: StatementSync, ...args) {
        yield iterate.apply(this, args).next().value!;
        throw new Error("database disk image is malformed");
      },
    );

    expect(await readAgentRecords([database])).toMatchObject({
      access: "not-readable",
      records: [],
      gaps: 1,
    });
  });

  it.each([
    ["CONSENT_REVOKED", "before the database is opened", 1, 0],
    ["CONSENT_REVOKED", "after it was read", 2, 1],
    ["ABORTED", "before the database is opened", 1, 0],
    ["ABORTED", "after it was read", 2, 1],
  ])("stops with %s %s", async (code, _, stopAt, loads) => {
    const database = path.join(await temporaryDirectory(), "paseo.db");
    writePaseoDatabase(database, two);
    const load = vi.spyOn(process, "getBuiltinModule");
    const controller = new AbortController();
    let calls = 0;

    await expect(
      readAgentRecords([database], {
        signal: controller.signal,
        guard: async () => {
          calls += 1;
          if (calls !== stopAt) return;
          if (code === "ABORTED") controller.abort();
          else throw new RetrospectiveError("CONSENT_REVOKED", "made up");
        },
      }),
    ).rejects.toMatchObject({ code });
    expect(load).toHaveBeenCalledTimes(loads);
  });
});

describe("readPaseoAgents", () => {
  const marked = {
    id: "agent-marked",
    provider: "omp",
    createdAt: "2026-10-01T00:00:00.000Z",
    title: "MARKER-title",
    persistence: {
      sessionId: "session-marked-1",
      nativeHandle: "/made/up.jsonl",
      extra: "MARKER-persistence",
    },
    labels: { "paseo.parent-agent-id": null, other: "MARKER-label" },
  };

  it.each([
    [
      "links",
      marked,
      {
        id: "agent-marked",
        provider: "omp",
        persistence: { sessionId: "session-marked-1" },
        labels: { "paseo.parent-agent-id": null },
      },
    ],
    [
      "transcripts",
      marked,
      {
        id: "agent-marked",
        createdAt: "2026-10-01T00:00:00.000Z",
        persistence: {
          sessionId: "session-marked-1",
          nativeHandle: "/made/up.jsonl",
        },
      },
    ],
    [
      "links",
      { id: "agent-marked", persistence: {}, labels: [] },
      { id: "agent-marked", persistence: {} },
    ],
    ["links", "{ not json", {}],
  ] as const)("takes only the %s fields", async (fields, stored, reduced) => {
    const database = path.join(await temporaryDirectory(), "paseo.db");
    writePaseoDatabase(database, [["agent-marked", stored]]);

    expect(read(database, fields).visited).toStrictEqual([
      { id: "agent-marked", record: reduced },
    ]);
  });

  async function contents(folder: string) {
    return {
      names: (await fs.readdir(folder)).sort(),
      bytes: await fs.readFile(path.join(folder, "paseo.db")),
    };
  }

  it.each(["running", "stopped", "crashed"] as const)(
    "reads the same agents when Paseo is %s and changes nothing",
    async (state) => {
      let folder = await temporaryDirectory();
      const writer = openPaseoDatabase(path.join(folder, "paseo.db"), two);
      if (state === "stopped") writer.close();
      if (state === "crashed") {
        const copy = await temporaryDirectory();
        for (const name of ["paseo.db", "paseo.db-wal", "paseo.db-shm"]) {
          await fs.copyFile(path.join(folder, name), path.join(copy, name));
        }
        folder = copy;
      }
      const before = await contents(folder);
      expect(before.names).toEqual(
        state === "stopped"
          ? ["paseo.db"]
          : ["paseo.db", "paseo.db-shm", "paseo.db-wal"],
      );

      const { result, visited } = read(path.join(folder, "paseo.db"));

      expect(result).toEqual({ state: "read", truncated: false });
      expect(visited.map((agent) => agent.id)).toEqual([
        "agent-one",
        "agent-two",
      ]);
      expect(await contents(folder)).toEqual(before);
      if (state !== "stopped") writer.close();
    },
  );

  it.each(["paseo.db", "file/paseo.db"])(
    "finds no %s: missing",
    async (name) => {
      const root = await temporaryDirectory();
      await fs.writeFile(path.join(root, "file"), "");

      expect(read(path.join(root, name)).result).toEqual({ state: "missing" });
    },
  );

  type Spoil = (file: string) => Promise<void> | void;
  const valid: Spoil = (file) => writePaseoDatabase(file, two);

  it.each<[string, Spoil]>([
    [
      "a link",
      async (file) => {
        await valid(`${file}.real`);
        await fs.symlink(`${file}.real`, file);
      },
    ],
    ["a folder", (file) => fs.mkdir(file)],
    [
      "only the -wal file",
      async (file) => {
        await valid(file);
        await fs.writeFile(`${file}-wal`, "");
      },
    ],
    [
      "only the -shm file",
      async (file) => {
        await valid(file);
        await fs.writeFile(`${file}-shm`, "");
      },
    ],
    ["no database", (file) => fs.writeFile(file, "made up")],
    [
      "no table of agents",
      (file) => {
        const db = openPaseoDatabase(file, two);
        db.exec("DROP TABLE agents");
        db.close();
      },
    ],
    [
      "no version mark",
      (file) => writePaseoDatabase(file, two, { minReader: null }),
    ],
    [
      "a newer reader needed",
      (file) => writePaseoDatabase(file, two, { minReader: 3 }),
    ],
    [
      "a Node without SQLite",
      async (file) => {
        await valid(file);
        vi.spyOn(process, "getBuiltinModule").mockReturnValue(undefined);
      },
    ],
  ])("does not read %s", async (_, spoil) => {
    const file = path.join(await temporaryDirectory(), "paseo.db");
    await spoil(file);

    expect(read(file)).toEqual({
      result: { state: "unreadable" },
      visited: [],
    });
  });

  it.each([
    { minReader: 2, version: 2 },
    { minReader: 1, version: 9 },
  ])("reads the marks %o", async (marks) => {
    const file = path.join(await temporaryDirectory(), "paseo.db");
    writePaseoDatabase(file, two, marks);

    expect(read(file).visited).toHaveLength(2);
  });

  it.each([
    [1, true],
    [2, false],
  ])("visits at most %i agents", async (maxRecords, truncated) => {
    const file = path.join(await temporaryDirectory(), "paseo.db");
    writePaseoDatabase(file, two);

    const { result, visited } = read(file, "links", { ...LIMITS, maxRecords });

    expect(result).toEqual({ state: "read", truncated });
    expect(visited).toHaveLength(maxRecords);
  });

  it("keeps what was read when closing fails", async () => {
    const file = path.join(await temporaryDirectory(), "paseo.db");
    writePaseoDatabase(file, two);
    vi.spyOn(sqlite.DatabaseSync.prototype, "close").mockImplementation(() => {
      throw new Error("made up");
    });

    expect(read(file).result).toEqual({ state: "read", truncated: false });
  });

  it.each([
    ["loads", "read"],
    ["fails", "unreadable"],
  ])(
    "holds back only the warning of loading, also when it %s",
    async (outcome, state) => {
      const file = path.join(await temporaryDirectory(), "paseo.db");
      writePaseoDatabase(file, two);
      const emitWarning = process.emitWarning;
      const heard = vi.fn();
      process.emitWarning = heard;
      try {
        vi.spyOn(process, "getBuiltinModule").mockImplementation(() => {
          process.emitWarning("SQLite is experimental");
          if (outcome === "fails") throw new Error("made up");
          return sqlite as never;
        });

        expect(read(file).result.state).toBe(state);
        expect(process.emitWarning).toBe(heard);
        expect(heard).not.toHaveBeenCalled();
      } finally {
        process.emitWarning = emitWarning;
      }
    },
  );
});

describe("a hostile database", () => {
  // Long enough that reading it would succeed, so a missing check fails here.
  const view = (columns: string) =>
    `CREATE VIEW v AS WITH RECURSIVE c(x) AS
      (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 10000)
      SELECT x AS rowid, ${columns} FROM c;`;
  const agents = view("'agent-' || x AS id, '{}' AS record_json");
  const marks = view("'agents' AS module, 2 AS min_reader_version");

  it.each([
    ["agents as a view", "agents", agents.replace("VIEW v ", "VIEW agents ")],
    [
      "agents as a virtual table",
      "agents",
      `${agents} CREATE VIRTUAL TABLE agents USING fts5(id, record_json, content='v');`,
    ],
    [
      "schema_versions as a view",
      "schema_versions",
      marks.replace("VIEW v ", "VIEW schema_versions "),
    ],
    [
      "schema_versions as a virtual table",
      "schema_versions",
      `${marks} CREATE VIRTUAL TABLE schema_versions USING fts5(module, min_reader_version, content='v');`,
    ],
    [
      "agents as a view behind a made-up pragma_table_list",
      "agents",
      `${agents.replace("VIEW v ", "VIEW agents ")}
      CREATE TABLE pragma_table_list (schema TEXT, type TEXT, name TEXT);
      INSERT INTO pragma_table_list VALUES
        ('main', 'table', 'agents'), ('main', 'table', 'schema_versions');`,
    ],
  ])("does not read %s", async (_, table, sql) => {
    const file = path.join(await temporaryDirectory(), "paseo.db");
    const db = openPaseoDatabase(file, two);
    db.exec(`DROP TABLE ${table};`);
    db.exec(sql);
    db.close();

    expect(read(file)).toEqual({
      result: { state: "unreadable" },
      visited: [],
    });
  });

  it("reads an ID of 128 letters", async () => {
    const file = path.join(await temporaryDirectory(), "paseo.db");
    const id = "a".repeat(128);
    writePaseoDatabase(file, [[id, paseoRecord(id, "session-long-001")]]);

    expect(read(file).visited.map((agent) => agent.id)).toEqual([id]);
  });

  it("takes the version mark of the agents, not of another part", async () => {
    const file = path.join(await temporaryDirectory(), "paseo.db");
    const db = openPaseoDatabase(file, two, { minReader: null });
    db.exec(`INSERT INTO schema_versions VALUES ('timeline', 9, 9);
      INSERT INTO schema_versions VALUES ('agents', 2, 2);`);
    db.close();

    expect(read(file).visited).toHaveLength(2);
  });

  it("counts a bad ID or a blob as a gap and reads the others", async () => {
    const file = path.join(await temporaryDirectory(), "paseo.db");
    const db = openPaseoDatabase(file, []);
    // Without a column type, a number stays a number.
    db.exec(`DROP TABLE agents;
      CREATE TABLE agents (id, record_json);`);
    const insert = db.prepare("INSERT INTO agents VALUES (?, ?)");
    const good = JSON.stringify(paseoRecord("agent-good", "session-good-01"));
    insert.run("agent-good", good);
    insert.run("agent-blob", Buffer.from(good.replaceAll("good", "blob")));
    insert.run(12345678, good);
    insert.run(null, good);
    insert.run("a".repeat(129), good);
    db.close();

    expect(
      read(file)
        .visited.map((agent) => String(agent.id))
        .sort(),
    ).toEqual(["agent-blob", "agent-good", "null", "null", "null"]);
    const result = await readAgentRecords([file]);
    expect(result.records.map((record) => record.id)).toEqual(["agent-good"]);
    expect(result).toMatchObject({ access: "read", gaps: 4 });
  });

  /** A record of exactly this many bytes, filled with one letter. */
  function sized(id: string, bytes: number, letter = "x"): string {
    const record = paseoRecord(id, `session-${id}`, undefined, { title: "" });
    const free = bytes - Buffer.byteLength(JSON.stringify(record));
    const count = Math.floor(free / Buffer.byteLength(letter));
    const rest = free - count * Buffer.byteLength(letter);
    record.title = letter.repeat(count) + "x".repeat(rest);
    return JSON.stringify(record);
  }

  it.each(["files", "database"])(
    "reads a record of 65,536 bytes and no byte more, in %s",
    async (form) => {
      const root = await temporaryDirectory();
      const rows: PaseoRow[] = [
        ["agent-at-limit", sized("agent-at-limit", 65_536)],
        ["agent-too-long", sized("agent-too-long", 65_537)],
        // Fewer letters than the limit, but more bytes.
        ["agent-umlauts", sized("agent-umlauts", 65_537, "ä")],
      ];
      const place = path.join(root, form === "files" ? "agents" : "paseo.db");
      if (form === "files") await writeFolder(place, rows);
      else writePaseoDatabase(place, rows);

      const result = await readAgentRecords([place]);

      expect(result.records.map((record) => record.id)).toEqual([
        "agent-at-limit",
      ]);
      expect(result.gaps).toBe(2);
    },
  );

  it.each([
    ["after reading", 2],
    ["that it refuses", 3],
  ])("closes a database %s", async (_, minReader) => {
    const folder = await temporaryDirectory();
    const file = path.join(folder, "paseo.db");
    const writer = openPaseoDatabase(file, two, { minReader });

    read(file);
    writer.close();

    // SQLite removes both files only when the last connection closes.
    expect(await fs.readdir(folder)).toEqual(["paseo.db"]);
  });
});
