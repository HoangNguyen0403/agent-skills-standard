import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildServer } from "../src/server";
import { SessionTracker } from "../src/services/SessionTracker";
import { SkillIndex } from "../src/services/SkillIndex";
import { loadPolicyView } from "../src/services/PolicyIndex";
import {
  CONSENT_TEXT,
  CONSENT_TEXT_VERSION,
  readConsent,
  writeConsent,
  type ConsentRecord,
} from "../src/retrospective/consent";
import {
  MAX_OUTCOME_STORE_BYTES,
  appendOutcomeRecord,
  loadOutcomeEvidence,
  outcomeActorRef,
  outcomeStoreFile,
  outcomeTreeRef,
  outcomeInputSchema,
  readOutcomeStore,
  trustedOutcomeActor,
} from "../src/retrospective/outcome-store";
import {
  linkRetries,
  linkVerifications,
} from "../src/retrospective/outcome-evidence";
import {
  RECORD_OUTCOME_DESCRIPTION,
  recordOutcome,
  recordOutcomeSchema as toolOutcomeSchema,
} from "../src/tools/outcome";
import type { ToolContext } from "../src/tools";
import { expectRegisteredSchemaContract } from "./fixtures/schema-contract";

const CHECK = "11111111-1111-4111-8111-111111111111";
const ATTEMPT_1 = "22222222-2222-4222-8222-222222222222";
const ATTEMPT_2 = "33333333-3333-4333-8333-333333333333";
const ATTEMPT_3 = "44444444-4444-4444-8444-444444444444";
const ATTEMPT_4 = "55555555-5555-4555-8555-555555555555";
const MAIN_SESSION = "session-main";
const WORKER_SESSION = "session-worker";
const OTHER_SESSION = "session-other";
const boundSessions = (...sessionIds: string[]) =>
  sessionIds.map((sessionId) => ({ hostId: "local", sessionId }));

const temporaryRoots: string[] = [];

async function temporaryDirectory(): Promise<string> {
  const directory = await fs.mkdtemp(
    path.join(await fs.realpath(os.tmpdir()), "ags-outcome-store-"),
  );
  temporaryRoots.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(
    temporaryRoots.map((directory) =>
      fs.rm(directory, { recursive: true, force: true }).catch(() => undefined),
    ),
  );
  temporaryRoots.length = 0;
});

type Harness = {
  root: string;
  storeRoot: string;
  sourceRoot: string;
  consentPath: string;
};

async function createHarness(): Promise<Harness> {
  const root = await temporaryDirectory();
  const storeRoot = path.join(root, "store");
  const sourceRoot = path.join(root, "source");
  await fs.mkdir(sourceRoot, { recursive: true });
  const consentPath = path.join(root, "retrospective-consent.json");
  const record: ConsentRecord = {
    schemaVersion: 1,
    consentTextVersion: CONSENT_TEXT_VERSION,
    grantId: "a".repeat(32),
    grantedAt: new Date().toISOString(),
    storeRoot,
    allowedSourceRoots: [sourceRoot],
    storageRiskAcknowledged: true,
  };
  await writeConsent(record, consentPath);
  return { root, storeRoot, sourceRoot, consentPath };
}

async function createSkillsFixture(root: string): Promise<string> {
  const skills = path.join(root, "skills");
  await fs.mkdir(skills, { recursive: true });
  await fs.writeFile(
    path.join(skills, "metadata.json"),
    JSON.stringify({
      file_routing: { ts: ["typescript"] },
      broad_globs: ["**/*.ts"],
      base_language_skills: { typescript: "typescript-language" },
    }),
  );
  const skillDir = path.join(skills, "typescript", "typescript-language");
  await fs.mkdir(skillDir, { recursive: true });
  await fs.writeFile(
    path.join(skillDir, "SKILL.md"),
    `---\nname: typescript-language\ndescription: typescript rules\nmetadata:\n  triggers:\n    files: ["**/*.ts"]\n    keywords: ["typescript"]\n---\n# typescript\n`,
  );
  return skills;
}

