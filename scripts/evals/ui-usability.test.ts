import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const CLI = fileURLToPath(
  new URL("../../skills/common/common-ui-design/scripts/compare_usability.js", import.meta.url),
);

function observation(completed: boolean, seconds: number, overrides: Record<string, unknown> = {}) {
  return {
    completed,
    errors: 0,
    seconds,
    actions: 2,
    discovered: true,
    accessible: true,
    recovered: true,
    ...overrides,
  };
}

function input(pairs: unknown[]) {
  return {
    task: "synthetic task",
    context: "role=test; device=desktop; state=fixture",
    baseline: "build-a",
    candidate: "build-b",
    pairs,
  };
}

function runRaw(value: string) {
  return spawnSync(process.execPath, [CLI], { input: value, encoding: "utf8" });
}

function run(value: unknown) {
  return runRaw(JSON.stringify(value));
}

function result(value: unknown) {
  const runResult = run(value);
  assert.equal(runResult.status, 0, runResult.stderr);
  return JSON.parse(runResult.stdout);
}

test("reports paired task losses and gains alongside per-variant outcomes and medians", () => {
  const summary = result(input([
    {
      id: "p1",
      before: observation(true, 2, { errors: 1, actions: 3, discovered: true }),
      after: observation(true, 1, { actions: 1, discovered: false, accessible: false, recovered: false }),
      preference: { first: "before", choice: "second" },
    },
    {
      id: "p2",
      before: observation(true, 4, { discovered: false, recovered: false }),
      after: observation(false, 3, { errors: 2, recovered: false }),
      preference: { first: "after", choice: "second" },
    },
    {
      id: "p3",
      before: observation(false, 9, { discovered: null, recovered: false }),
      after: observation(true, 6, { discovered: true, recovered: true }),
      preference: { first: "before", choice: "tie" },
    },
    {
      id: "p4",
      before: observation(true, 8, { actions: 6 }),
      after: observation(true, 5, { actions: 4 }),
    },
  ]));

  assert.deepEqual(summary.variants.baseline.completed, { count: 3, denominator: 4, rate: 0.75 });
  assert.deepEqual(summary.variants.candidate.completed, { count: 3, denominator: 4, rate: 0.75 });
  assert.deepEqual(summary.pairedOutcomes.completed, {
    comparablePairs: 4,
    beforeTrue: 3,
    afterTrue: 3,
    losses: 1,
    gains: 1,
  });
  assert.equal(summary.variants.baseline.totalErrors, 1);
  assert.equal(summary.variants.candidate.trialsWithErrors, 1);
  assert.equal(summary.bothCompletedPairs, 2);
  assert.equal(summary.variants.baseline.medianSecondsOnJointCompletions, 5);
  assert.equal(summary.variants.candidate.medianSecondsOnJointCompletions, 3);
  assert.equal(summary.variants.baseline.medianActionsOnJointCompletions, 4.5);
  assert.equal(summary.variants.candidate.medianActionsOnJointCompletions, 2.5);
  assert.equal(summary.pairedOutcomes.discovered.losses, 1);
  assert.equal(summary.pairedOutcomes.accessible.losses, 1);
  assert.equal(summary.pairedOutcomes.recovered.losses, 1);
  assert.deepEqual(summary.preference, { baseline: 1, candidate: 1, tie: 1, unrated: 1 });
  assert.equal("winner" in summary, false);
});

test("keeps odd medians and excludes asymmetric or null outcome observations", () => {
  const summary = result(input([
    {
      id: "p1",
      before: observation(true, 3, { discovered: true }),
      after: observation(true, 1, { discovered: null }),
    },
    {
      id: "p2",
      before: observation(true, 7, { discovered: false }),
      after: observation(true, 5, { discovered: true }),
    },
    {
      id: "p3",
      before: observation(true, 5, { discovered: null }),
      after: observation(true, 9, { discovered: true }),
    },
  ]));
  assert.equal(summary.variants.baseline.medianSecondsOnJointCompletions, 5);
  assert.equal(summary.variants.candidate.medianSecondsOnJointCompletions, 5);
  assert.deepEqual(summary.pairedOutcomes.discovered, {
    comparablePairs: 1,
    beforeTrue: 0,
    afterTrue: 1,
    losses: 0,
    gains: 1,
  });
});

