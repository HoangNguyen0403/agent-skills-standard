import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  deriveChatState,
  deriveTasks,
  isMainChat,
  parseVerdictLine,
  type VerdictRecordLine,
} from "../../paseo-plugins/task-verdict/shared/verdicts";
import { VerdictStore } from "../../paseo-plugins/task-verdict/server/store";

function tmpDataDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "task-verdict-test-"));
}

function makeStore(dir: string): VerdictStore {
  return new VerdictStore(path.join(dir, "verdicts.jsonl"));
}

test("AC-001: isMainChat allows main chats and excludes workers and background helpers", () => {
  assert.equal(isMainChat({ parentAgentId: null, background: false }), true);
  assert.equal(isMainChat({ parentAgentId: "", background: false }), true);
  assert.equal(isMainChat({ background: false }), true);

  assert.equal(isMainChat({ parentAgentId: null, background: true }), false);
  assert.equal(
    isMainChat({ parentAgentId: "agent-parent", background: false }),
    false,
  );
  assert.equal(
    isMainChat({ parentAgentId: "agent-parent", background: true }),
    false,
  );
  assert.equal(isMainChat(null), false);
  assert.equal(isMainChat(undefined), false);
});

test("AC-004: choice table rows produce expected tasks, correction rounds, and preserve history", async () => {
  const agentId = "chat-1";
  const workspaceId = "ws-1";

  // Row 1: Accepted -> Fix my last one: Failed => One failed task
  {
    const dir = tmpDataDir();
    const store = makeStore(dir);
    const r1 = await store.saveVerdict({
      agentId,
      workspaceId,
      value: "accepted",
      expectedLatestLineId: null,
      now: new Date("2027-01-01T10:00:00.000Z"),
    });
    assert.equal(r1.ok, true);
    const r2 = await store.saveVerdict({
      agentId,
      workspaceId,
      value: "failed",
      mode: "correct",
      expectedLatestLineId: r1.state.latestLineId,
      now: new Date("2027-01-01T10:05:00.000Z"),
    });
    assert.equal(r2.ok, true);
    const derived = deriveTasks(r2.state.verdicts);
    assert.equal(derived.tasks.length, 1);
    assert.equal(derived.tasks[0].status, "failed");
    assert.equal(derived.tasks[0].startedAfter, null);
    assert.equal(derived.tasks[0].endedAt, "2027-01-01T10:00:00.000Z");
    assert.equal(derived.tasks[0].correctionRounds, 0);
    assert.equal(derived.openState, "not_rated");
    // Earlier value stays in history
    assert.deepEqual(r2.state.verdicts[0].history, [
      { at: "2027-01-01T10:00:00.000Z", value: "accepted" },
      { at: "2027-01-01T10:05:00.000Z", value: "failed" },
    ]);
  }

  // Row 2: Accepted -> New verdict: Failed => One accepted task and one failed task
  {
    const dir = tmpDataDir();
    const store = makeStore(dir);
    const r1 = await store.saveVerdict({
      agentId,
      workspaceId,
      value: "accepted",
      expectedLatestLineId: null,
      now: new Date("2027-01-01T10:00:00.000Z"),
    });
    assert.equal(r1.ok, true);
    const r2 = await store.saveVerdict({
      agentId,
      workspaceId,
      value: "failed",
      mode: "new",
      expectedLatestLineId: r1.state.latestLineId,
      now: new Date("2027-01-01T10:10:00.000Z"),
    });
    assert.equal(r2.ok, true);
    const derived = deriveTasks(r2.state.verdicts);
    assert.equal(derived.tasks.length, 2);
    assert.equal(derived.tasks[0].status, "accepted");
    assert.equal(derived.tasks[0].startedAfter, null);
    assert.equal(derived.tasks[0].endedAt, "2027-01-01T10:00:00.000Z");
    assert.equal(derived.tasks[1].status, "failed");
    assert.equal(derived.tasks[1].startedAfter, "2027-01-01T10:00:00.000Z");
    assert.equal(derived.tasks[1].endedAt, "2027-01-01T10:10:00.000Z");
    assert.equal(derived.openState, "not_rated");
  }

  // Row 3: Needs fix -> New verdict: Accepted => One accepted task with a correction round
  {
    const dir = tmpDataDir();
    const store = makeStore(dir);
    const r1 = await store.saveVerdict({
      agentId,
      workspaceId,
      value: "needs_fix",
      expectedLatestLineId: null,
      now: new Date("2027-01-01T10:00:00.000Z"),
    });
    assert.equal(r1.ok, true);
    const r2 = await store.saveVerdict({
      agentId,
      workspaceId,
      value: "accepted",
      mode: "new",
      expectedLatestLineId: r1.state.latestLineId,
      now: new Date("2027-01-01T10:10:00.000Z"),
    });
    assert.equal(r2.ok, true);
    const derived = deriveTasks(r2.state.verdicts);
    assert.equal(derived.tasks.length, 1);
    assert.equal(derived.tasks[0].status, "accepted");
    assert.equal(derived.tasks[0].startedAfter, null);
    assert.equal(derived.tasks[0].endedAt, "2027-01-01T10:10:00.000Z");
    assert.equal(derived.tasks[0].correctionRounds, 1);
    assert.equal(derived.openState, "not_rated");
  }

  // Row 4: Needs fix -> Fix my last one: Accepted => One accepted task without a correction round
  {
    const dir = tmpDataDir();
    const store = makeStore(dir);
    const r1 = await store.saveVerdict({
      agentId,
      workspaceId,
      value: "needs_fix",
      expectedLatestLineId: null,
      now: new Date("2027-01-01T10:00:00.000Z"),
    });
    assert.equal(r1.ok, true);
    const r2 = await store.saveVerdict({
      agentId,
      workspaceId,
      value: "accepted",
      mode: "correct",
      expectedLatestLineId: r1.state.latestLineId,
      now: new Date("2027-01-01T10:05:00.000Z"),
    });
    assert.equal(r2.ok, true);
    const derived = deriveTasks(r2.state.verdicts);
    assert.equal(derived.tasks.length, 1);
    assert.equal(derived.tasks[0].status, "accepted");
    assert.equal(derived.tasks[0].correctionRounds, 0);
    assert.equal(derived.tasks[0].startedAfter, null);
    assert.equal(derived.tasks[0].endedAt, "2027-01-01T10:00:00.000Z");
    assert.deepEqual(r2.state.verdicts[0].history, [
      { at: "2027-01-01T10:00:00.000Z", value: "needs_fix" },
      { at: "2027-01-01T10:05:00.000Z", value: "accepted" },
    ]);
  }

  // Row 5 & 6: Accepted, then more work -> Fix my last one: Failed / Needs fix
  {
    const dir = tmpDataDir();
    const store = makeStore(dir);
    const r1 = await store.saveVerdict({
      agentId,
      workspaceId,
      value: "accepted",
      expectedLatestLineId: null,
      now: new Date("2027-01-01T10:00:00.000Z"),
    });
    assert.equal(r1.ok, true);
    // Row 5: Fix my last one: Failed => One failed task, later work is not rated
    const r2 = await store.saveVerdict({
      agentId,
      workspaceId,
      value: "failed",
      mode: "correct",
      expectedLatestLineId: r1.state.latestLineId,
      now: new Date("2027-01-01T10:20:00.000Z"),
    });
    assert.equal(r2.ok, true);
    const d5 = deriveTasks(r2.state.verdicts);
    assert.equal(d5.tasks.length, 1);
    assert.equal(d5.tasks[0].status, "failed");
    assert.equal(d5.tasks[0].startedAfter, null);
    assert.equal(d5.tasks[0].endedAt, "2027-01-01T10:00:00.000Z");
    assert.equal(d5.openState, "not_rated");
    assert.deepEqual(r2.state.verdicts[0].history, [
      { at: "2027-01-01T10:00:00.000Z", value: "accepted" },
      { at: "2027-01-01T10:20:00.000Z", value: "failed" },
    ]);

    // Row 6: Fix my last one: Needs fix => One open task in correction
    const r3 = await store.saveVerdict({
      agentId,
      workspaceId,
      value: "needs_fix",
      mode: "correct",
      expectedLatestLineId: r2.state.latestLineId,
      now: new Date("2027-01-01T10:25:00.000Z"),
    });
    assert.equal(r3.ok, true);
    const d6 = deriveTasks(r3.state.verdicts);
    assert.equal(d6.tasks.length, 0);
    assert.equal(d6.openState, "in_correction");
    assert.equal(d6.openCorrectionRounds, 1);

    // Row 7: From Row 6 -> New verdict: Failed => One failed task with a correction round
    const r4 = await store.saveVerdict({
      agentId,
      workspaceId,
      value: "failed",
      mode: "new",
      expectedLatestLineId: r3.state.latestLineId,
      now: new Date("2027-01-01T10:30:00.000Z"),
    });
    assert.equal(r4.ok, true);
    const d7 = deriveTasks(r4.state.verdicts);
    assert.equal(d7.tasks.length, 1);
    assert.equal(d7.tasks[0].status, "failed");
    assert.equal(d7.tasks[0].startedAfter, null);
    assert.equal(d7.tasks[0].endedAt, "2027-01-01T10:30:00.000Z");
    assert.equal(d7.tasks[0].correctionRounds, 1);
    assert.equal(d7.openState, "not_rated");
    assert.deepEqual(r4.state.verdicts[0].history, [
      { at: "2027-01-01T10:00:00.000Z", value: "accepted" },
      { at: "2027-01-01T10:20:00.000Z", value: "failed" },
      { at: "2027-01-01T10:25:00.000Z", value: "needs_fix" },
    ]);
  }

  // Row 8: From Row 6 -> Fix my last one: Failed (instead) => One failed task without a correction round
  {
    const dir = tmpDataDir();
    const store = makeStore(dir);
    const r1 = await store.saveVerdict({
      agentId,
      workspaceId,
      value: "accepted",
      expectedLatestLineId: null,
      now: new Date("2027-01-01T10:00:00.000Z"),
    });
    assert.equal(r1.ok, true);
    const r2 = await store.saveVerdict({
      agentId,
      workspaceId,
      value: "needs_fix",
      mode: "correct",
      expectedLatestLineId: r1.state.latestLineId,
      now: new Date("2027-01-01T10:25:00.000Z"),
    });
    assert.equal(r2.ok, true);
    const r3 = await store.saveVerdict({
      agentId,
      workspaceId,
      value: "failed",
      mode: "correct",
      expectedLatestLineId: r2.state.latestLineId,
      now: new Date("2027-01-01T10:30:00.000Z"),
    });
    assert.equal(r3.ok, true);
    const d8 = deriveTasks(r3.state.verdicts);
    assert.equal(d8.tasks.length, 1);
    assert.equal(d8.tasks[0].status, "failed");
    assert.equal(d8.tasks[0].startedAfter, null);
    assert.equal(d8.tasks[0].endedAt, "2027-01-01T10:00:00.000Z");
    assert.equal(d8.tasks[0].correctionRounds, 0);
    assert.deepEqual(r3.state.verdicts[0].history, [
      { at: "2027-01-01T10:00:00.000Z", value: "accepted" },
      { at: "2027-01-01T10:25:00.000Z", value: "needs_fix" },
      { at: "2027-01-01T10:30:00.000Z", value: "failed" },
    ]);
  }
});

