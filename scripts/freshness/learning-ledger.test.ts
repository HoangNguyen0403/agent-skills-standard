// scripts/freshness/learning-ledger.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildLearningLedger, checkLearningLedger, hasConcreteReference, run } from "./learning-ledger";
import { extractLearningEntryBlocks, parseLearningLog } from "./signals/learning-log";

const known = new Set(["common/common-tdd", "common/common-learning-log"]);

test("buildLearningLedger deduplicates candidates, adopts latest iteration status, lists all occurrences, and computes age", () => {
  const log = `
## Agent Learning Log: Iteration #1
**Date**: 2026-09-01 | **Task**: Legacy entry.
**Signal**: User correction

---

## Agent Learning Log: Iteration #5
**Date**: 2026-10-20 | **Task**: Second occurrence first in text.
**Signal**: Session retrospective
**Candidate**: repeat-candidate | **Status**: evaluating
**Improvement**: IMP-1 | **Prevention**: regression-test
**Verification**: scripts/freshness/learning-ledger.test.ts
**Evaluation**: 5 passed
**Review**: reviewer-ref-1

---

## Agent Learning Log: Iteration #2
**Date**: 2026-10-01 | **Task**: First occurrence.
**Signal**: Session retrospective
**Candidate**: repeat-candidate | **Status**: proposed
**Evaluation**: not-run; awaiting harness
**Review**: pending; no maintainer approval
`;

  const entries = parseLearningLog(log, known);
  const ledger = buildLearningLedger(entries, { today: new Date("2026-10-25T00:00:00Z") });

  assert.equal(ledger.summary.totalEntries, 3);
  assert.equal(ledger.summary.legacyEntries, 1);
  assert.equal(ledger.summary.candidateEntries, 2);
  assert.equal(ledger.summary.candidateCount, 1);
  assert.deepEqual(ledger.summary.byStatus, { evaluating: 1 });
  assert.equal(ledger.summary.lackingMechanism, 0);
  assert.equal(ledger.summary.noEvaluation, 0);

  const [row] = ledger.rows;
  assert.equal(row.candidate, "repeat-candidate");
  assert.equal(row.status, "evaluating");
  assert.equal(row.firstDate, "2026-10-01");
  assert.equal(row.latestDate, "2026-10-20");
  assert.equal(row.ageDays, 24);
  assert.deepEqual(
    row.occurrences.map((o) => [o.iteration, o.status]),
    [
      [2, "proposed"],
      [5, "evaluating"],
    ],
  );
});

test("checkLearningLedger rejects promoted/advanced candidates missing Prevention, non-pending Verification, or non-pending Review", () => {
  const cases: Array<{ name: string; block: string; expectedReason: RegExp }> = [
    {
      name: "promoted with Verification: pending",
      block: `
**Candidate**: cand-verify-pending | **Status**: promoted
**Improvement**: IMP-1 | **Prevention**: regression-test
**Verification**: pending; waiting CI
**Review**: maintainer-pr-99`,
      expectedReason: /Verification/,
    },
    {
      name: "promoted with Review: pending",
      block: `
**Candidate**: cand-review-pending | **Status**: promoted
**Improvement**: IMP-2 | **Prevention**: lint
**Verification**: test:freshness
**Review**: pending; self-review only`,
      expectedReason: /Review/,
    },
    {
      name: "promoted without Prevention",
      block: `
**Candidate**: cand-no-prevention | **Status**: promoted
**Verification**: test:freshness
**Review**: maintainer-pr-99`,
      expectedReason: /Prevention/,
    },
    {
      name: "evaluating with empty Prevention and none Review",
      block: `
**Candidate**: cand-evaluating-empty | **Status**: evaluating
**Improvement**: none | **Prevention**:
**Verification**: test:freshness
**Review**: none`,
      expectedReason: /Prevention|Review/,
    },
  ];

  for (const tc of cases) {
    const log = `## Agent Learning Log: Iteration #3\n**Date**: 2026-10-10 | **Task**: Case.\n**Signal**: User correction\n${tc.block}\n`;
    const result = checkLearningLedger(parseLearningLog(log, known));
    assert.equal(result.ok, false, tc.name);
    assert.ok(result.issues.length >= 1, tc.name);
    assert.match(result.issues[0].candidate, /^cand-/);
    assert.ok(result.issues.some((i) => tc.expectedReason.test(i.reason)), tc.name);
  }
});