test("all-null outcomes and no dual completions remain explicitly unavailable", () => {
  const summary = result(input([
    {
      id: "p1",
      before: observation(true, 3, { discovered: null, accessible: null, recovered: null }),
      after: observation(false, 4, { discovered: null, accessible: null, recovered: null }),
    },
    {
      id: "p2",
      before: observation(false, 7, { discovered: null, accessible: null, recovered: null }),
      after: observation(true, 8, { discovered: null, accessible: null, recovered: null }),
    },
  ]));
  assert.equal(summary.bothCompletedPairs, 0);
  assert.equal(summary.variants.baseline.medianSecondsOnJointCompletions, null);
  assert.deepEqual(summary.pairedOutcomes.recovered, {
    comparablePairs: 0,
    beforeTrue: 0,
    afterTrue: 0,
    losses: 0,
    gains: 0,
  });
});

test("sanitizes malformed JSON errors without echoing raw input", () => {
  const marker = "unique-private-marker-7831";
  const runResult = runRaw(`{"task":"${marker}",`);
  assert.notEqual(runResult.status, 0);
  assert.match(runResult.stderr, /Input is not valid JSON/);
  assert.equal(runResult.stdout, "");
  assert.equal(runResult.stderr.includes(marker), false);
});

test("rejects non-finite JSON numbers, unsafe counts, and overflowing error totals", () => {
  const nonFinite = runRaw(
    '{"task":"task","context":"ctx","baseline":"a","candidate":"b","pairs":[{"id":"x","before":{"completed":true,"errors":0,"seconds":1e999,"actions":0,"discovered":null,"accessible":null,"recovered":null},"after":{"completed":true,"errors":0,"seconds":1,"actions":0,"discovered":null,"accessible":null,"recovered":null}}]}',
  );
  assert.notEqual(nonFinite.status, 0);
  assert.match(nonFinite.stderr, /valid counts and booleans\/nulls/);

  const unsafeCount = observation(true, 1, { actions: Number.MAX_SAFE_INTEGER + 1 });
  assert.notEqual(run(input([{ id: "p1", before: unsafeCount, after: observation(true, 1) }])).status, 0);

  const hugeMedian = result(input([{
    id: "p1",
    before: observation(true, Number.MAX_VALUE),
    after: observation(true, Number.MAX_VALUE),
  }]));
  assert.equal(hugeMedian.variants.baseline.medianSecondsOnJointCompletions, Number.MAX_VALUE);
  assert.equal(hugeMedian.variants.candidate.medianSecondsOnJointCompletions, Number.MAX_VALUE);

  const overflow = run(input([
    { id: "p1", before: observation(true, 1, { errors: Number.MAX_SAFE_INTEGER }), after: observation(true, 1) },
    { id: "p2", before: observation(true, 1, { errors: 1 }), after: observation(true, 1) },
  ]));
  assert.notEqual(overflow.status, 0);
  assert.match(overflow.stderr, /Total errors exceed the safe integer range/);
});

test("rejects malformed pairs, duplicate IDs, invalid enums, and missing arms", () => {
  const valid = { id: "p1", before: observation(true, 3), after: observation(true, 4) };
  const invalid = [
    input([]),
    input([valid, valid]),
    input([{ id: "p1", before: valid.before }]),
    input([{ ...valid, before: observation(true, -1) }]),
    input([{ ...valid, before: observation(true, 3, { actions: 1.2 }) }]),
    input([{ ...valid, after: observation(true, 3, { recovered: "yes" }) }]),
    input([{ ...valid, preference: { first: "side", choice: "first" } }]),
    input([{ ...valid, preference: { first: "before", choice: "maybe" } }]),
    { ...input([valid]), candidate: "build-a" },
  ];
  for (const value of invalid) {
    const runResult = run(value);
    assert.notEqual(runResult.status, 0);
    assert.match(runResult.stderr, /compare_usability:/);
    assert.doesNotMatch(runResult.stderr, /synthetic task|anonymous-01|\bp1\b/);
  }
});