test("AC-005: writes append-only records with owner-only permissions, minimal fields, and tolerates partial last line", async () => {
  const dir = tmpDataDir();
  const filePath = path.join(dir, "verdicts.jsonl");
  const store1 = makeStore(dir);

  const saved = await store1.saveVerdict({
    agentId: "chat-a",
    workspaceId: "ws-a",
    value: "accepted",
    expectedLatestLineId: null,
    now: new Date("2027-01-01T11:00:00.000Z"),
  });
  assert.equal(saved.ok, true);
  assert.ok(saved.verdictId);

  const changed = await store1.saveVerdict({
    agentId: "chat-a",
    workspaceId: "ws-a",
    value: "needs_fix",
    mode: "correct",
    expectedLatestLineId: saved.state.latestLineId,
    now: new Date("2027-01-01T11:00:10.000Z"),
  });
  assert.equal(changed.ok, true);

  const reasoned = await store1.addReason({
    agentId: "chat-a",
    verdictId: saved.verdictId,
    reason: "Missing unit test",
    now: new Date("2027-01-01T11:00:20.000Z"),
  });
  assert.equal(reasoned.ok, true);

  const stat = fs.statSync(filePath);
  assert.equal(stat.mode & 0o777, 0o600);

  const rawLines = fs.readFileSync(filePath, "utf8").trim().split("\n");
  assert.equal(rawLines.length, 3);
  const parsedVerdict = JSON.parse(rawLines[0]) as Record<string, unknown>;
  assert.deepEqual(Object.keys(parsedVerdict).sort(), [
    "agentId",
    "at",
    "id",
    "v",
    "value",
    "workspaceId",
  ]);
  assert.equal(parsedVerdict.v, 1);
  assert.equal(parsedVerdict.value, "accepted");
  assert.equal(parsedVerdict.agentId, "chat-a");
  assert.equal(parsedVerdict.workspaceId, "ws-a");

  const parsedChange = JSON.parse(rawLines[1]) as Record<string, unknown>;
  assert.deepEqual(Object.keys(parsedChange).sort(), [
    "at",
    "id",
    "target",
    "v",
    "value",
  ]);
  assert.equal(parsedChange.v, 1);
  assert.equal(parsedChange.target, saved.verdictId);
  assert.equal(parsedChange.value, "needs_fix");

  const parsedReason = JSON.parse(rawLines[2]) as Record<string, unknown>;
  assert.deepEqual(Object.keys(parsedReason).sort(), [
    "at",
    "id",
    "reason",
    "target",
    "v",
  ]);
  assert.equal(parsedReason.v, 1);
  assert.equal(parsedReason.target, saved.verdictId);
  assert.equal(parsedReason.reason, "Missing unit test");

  // Simulate interrupted write (partial last line without trailing newline)
  fs.appendFileSync(
    filePath,
    '{"v":1,"id":"partial-id","at":"2027-01-01T11:01',
    "utf8",
  );

  // Reading in a new store ignores the partial last line
  const store2 = makeStore(dir);
  const readBack = await store2.getChatState("chat-a");
  assert.equal(readBack.lastVerdict?.id, saved.verdictId);
  assert.equal(readBack.lastVerdict?.value, "needs_fix");
  assert.equal(readBack.lastVerdict?.reason, "Missing unit test");

  // Appending after a partial last line does not corrupt the next record
  const nextSave = await store2.saveVerdict({
    agentId: "chat-a",
    workspaceId: "ws-a",
    value: "failed",
    mode: "new",
    expectedLatestLineId: readBack.latestLineId,
    now: new Date("2027-01-01T11:05:00.000Z"),
  });
  assert.equal(nextSave.ok, true);

  const store3 = makeStore(dir);
  const afterNext = await store3.getChatState("chat-a");
  assert.equal(afterNext.verdicts.length, 2);
  assert.equal(afterNext.lastVerdict?.value, "failed");
});

