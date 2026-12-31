#!/usr/bin/env node

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const nonblank = (value) => typeof value === "string" && value.trim() !== "";
const nonnegativeCount = (value) => Number.isSafeInteger(value) && value >= 0;
const nonnegativeFinite = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;

function validateObservation(value) {
  if (!isRecord(value) || typeof value.completed !== "boolean" ||
      !nonnegativeCount(value.errors) || !nonnegativeFinite(value.seconds) ||
      !nonnegativeCount(value.actions)) return false;
  return ["discovered", "accessible", "recovered"].every((key) =>
    value[key] === null || typeof value[key] === "boolean");
}

function validate(input) {
  if (!isRecord(input) || !["task", "context", "baseline", "candidate"].every((key) => nonblank(input[key]))) {
    throw new Error("Expected nonblank task, context, baseline, and candidate headers.");
  }
  if (input.baseline === input.candidate) throw new Error("Baseline and candidate IDs must differ.");
  if (!Array.isArray(input.pairs) || input.pairs.length === 0) {
    throw new Error("Expected a nonempty pairs array.");
  }
  const ids = new Set();
  for (const pair of input.pairs) {
    if (!isRecord(pair) || !nonblank(pair.id) || ids.has(pair.id)) {
      throw new Error("Each pair needs a unique nonblank anonymous string ID.");
    }
    ids.add(pair.id);
    if (!validateObservation(pair.before) || !validateObservation(pair.after)) {
      throw new Error("Each pair needs complete before and after observations with valid counts and booleans/nulls.");
    }
    if (pair.preference !== undefined && (!isRecord(pair.preference) ||
        !["before", "after"].includes(pair.preference.first) ||
        !["first", "second", "tie"].includes(pair.preference.choice))) {
      throw new Error("Preference needs first=before|after and choice=first|second|tie.");
    }
  }
}

function median(values) {
  if (values.length === 0) return null;
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  if (values.length % 2) return values[middle];
  return values[middle - 1] / 2 + values[middle] / 2;
}

function variantSummary(observations, jointlyCompleted) {
  const completed = observations.filter((item) => item.completed).length;
  let totalErrors = 0;
  for (const item of observations) {
    totalErrors += item.errors;
    if (!Number.isSafeInteger(totalErrors)) throw new Error("Total errors exceed the safe integer range.");
  }
  return {
    pairs: observations.length,
    completed: { count: completed, denominator: observations.length, rate: completed / observations.length },
    totalErrors,
    trialsWithErrors: observations.filter((item) => item.errors > 0).length,
    medianSecondsOnJointCompletions: median(jointlyCompleted.map((item) => item.seconds)),
    medianActionsOnJointCompletions: median(jointlyCompleted.map((item) => item.actions)),
  };
}

function pairedOutcome(pairs, key) {
  const observed = pairs.filter(({ before, after }) => before[key] !== null && after[key] !== null);
  return {
    comparablePairs: observed.length,
    beforeTrue: observed.filter(({ before }) => before[key]).length,
    afterTrue: observed.filter(({ after }) => after[key]).length,
    losses: observed.filter(({ before, after }) => before[key] && !after[key]).length,
    gains: observed.filter(({ before, after }) => !before[key] && after[key]).length,
  };
}

function summarize(input) {
  const pairs = input.pairs;
  const bothCompleted = pairs.filter(({ before, after }) => before.completed && after.completed);
  const preference = { baseline: 0, candidate: 0, tie: 0, unrated: 0 };
  for (const pair of pairs) {
    if (!pair.preference) {
      preference.unrated++;
      continue;
    }
    const { first, choice } = pair.preference;
    if (choice === "tie") preference.tie++;
    else if ((choice === "first") === (first === "before")) preference.baseline++;
    else preference.candidate++;
  }
  return {
    task: input.task,
    context: input.context,
    variants: {
      baseline: {
        id: input.baseline,
        ...variantSummary(pairs.map((pair) => pair.before), bothCompleted.map((pair) => pair.before)),
      },
      candidate: {
        id: input.candidate,
        ...variantSummary(pairs.map((pair) => pair.after), bothCompleted.map((pair) => pair.after)),
      },
    },
    bothCompletedPairs: bothCompleted.length,
    pairedOutcomes: {
      completed: pairedOutcome(pairs, "completed"),
      discovered: pairedOutcome(pairs, "discovered"),
      accessible: pairedOutcome(pairs, "accessible"),
      recovered: pairedOutcome(pairs, "recovered"),
    },
    preference,
  };
}

async function main() {
  const { readFileSync } = await import("node:fs");
  let input;
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    process.stderr.write("compare_usability: Input is not valid JSON.\n");
    process.exitCode = 1;
    return;
  }
  try {
    validate(input);
    process.stdout.write(`${JSON.stringify(summarize(input), null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`compare_usability: ${error instanceof Error ? error.message : "Invalid input."}\n`);
    process.exitCode = 1;
  }
}

main();
