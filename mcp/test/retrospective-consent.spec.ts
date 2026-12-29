import fs from "node:fs/promises";
import { performance } from "node:perf_hooks";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CONSENT_TEXT,
  CONSENT_TEXT_VERSION,
  MAX_TEXT_CHOICES,
  consentCovers,
  consentFilePath,
  consentLockPath,
  consentNotice,
  statusNotice,
  isSameEnable,
  isSameGrant,
  readConsent,
  removeConsent,
  withConsentLock,
  writeConsent,
  type ConsentRecord,
} from "../src/retrospective/consent";

const temporaryRoots: string[] = [];

async function temporaryDirectory(): Promise<string> {
  const base = await fs.realpath(os.tmpdir());
  const directory = await fs.mkdtemp(path.join(base, "ags-retro-consent-"));
  temporaryRoots.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(
    temporaryRoots.map((dir) =>
      fs.rm(dir, { recursive: true, force: true }).catch(() => undefined),
    ),
  );
  temporaryRoots.length = 0;
});

/** A record of a text accepted before version 8: no grant, no text choices. */
function createEarlierRecord(dir: string, version: "6" | "7"): ConsentRecord {
  const record = createSampleRecord(dir);
  delete record.grantId;
  return { ...record, consentTextVersion: version };
}

function createSampleRecord(dir: string): ConsentRecord {
  return {
    schemaVersion: 1,
    consentTextVersion: CONSENT_TEXT_VERSION,
    grantId: "a".repeat(32),
    grantedAt: "2026-11-01T12:00:00.000Z",
    storeRoot: path.resolve(dir, "diagnostics"),
    allowedSourceRoots: [path.resolve(dir, "sessions", "omp")],
    allowedAgentRecordRoots: [],
    storageRiskAcknowledged: true,
  };
}

async function writePrivateFile(
  filePath: string,
  content: string,
): Promise<void> {
  await fs.writeFile(filePath, content, { mode: 0o600 });
  if (process.platform !== "win32") {
    await fs.chmod(filePath, 0o600);
  }
}

describe("statusNotice and the agent-record places", () => {
  const GONE =
    "AGS no longer finds one of the allowed places for Paseo's agent records, so reports can miss the sessions of helpers. Run ags retrospective enable to allow the new place.";
  const VERSION =
    "Question forms need the new consent text; run ags retrospective enable.";

  it.each([
    ["no place", "8", [], null],
    ["a place that is there", "8", ["file"], null],
    ["a place that is gone", "8", ["file", "gone"], GONE],
    // ENOTDIR: the place cannot be looked at, which must not fail `status`.
    ["a place below a normal file", "8", ["file/below"], null],
    ["an older text and a gone place", "7", ["gone"], `${VERSION} ${GONE}`],
  ] as const)("says for %s", async (_, version, names, notice) => {
    const dir = await temporaryDirectory();
    await fs.writeFile(path.join(dir, "file"), "");

    expect(
      await statusNotice({
        consentTextVersion: version,
        allowedAgentRecordRoots: names.map((name) => path.join(dir, name)),
      }),
    ).toBe(notice);
  });
});

describe("retrospective consentFilePath resolution", () => {
  it("resolves XDG absolute path on POSIX", () => {
    const resolved = consentFilePath(
      { XDG_CONFIG_HOME: "/custom/xdg" },
      "linux",
      "/home/test",
    );
    expect(resolved).toBe(
      "/custom/xdg/agent-skills-standard/retrospective-consent.json",
    );
  });

  it("ignores XDG relative path and falls back to home on POSIX", () => {
    const resolved = consentFilePath(
      { XDG_CONFIG_HOME: "relative/xdg" },
      "linux",
      "/home/test",
    );
    expect(resolved).toBe(
      "/home/test/.config/agent-skills-standard/retrospective-consent.json",
    );
  });

  it("resolves default home config when XDG_CONFIG_HOME is unset on POSIX", () => {
    const resolved = consentFilePath({}, "linux", "/home/test");
    expect(resolved).toBe(
      "/home/test/.config/agent-skills-standard/retrospective-consent.json",
    );
  });

  it("resolves APPDATA on win32", () => {
    const resolved = consentFilePath(
      { APPDATA: "C:\\Users\\test\\AppData\\Roaming" },
      "win32",
      "C:\\Users\\test",
    );
    expect(resolved).toBe(
      "C:\\Users\\test\\AppData\\Roaming\\agent-skills-standard\\retrospective-consent.json",
    );
  });

  it("falls back to AppData Roaming when APPDATA is unset on win32", () => {
    const resolved = consentFilePath({}, "win32", "C:\\Users\\test");
    expect(resolved).toBe(
      "C:\\Users\\test\\AppData\\Roaming\\agent-skills-standard\\retrospective-consent.json",
    );
  });
});