async function createContext(options: {
  root: string;
  consentPath: string;
  hostEnv: NodeJS.ProcessEnv;
  transport?: "stdio" | "sse";
}): Promise<ToolContext> {
  const skills = await createSkillsFixture(options.root);
  const index = new SkillIndex(skills, path.join(skills, "metadata.json"));
  await index.load();
  return {
    projectRoot: options.root,
    index,
    tracker: new SessionTracker(),
    setup: { kind: "ready" },
    policy: loadPolicyView(options.root),
    transport: options.transport ?? "stdio",
    consentPath: options.consentPath,
    hostEnv: options.hostEnv,
  };
}

function validArgs(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    check_id: CHECK,
    attempt_id: ATTEMPT_1,
    outcome: "failed",
    ...overrides,
  };
}

describe("record_outcome producer and store", () => {
  it("writes a typed record and projects a retry with independent cross-actor verification", async () => {
    const harness = await createHarness();
    const mainEnv = { PI_SESSION_ID: MAIN_SESSION };
    const workerEnv = { PI_SESSION_ID: WORKER_SESSION };
    const ctx = await createContext({
      root: harness.root,
      consentPath: harness.consentPath,
      hostEnv: mainEnv,
    });

    const first = await recordOutcome(validArgs(), ctx);
    expect(first.isError).toBeUndefined();
    expect(first.content[0]?.text).toBe("Outcome record accepted.");

    const retry = await recordOutcome(
      validArgs({
        attempt_id: ATTEMPT_2,
        outcome: "passed",
        retry_of: ATTEMPT_1,
      }),
      ctx,
    );
    expect(retry.isError).toBeUndefined();

    const workerCtx = { ...ctx, hostEnv: workerEnv };
    const verification = await recordOutcome(
      validArgs({
        attempt_id: ATTEMPT_3,
        outcome: "passed",
        verifies: ATTEMPT_2,
      }),
      workerCtx,
    );
    expect(verification.isError).toBeUndefined();

    const treeRef = outcomeTreeRef(MAIN_SESSION);
    const loaded = await loadOutcomeEvidence({
      storeRoot: harness.storeRoot,
      treeRef,
      boundSessions: boundSessions(MAIN_SESSION, WORKER_SESSION),
      cutoff: null,
    });
    const evidence = loaded.evidence;
    expect(loaded.storeHealth).toEqual({ corruptLines: 0 });

    expect(evidence.capture).toBe("declared");
    expect(evidence.treeRef).toBe(treeRef);
    expect(evidence.attempts).toHaveLength(3);
    expect(
      evidence.attempts.every((attempt) =>
        /^[0-9a-f]{32}$/.test(attempt.attemptRef),
      ),
    ).toBe(true);
    expect(evidence.attempts.map((attempt) => attempt.actorRef)).toEqual(
      expect.arrayContaining([
        outcomeActorRef("local", MAIN_SESSION),
        outcomeActorRef("local", WORKER_SESSION),
      ]),
    );

    const retries = linkRetries([evidence]);
    expect(retries).toHaveLength(1);
    expect(retries[0]).toEqual(
      expect.objectContaining({
        treeRef,
        retryActorRef: outcomeActorRef("local", MAIN_SESSION),
        targetActorRef: outcomeActorRef("local", MAIN_SESSION),
        targetOutcome: "failed",
        sameCheck: true,
      }),
    );

    const verifications = linkVerifications([evidence]);
    expect(verifications).toHaveLength(1);
    expect(verifications[0]).toEqual(
      expect.objectContaining({
        treeRef,
        verifierActorRef: outcomeActorRef("local", WORKER_SESSION),
        targetActorRef: outcomeActorRef("local", MAIN_SESSION),
        targetOutcome: "passed",
        independence: "independent",
        outcome: "passed",
      }),
    );
  });

  it("stores only hashed refs and no raw identifiers, commands or labels", async () => {
    const harness = await createHarness();
    const ctx = await createContext({
      root: harness.root,
      consentPath: harness.consentPath,
      hostEnv: { PI_SESSION_ID: MAIN_SESSION },
    });

    await recordOutcome(
      validArgs({
        note: "SECRET-NOTE",
        command: "SECRET-COMMAND",
      }),
      ctx,
    );
    expect(
      await fs.access(outcomeStoreFile(harness.storeRoot)).then(
        () => true,
        () => false,
      ),
    ).toBe(false);

    await recordOutcome(validArgs(), ctx);
    const raw = await fs.readFile(outcomeStoreFile(harness.storeRoot), "utf8");
    expect(raw).not.toContain(CHECK);
    expect(raw).not.toContain(ATTEMPT_1);
    expect(raw).not.toContain(MAIN_SESSION);
    expect(raw).not.toContain("SECRET-NOTE");
    expect(raw).not.toContain("SECRET-COMMAND");
    expect(raw).toContain('"actorRef":"');
    expect(raw).toContain('"attemptRef":"');
    expect(raw).toContain('"outcome":"failed"');
  });

  it("rejects caller-asserted actor, source, human correction, verdict or independent approval", async () => {
    const harness = await createHarness();
    const ctx = await createContext({
      root: harness.root,
      consentPath: harness.consentPath,
      hostEnv: { PI_SESSION_ID: MAIN_SESSION },
    });

    for (const extra of [
      { actor_ref: "user-chosen" },
      { source: "attributed-correction" },
      { human: true },
      { independent: true },
      { verdict: "passed" },
      { approved: true },
    ]) {
      const result = await recordOutcome(validArgs(extra), ctx);
      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toContain("Invalid outcome fields");
      expect(result.content[0]?.text).not.toContain("user-chosen");
    }
    expect(
      await fs.access(outcomeStoreFile(harness.storeRoot)).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
  });

  it("rejects non-UUID ids and contradictory relationships", async () => {
    const harness = await createHarness();
    const ctx = await createContext({
      root: harness.root,
      consentPath: harness.consentPath,
      hostEnv: { PI_SESSION_ID: MAIN_SESSION },
    });

    expect(
      (await recordOutcome(validArgs({ check_id: "lint check" }), ctx)).isError,
    ).toBe(true);
    expect(
      (
        await recordOutcome(
          validArgs({ retry_of: ATTEMPT_2, verifies: ATTEMPT_3 }),
          ctx,
        )
      ).isError,
    ).toBe(true);
    expect(
      (await recordOutcome(validArgs({ retry_of: ATTEMPT_1 }), ctx)).isError,
    ).toBe(true);
    expect(
      (await recordOutcome(validArgs({ verifies: ATTEMPT_1 }), ctx)).isError,
    ).toBe(true);
  });

  it("is idempotent for the same attempt and refuses a conflicting reuse", async () => {
    const harness = await createHarness();
    const ctx = await createContext({
      root: harness.root,
      consentPath: harness.consentPath,
      hostEnv: { PI_SESSION_ID: MAIN_SESSION },
    });

    expect((await recordOutcome(validArgs(), ctx)).content[0]?.text).toBe(
      "Outcome record accepted.",
    );
    expect((await recordOutcome(validArgs(), ctx)).content[0]?.text).toBe(
      "Outcome record already accepted.",
    );
    const conflict = await recordOutcome(validArgs({ outcome: "passed" }), ctx);
    expect(conflict.isError).toBe(true);
    expect(conflict.content[0]?.text).toBe(
      "Outcome record conflicts with an existing attempt.",
    );

    const lines = (
      await fs.readFile(outcomeStoreFile(harness.storeRoot), "utf8")
    )
      .trim()
      .split("\n");
    expect(lines).toHaveLength(1);
  });

  it("fails closed without trusted host context", async () => {
    const harness = await createHarness();
    const ctx = await createContext({
      root: harness.root,
      consentPath: harness.consentPath,
      hostEnv: {},
    });

    const result = await recordOutcome(validArgs(), ctx);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain(
      "no trusted host session context",
    );
    expect(
      await fs.access(outcomeStoreFile(harness.storeRoot)).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
  });

  it("rejects an invalid trusted session id instead of hashing free text", async () => {
    const harness = await createHarness();
    const ctx = await createContext({
      root: harness.root,
      consentPath: harness.consentPath,
      hostEnv: { PI_SESSION_ID: "session with spaces" },
    });

    expect(
      trustedOutcomeActor({ PI_SESSION_ID: "session with spaces" }),
    ).toBeNull();
    expect((await recordOutcome(validArgs(), ctx)).isError).toBe(true);
  });

  it("rejects old consent and does not read or write the store", async () => {
    const harness = await createHarness();
    const stalePath = path.join(harness.root, "stale-consent.json");
    await fs.mkdir(path.dirname(stalePath), { recursive: true, mode: 0o700 });
    await fs.writeFile(
      stalePath,
      JSON.stringify({
        schemaVersion: 1,
        consentTextVersion: "5",
        grantedAt: new Date().toISOString(),
        storeRoot: harness.storeRoot,
        allowedSourceRoots: [harness.sourceRoot],
        storageRiskAcknowledged: true,
      }),
      { mode: 0o600 },
    );
    if (process.platform !== "win32") await fs.chmod(stalePath, 0o600);
    expect(await readConsent(stalePath)).toEqual({
      state: "disabled",
      reason: "version",
    });

    const ctx = await createContext({
      root: harness.root,
      consentPath: stalePath,
      hostEnv: { PI_SESSION_ID: MAIN_SESSION },
    });
    const result = await recordOutcome(validArgs(), ctx);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain("disabled");
    expect(
      await fs.access(outcomeStoreFile(harness.storeRoot)).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
  });

  it("rejects non-stdio transports", async () => {
    const harness = await createHarness();
    const ctx = await createContext({
      root: harness.root,
      consentPath: harness.consentPath,
      hostEnv: { PI_SESSION_ID: MAIN_SESSION },
      transport: "sse",
    });

    const result = await recordOutcome(validArgs(), ctx);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain("unavailable on this transport");
    expect(
      await fs.access(outcomeStoreFile(harness.storeRoot)).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
  });

  it("excludes valid records from other trees from counts and replay", async () => {
    const harness = await createHarness();
    const ctx = await createContext({
      root: harness.root,
      consentPath: harness.consentPath,
      hostEnv: { PI_SESSION_ID: MAIN_SESSION },
    });
    await recordOutcome(validArgs(), ctx);
    const treeRef = outcomeTreeRef(MAIN_SESSION);
    const before = await loadOutcomeEvidence({
      storeRoot: harness.storeRoot,
      treeRef,
      boundSessions: boundSessions(MAIN_SESSION),
      cutoff: null,
    });
    await recordOutcome(validArgs({ attempt_id: ATTEMPT_4 }), {
      ...ctx,
      hostEnv: { PI_SESSION_ID: OTHER_SESSION },
    });

    const bound = await readOutcomeStore({
      storeRoot: harness.storeRoot,
      boundActorRefs: new Set([outcomeActorRef("local", MAIN_SESSION)]),
    });
    expect(bound.state).toBe("ok");
    if (bound.state !== "ok") return;
    expect(bound.records).toHaveLength(1);
    expect(bound.records[0]?.actorRef).toBe(
      outcomeActorRef("local", MAIN_SESSION),
    );
    expect(bound.omitted).toBe(0);

    const after = await loadOutcomeEvidence({
      storeRoot: harness.storeRoot,
      treeRef,
      boundSessions: boundSessions(MAIN_SESSION),
      cutoff: null,
    });
    expect(after.evidence).toEqual(before.evidence);
    expect(after.storeHealth).toEqual(before.storeHealth);
  });
  it("excludes declarations recorded after the tree cutoff from projection", async () => {
    const harness = await createHarness();
    const earlierAt = "2025-01-01T00:00:00.000Z";
    const cutoff = earlierAt;
    const earlier = await appendOutcomeRecord({
      storeRoot: harness.storeRoot,
      env: { PI_SESSION_ID: MAIN_SESSION },
      outcome: validArgs(),
      now: new Date(earlierAt),
      revalidateConsent: async () => true,
    });
    expect(earlier.state).toBe("recorded");

    const treeRef = outcomeTreeRef(MAIN_SESSION);
    const before = await loadOutcomeEvidence({
      storeRoot: harness.storeRoot,
      treeRef,
      boundSessions: boundSessions(MAIN_SESSION),
      cutoff,
    });
    const later = await appendOutcomeRecord({
      storeRoot: harness.storeRoot,
      env: { PI_SESSION_ID: MAIN_SESSION },
      outcome: validArgs({ attempt_id: ATTEMPT_2 }),
      now: new Date("2025-01-01T00:00:00.001Z"),
      revalidateConsent: async () => true,
    });
    await fs.appendFile(
      outcomeStoreFile(harness.storeRoot),
      `${JSON.stringify({
        schemaVersion: 2,
        recordedAt: "2025-01-01T00:00:00.002Z",
        actorRef: outcomeActorRef("local", MAIN_SESSION),
        checkRef: "a".repeat(32),
        attemptRef: "b".repeat(32),
        outcome: "unknown",
      })}\n`,
    );
    expect(later.state).toBe("recorded");

    const after = await loadOutcomeEvidence({
      storeRoot: harness.storeRoot,
      treeRef,
      boundSessions: boundSessions(MAIN_SESSION),
      cutoff,
    });
    expect(after.evidence).toEqual(before.evidence);

    const unbounded = await loadOutcomeEvidence({
      storeRoot: harness.storeRoot,
      treeRef,
      boundSessions: boundSessions(MAIN_SESSION),
      cutoff: null,
    });
    expect(unbounded.evidence.attempts).toHaveLength(2);
    expect(unbounded.evidence.omitted).toBe(1);
  });

  it("reports null store health when the outcome store is absent", async () => {
    const harness = await createHarness();
    const loaded = await loadOutcomeEvidence({
      storeRoot: harness.storeRoot,
      treeRef: outcomeTreeRef(MAIN_SESSION),
      boundSessions: boundSessions(MAIN_SESSION),
      cutoff: null,
    });
    expect(loaded.evidence.capture).toBe("empty");
    expect(loaded.storeHealth).toBeNull();
  });

  it("keeps unattributable corrupt lines out of tree projection", async () => {
    const harness = await createHarness();
    const ctx = await createContext({
      root: harness.root,
      consentPath: harness.consentPath,
      hostEnv: { PI_SESSION_ID: MAIN_SESSION },
    });
    await recordOutcome(validArgs(), ctx);
    const treeRef = outcomeTreeRef(MAIN_SESSION);
    const before = await loadOutcomeEvidence({
      storeRoot: harness.storeRoot,
      treeRef,
      boundSessions: boundSessions(MAIN_SESSION),
      cutoff: null,
    });
    expect(before.storeHealth).toEqual({ corruptLines: 0 });

    const validLine = (
      await fs.readFile(outcomeStoreFile(harness.storeRoot), "utf8")
    ).trimEnd();
    await fs.appendFile(
      outcomeStoreFile(harness.storeRoot),
      `not-json\n${validLine}${" ".repeat(4097)}\n`,
    );
    const read = await readOutcomeStore({
      storeRoot: harness.storeRoot,
      boundActorRefs: new Set([outcomeActorRef("local", MAIN_SESSION)]),
    });
    expect(read.state).toBe("ok");
    if (read.state !== "ok") return;
    expect(read.omitted).toBe(0);
    expect(read.storeHealth.corruptLines).toBe(2);

    const after = await loadOutcomeEvidence({
      storeRoot: harness.storeRoot,
      treeRef,
      boundSessions: boundSessions(MAIN_SESSION),
      cutoff: null,
    });
    expect(after.evidence).toEqual(before.evidence);
    expect(after.storeHealth).toEqual({ corruptLines: 2 });
  });

  it("counts invalid records attributable to a bound actor as omitted", async () => {
    const harness = await createHarness();
    const ctx = await createContext({
      root: harness.root,
      consentPath: harness.consentPath,
      hostEnv: { PI_SESSION_ID: MAIN_SESSION },
    });
    await recordOutcome(validArgs(), ctx);
    const target = outcomeStoreFile(harness.storeRoot);
    const valid = await fs.readFile(target, "utf8");
    const invalid = JSON.parse(valid.trim()) as Record<string, unknown>;
    invalid.outcome = "unknown";
    await fs.appendFile(target, `${JSON.stringify(invalid)}\n`);

    const read = await readOutcomeStore({
      storeRoot: harness.storeRoot,
      boundActorRefs: new Set([outcomeActorRef("local", MAIN_SESSION)]),
    });
    expect(read.state).toBe("ok");
    if (read.state !== "ok") return;
    expect(read.omitted).toBe(1);
    expect(read.storeHealth.corruptLines).toBe(1);
    expect(read.records).toHaveLength(1);
  });

  it("reports an unreadable store as unavailable rather than zero records", async () => {
    const harness = await createHarness();
    const ctx = await createContext({
      root: harness.root,
      consentPath: harness.consentPath,
      hostEnv: { PI_SESSION_ID: MAIN_SESSION },
    });
    await recordOutcome(validArgs(), ctx);
    if (process.platform !== "win32") {
      await fs.chmod(outcomeStoreFile(harness.storeRoot), 0o644);
      const read = await readOutcomeStore({
        storeRoot: harness.storeRoot,
        boundActorRefs: new Set([outcomeActorRef("local", MAIN_SESSION)]),
      });
      expect(read).toEqual({ state: "unavailable" });
      const evidence = await loadOutcomeEvidence({
        storeRoot: harness.storeRoot,
        treeRef: outcomeTreeRef(MAIN_SESSION),
        boundSessions: boundSessions(MAIN_SESSION),
        cutoff: null,
      });
      expect(evidence.evidence.capture).toBe("unavailable");
      expect(evidence.storeHealth).toBeNull();
    }
  });

  it("rejects a same-root regrant before appending", async () => {
    const harness = await createHarness();
    const ctx = await createContext({
      root: harness.root,
      consentPath: harness.consentPath,
      hostEnv: { PI_SESSION_ID: MAIN_SESSION },
    });

    const result = await recordOutcome(validArgs(), ctx, {
      afterConsentRead: async () => {
        const current = await readConsent(harness.consentPath);
        if (current.state !== "enabled")
          throw new Error("fixture consent missing");
        await writeConsent(
          {
            ...current.record,
            grantedAt: new Date(Date.now() + 1000).toISOString(),
          },
          harness.consentPath,
        );
      },
    });

    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain(
      "consent was revoked or rescoped",
    );
    expect(
      await fs.access(outcomeStoreFile(harness.storeRoot)).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
  });

  it("refuses an append when the caller's consent revalidation returns false", async () => {
    const harness = await createHarness();

    const result = await appendOutcomeRecord({
      storeRoot: harness.storeRoot,
      env: { PI_SESSION_ID: MAIN_SESSION },
      outcome: validArgs(),
      revalidateConsent: async () => false,
    });

    expect(result).toEqual({ state: "consent-revoked" });
    expect(
      await fs.access(outcomeStoreFile(harness.storeRoot)).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
  });
  it("revalidates consent after opening the store and before writing", async () => {
    const harness = await createHarness();
    const first = await appendOutcomeRecord({
      storeRoot: harness.storeRoot,
      env: { PI_SESSION_ID: MAIN_SESSION },
      outcome: validArgs(),
      revalidateConsent: async () => true,
    });
    expect(first).toEqual({ state: "recorded" });
    const target = outcomeStoreFile(harness.storeRoot);
    const before = await fs.readFile(target, "utf8");
    let validations = 0;

    const result = await appendOutcomeRecord({
      storeRoot: harness.storeRoot,
      env: { PI_SESSION_ID: MAIN_SESSION },
      outcome: validArgs({ attempt_id: ATTEMPT_2 }),
      revalidateConsent: async () => {
        validations += 1;
        return validations < 3;
      },
    });

    expect(result).toEqual({ state: "consent-revoked" });
    expect(validations).toBe(3);
    expect(await fs.readFile(target, "utf8")).toBe(before);
  });

  it("keeps the documented store and per-line bounds", () => {
    expect(MAX_OUTCOME_STORE_BYTES).toBe(2 * 1024 * 1024);
    expect(trustedOutcomeActor({ PI_SESSION_ID: "session-1" })).toBe(
      outcomeActorRef("local", "session-1"),
    );
    expect(outcomeActorRef("local", "same-session")).not.toBe(
      outcomeActorRef("other-host", "same-session"),
    );
  });
});

describe("record_outcome tool registration", () => {
  it("registers on stdio with the strict schema and fixed receipt", async () => {
    const harness = await createHarness();
    const server = await buildServer(
      {
        projectRoot: harness.root,
        skillsDir: null,
        setup: { kind: "ready" },
      },
      {
        transport: "stdio",
        consentPath: harness.consentPath,
        hostEnv: { PI_SESSION_ID: MAIN_SESSION },
      },
    );
    interface RegisteredTool {
      description: string;
      inputSchema: unknown;
      handler: (args: Record<string, unknown>) => Promise<{
        content: Array<{ text: string }>;
        isError?: boolean;
      }>;
    }
    interface ServerWithTools {
      _registeredTools: Record<string, RegisteredTool>;
    }
    const tools = (server as unknown as ServerWithTools)._registeredTools;
    const tool = tools["record_outcome"];
    expect(tool).toBeDefined();
    expect(tool.description).toBe(RECORD_OUTCOME_DESCRIPTION);
    await expectRegisteredSchemaContract(
      tool.inputSchema,
      toolOutcomeSchema,
      { valid: validArgs(), invalid: { ...validArgs(), extra: "rejected" } },
      "record_outcome",
    );
    expect(tool.description).toContain("not proof");

    const result = await tool.handler(validArgs());
    expect(result.isError).toBeUndefined();
    expect(result.content[0]?.text).toBe("Outcome record accepted.");
    expect(result.content[0]?.text).not.toContain(CHECK);
    expect(result.content[0]?.text).not.toContain("failed");
  });

  it("is absent when the server is built for SSE", async () => {
    const harness = await createHarness();
    const server = await buildServer(
      {
        projectRoot: harness.root,
        skillsDir: null,
        setup: { kind: "ready" },
      },
      { transport: "sse", consentPath: harness.consentPath },
    );
    interface ServerWithTools {
      _registeredTools: Record<string, unknown>;
    }
    const tools = (server as unknown as ServerWithTools)._registeredTools;
    expect(tools["record_outcome"]).toBeUndefined();
  });
});

describe("outcome consent disclosure", () => {
  it("names hashed outcome recording without claiming verification or approval", () => {
    expect(CONSENT_TEXT).toContain("record_outcome");
    expect(CONSENT_TEXT).toContain(
      "hashed session, check and attempt references",
    );
    expect(CONSENT_TEXT).toContain("not proof that a check passed");
    expect(CONSENT_TEXT).toContain("not human correction");
    expect(CONSENT_TEXT).toContain("never sent over the network");
    expect(outcomeInputSchema).toBe(toolOutcomeSchema);
  });
});