test("AC-014: server refuses a save without new or correct once a verdict exists and writes nothing", async () => {
  const dir = tmpDataDir();
  const filePath = path.join(dir, "verdicts.jsonl");
  const store = makeStore(dir);

  const first = await store.saveVerdict({
    agentId: "chat-b",
    workspaceId: "ws-b",
    value: "accepted",
    expectedLatestLineId: null,
  });
  assert.equal(first.ok, true);
  const beforeBytes = fs.readFileSync(filePath, "utf8");

  const refused = await store.saveVerdict({
    agentId: "chat-b",
    workspaceId: "ws-b",
    value: "failed",
    expectedLatestLineId: first.state.latestLineId,
  });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, "mode_required");
  assert.equal(fs.readFileSync(filePath, "utf8"), beforeBytes);
});

test("AC-015: stale save is refused without writing, and late reasons attach to their own verdict", async () => {
  const dir = tmpDataDir();
  const filePath = path.join(dir, "verdicts.jsonl");
  const store = makeStore(dir);

  // Window 1 saves V1
  const v1 = await store.saveVerdict({
    agentId: "chat-c",
    workspaceId: "ws-c",
    value: "needs_fix",
    expectedLatestLineId: null,
    now: new Date("2027-01-01T12:00:00.000Z"),
  });
  assert.equal(v1.ok, true);
  const v1Id = v1.verdictId!;

  // Window 2 saves V2 (new verdict)
  const v2 = await store.saveVerdict({
    agentId: "chat-c",
    workspaceId: "ws-c",
    value: "accepted",
    mode: "new",
    expectedLatestLineId: v1.state.latestLineId,
    now: new Date("2027-01-01T12:10:00.000Z"),
  });
  assert.equal(v2.ok, true);
  const v2Id = v2.verdictId!;

  // Window 1 tries a stale save using V1's latestLineId -> refused, nothing written
  const beforeStale = fs.readFileSync(filePath, "utf8");
  const stale = await store.saveVerdict({
    agentId: "chat-c",
    workspaceId: "ws-c",
    value: "failed",
    mode: "correct",
    expectedLatestLineId: v1.state.latestLineId,
  });
  assert.equal(stale.ok, false);
  assert.equal(stale.reason, "stale");
  assert.equal(stale.state.latestLineId, v2.state.latestLineId);
  assert.equal(fs.readFileSync(filePath, "utf8"), beforeStale);

  // Change V2 to failed
  const changedV2 = await store.saveVerdict({
    agentId: "chat-c",
    workspaceId: "ws-c",
    value: "failed",
    mode: "correct",
    expectedLatestLineId: v2.state.latestLineId,
    now: new Date("2027-01-01T12:12:00.000Z"),
  });
  assert.equal(changedV2.ok, true);

  // Add a late reason to the changed verdict V2, and another late reason to the older verdict V1
  const rOnV2 = await store.addReason({
    agentId: "chat-c",
    verdictId: v2Id,
    reason: "Tests still fail on CI",
    now: new Date("2027-01-01T12:15:00.000Z"),
  });
  assert.equal(rOnV2.ok, true);

  const rOnV1 = await store.addReason({
    agentId: "chat-c",
    verdictId: v1Id,
    reason: "Missing edge case",
    now: new Date("2027-01-01T12:16:00.000Z"),
  });
  assert.equal(rOnV1.ok, true);

  // Read back in a new store
  const freshStore = makeStore(dir);
  const finalState = await freshStore.getChatState("chat-c");
  assert.equal(finalState.verdicts.length, 2);
  assert.equal(finalState.verdicts[0].id, v1Id);
  assert.equal(finalState.verdicts[0].value, "needs_fix");
  assert.equal(finalState.verdicts[0].reason, "Missing edge case");
  assert.equal(finalState.verdicts[1].id, v2Id);
  assert.equal(finalState.verdicts[1].value, "failed");
  assert.equal(finalState.verdicts[1].reason, "Tests still fail on CI");

  // Task boundaries and values unchanged by reasons
  const derived = deriveTasks(finalState.verdicts);
  assert.equal(derived.tasks.length, 1);
  assert.equal(derived.tasks[0].status, "failed");
  assert.equal(derived.tasks[0].endedAt, "2027-01-01T12:10:00.000Z");
  assert.equal(derived.tasks[0].correctionRounds, 1);

  // Verify last verdict is newest verdict line, not newest line in file (which is a reason line)
  assert.equal(finalState.lastVerdict?.id, v2Id);
  assert.notEqual(finalState.latestLineId, v2Id);
  assert.ok(
    parseVerdictLine(
      fs.readFileSync(filePath, "utf8").trim().split("\n")[0],
    ) !== null,
  );
  const directDerived = deriveChatState(
    fs
      .readFileSync(filePath, "utf8")
      .trim()
      .split("\n")
      .map((l) => parseVerdictLine(l))
      .filter((x): x is VerdictRecordLine => x !== null),
    "chat-c",
  );
  assert.equal(directDerived.lastVerdict?.id, v2Id);
});
