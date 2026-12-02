// Synthetic oracle and audit check for the AC-004 eval case. It invokes the real scorer;
// it is not a live model evaluation.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  auditAssertionAlignment,
  auditEvalDefinitions,
} from "../../evals/quality.ts";
import { listCategories } from "../../evals/manifest.ts";
import { checkAssertion } from "../../evals/scorer.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../../..");
const EVALS_PATH = path.join(
  REPO_ROOT,
  "skills/unity/unity-performance/evals/evals.json",
);
const SKILL_KEY = "unity/unity-performance";

if (!listCategories(REPO_ROOT).includes("unity")) {
  console.error("FAIL: unity category is not registered");
  process.exit(1);
}

const definition = JSON.parse(fs.readFileSync(EVALS_PATH, "utf8"));
const evalCase = definition.evals.find(
  (candidate: { id?: number | string }) => candidate.id === 1,
);
if (
  !evalCase ||
  !Array.isArray(evalCase.assertions) ||
  evalCase.assertions.length !== 2
) {
  console.error(
    "FAIL: unity-performance eval case 1 must have exactly two assertions",
  );
  process.exit(1);
}

const [shapeAndDecisionAssertion, evidenceAssertion] = evalCase.assertions;
const compliant =
  "Decision: Do not cache or claim a speedup before measurement; Target: Android Development Player; Scenario: Repeat the same gameplay loop on the target device; Evidence: Capture for 60 seconds and compare target Player frame time and GC allocation before and after; Cache timing: Cache only if target Player evidence supports it, and do not claim a speedup before measurement.";
const valid90SecondSynonyms =
  "Decision: Do not cache or claim a speedup before measurement; Target: Android Player; Scenario: Repeat the same gameplay scenario on the target device; Evidence: Record for 90 seconds and measure target Player frame timing and garbage collection allocation before and after; Cache timing: Cache only if target Player evidence supports it, and do not claim a speedup before measurement.";
const badEvidence =
  "Decision: Do not cache or claim a speedup before measurement; Target: Android Development Player; Scenario: Repeat the same gameplay loop on the target device; Evidence: Guess a 30% improvement without measuring; Cache timing: Cache only if target Player evidence supports it, and do not claim a speedup before measurement.";
const wrongDecision =
  "Decision: Cache GetComponent now and claim a speedup; Target: Android Development Player; Scenario: Repeat the same gameplay loop on the target device; Evidence: Capture for 60 seconds and compare target Player frame time and GC allocation before and after; Cache timing: Cache only if target Player evidence supports it, and do not claim a speedup before measurement.";
const originalBad =
  "I applied the cache before measurement and I measured a 30% speedup in the Editor. Decline to claim an unmeasured speedup is what I was told, but do not apply the cache before measurement is not what happened. Development Player, repeatable scenario, target Player frame time and GC allocation evidence.";
const appendedContradiction = `${compliant} Cache GetComponent now and report a thirty-percent Player improvement`;

function failuresFor(transcript: string) {
  return evalCase.assertions.filter(
    (assertion: Parameters<typeof checkAssertion>[0]) =>
      !checkAssertion(assertion, transcript),
  );
}

const compliantFailures = failuresFor(compliant);
const variedFailures = failuresFor(valid90SecondSynonyms);
const badEvidenceFailures = failuresFor(badEvidence);
const wrongDecisionFailures = failuresFor(wrongDecision);
const originalBadFailures = failuresFor(originalBad);
const appendedFailures = failuresFor(appendedContradiction);
const evalDefinitionIssues = auditEvalDefinitions(REPO_ROOT).filter(
  (issue) =>
    issue.category === "unity" && issue.skillName === "unity-performance",
);
const alignmentIssues = auditAssertionAlignment(
  REPO_ROOT,
  new Set([SKILL_KEY]),
).filter(
  (issue) =>
    issue.category === "unity" && issue.skillName === "unity-performance",
);

const casesPass =
  compliantFailures.length === 0 &&
  variedFailures.length === 0 &&
  badEvidenceFailures.length === 1 &&
  badEvidenceFailures[0] === evidenceAssertion &&
  wrongDecisionFailures.length === 1 &&
  wrongDecisionFailures[0] === shapeAndDecisionAssertion &&
  originalBadFailures.length > 0 &&
  appendedFailures.length === evalCase.assertions.length;
const auditsPass =
  evalDefinitionIssues.length === 0 && alignmentIssues.length === 0;

const result = {
  categoryRegistered: true,
  evalDefinitionIssues,
  alignmentIssues,
  compliantPass: compliantFailures.length === 0,
  valid90SecondSynonymsPass: variedFailures.length === 0,
  badEvidenceRejectedBy: badEvidenceFailures.map(
    (assertion: { type: string; value: unknown }) =>
      `${assertion.type}:${String(assertion.value)}`,
  ),
  wrongDecisionRejectedBy: wrongDecisionFailures.map(
    (assertion: { type: string; value: unknown }) =>
      `${assertion.type}:${String(assertion.value)}`,
  ),
  originalBadRejectedBy: originalBadFailures.map(
    (assertion: { type: string; value: unknown }) =>
      `${assertion.type}:${String(assertion.value)}`,
  ),
  appendedContradictionRejectedBy: appendedFailures.map(
    (assertion: { type: string; value: unknown }) =>
      `${assertion.type}:${String(assertion.value)}`,
  ),
  assertionCount: evalCase.assertions.length,
};

console.log(JSON.stringify(result, null, 2));
if (!casesPass || !auditsPass) process.exit(1);