describe("retrospective readConsent fail-closed behavior", () => {
  it("returns missing for a nonexistent file", async () => {
    const dir = await temporaryDirectory();
    const filePath = path.join(dir, "nonexistent.json");
    expect(await readConsent(filePath)).toEqual({
      state: "disabled",
      reason: "missing",
    });
  });

  it("returns invalid for an empty file", async () => {
    const dir = await temporaryDirectory();
    const filePath = path.join(dir, "empty.json");
    await writePrivateFile(filePath, "");
    expect(await readConsent(filePath)).toEqual({
      state: "disabled",
      reason: "invalid",
    });
  });

  it("returns invalid for truncated JSON", async () => {
    const dir = await temporaryDirectory();
    const filePath = path.join(dir, "truncated.json");
    await writePrivateFile(filePath, '{"schemaVersion": 1,');
    expect(await readConsent(filePath)).toEqual({
      state: "disabled",
      reason: "invalid",
    });
  });

  it("returns invalid for wrong schemaVersion", async () => {
    const dir = await temporaryDirectory();
    const filePath = path.join(dir, "wrong-schema.json");
    const record = { ...createSampleRecord(dir), schemaVersion: 2 };
    await writePrivateFile(filePath, JSON.stringify(record));
    expect(await readConsent(filePath)).toEqual({
      state: "disabled",
      reason: "invalid",
    });
  });

  it("returns invalid for unknown extra key", async () => {
    const dir = await temporaryDirectory();
    const filePath = path.join(dir, "unknown-key.json");
    const record = {
      ...createSampleRecord(dir),
      unexpectedKey: "disallowed-value",
    };
    await writePrivateFile(filePath, JSON.stringify(record));
    expect(await readConsent(filePath)).toEqual({
      state: "disabled",
      reason: "invalid",
    });
  });

  it("returns invalid for relative storeRoot", async () => {
    const dir = await temporaryDirectory();
    const filePath = path.join(dir, "relative-root.json");
    const record = { ...createSampleRecord(dir), storeRoot: "relative/path" };
    await writePrivateFile(filePath, JSON.stringify(record));
    expect(await readConsent(filePath)).toEqual({
      state: "disabled",
      reason: "invalid",
    });
  });

  it.each(["6", "7"] as const)(
    "accepts version %s for what it says without upgrading it",
    async (version) => {
      const dir = await temporaryDirectory();
      const filePath = path.join(dir, `version-${version}.json`);
      const record = createEarlierRecord(dir, version);
      await writePrivateFile(filePath, JSON.stringify(record));
      expect(await readConsent(filePath)).toMatchObject({
        state: "enabled",
        record: { consentTextVersion: version },
      });
    },
  );

  it("writes a consent record accepted as version 8", async () => {
    const dir = await temporaryDirectory();
    const filePath = path.join(dir, "version-8.json");
    await writeConsent(createSampleRecord(dir), filePath);
    expect(CONSENT_TEXT).toContain(
      "Messages that arrive in the main session are read on this machine to find the prompts you typed, and to count go-ahead prompts, corrections and finish-check results. From this, only the counts and the last finish-check result are stored, no message text.",
    );
    expect(await readConsent(filePath)).toMatchObject({
      state: "enabled",
      record: { consentTextVersion: "8" },
    });
  });

  it("gives an older text only what it covers", async () => {
    const dir = await temporaryDirectory();
    const six = createEarlierRecord(dir, "6");
    const seven = createEarlierRecord(dir, "7");
    expect(consentCovers({ consentTextVersion: "6" })).toEqual({
      promptSignals: false,
      questionForms: false,
    });
    expect(consentCovers(seven)).toEqual({
      promptSignals: true,
      questionForms: false,
    });
    expect(consentCovers(createSampleRecord(dir))).toEqual({
      promptSignals: true,
      questionForms: true,
    });
    expect(consentNotice(six)).toBe(
      "Prompt counts, finish checks and question forms need the new consent text; run ags retrospective enable.",
    );
    expect(consentNotice(seven)).toBe(
      "Question forms need the new consent text; run ags retrospective enable.",
    );
    expect(consentNotice(createSampleRecord(dir))).toBeNull();
  });

  it("refuses a version 7 record that carries a version 8 field", async () => {
    const dir = await temporaryDirectory();
    for (const [label, extra] of [
      ["a grant ID", { grantId: "a".repeat(32) }],
      ["text choices", { textChoices: [] }],
    ] as const) {
      const filePath = path.join(
        dir,
        `version-7-${label.replaceAll(" ", "-")}.json`,
      );
      await writePrivateFile(
        filePath,
        JSON.stringify({ ...createEarlierRecord(dir, "7"), ...extra }),
      );
      expect(await readConsent(filePath), label).toEqual({
        state: "disabled",
        reason: "invalid",
      });
    }
  });

  it("refuses a version 8 record without a grant ID", async () => {
    const dir = await temporaryDirectory();
    const filePath = path.join(dir, "version-8-no-grant.json");
    const record = createSampleRecord(dir);
    delete record.grantId;
    await writePrivateFile(filePath, JSON.stringify(record));
    expect(await readConsent(filePath)).toEqual({
      state: "disabled",
      reason: "invalid",
    });
  });

  it("writes no record for an older text", async () => {
    const dir = await temporaryDirectory();
    for (const version of ["6", "7"] as const) {
      const filePath = path.join(dir, `write-${version}.json`);
      await expect(
        writeConsent(createEarlierRecord(dir, version), filePath),
      ).rejects.toMatchObject({ code: "INVALID_CONSENT" });
      await expect(fs.access(filePath)).rejects.toMatchObject({
        code: "ENOENT",
      });
    }
  });

  it("compares two enables without their text choices", () => {
    const left = createSampleRecord("/tmp");
    const choice = {
      projectId: "a".repeat(64),
      name: "project",
      text: "on" as const,
      choiceId: "b".repeat(32),
      onSince: "2026-11-01T12:00:00.000Z",
      changedAt: "2026-11-01T12:00:00.000Z",
    };
    expect(isSameEnable(left, { ...left, textChoices: [choice] })).toBe(true);
    expect(isSameEnable(left, { ...left, grantId: "d".repeat(32) })).toBe(
      false,
    );
    expect(
      isSameEnable(left, { ...left, allowedSourceRoots: ["/tmp/other"] }),
    ).toBe(false);
  });

  it.each(["1", "2", "3", "4", "5"])(
    "returns version for the previous consentTextVersion %s",
    async (version) => {
      const dir = await temporaryDirectory();
      const filePath = path.join(dir, `wrong-version-${version}.json`);
      const record = {
        ...createSampleRecord(dir),
        consentTextVersion: version,
      };
      await writePrivateFile(filePath, JSON.stringify(record));
      expect(await readConsent(filePath)).toEqual({
        state: "disabled",
        reason: "version",
      });
    },
  );

  it.skipIf(process.platform === "win32")(
    "returns permissive for mode 644 on POSIX",
    async () => {
      const dir = await temporaryDirectory();
      const filePath = path.join(dir, "mode644.json");
      const record = createSampleRecord(dir);
      await fs.writeFile(filePath, JSON.stringify(record));
      await fs.chmod(filePath, 0o644);
      expect(await readConsent(filePath)).toEqual({
        state: "disabled",
        reason: "permissive",
      });
    },
  );

  it.skipIf(process.platform === "win32")(
    "deliberate check order: valid content with mode 644 returns permissive, not enabled",
    async () => {
      const dir = await temporaryDirectory();
      const filePath = path.join(dir, "valid-but-644.json");
      const record = createSampleRecord(dir);
      await fs.writeFile(filePath, JSON.stringify(record), { mode: 0o644 });
      await fs.chmod(filePath, 0o644);
      expect(await readConsent(filePath)).toEqual({
        state: "disabled",
        reason: "permissive",
      });
    },
  );

  it.skipIf(process.platform === "win32")(
    "returns symlink for symlinked file on POSIX",
    async () => {
      const dir = await temporaryDirectory();
      const realPath = path.join(dir, "real.json");
      const record = createSampleRecord(dir);
      await writeConsent(record, realPath);
      const linkPath = path.join(dir, "symlink.json");
      await fs.symlink(realPath, linkPath);
      expect(await readConsent(linkPath)).toEqual({
        state: "disabled",
        reason: "symlink",
      });
    },
  );

  it("returns invalid for a consent file larger than the read cap", async () => {
    const dir = await temporaryDirectory();
    const filePath = path.join(dir, "oversized.json");
    const record = createSampleRecord(dir);
    const oversized = JSON.stringify(record) + " ".repeat(300_000);
    expect(oversized.length).toBeGreaterThan(256 * 1024);
    await writePrivateFile(filePath, oversized);
    expect(await readConsent(filePath)).toEqual({
      state: "disabled",
      reason: "invalid",
    });
  });

  it.skipIf(process.platform === "win32")(
    "returns invalid for a directory at the consent path without hanging",
    async () => {
      const dir = await temporaryDirectory();
      const filePath = path.join(dir, "consent-as-directory");
      await fs.mkdir(filePath, { mode: 0o700 });
      expect(await readConsent(filePath)).toEqual({
        state: "disabled",
        reason: "invalid",
      });
    },
  );
});