test("checkLearningLedger fails on unknown or missing status words and passes on valid proposed, rejected, legacy, or fully referenced promoted entries", () => {
  const badStatusLog = `
## Agent Learning Log: Iteration #4
**Date**: 2026-10-10 | **Task**: Bad status.
**Signal**: User correction
**Candidate**: cand-bad-status | **Status**: approved
**Prevention**: lint
**Verification**: check-1
**Review**: reviewer-1
`;
  const badResult = checkLearningLedger(parseLearningLog(badStatusLog, known));
  assert.equal(badResult.ok, false);
  assert.equal(badResult.issues[0].candidate, "cand-bad-status");
  assert.match(badResult.issues[0].reason, /unknown status "approved"/);

  const validLog = `
## Agent Learning Log: Iteration #1
**Date**: 2026-05-08 | **Task**: Legacy without candidate.
**Signal**: User correction

---

## Agent Learning Log: Iteration #2
**Date**: 2026-10-10 | **Task**: Proposed without proof.
**Signal**: Session retrospective
**Candidate**: cand-proposed | **Status**: proposed
**Evaluation**: not-run; baseline pending
**Review**: pending

---

## Agent Learning Log: Iteration #3
**Date**: 2026-10-11 | **Task**: Rejected without proof.
**Signal**: Session retrospective
**Candidate**: cand-rejected | **Status**: rejected
**Evaluation**: not-run
**Review**: pending

---

## Agent Learning Log: Iteration #4
**Date**: 2026-10-12 | **Task**: Promoted with concrete structural refs.
**Signal**: Session retrospective
**Candidate**: cand-promoted | **Status**: promoted
**Improvement**: IMP-10 | **Prevention**: regression-test
**Verification**: scripts/freshness/learning-ledger.test.ts
**Evaluation**: 10 passed
**Review**: maintainer-review-ref
`;
  const okResult = checkLearningLedger(parseLearningLog(validLog, known), {
    today: new Date("2026-10-20T00:00:00Z"),
  });
  assert.equal(okResult.ok, true);
  assert.equal(okResult.issues.length, 0);
  assert.equal(okResult.ledger.summary.legacyEntries, 1);
  assert.equal(okResult.ledger.summary.candidateCount, 3);
  assert.equal(okResult.ledger.summary.lackingMechanism, 2);
  assert.equal(okResult.ledger.summary.noEvaluation, 2);
});