describe("retrospective writeConsent and removeConsent", () => {
  it("reads an unknown version before looking at any other field", async () => {
    const dir = await temporaryDirectory();
    const filePath = path.join(dir, "version-5.json");
    const record = {
      ...createSampleRecord(dir),
      consentTextVersion: "5",
      storeRoot: "not-absolute",
    };
    await writePrivateFile(filePath, JSON.stringify(record));
    expect(await readConsent(filePath)).toEqual({
      state: "disabled",
      reason: "version",
    });
  });

  it.each([
    ["array", []],
    ["string", "x"],
    ["object without a version", { schemaVersion: 1 }],
    [
      "object with a different schema version",
      { schemaVersion: 2, consentTextVersion: "6" },
    ],
  ])("treats %s as an invalid consent record", async (_label, value) => {
    const dir = await temporaryDirectory();
    const filePath = path.join(dir, "invalid-version.json");
    await writePrivateFile(filePath, JSON.stringify(value));
    expect(await readConsent(filePath)).toEqual({
      state: "disabled",
      reason: "invalid",
    });
  });

  it.each([
    [
      "missing grant id",
      (record: Record<string, unknown>) => {
        delete record.grantId;
      },
    ],
    [
      "invalid project id",
      (record: Record<string, unknown>) => {
        record.textChoices = [
          {
            projectId: "A".repeat(64),
            name: "project",
            text: "off",
            choiceId: "b".repeat(32),
            onSince: null,
            changedAt: "2026-11-01T12:00:00.000Z",
          },
        ];
      },
    ],
    [
      "duplicate projects",
      (record: Record<string, unknown>) => {
        record.textChoices = [
          {
            projectId: "a".repeat(64),
            name: "one",
            text: "off",
            choiceId: "b".repeat(32),
            onSince: null,
            changedAt: "2026-11-01T12:00:00.000Z",
          },
          {
            projectId: "a".repeat(64),
            name: "two",
            text: "off",
            choiceId: "c".repeat(32),
            onSince: null,
            changedAt: "2026-11-01T12:00:00.000Z",
          },
        ];
      },
    ],
    [
      "duplicate choice ids",
      (record: Record<string, unknown>) => {
        record.textChoices = [
          {
            projectId: "a".repeat(64),
            name: "one",
            text: "off",
            choiceId: "b".repeat(32),
            onSince: null,
            changedAt: "2026-11-01T12:00:00.000Z",
          },
          {
            projectId: "c".repeat(64),
            name: "two",
            text: "off",
            choiceId: "b".repeat(32),
            onSince: null,
            changedAt: "2026-11-01T12:00:00.000Z",
          },
        ];
      },
    ],
    [
      "on without onSince",
      (record: Record<string, unknown>) => {
        record.textChoices = [
          {
            projectId: "a".repeat(64),
            name: "one",
            text: "on",
            choiceId: "b".repeat(32),
            onSince: null,
            changedAt: "2026-11-01T12:00:00.000Z",
          },
        ];
      },
    ],
    [
      "off with onSince",
      (record: Record<string, unknown>) => {
        record.textChoices = [
          {
            projectId: "a".repeat(64),
            name: "one",
            text: "off",
            choiceId: "b".repeat(32),
            onSince: "2026-11-01T12:00:00.000Z",
            changedAt: "2026-11-01T12:00:00.000Z",
          },
        ];
      },
    ],
    [
      "name with control characters",
      (record: Record<string, unknown>) => {
        record.textChoices = [
          {
            projectId: "a".repeat(64),
            name: "bad\u2060name",
            text: "off",
            choiceId: "b".repeat(32),
            onSince: null,
            changedAt: "2026-11-01T12:00:00.000Z",
          },
        ];
      },
    ],
    [
      "more than 200 projects",
      (record: Record<string, unknown>) => {
        record.textChoices = Array.from(
          { length: MAX_TEXT_CHOICES + 1 },
          (_, index) => ({
            projectId: index.toString(16).padStart(64, "0"),
            name: "project",
            text: "off",
            choiceId: index.toString(16).padStart(32, "0"),
            onSince: null,
            changedAt: "2026-11-01T12:00:00.000Z",
          }),
        );
      },
    ],
  ])("rejects version 7 record with %s", async (_label, mutate) => {
    const dir = await temporaryDirectory();
    const filePath = path.join(dir, "invalid-v7.json");
    const record = { ...createSampleRecord(dir) } as unknown as Record<
      string,
      unknown
    >;
    mutate(record);
    await writePrivateFile(filePath, JSON.stringify(record));
    expect(await readConsent(filePath)).toEqual({
      state: "disabled",
      reason: "invalid",
    });
  });

  it("compares every field and choice when checking a consent grant", () => {
    const left = createSampleRecord("/tmp");
    expect(isSameGrant(left, { ...left })).toBe(true);
    expect(isSameGrant(left, { ...left, grantId: "d".repeat(32) })).toBe(false);
    expect(
      isSameGrant(left, {
        ...left,
        futureField: "new",
      } as ConsentRecord),
    ).toBe(false);
    expect(
      isSameGrant(left, {
        ...left,
        textChoices: [
          {
            projectId: "p",
            name: "project",
            text: "off",
            choiceId: "b".repeat(32),
            onSince: null,
            changedAt: "2026-11-01T12:00:00.000Z",
          },
        ],
      }),
    ).toBe(false);
  });

  it("rejects an old lock without running the task", async () => {
    const dir = await temporaryDirectory();
    const filePath = path.join(dir, "consent.json");
    await writePrivateFile(
      consentLockPath(filePath),
      JSON.stringify({
        token: "old",
        at: new Date(Date.now() - 86_400_000).toISOString(),
      }),
    );
    let currentTime = 0;
    const now = vi
      .spyOn(performance, "now")
      .mockImplementation(() => (currentTime += 6_000));
    let ran = false;
    try {
      await expect(
        withConsentLock(async () => {
          ran = true;
        }, filePath),
      ).rejects.toMatchObject({ code: "CONSENT_BUSY" });
    } finally {
      now.mockRestore();
    }
    expect(ran).toBe(false);
    expect(await fs.readFile(consentLockPath(filePath), "utf8")).toContain(
      "old",
    );
  });
  it("uses the consent file plus .lock and preserves task errors", async () => {
    const dir = await temporaryDirectory();
    const filePath = path.join(dir, "consent.json");
    expect(consentLockPath(filePath)).toBe(`${filePath}.lock`);
    const failure = new Error("task failure");
    await expect(
      withConsentLock(async () => {
        throw failure;
      }, filePath),
    ).rejects.toBe(failure);
    await expect(fs.access(consentLockPath(filePath))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("equals the consent text accepted as version 8", () => {
    const versionSixLines = [
      "Retrospective collection runs entirely on your local machine.",
      "Zero model calls and zero network requests are made.",
      "All report files are stored with owner-only private permissions on disk.",
      "Transcripts and session events are read only from the explicitly listed source roots.",
      "Source root and unsupported-store paths are canonicalized (symlinks resolved) before consent, to refuse aliases that would make an unsupported store readable. This uses path metadata only; the check reads no transcript content.",
      "Agent records are read only from the listed agent-record roots. Four fields of each record are kept: agent id, provider, session id and parent agent id. They are used to find which sessions belong to one run.",
      "Outcomes recorded through this server's record_outcome tool are stored in the private store as hashed session, check and attempt references with passed or failed status. No command, message, output, label, path or raw session id is stored. The actor comes from the host session environment, not tool arguments. A recorded outcome is an agent declaration: it is not proof that a check passed, not human correction, and not independent approval. Records are read only under this consent and never sent over the network.",
      "Reports include decisions that agents recorded through this server's record_decision tool, with a short agent-written label. Secrets are removed from labels on a best-effort basis.",
      "Permission-request records include the requested command or title and its verdict. Command and label secret redaction is best-effort; unusual secrets can remain. Permission command text appears only in the ledger and HTML report, not in the summary or tool response.",
      "Reports also read commit, file and line counts and the current branch name from git in the main session's working folder, which is outside the listed source roots. The branch name and the counts are stored. Commit messages, file names and file contents are not stored.",
      "The names of the session's folder and of the folder above it are stored, not the full path.",
    ];
    const countLines = [
      "Messages that arrive in the main session are read on this machine to find the prompts you typed, and to count go-ahead prompts, corrections and finish-check results. From this, only the counts and the last finish-check result are stored, no message text.",
      `If you run or schedule "ags retrospective prepare --finished", AGS makes a report for every finished session in the listed source roots that changed in the last 7 days, or since the date you give. A session is finished when its file has not changed for two hours. AGS reads the first prompt of each one to leave out sessions that another agent started. These reports keep no question text.`,
    ];
    const approvedLines = [
      "Reports count the question forms agents show you through the host's question tool: how many you answered or cancelled, how long each stayed open, and whether the host's timer sent the answer.",
      "Question text is off. You can turn it on for one project with: ags retrospective text-on",
      "When it is on, the record and its HTML page get a copy of each question, its options, which option was preselected or recommended, its short field name, and your answer. The cross-session page shows the questions that came back in two or more sessions, with your answers. Chat messages and the explanations around a question are not copied.",
      "While it counts, AGS loads whole lines of the session file and whole stored records into memory, also when question text is off. When it is off, no question or answer is taken out of them.",
      "Secrets are removed on a best-effort basis; unusual secrets can remain.",
      "These files are private to your user account. An agent running as you could still open them, and a backup or sync of the folder would include them.",
      "A project is one Git clone and its worktrees. To recognise it, AGS reads the location, file number and creation time of its Git folder, and stores a hash of them with the folder's name.",
      "To avoid keeping text from the wrong project, or from before you turned it on, AGS compares the disk number and file number of the session's folder with those of the folder where AGS was started. For a session and its sub-agents, it also checks when they started, when their worktree was created, and whether they were moved.",
      "Text is kept from sessions that start after you turn it on, when the session's own agent prepares the report. Sessions that you choose yourself, also earlier ones, keep text only if you confirm which project they belong to.",
      `After "text-off" reports success, AGS makes no new copies under these settings. The cross-session page shows the old text until it is built again. Stored records keep their text until you delete them, and it can appear on that page again if you turn text back on.`,
      "After a crash, unfinished copies can stay in the report folder. Deleting one record does not remove them; deleting the folder does.",
      "Long text is shortened or left out. Text that cannot be read is left out. The report says so.",
    ];
    const expected = [
      ...versionSixLines,
      ...countLines,
      ...approvedLines,
      "You can revoke this consent at any time by running:",
      "  ags retrospective disable",
      "This deletes your settings and text choices. Stored reports and the cross-session page stay until you delete them.",
    ].join("\n");
    // The line order above is part of the check: the sentence about typed
    // prompts stands once, directly before the question forms.
    expect(CONSENT_TEXT).toBe(expected);
    expect(
      CONSENT_TEXT.match(/Messages that arrive in the main session/g),
    ).toHaveLength(1);
    expect(CONSENT_TEXT).not.toContain(
      "disk number, file number and creation time",
    );
  });
  it("round trips 200 choices with long names and refuses oversized writes", async () => {
    const dir = await temporaryDirectory();
    const filePath = path.join(dir, "large-v7.json");
    const record: ConsentRecord = {
      ...createSampleRecord(dir),
      textChoices: Array.from({ length: MAX_TEXT_CHOICES }, (_, index) => ({
        projectId: index.toString(16).padStart(64, "0"),
        name: "n".repeat(100),
        text: "off" as const,
        choiceId: index.toString(16).padStart(32, "0"),
        onSince: null,
        changedAt: "2026-11-01T12:00:00.000Z",
      })),
    };
    await writeConsent(record, filePath);
    expect(await readConsent(filePath)).toEqual({ state: "enabled", record });

    const tooLarge = {
      ...createSampleRecord(dir),
      allowedSourceRoots: Array.from({ length: 1_000 }, (_, index) =>
        path.resolve(dir, `source-${index}-` + "x".repeat(300)),
      ),
    };
    await expect(
      writeConsent(tooLarge, path.join(dir, "too-large.json")),
    ).rejects.toMatchObject({ code: "INVALID_CONSENT" });
  });

  it("creates owner-only directory and 0600 file on POSIX and round-trips readConsent", async () => {
    const dir = await temporaryDirectory();
    const targetDir = path.join(dir, "sub", "config");
    const filePath = path.join(targetDir, "retrospective-consent.json");
    const record = createSampleRecord(dir);
    await writeConsent(record, filePath);

    if (process.platform !== "win32") {
      const fileStat = await fs.lstat(filePath);
      expect(fileStat.mode & 0o777).toBe(0o600);
      const dirStat = await fs.lstat(targetDir);
      expect(dirStat.mode & 0o077).toBe(0);
    }

    const read = await readConsent(filePath);
    expect(read).toEqual({ state: "enabled", record });
  });

  it("rejects writing an invalid record and leaves no file", async () => {
    const dir = await temporaryDirectory();
    const filePath = path.join(dir, "invalid-write.json");
    const record = {
      ...createSampleRecord(dir),
      storeRoot: "relative/not/allowed",
    } as unknown as ConsentRecord;
    await expect(writeConsent(record, filePath)).rejects.toThrow();
    const exists = await fs
      .access(filePath)
      .then(() => true)
      .catch(() => false);
    expect(exists).toBe(false);
  });

  it("removes consent returning true then false", async () => {
    const dir = await temporaryDirectory();
    const filePath = path.join(dir, "remove-target.json");
    const record = createSampleRecord(dir);
    await writeConsent(record, filePath);
    expect(await removeConsent(filePath)).toBe(true);
    expect(await removeConsent(filePath)).toBe(false);
  });
});