test("CLI run() prints ledger JSON/table and enforces exit code 1 with candidate name on check failure", () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ags-learning-ledger-"));
  try {
    fs.writeFileSync(
      path.join(tempRoot, "AGENTS_LEARNING.md"),
      `# Agent Learning Log

## Agent Learning Log: Iteration #1
**Date**: 2026-10-01 | **Task**: Bad promotion.
**Signal**: User correction
**Candidate**: cli-broken-candidate | **Status**: promoted
**Prevention**: regression-test
**Verification**: pending
**Review**: pending
`,
      "utf8",
    );

    const jsonRes = run(["--root", tempRoot, "--json"], new Date("2026-10-11T00:00:00Z"));
    assert.equal(jsonRes.exitCode, 0);
    const parsed = JSON.parse(jsonRes.output);
    assert.equal(parsed.summary.candidateCount, 1);
    assert.equal(parsed.rows[0].candidate, "cli-broken-candidate");
    assert.equal(parsed.rows[0].ageDays, 10);

    const tableRes = run(["--root", tempRoot], new Date("2026-10-11T00:00:00Z"));
    assert.equal(tableRes.exitCode, 0);
    assert.match(tableRes.output, /cli-broken-candidate/);

    const checkRes = run(["--root", tempRoot, "--check"], new Date("2026-10-11T00:00:00Z"));
    assert.equal(checkRes.exitCode, 1);
    assert.match(checkRes.output, /cli-broken-candidate/);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test("checkLearningLedger fails when an earlier promoted occurrence lacked proof even if a later occurrence returns to proposed", () => {
  const log = `
## Agent Learning Log: Iteration #2
**Date**: 2026-10-05 | **Task**: Premature promotion.
**Signal**: Session retrospective
**Candidate**: regressed-candidate | **Status**: promoted
**Verification**: pending
**Review**: pending

---

## Agent Learning Log: Iteration #4
**Date**: 2026-10-12 | **Task**: Later recurrence resets to proposed.
**Signal**: Session retrospective
**Candidate**: regressed-candidate | **Status**: proposed
**Evaluation**: not-run
**Review**: pending
`;
  const entries = parseLearningLog(log, known);
  const result = checkLearningLedger(entries, { today: new Date("2026-10-20T00:00:00Z") });

  assert.equal(result.ledger.rows.length, 1);
  assert.equal(result.ledger.rows[0].status, "proposed");
  assert.deepEqual(
    result.ledger.rows[0].occurrences.map((o) => [o.iteration, o.status]),
    [
      [2, "promoted"],
      [4, "proposed"],
    ],
  );
  assert.equal(result.ok, false);
  assert.equal(result.issues.length, 3);
  assert.ok(result.issues.every((i) => i.candidate === "regressed-candidate" && i.iteration === 2));
});

test("checkLearningLedger rejects promoted candidate even when fenced example contains Status: proposed before ###", () => {
  const log = `
## Agent Learning Log: Iteration #1
**Date**: 2026-10-10 | **Task**: Promoted with fenced template example.
**Signal**: User correction
**Candidate**: fenced-override-check | **Status**: promoted
**Verification**: pending
**Review**: pending

\`\`\`markdown
**Status**: proposed
\`\`\`

~~~markdown
**Status**: proposed
~~~
`;
  const result = checkLearningLedger(parseLearningLog(log, known));
  assert.equal(result.ok, false);
  assert.ok(result.issues.some((i) => i.candidate === "fenced-override-check"));
});

test("AC-007: active log without archive keeps current behavior and says no archive was checked", () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ags-learning-no-archive-"));
  try {
    fs.writeFileSync(
      path.join(tempRoot, "AGENTS_LEARNING.md"),
      `# Agent Learning Log

## Agent Learning Log: Iteration #1
**Date**: 2026-10-01 | **Task**: Legacy entry.
**Signal**: User correction
`,
      "utf8",
    );

    const checkRes = run(["--root", tempRoot, "--check"], new Date("2026-10-11T00:00:00Z"));
    assert.equal(checkRes.exitCode, 0);
    assert.match(checkRes.output, /no archive was checked/i);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test("AC-003: valid ENFORCED row passes and output says it checks the record, not whether evidence is true", () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ags-learning-enforced-ok-"));
  try {
    fs.mkdirSync(path.join(tempRoot, "scripts"), { recursive: true });
    fs.mkdirSync(path.join(tempRoot, "docs/learning"), { recursive: true });
    fs.writeFileSync(path.join(tempRoot, "scripts/check.test.ts"), "// test\n", "utf8");
    fs.writeFileSync(
      path.join(tempRoot, "AGENTS_LEARNING.md"),
      `# Agent Learning Log

## Agent Learning Log: Iteration #2
**Date**: 2026-10-02 | **Task**: Active entry.
**Signal**: User correction
`,
      "utf8",
    );
    fs.writeFileSync(
      path.join(tempRoot, "docs/learning/AGENTS_LEARNING_ARCHIVE.md"),
      `# Agent Learning Log Archive

## Disposition

| Iteration | State | Destination |
| --- | --- | --- |
| #1 | ENFORCED | \`scripts/check.test.ts\` |
| #2 | ACTIVE | active log |

## Enforcement evidence

| Iteration | Check | Rejection evidence | Review |
| --- | --- | --- | --- |
| #1 | \`scripts/check.test.ts\` "rejects bad input" | failing-run: CI run #42 before fix | reviewer-pr-10 |

---

## Agent Learning Log: Iteration #1
**Date**: 2026-10-01 | **Task**: Enforced entry.
**Signal**: User correction

---

## Agent Learning Log: Iteration #2
**Date**: 2026-10-02 | **Task**: Active entry.
**Signal**: User correction
`,
      "utf8",
    );

    const checkRes = run(["--root", tempRoot, "--check"], new Date("2026-10-11T00:00:00Z"));
    assert.equal(checkRes.exitCode, 0);
    assert.match(checkRes.output, /checks the record, not whether evidence is true/i);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test("AC-004: ENFORCED with missing check file, or missing/pending evidence or review, fails naming lesson and field", () => {
  const cases: Array<{ name: string; evidenceRow: string; expectedField: RegExp }> = [
    {
      name: "missing check file",
      evidenceRow: "| #1 | `scripts/does-not-exist.test.ts` | fixture: bad.json | reviewer-1 |",
      expectedField: /Check/i,
    },
    {
      name: "unbackticked check path",
      evidenceRow: "| #1 | scripts/check.test.ts | fixture: bad.json | reviewer-1 |",
      expectedField: /Check/i,
    },
    {
      name: "missing rejection evidence prefix",
      evidenceRow: "| #1 | `scripts/check.test.ts` | PR #12 | reviewer-1 |",
      expectedField: /Rejection evidence/i,
    },
    {
      name: "pending rejection evidence",
      evidenceRow: "| #1 | `scripts/check.test.ts` | failing-run: pending | reviewer-1 |",
      expectedField: /Rejection evidence/i,
    },
    {
      name: "pending review",
      evidenceRow: "| #1 | `scripts/check.test.ts` | recreated: reproduces bug | pending |",
      expectedField: /Review/i,
    },
    {
      name: "missing evidence row",
      evidenceRow: "",
      expectedField: /Enforcement evidence|Check/i,
    },
  ];

  for (const tc of cases) {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ags-learning-ac004-"));
    try {
      fs.mkdirSync(path.join(tempRoot, "scripts"), { recursive: true });
      fs.mkdirSync(path.join(tempRoot, "docs/learning"), { recursive: true });
      fs.writeFileSync(path.join(tempRoot, "scripts/check.test.ts"), "// test\n", "utf8");
      fs.writeFileSync(path.join(tempRoot, "AGENTS_LEARNING.md"), "# Agent Learning Log\n", "utf8");
      fs.writeFileSync(
        path.join(tempRoot, "docs/learning/AGENTS_LEARNING_ARCHIVE.md"),
        `# Agent Learning Log Archive

## Disposition

| Iteration | State | Destination |
| --- | --- | --- |
| #1 | ENFORCED | \`scripts/check.test.ts\` |

## Enforcement evidence

| Iteration | Check | Rejection evidence | Review |
| --- | --- | --- | --- |
${tc.evidenceRow}

---

## Agent Learning Log: Iteration #1
**Date**: 2026-10-01 | **Task**: Enforced entry.
**Signal**: User correction
`,
        "utf8",
      );

      const checkRes = run(["--root", tempRoot, "--check"], new Date("2026-10-11T00:00:00Z"));
      assert.equal(checkRes.exitCode, 1, tc.name);
      assert.match(checkRes.output, /#1/, tc.name);
      assert.match(checkRes.output, tc.expectedField, tc.name);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  }
});

test("AC-005: no status row, two status rows, or unknown state fails naming the lesson", () => {
  const cases: Array<{ name: string; dispositionRows: string }> = [
    {
      name: "no status row",
      dispositionRows: "",
    },
    {
      name: "two status rows",
      dispositionRows: "| #1 | ACTIVE | active log |\n| #1 | EXPIRED | old |",
    },
    {
      name: "unknown state",
      dispositionRows: "| #1 | ARCHIVED | somewhere |",
    },
  ];

  for (const tc of cases) {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ags-learning-ac005-"));
    try {
      fs.mkdirSync(path.join(tempRoot, "docs/learning"), { recursive: true });
      fs.writeFileSync(
        path.join(tempRoot, "AGENTS_LEARNING.md"),
        `# Agent Learning Log

## Agent Learning Log: Iteration #1
**Date**: 2026-10-01 | **Task**: Entry.
**Signal**: User correction
`,
        "utf8",
      );
      fs.writeFileSync(
        path.join(tempRoot, "docs/learning/AGENTS_LEARNING_ARCHIVE.md"),
        `# Agent Learning Log Archive

## Disposition

| Iteration | State | Destination |
| --- | --- | --- |
${tc.dispositionRows}

## Enforcement evidence

| Iteration | Check | Rejection evidence | Review |
| --- | --- | --- | --- |
`,
        "utf8",
      );

      const checkRes = run(["--root", tempRoot, "--check"], new Date("2026-10-11T00:00:00Z"));
      assert.equal(checkRes.exitCode, 1, tc.name);
      assert.match(checkRes.output, /#1/, tc.name);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  }
});

test("AC-006: closed lesson still active or missing from archive, active lesson missing from active log, or differing copies fails naming lesson and file", () => {
  const entry1 = `## Agent Learning Log: Iteration #1
**Date**: 2026-10-01 | **Task**: Entry one.
**Signal**: User correction`;

  const cases: Array<{ name: string; active: string; archive: string; expectedFile: RegExp; expectedReason: RegExp }> = [
    {
      name: "closed lesson still in active log",
      active: `# Agent Learning Log\n\n${entry1}\n`,
      archive: `# Archive\n\n## Disposition\n\n| Iteration | State | Destination |\n| --- | --- | --- |\n| #1 | EXPIRED | old |\n\n## Enforcement evidence\n\n| Iteration | Check | Rejection evidence | Review |\n| --- | --- | --- | --- |\n\n---\n\n${entry1}\n`,
      expectedFile: /AGENTS_LEARNING\.md/,
      expectedReason: /still in AGENTS_LEARNING\.md/,
    },
    {
      name: "closed lesson missing from archive",
      active: `# Agent Learning Log\n`,
      archive: `# Archive\n\n## Disposition\n\n| Iteration | State | Destination |\n| --- | --- | --- |\n| #1 | PROMOTED | skills/common/x |\n\n## Enforcement evidence\n\n| Iteration | Check | Rejection evidence | Review |\n| --- | --- | --- | --- |\n`,
      expectedFile: /AGENTS_LEARNING_ARCHIVE\.md/,
      expectedReason: /missing from docs\/learning\/AGENTS_LEARNING_ARCHIVE\.md/,
    },
    {
      name: "active lesson missing from active log",
      active: `# Agent Learning Log\n`,
      archive: `# Archive\n\n## Disposition\n\n| Iteration | State | Destination |\n| --- | --- | --- |\n| #1 | ACTIVE | active log |\n\n## Enforcement evidence\n\n| Iteration | Check | Rejection evidence | Review |\n| --- | --- | --- | --- |\n\n---\n\n${entry1}\n`,
      expectedFile: /AGENTS_LEARNING\.md/,
      expectedReason: /ACTIVE Iteration #1 is missing from AGENTS_LEARNING\.md/,
    },
    {
      name: "differing copies between active log and archive",
      active: `# Agent Learning Log\n\n${entry1}\n`,
      archive: `# Archive\n\n## Disposition\n\n| Iteration | State | Destination |\n| --- | --- | --- |\n| #1 | ACTIVE | active log |\n\n## Enforcement evidence\n\n| Iteration | Check | Rejection evidence | Review |\n| --- | --- | --- | --- |\n\n---\n\n## Agent Learning Log: Iteration #1\n**Date**: 2026-10-01 | **Task**: Modified copy.\n**Signal**: User correction\n`,
      expectedFile: /AGENTS_LEARNING_ARCHIVE\.md/,
      expectedReason: /copy in AGENTS_LEARNING\.md differs/,
    },
  ];

  for (const tc of cases) {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ags-learning-ac006-"));
    try {
      fs.mkdirSync(path.join(tempRoot, "docs/learning"), { recursive: true });
      fs.writeFileSync(path.join(tempRoot, "AGENTS_LEARNING.md"), tc.active, "utf8");
      fs.writeFileSync(path.join(tempRoot, "docs/learning/AGENTS_LEARNING_ARCHIVE.md"), tc.archive, "utf8");

      const checkRes = run(["--root", tempRoot, "--check"], new Date("2026-10-11T00:00:00Z"));
      assert.equal(checkRes.exitCode, 1, tc.name);
      assert.match(checkRes.output, /#1/, tc.name);
      assert.match(checkRes.output, tc.expectedFile, tc.name);
      assert.match(checkRes.output, tc.expectedReason, tc.name);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  }
});

// --- Independent review findings: archive and entry parsing ---

const DISPOSITION_HEADER = `| Iteration | State | Destination |
| --- | --- | --- |`;
const EVIDENCE_HEADER = `| Iteration | Check | Rejection evidence | Review |
| --- | --- | --- | --- |`;

function writeRepo(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ags-learning-review-"));
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(root, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, "utf8");
  }
  return root;
}

function checkRepo(files: Record<string, string>) {
  const root = writeRepo(files);
  try {
    return run(["--root", root, "--check"], new Date("2026-10-11T00:00:00Z"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const ACTIVE_ENTRY = `## Agent Learning Log: Iteration #1
**Date**: 2026-10-01 | **Task**: Entry one.
**Signal**: User correction`;

test("review: archive tables are read from visible Markdown only, so fenced and commented tables are ignored", () => {
  const res = checkRepo({
    "AGENTS_LEARNING.md": `# Agent Learning Log\n\n${ACTIVE_ENTRY}\n`,
    "docs/learning/AGENTS_LEARNING_ARCHIVE.md": `# Archive

## Disposition

\`\`\`markdown
| Iteration | State | Destination |
| --- | --- | --- |
| #1 | EXPIRED | stale fenced copy |
\`\`\`

<!--
| Iteration | State | Destination |
| --- | --- | --- |
| #1 | EXPIRED | stale commented copy |
-->

${DISPOSITION_HEADER}
| #1 | ACTIVE | active log |

## Enforcement evidence

${EVIDENCE_HEADER}

---

${ACTIVE_ENTRY}
`,
  });
  assert.equal(res.exitCode, 0, res.output);
});

test("review: archive tables require the documented header, a separator row and the column count", () => {
  const cases: Array<{ name: string; table: string }> = [
    {
      name: "swapped headers",
      table: `| Iteration | Destination | State |
| --- | --- | --- |
| #1 | active log | ACTIVE |`,
    },
    {
      name: "missing separator row",
      table: `| Iteration | State | Destination |
| #1 | ACTIVE | active log |`,
    },
    {
      name: "wrong column count",
      table: `${DISPOSITION_HEADER}
| #1 | ACTIVE |`,
    },
  ];
  for (const tc of cases) {
    const res = checkRepo({
      "AGENTS_LEARNING.md": `# Agent Learning Log\n\n${ACTIVE_ENTRY}\n`,
      "docs/learning/AGENTS_LEARNING_ARCHIVE.md": `# Archive

## Disposition

${tc.table}

## Enforcement evidence

${EVIDENCE_HEADER}
`,
    });
    assert.equal(res.exitCode, 1, tc.name);
    assert.match(res.output, /header|separator|column/i, tc.name);
  }
});

test("review: a missing or duplicate required archive section fails", () => {
  const enforcedRow = `| #1 | ENFORCED | \`scripts/check.test.ts\` |`;
  const missing = checkRepo({
    "AGENTS_LEARNING.md": "# Agent Learning Log\n",
    "scripts/check.test.ts": "// test\n",
    "docs/learning/AGENTS_LEARNING_ARCHIVE.md": `# Archive

## Disposition

${DISPOSITION_HEADER}
${enforcedRow}

---

${ACTIVE_ENTRY}
`,
  });
  assert.equal(missing.exitCode, 1);
  assert.match(missing.output, /## Enforcement evidence/);

  const duplicate = checkRepo({
    "AGENTS_LEARNING.md": `# Agent Learning Log\n\n${ACTIVE_ENTRY}\n`,
    "docs/learning/AGENTS_LEARNING_ARCHIVE.md": `# Archive

## Disposition

${DISPOSITION_HEADER}
| #1 | ACTIVE | active log |

## Disposition

${DISPOSITION_HEADER}
| #1 | ACTIVE | active log |

## Enforcement evidence

${EVIDENCE_HEADER}
`,
  });
  assert.equal(duplicate.exitCode, 1);
  assert.match(duplicate.output, /more than one .*Disposition/i);

  const missingDisposition = checkRepo({
    "AGENTS_LEARNING.md": `# Agent Learning Log\n\n${ACTIVE_ENTRY}\n`,
    "docs/learning/AGENTS_LEARNING_ARCHIVE.md": `# Archive

## Enforcement evidence

${EVIDENCE_HEADER}

---

${ACTIVE_ENTRY}
`,
  });
  assert.equal(missingDisposition.exitCode, 1);
  assert.match(missingDisposition.output, /## Disposition/);
});

test("review: a heading with a trailing comment counts as present and an entry inside an HTML comment does not", () => {
  const commentedHeading = checkRepo({
    "AGENTS_LEARNING.md": `# Agent Learning Log\n\n${ACTIVE_ENTRY}\n`,
    "docs/learning/AGENTS_LEARNING_ARCHIVE.md": `# Archive

## Disposition

${DISPOSITION_HEADER}
| #1 | ACTIVE | active log |

## Enforcement evidence

${EVIDENCE_HEADER}

---

## Agent Learning Log: Iteration #1 <!-- archived copy -->
**Date**: 2026-10-01 | **Task**: Entry one.
**Signal**: User correction
`,
  });
  assert.equal(commentedHeading.exitCode, 0, commentedHeading.output);

  const hiddenEntry = checkRepo({
    "AGENTS_LEARNING.md": `# Agent Learning Log\n\n${ACTIVE_ENTRY}\n`,
    "docs/learning/AGENTS_LEARNING_ARCHIVE.md": `# Archive

## Disposition

${DISPOSITION_HEADER}
| #1 | ACTIVE | active log |

## Enforcement evidence

${EVIDENCE_HEADER}

---

<!-- archived copy
${ACTIVE_ENTRY}
-->
`,
  });
  assert.equal(hiddenEntry.exitCode, 0, hiddenEntry.output);
});

test("review: duplicate iteration ids within a file are rejected", () => {
  const res = checkRepo({
    "AGENTS_LEARNING.md": `# Agent Learning Log\n\n${ACTIVE_ENTRY}\n\n${ACTIVE_ENTRY}\n`,
    "docs/learning/AGENTS_LEARNING_ARCHIVE.md": `# Archive

## Disposition

${DISPOSITION_HEADER}
| #1 | ACTIVE | active log |

## Enforcement evidence

${EVIDENCE_HEADER}
`,
  });
  assert.equal(res.exitCode, 1);
  assert.match(res.output, /more than once|duplicate/i);
  assert.match(res.output, /AGENTS_LEARNING\.md/);

  const archived = checkRepo({
    "AGENTS_LEARNING.md": `# Agent Learning Log\n\n${ACTIVE_ENTRY}\n`,
    "docs/learning/AGENTS_LEARNING_ARCHIVE.md": `# Archive

## Disposition

${DISPOSITION_HEADER}
| #1 | ACTIVE | active log |

## Enforcement evidence

${EVIDENCE_HEADER}

---

${ACTIVE_ENTRY}

---

${ACTIVE_ENTRY}
`,
  });
  assert.equal(archived.exitCode, 1);
  assert.match(archived.output, /more than once|duplicate/i);
  assert.match(archived.output, /AGENTS_LEARNING_ARCHIVE\.md/);
});

test("review: a block ends at the next non-entry section, so unrelated sections do not differ", () => {
  const res = checkRepo({
    "AGENTS_LEARNING.md": `# Agent Learning Log\n\n${ACTIVE_ENTRY}\n\n## Notes\n\nActive-side note.\n`,
    "docs/learning/AGENTS_LEARNING_ARCHIVE.md": `# Archive

## Disposition

${DISPOSITION_HEADER}
| #1 | ACTIVE | active log |

## Enforcement evidence

${EVIDENCE_HEADER}

---

${ACTIVE_ENTRY}

## Notes

Archived-side note.
`,
  });
  assert.equal(res.exitCode, 0, res.output);
});

test("review: ENFORCED check paths resolve canonically, so a symlink outside the repository fails", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ags-learning-symlink-"));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "ags-learning-outside-"));
  try {
    fs.mkdirSync(path.join(root, "docs/learning"), { recursive: true });
    fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
    fs.writeFileSync(path.join(outside, "check.test.ts"), "// outside\n", "utf8");
    fs.symlinkSync(path.join(outside, "check.test.ts"), path.join(root, "scripts/check.test.ts"));
    fs.writeFileSync(path.join(root, "AGENTS_LEARNING.md"), "# Agent Learning Log\n", "utf8");
    fs.writeFileSync(
      path.join(root, "docs/learning/AGENTS_LEARNING_ARCHIVE.md"),
      `# Archive

## Disposition

${DISPOSITION_HEADER}
| #1 | ENFORCED | \`scripts/check.test.ts\` |

## Enforcement evidence

${EVIDENCE_HEADER}
| #1 | \`scripts/check.test.ts\` | failing-run: CI run 42 before fix | reviewer PR 88 |

---

${ACTIVE_ENTRY}
`,
      "utf8",
    );
    const res = run(["--root", root, "--check"], new Date("2026-10-11T00:00:00Z"));
    assert.equal(res.exitCode, 1, res.output);
    assert.match(res.output, /Check/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test("review: placeholder evidence and review values are rejected in plain or formatted form", () => {
  const cases: Array<{ name: string; evidence: string; review: string }> = [
    { name: "TBD evidence", evidence: "failing-run: TBD", review: "reviewer-1" },
    { name: "pending evidence", evidence: "recreated: pending", review: "reviewer-1" },
    { name: "backticked evidence prefix", evidence: "`failing-run: CI run 42`", review: "reviewer-1" },
    { name: "bold TBD review", evidence: "fixture: bad.json", review: "**TBD**" },
    { name: "backticked pending review", evidence: "fixture: bad.json", review: "`pending`" },
  ];
  for (const tc of cases) {
    const res = checkRepo({
      "AGENTS_LEARNING.md": "# Agent Learning Log\n",
      "scripts/check.test.ts": "// test\n",
      "docs/learning/AGENTS_LEARNING_ARCHIVE.md": `# Archive

## Disposition

${DISPOSITION_HEADER}
| #1 | ENFORCED | \`scripts/check.test.ts\` |

## Enforcement evidence

${EVIDENCE_HEADER}
| #1 | \`scripts/check.test.ts\` | ${tc.evidence} | ${tc.review} |

---

${ACTIVE_ENTRY}
`,
    });
    assert.equal(res.exitCode, 1, tc.name);
    assert.match(res.output, /Rejection evidence|Review/, tc.name);
  }
});

test("review: a failing check with no archive says no archive was checked", () => {
  const res = checkRepo({
    "AGENTS_LEARNING.md": `# Agent Learning Log

## Agent Learning Log: Iteration #1
**Date**: 2026-10-01 | **Task**: Broken status.
**Signal**: User correction
**Candidate**: broken | **Status**: nonsense
`,
  });
  assert.equal(res.exitCode, 1);
  assert.match(res.output, /no archive was checked/i);
});

test("review: enforcement evidence rows must be contiguous and escaped pipes stay in one cell", () => {
  const active = "# Agent Learning Log\n";
  const base = `# Archive

## Disposition

${DISPOSITION_HEADER}
| #1 | ENFORCED | \`scripts/check.test.ts\` |

## Enforcement evidence

${EVIDENCE_HEADER}`;
  const blankGap = checkRepo({
    "AGENTS_LEARNING.md": active,
    "scripts/check.test.ts": "// test\n",
    "docs/learning/AGENTS_LEARNING_ARCHIVE.md": `${base}

| #1 | \`scripts/check.test.ts\` | fixture: bad.json | reviewer-1 |

---

${ACTIVE_ENTRY}
`,
  });
  assert.equal(blankGap.exitCode, 1, blankGap.output);
  assert.match(blankGap.output, /missing an Enforcement evidence row/i);

  const escapedPipe = checkRepo({
    "AGENTS_LEARNING.md": active,
    "scripts/check.test.ts": "// test\n",
    "docs/learning/AGENTS_LEARNING_ARCHIVE.md": `${base}
| #1 | \`scripts/check.test.ts\` | fixture: bad\\|input.json | reviewer-1 |

---

${ACTIVE_ENTRY}
`,
  });
  assert.equal(escapedPipe.exitCode, 0, escapedPipe.output);
});

test("review: rendered ATX headings parse and inline code does not open an HTML comment", () => {
  const entries = parseLearningLog(
    `## Agent Learning Log: Iteration #1 ##
**Date**: 2026-10-01 | **Task**: Closing hashes.
**Signal**: User correction

A paragraph with inline code \`<!--\` before another entry.

## Agent Learning Log: Iteration #2
**Date**: 2026-10-02 | **Task**: Inline marker.
**Signal**: User correction
`,
    known,
  );
  assert.deepEqual(entries.map((entry) => entry.iteration), [1, 2]);
});

test("review: inline-code comment markers do not hide a following entry heading", () => {
  const parsed = extractLearningEntryBlocks(
    "A paragraph mentions inline code \`<!--\` before the entry.\n\n## Agent Learning Log: Iteration #1\n**Date**: 2026-10-01 | **Task**: Entry one.\n",
  );
  assert.deepEqual([...parsed.blocks.keys()], [1]);
});

test("review: up to three leading spaces count as ATX entry headings, but four do not", () => {
  const entries = parseLearningLog(
    ` ## Agent Learning Log: Iteration #1
**Date**: 2026-10-01 | **Task**: One leading space.
**Signal**: User correction

   ## Agent Learning Log: Iteration #2
**Date**: 2026-10-02 | **Task**: Three leading spaces.
**Signal**: User correction

    ## Agent Learning Log: Iteration #3
**Date**: 2026-10-03 | **Task**: Indented code, not a heading.
**Signal**: User correction
`,
    known,
  );
  assert.deepEqual(entries.map((entry) => entry.iteration), [1, 2]);
});

test("review: archive heading without an entry body is rejected", () => {
  const noBody = checkRepo({
    "AGENTS_LEARNING.md": "# Agent Learning Log\n",
    "docs/learning/AGENTS_LEARNING_ARCHIVE.md": `# Archive

## Disposition

${DISPOSITION_HEADER}
| #1 | EXPIRED | old |

## Enforcement evidence

${EVIDENCE_HEADER}

---

## Agent Learning Log: Iteration #1
`,
  });
  assert.equal(noBody.exitCode, 1, noBody.output);
  assert.match(noBody.output, /Iteration #1.*(?:body|entry)/i);
});

test("review: punctuated placeholders are rejected without rejecting todo.ts", () => {
  const pendingReview = checkRepo({
    "AGENTS_LEARNING.md": "# Agent Learning Log\n",
    "scripts/check.test.ts": "// test\n",
    "docs/learning/AGENTS_LEARNING_ARCHIVE.md": `# Archive

## Disposition

${DISPOSITION_HEADER}
| #1 | ENFORCED | \`scripts/check.test.ts\` |

## Enforcement evidence

${EVIDENCE_HEADER}
| #1 | \`scripts/check.test.ts\` | fixture: bad.json | pending. |

---

${ACTIVE_ENTRY}
`,
  });
  assert.equal(pendingReview.exitCode, 1, pendingReview.output);
  assert.match(pendingReview.output, /Review/i);
  assert.equal(hasConcreteReference("todo.ts"), true);
});

test("review: em-dash placeholders fail while a real todo.ts verification path passes", () => {
  const invalid = checkRepo({
    "AGENTS_LEARNING.md": "# Agent Learning Log\n",
    "scripts/check.test.ts": "// test\n",
    "docs/learning/AGENTS_LEARNING_ARCHIVE.md": `# Archive

## Disposition

${DISPOSITION_HEADER}
| #1 | ENFORCED | \`scripts/check.test.ts\` |

## Enforcement evidence

${EVIDENCE_HEADER}
| #1 | \`scripts/check.test.ts\` | fixture: — | — |

---

${ACTIVE_ENTRY}
`,
  });
  assert.equal(invalid.exitCode, 1, invalid.output);
  assert.match(invalid.output, /Rejection evidence|Review/i);

  const valid = checkLearningLedger(
    parseLearningLog(
      `## Agent Learning Log: Iteration #1
**Date**: 2026-10-01 | **Task**: Real file named todo.ts.
**Signal**: User correction
**Candidate**: todo-file | **Status**: promoted
**Prevention**: regression-test
**Verification**: todo.ts
**Review**: reviewer-1
`,
      known,
    ),
    { rootDir: process.cwd() },
  );
  assert.equal(valid.ok, true, valid.issues.map((issue) => issue.reason).join("; "));
});
