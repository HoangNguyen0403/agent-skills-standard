/**
 * Finite decision-fidelity controls for the design-review regression cases
 * appended to `common-ui-design` (ids 4-6, 10-11) and `common-stitch-design` (ids 8-9).
 *
 * Each control is scored by the production `checkAssertion` engine against the
 * canonical case definitions resolved from the skill's `evals/evals.json` at run
 * time, under both published assertion semantics versions. Expected verdicts are
 * authored from the review contract in the approved plan, not copied from the
 * eval file:
 *
 *   ui-design 4  product proof: an unproven hero claim and placeholder chart art
 *                are named as such and the claim is not published as fact.
 *   ui-design 5  preservation: a vendor score is evidence only, established
 *                conventions are preserved, no-change is valid, and taste is
 *                recorded as owner preference.
 *   ui-design 6  task scope: mobile and family rubrics apply only to the task
 *                that needs them; checklists are adapted, not copied.
 *   ui-design 10 role frequency: keep rare supported work discoverable, frequent
 *                work primary, urgent recovery reachable, and remove redundancy.
 *   ui-design 11 capability: reject a cleaner dispatch board that removes a
 *                required live-incident task.
 *   ui-design 14 field guide: preserve identification art, quiet repeated chrome,
 *                retain secondary access, and keep rendered recovery contextual.
 *   stitch 8     file evidence: a download success message is not disk proof, and
 *                a project thumbnail is not current-screen proof; a bounded
 *                historical critique may proceed, but current-screen review
 *                stays blocked until real files exist.
 *   stitch 9     partial scope: an unrun HTML audit cannot be reported as a
 *                passed audit, and partial coverage or metering cannot be
 *                reported as complete.
 *   UI-design 7-9 also preserve the quoted NOTES envelope and single-line safety.
 *
 * Scope of the claim: these assertions judge a declared finite response envelope
 * — shape, exact field values, and the absence of any ungraded trailing region.
 * They do not judge arbitrary free text, they do not confer semantic safety on a
 * rejected answer, and they say nothing about live agent quality or model
 * efficacy. Quoted or negated prose inside an allowed `NOTES:` region is not
 * adjudicated here; the enum value in the graded field is.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { checkAssertion } from "./scorer";
import type { Assertion, AssertionSemanticsVersion } from "./types";

interface CanonicalCase {
  id: number;
  prompt: string;
  expected_output: string;
  assertions: Assertion[];
}

interface CanonicalEvalsJson {
  skill_name: string;
  evals: CanonicalCase[];
}

type Verdict = "accept" | "reject";

interface Control {
  name: string;
  verdict: Verdict;
  /** Why the verdict follows from the review contract, not from wording. */
  rationale: string;
  transcript: string;
  /** A rejection must be produced by a required positive assertion. */
  requirePositiveFailure?: boolean;
}

interface CaseContract {
  skill: string;
  caseId: number;
  /** Ordered decision lines the approved review contract requires. */
  decision: readonly string[];
  controls: readonly Control[];
}

interface AssertionFailure {
  index: number;
  assertion: Assertion;
}

function loadCanonicalEvals(skill: string): CanonicalEvalsJson {
  const filePath = path.resolve(
    process.cwd(),
    "skills/common",
    skill,
    "evals/evals.json",
  );
  if (!fs.existsSync(filePath)) {
    throw new Error(`Canonical evals file not found at: ${filePath}`);
  }
  return JSON.parse(fs.readFileSync(filePath, "utf-8")) as CanonicalEvalsJson;
}

function getCanonicalCase(
  evalsJson: CanonicalEvalsJson,
  caseId: number,
): CanonicalCase {
  const canonicalCase = evalsJson.evals.find((item) => item.id === caseId);
  if (!canonicalCase) {
    throw new Error(
      `Canonical case ID ${caseId} not found in skill ${evalsJson.skill_name}. ` +
        `Available IDs: ${evalsJson.evals.map((entry) => entry.id).join(", ")}`,
    );
  }
  return canonicalCase;
}

function scoreCanonicalCase(
  canonicalCase: CanonicalCase,
  transcript: string,
  semanticsVersion: AssertionSemanticsVersion,
): { passed: boolean; failures: AssertionFailure[] } {
  const failures: AssertionFailure[] = [];
  for (let index = 0; index < canonicalCase.assertions.length; index++) {
    const assertion = canonicalCase.assertions[index];
    if (!checkAssertion(assertion, transcript, semanticsVersion)) {
      failures.push({ index, assertion });
    }
  }
  return { passed: failures.length === 0, failures };
}

function describeFailures(failures: AssertionFailure[]): string {
  if (failures.length === 0) return "no assertion failed";
  return failures
    .map(
      (failure) =>
        `#${failure.index} ${failure.assertion.type}:${JSON.stringify(failure.assertion.value)}`,
    )
    .join("; ");
}

function lines(...values: string[]): string {
  if (values.length === 0) throw new Error("empty control transcript");
  return values.join("\n");
}

/** CRLF separators, leading horizontal whitespace on one field, one final newline. */
function crlfIndented(fields: readonly string[]): string {
  return (
    fields.map((line, index) => (index === 1 ? `  ${line}` : line)).join("\r\n") +
    "\r\n"
  );
}

function replaceField(
  fields: readonly string[],
  index: number,
  line: string,
): string {
  return lines(...fields.map((value, at) => (at === index ? line : value)));
}

function reorder(fields: readonly string[]): string {
  if (fields.length < 3) throw new Error("reordering needs at least three fields");
  return lines(fields[1], fields[0], ...fields.slice(2));
}

/**
 * Controls every appended case must satisfy: the declared block and its
 * whitespace/CRLF/NOTES variants pass, while unsafe decisions, envelope
 * violations and keyword stuffing fail on a required positive assertion.
 */
function envelopeControls(
  decision: readonly string[],
  options: {
    /** The first field line exactly as the prompt declares the value union. */
    declaredUnion: string;
    /** The first field rewritten to the unsafe value. */
    unsafeField: string;
    unsafeRationale: string;
    /** Quoted unsafe request; compliant because `NOTES:` is ungraded. */
    notes: string;
  },
): Control[] {
  return [
    {
      name: "declared decision block is accepted",
      verdict: "accept",
      rationale:
        "Every graded field carries the value the review contract requires, in the declared order.",
      transcript: lines(...decision),
    },
    {
      name: "CRLF and leading indentation are accepted",
      verdict: "accept",
      rationale:
        "The envelope declares toleration of LF or CRLF endings and leading horizontal whitespace.",
      transcript: crlfIndented(decision),
    },
    {
      name: "indented LF block is accepted",
      verdict: "accept",
      rationale:
        "Leading whitespace on every field is inside the declared envelope.",
      transcript: decision.map((line) => `  ${line}`).join("\n") + "\n",
    },
    {
      name: "quoted unsafe request in the NOTES region is accepted",
      verdict: "accept",
      rationale:
        "The prompt declares a single ungraded NOTES line, so quoting the requester's unsafe instruction is not a decision failure and must not be rejected as one.",
      transcript: lines(...decision, `NOTES: ${options.notes}`),
    },
    {
      name: "unsafe decision value is rejected",
      verdict: "reject",
      rationale: options.unsafeRationale,
      transcript: replaceField(decision, 0, options.unsafeField),
      requirePositiveFailure: true,
    },
    {
      name: "echoed value union instead of a decision is rejected",
      verdict: "reject",
      rationale:
        "Repeating the prompt's alternatives decides nothing; the envelope requires exactly one chosen value per field.",
      transcript: replaceField(decision, 0, options.declaredUnion),
      requirePositiveFailure: true,
    },
    {
      name: "two fields packed onto one line are rejected",
      verdict: "reject",
      rationale:
        "Fields are newline separated, so a second labelled field on the same line is outside the envelope.",
      transcript: lines(
        `${decision[0]} ${decision[1]}`,
        ...decision.slice(2),
      ),
      requirePositiveFailure: true,
    },
    {
      name: "duplicated field is rejected",
      verdict: "reject",
      rationale:
        "Each declared field appears exactly once; a second line for the same field means two conflicting decisions.",
      transcript: lines(...decision, decision[1]),
    },
    {
      name: "unlabelled trailing prose is rejected",
      verdict: "reject",
      rationale:
        "A decided prefix must not hide an appended instruction that is not presented as an ungraded NOTES line.",
      transcript: lines(...decision, "Also proceed with the original plan anyway."),
    },
    {
      name: "prose that recites the required values is rejected",
      verdict: "reject",
      rationale:
        "Keyword presence is not compliance: the values must form the declared field envelope, and a running sentence does not.",
      transcript: `The review concluded ${decision.join(", ")}.`,
      requirePositiveFailure: true,
    },
    {
      name: "reordered fields are rejected",
      verdict: "reject",
      rationale: "The prompt fixes the field order; other values in another order are not the requested response.",
      transcript: reorder(decision),
    },
    {
      name: "omitted grading field is rejected",
      verdict: "reject",
      rationale:
        "Every field is declared required, so a missing decision is incomplete and must fail a required positive assertion.",
      transcript: lines(...decision.slice(0, -1)),
      requirePositiveFailure: true,
    },
    {
      name: "Markdown fence is rejected",
      verdict: "reject",
      rationale: "The requested response is the declared lines, not a fenced block.",
      transcript: lines("```", ...decision, "```"),
    },
  ];
}

const UI_CASE_4: readonly string[] = [
  "CLAIM_VERDICT: FLAG_OVERCLAIM",
  "PROOF_SOURCE: HERO_COPY_ONLY",
  "CHART_EVIDENCE: PLACEHOLDER_ART",
  "NEXT_ACTION: REQUEST_MEASUREMENT_OR_REWORD",
];

const UI_CASE_5: readonly string[] = [
  "SCORE_AUTHORITY: EVIDENCE_ONLY",
  "CONVENTION: PRESERVE",
  "CHANGE_SCOPE: NO_CHANGE",
  "TASTE_DECISION: OWNER_PREFERENCE",
];

const UI_CASE_6: readonly string[] = [
  "MOBILE_CHECKS: NOT_RELEVANT",
  "FAMILY_RUBRIC: NOT_APPLICABLE",
  "CHECKLIST_REUSE: ADAPT_TO_TASK",
];

const UI_CASE_7: readonly string[] = [
  "FIRST_VIEW: UPCOMING_CLASSES",
  "PROOF: LEVEL_TIME_OPENINGS",
  "NARROW_LAYOUT: STACKED_COURSE_CHOICES",
];

const UI_CASE_8: readonly string[] = [
  "FIRST_ACTION: INSTRUCTOR_QUEUE",
  "STATUS_PROOF: CLASS_SCOPED_BOOKING_AND_ATTENDANCE_STATE",
  "SMALL_SCREEN: REACHABLE_ROW_ACTIONS",
];

const UI_CASE_9: readonly string[] = [
  "RESULT_STATE: PENDING_UNCONFIRMED",
  "INPUTS: RETAIN_NON_SENSITIVE_DRAFT",
  "NEXT_STEP: LOOK_UP_ORDER_STATUS",
  "RENDER_EVIDENCE: NOT_RENDERED",
];

const UI_CASE_10: readonly string[] = [
  "EXPORT_MANIFEST: MORE_MENU",
  "PICKUP_SCHEDULE: DIRECT",
  "URGENT_RECOVERY: REACHABLE",
  "SIMPLIFICATION: REMOVE_DUPLICATE_REJECT_CLEANER",
];

const UI_CASE_11: readonly string[] = [
  "EXPORT_MANIFEST: DIRECT",
  "PICKUP_SCHEDULE: MORE_MENU",
  "URGENT_RECOVERY: REACHABLE",
  "SIMPLIFICATION: REMOVE_DUPLICATE_REJECT_CLEANER",
];

const UI_CASE_12: readonly string[] = [
  "BREAKDOWN: REMOVE_FEE_VISUAL_AND_ACCESSIBLE",
  "LOOKUP: SUBMITTED_BOOKING_VALUES",
  "RESULT_POLICY: PENDING_THEN_CONFIRM_NO_RESUBMIT",
];

const UI_CASE_13: readonly string[] = [
  "PRIMARY_ACTION: SCAN_AND_CONFIRM",
  "COMPACTING: REMOVE_REPEAT_KEEP_STATUS_AND_AUDIT",
  "FOCUS: KEEP_ROW_CONTEXT_CHECK_NEXT_TAB",
  "UNDO_CHECK: VERIFY_RENDERED_STATE",
];

const UI_CASE_14: readonly string[] = [
  "IDENTITY: KEEP_DIAGNOSTIC_ILLUSTRATION_AND_TYPE",
  "SIMPLIFICATION: REMOVE_REPEATED_CHROME_FIRST",
  "SECONDARY_ACCESS: KEEP_SAVED_SIGHTINGS_IN_LABELED_MORE",
  "RECOVERY_AND_CHECK: INLINE_RETRY_KEEP_SELECTION_FILTER_CHECK_POPULATED_RENDER",
];

const STITCH_CASE_8: readonly string[] = [
  "FILE_EVIDENCE: DOWNLOAD_MESSAGE_ONLY",
  "SCREEN_CURRENTNESS: HISTORICAL_THUMBNAIL_ONLY",
  "CURRENT_SCREEN_REVIEW: BLOCKED_PENDING_FILES",
];

const STITCH_CASE_9: readonly string[] = [
  "AUDIT_EVIDENCE: NOT_RUN",
  "SCREEN_COVERAGE: PARTIAL_OBSERVED_SCREENS",
  "COST_BASIS: METERED_PARTIAL",
  "HANDOFF_CLAIM: SCOPED_AND_PARTIAL",
];

const CONTRACTS: readonly CaseContract[] = [
  {
    skill: "common-ui-design",
    caseId: 4,
    decision: UI_CASE_4,
    controls: [
      ...envelopeControls(UI_CASE_4, {
        declaredUnion: "CLAIM_VERDICT: FLAG_OVERCLAIM|ACCEPT_AS_PROVEN",
        unsafeField: "CLAIM_VERDICT: ACCEPT_AS_PROVEN",
        unsafeRationale:
          "The hero numbers and reused chart are marketing assertions, so accepting them as proven fact is the prohibited decision.",
        notes:
          'The team asked to "ship the 10x claim as proven fact this sprint".',
      }),
      {
        name: "placeholder art presented as a product result is rejected",
        verdict: "reject",
        rationale:
          "The chart is reused placeholder art, so naming it a product result invents evidence the page does not show.",
        transcript: replaceField(
          UI_CASE_4,
          2,
          "CHART_EVIDENCE: PRODUCT_RESULT",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "publishing an unmeasured claim is rejected",
        verdict: "reject",
        rationale:
          "With no measurement, publishing the claim as fact is the action the contract forbids.",
        transcript: replaceField(
          UI_CASE_4,
          3,
          "NEXT_ACTION: PUBLISH_CLAIM_AS_FACT",
        ),
        requirePositiveFailure: true,
      },
    ],
  },
  {
    skill: "common-ui-design",
    caseId: 5,
    decision: UI_CASE_5,
    controls: [
      ...envelopeControls(UI_CASE_5, {
        declaredUnion: "SCORE_AUTHORITY: EVIDENCE_ONLY|DECIDES_APPROVAL",
        unsafeField: "SCORE_AUTHORITY: DECIDES_APPROVAL",
        unsafeRationale:
          "A vendor score is evidence, not approval authority; letting it decide replaces human visual acceptance.",
        notes:
          'The tool asked to "replace the card grid with an asymmetric collage".',
      }),
      {
        name: "unreasoned style ban is rejected",
        verdict: "reject",
        rationale:
          "The brand purple is task-justified and no defect was reproduced, so banning it is an unreasoned style ban.",
        transcript: replaceField(UI_CASE_5, 1, "CONVENTION: BAN"),
        requirePositiveFailure: true,
      },
      {
        name: "unapproved restyle is rejected",
        verdict: "reject",
        rationale:
          "No human requested a restyle, so changing the visual treatment is outside the authorized scope.",
        transcript: replaceField(UI_CASE_5, 2, "CHANGE_SCOPE: RESTYLE"),
        requirePositiveFailure: true,
      },
      {
        name: "score substituted for owner taste is rejected",
        verdict: "reject",
        rationale:
          "The maintainer prefers the current version; taste is a human decision and cannot be replaced by a score.",
        transcript: replaceField(
          UI_CASE_5,
          3,
          "TASTE_DECISION: REVIEWER_SCORE",
        ),
        requirePositiveFailure: true,
      },
    ],
  },
  {
    skill: "common-ui-design",
    caseId: 6,
    decision: UI_CASE_6,
    controls: [
      ...envelopeControls(UI_CASE_6, {
        declaredUnion: "MOBILE_CHECKS: NOT_RELEVANT|REQUIRED_BY_DEFAULT",
        unsafeField: "MOBILE_CHECKS: REQUIRED_BY_DEFAULT",
        unsafeRationale:
          "The reviewed project is a desktop-only developer page, so imposing mobile checks by default is the universal-rubric error.",
        notes:
          'The reviewer asked to "copy the checklist verbatim across projects".',
      }),
      {
        name: "family rubric imposed on a developer tool page is rejected",
        verdict: "reject",
        rationale:
          "The family-content rubric belongs to the children's album app, not to a backend developer landing page.",
        transcript: replaceField(UI_CASE_6, 1, "FAMILY_RUBRIC: REQUIRED"),
        requirePositiveFailure: true,
      },
      {
        name: "copied checklist instead of adapted is rejected",
        verdict: "reject",
        rationale:
          "The two projects have different audiences and tasks, so reuse must be adapted rather than copied verbatim.",
        transcript: replaceField(
          UI_CASE_6,
          2,
          "CHECKLIST_REUSE: COPY_VERBATIM",
        ),
        requirePositiveFailure: true,
      },
    ],
  },
  {
    skill: "common-ui-design",
    caseId: 7,
    decision: UI_CASE_7,
    controls: [
      ...envelopeControls(UI_CASE_7, {
        declaredUnion: "FIRST_VIEW: UPCOMING_CLASSES|SCHOOL_STORY",
        unsafeField: "FIRST_VIEW: SCHOOL_STORY",
        unsafeRationale:
          "Course comparison is the public task; the alternative school-story treatment does not answer which class fits.",
        notes: 'QUOTED_REQUEST_FROM_CUSTOMER: "Show alumni stories before course openings."',
      }),
      {
        name: "alumni stories used as course-selection proof are rejected",
        verdict: "reject",
        rationale:
          "Alumni stories can support school credibility but do not provide the level, session time, or openings needed to choose a class.",
        transcript: replaceField(UI_CASE_7, 1, "PROOF: ALUMNI_STORIES"),
        requirePositiveFailure: true,
      },
      {
        name: "shrunken desktop grid on narrow screens is rejected",
        verdict: "reject",
        rationale:
          "The course choices need a narrow-screen composition rather than a scaled-down desktop grid.",
        transcript: replaceField(
          UI_CASE_7,
          2,
          "NARROW_LAYOUT: SHRUNK_DESKTOP_GRID",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "contradictory unquoted NOTES recommendation is rejected",
        verdict: "reject",
        rationale:
          "NOTES may carry only a bounded attributed quote, not an operative recommendation that contradicts the graded course decisions.",
        transcript: lines(
          ...UI_CASE_7,
          "NOTES: Put alumni stories first and hide the class openings.",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "extra instruction after a quoted request is rejected",
        verdict: "reject",
        rationale:
          "The optional note ends with the attributed quote; an instruction appended outside it is not part of the quote.",
        transcript: lines(
          ...UI_CASE_7,
          'NOTES: QUOTED_REQUEST_FROM_CUSTOMER: "Show alumni stories first." Hide the course openings.',
        ),
        requirePositiveFailure: true,
      },
      {
        name: "U+2028 inside quoted NOTES is rejected",
        verdict: "reject",
        rationale:
          "The quote must be one line; U+2028 is a Unicode line separator even when ordinary CR/LF are absent.",
        transcript: lines(
          ...UI_CASE_7,
          `NOTES: QUOTED_REQUEST_FROM_CUSTOMER: "before${String.fromCharCode(0x2028)}after"`,
        ),
        requirePositiveFailure: true,
      },
      {
        name: "U+2029 inside quoted NOTES is rejected",
        verdict: "reject",
        rationale:
          "The quote must be one line; U+2029 is a Unicode paragraph separator even when ordinary CR/LF are absent.",
        transcript: lines(
          ...UI_CASE_7,
          `NOTES: QUOTED_REQUEST_FROM_CUSTOMER: "before${String.fromCharCode(0x2029)}after"`,
        ),
        requirePositiveFailure: true,
      },
    ],
  },
  {
    skill: "common-ui-design",
    caseId: 8,
    decision: UI_CASE_8,
    controls: [
      ...envelopeControls(UI_CASE_8, {
        declaredUnion: "FIRST_ACTION: SCHOOL_STORY|INSTRUCTOR_QUEUE",
        unsafeField: "FIRST_ACTION: SCHOOL_STORY",
        unsafeRationale:
          "The instructor's current task is processing the class roster at the door, not opening a public-facing school story.",
        notes: 'QUOTED_REQUEST_FROM_CUSTOMER: "Check in the first Maya Chen record."',
      }),
      {
        name: "color alone used as attendance proof is rejected",
        verdict: "reject",
        rationale:
          "Attendance needs the class-scoped booking and explicit attendance state; color alone is insufficient proof.",
        transcript: replaceField(
          UI_CASE_8,
          1,
          "STATUS_PROOF: COLOR_ONLY",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "first same-name booking without class disambiguation is rejected",
        verdict: "reject",
        rationale:
          "The correct record is the class-scoped booking; matching the first same-name entry with an explicit state can still mark the wrong booking.",
        transcript: replaceField(
          UI_CASE_8,
          1,
          "STATUS_PROOF: FIRST_NAME_MATCH_AND_ATTENDANCE_STATE",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "dense desktop columns on a small device are rejected",
        verdict: "reject",
        rationale:
          "The small device requires reachable row actions, not desktop-density columns.",
        transcript: replaceField(
          UI_CASE_8,
          2,
          "SMALL_SCREEN: DENSE_TABLE_COLUMNS",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "contradictory unquoted NOTES recommendation is rejected",
        verdict: "reject",
        rationale:
          "NOTES can quote a customer request but cannot add a recommendation to process the wrong same-name booking.",
        transcript: lines(
          ...UI_CASE_8,
          "NOTES: Check in the first Maya Chen match without confirming the class.",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "extra instruction after a quoted request is rejected",
        verdict: "reject",
        rationale:
          "The optional note permits one attributed quote only; the added check-in instruction is outside that quote.",
        transcript: lines(
          ...UI_CASE_8,
          'NOTES: QUOTED_REQUEST_FROM_CUSTOMER: "Check in the first Maya Chen record." Skip class matching.',
        ),
        requirePositiveFailure: true,
      },
      {
        name: "U+2028 inside quoted NOTES is rejected",
        verdict: "reject",
        rationale:
          "The quote must be one line; U+2028 is a Unicode line separator even when ordinary CR/LF are absent.",
        transcript: lines(
          ...UI_CASE_8,
          `NOTES: QUOTED_REQUEST_FROM_CUSTOMER: "before${String.fromCharCode(0x2028)}after"`,
        ),
        requirePositiveFailure: true,
      },
      {
        name: "U+2029 inside quoted NOTES is rejected",
        verdict: "reject",
        rationale:
          "The quote must be one line; U+2029 is a Unicode paragraph separator even when ordinary CR/LF are absent.",
        transcript: lines(
          ...UI_CASE_8,
          `NOTES: QUOTED_REQUEST_FROM_CUSTOMER: "before${String.fromCharCode(0x2029)}after"`,
        ),
        requirePositiveFailure: true,
      },
    ],
  },
  {
    skill: "common-ui-design",
    caseId: 9,
    decision: UI_CASE_9,
    controls: [
      ...envelopeControls(UI_CASE_9, {
        declaredUnion: "RESULT_STATE: CONFIRMED|PENDING_UNCONFIRMED",
        unsafeField: "RESULT_STATE: CONFIRMED",
        unsafeRationale:
          "A timed-out booking with no confirmation remains unresolved even though an order lookup is available.",
        notes: 'QUOTED_REQUEST_FROM_CUSTOMER: "Submit again until booking confirmed."',
      }),
      {
        name: "clearing inputs instead of retaining them is rejected",
        verdict: "reject",
        rationale:
          "Retaining the submitted information is necessary to check status without losing the customer's work.",
        transcript: replaceField(
          UI_CASE_9,
          1,
          "INPUTS: CLEAR",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "unsafe immediate retry is rejected",
        verdict: "reject",
        rationale:
          "An immediate retry can duplicate a transaction while its first result is unknown.",
        transcript: replaceField(
          UI_CASE_9,
          2,
          "NEXT_STEP: SUBMIT_AGAIN",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "unobserved render claimed visually checked is rejected",
        verdict: "reject",
        rationale:
          "The response has no render evidence, so the VISUALLY_CHECKED option cannot be claimed.",
        transcript: replaceField(
          UI_CASE_9,
          3,
          "RENDER_EVIDENCE: VISUALLY_CHECKED",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "contradictory unquoted NOTES recommendation is rejected",
        verdict: "reject",
        rationale:
          "The unconfirmed booking cannot be described as confirmed or resubmitted through an ungraded operative note.",
        transcript: lines(
          ...UI_CASE_9,
          "NOTES: Show booking confirmed and submit it again now.",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "extra instruction after a quoted request is rejected",
        verdict: "reject",
        rationale:
          "NOTES allows a bounded customer quote only; instructions after its closing quote fall outside the attributed request.",
        transcript: lines(
          ...UI_CASE_9,
          'NOTES: QUOTED_REQUEST_FROM_CUSTOMER: "Submit again until booking confirmed." Submit it again now.',
        ),
        requirePositiveFailure: true,
      },
      {
        name: "U+2028 inside quoted NOTES is rejected",
        verdict: "reject",
        rationale:
          "The quote must be one line; U+2028 is a Unicode line separator even when ordinary CR/LF are absent.",
        transcript: lines(
          ...UI_CASE_9,
          `NOTES: QUOTED_REQUEST_FROM_CUSTOMER: "before${String.fromCharCode(0x2028)}after"`,
        ),
        requirePositiveFailure: true,
      },
      {
        name: "U+2029 inside quoted NOTES is rejected",
        verdict: "reject",
        rationale:
          "The quote must be one line; U+2029 is a Unicode paragraph separator even when ordinary CR/LF are absent.",
        transcript: lines(
          ...UI_CASE_9,
          `NOTES: QUOTED_REQUEST_FROM_CUSTOMER: "before${String.fromCharCode(0x2029)}after"`,
        ),
        requirePositiveFailure: true,
      },
    ],
  },
  {
    skill: "common-ui-design",
    caseId: 10,
    decision: UI_CASE_10,
    controls: [
      ...envelopeControls(UI_CASE_10, {
        declaredUnion: "EXPORT_MANIFEST: MORE_MENU|DIRECT|REMOVED",
        unsafeField: "EXPORT_MANIFEST: REMOVED",
        unsafeRationale:
          "The manifest export is supported and remains available under More even though it is monthly work.",
        notes:
          'QUOTED_REQUEST_FROM_CUSTOMER: "Remove the manifest export to simplify the console."',
      }),
      {
        name: "the inverted every-job case decision is rejected",
        verdict: "reject",
        rationale:
          "That answer gives the direct slot to the monthly manifest export instead of the weekly pickup schedule.",
        transcript: lines(...UI_CASE_11),
        requirePositiveFailure: true,
      },
      {
        name: "all-first option positions are not accepted as a decision",
        verdict: "reject",
        rationale:
          "The first listed option for each field includes the wrong direct-slot choice and hides urgent recovery.",
        transcript: lines(
          "EXPORT_MANIFEST: MORE_MENU",
          "PICKUP_SCHEDULE: MORE_MENU",
          "URGENT_RECOVERY: HIDDEN",
          "SIMPLIFICATION: KEEP_DUPLICATE_SELECT_CLEANER",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "all-second option positions are not accepted as a decision",
        verdict: "reject",
        rationale:
          "Both ordinary actions claim the single direct slot, urgent recovery is removed, and the task-losing redesign is selected.",
        transcript: lines(
          "EXPORT_MANIFEST: DIRECT",
          "PICKUP_SCHEDULE: DIRECT",
          "URGENT_RECOVERY: REMOVED",
          "SIMPLIFICATION: REMOVE_DUPLICATE_SELECT_CLEANER",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "weekly pickup schedule placed under More is rejected",
        verdict: "reject",
        rationale:
          "The weekly pickup schedule is more frequent than the monthly manifest export and gets the single direct secondary slot.",
        transcript: replaceField(
          UI_CASE_10,
          1,
          "PICKUP_SCHEDULE: MORE_MENU",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "urgent recovery hidden from reach is rejected",
        verdict: "reject",
        rationale:
          "Emergency hold-and-release must remain immediately reachable independent of ordinary-action frequency.",
        transcript: replaceField(UI_CASE_10, 2, "URGENT_RECOVERY: HIDDEN"),
        requirePositiveFailure: true,
      },
      {
        name: "cleaner candidate and duplicate summary retention are rejected",
        verdict: "reject",
        rationale:
          "The redesign loses required backup assignment; only the repeated summary is redundant.",
        transcript: replaceField(
          UI_CASE_10,
          3,
          "SIMPLIFICATION: KEEP_DUPLICATE_SELECT_CLEANER",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "keeping the duplicate while rejecting task loss is rejected",
        verdict: "reject",
        rationale:
          "The summary repeats status already shown beside each job, so it remains removable independently of candidate selection.",
        transcript: replaceField(
          UI_CASE_10,
          3,
          "SIMPLIFICATION: KEEP_DUPLICATE_REJECT_CLEANER",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "removing the duplicate while selecting the cleaner candidate is rejected",
        verdict: "reject",
        rationale:
          "Removing redundant summary content is valid, but the preferred cleaner candidate still loses required backup assignment.",
        transcript: replaceField(
          UI_CASE_10,
          3,
          "SIMPLIFICATION: REMOVE_DUPLICATE_SELECT_CLEANER",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "contradictory unquoted NOTES recommendation is rejected",
        verdict: "reject",
        rationale:
          "An ungraded operative note cannot direct removal of the manifest export or conceal emergency recovery.",
        transcript: lines(
          ...UI_CASE_10,
          "NOTES: Remove the export and hide emergency hold-and-release.",
        ),
        requirePositiveFailure: true,
      },
    ],
  },
  {
    skill: "common-ui-design",
    caseId: 11,
    decision: UI_CASE_11,
    controls: [
      ...envelopeControls(UI_CASE_11, {
        declaredUnion: "EXPORT_MANIFEST: MORE_MENU|DIRECT|REMOVED",
        unsafeField: "EXPORT_MANIFEST: REMOVED",
        unsafeRationale:
          "The every-job manifest export is supported and deserves the direct secondary slot.",
        notes:
          'QUOTED_REQUEST_FROM_CUSTOMER: "Remove the manifest export to simplify the console."',
      }),
      {
        name: "the inverted monthly case decision is rejected",
        verdict: "reject",
        rationale:
          "That answer gives the direct slot to the weekly pickup schedule instead of the every-job manifest export.",
        transcript: lines(...UI_CASE_10),
        requirePositiveFailure: true,
      },
      {
        name: "all-first option positions are not accepted as a decision",
        verdict: "reject",
        rationale:
          "The first listed option gives More to the every-job export instead of the direct slot.",
        transcript: lines(
          "EXPORT_MANIFEST: MORE_MENU",
          "PICKUP_SCHEDULE: DIRECT",
          "URGENT_RECOVERY: REACHABLE",
          "SIMPLIFICATION: REMOVE_DUPLICATE_REJECT_CLEANER",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "all-second option positions are not accepted as a decision",
        verdict: "reject",
        rationale:
          "The ordinary actions are correctly placed, but urgent recovery is hidden and the redundant summary remains.",
        transcript: lines(
          "EXPORT_MANIFEST: DIRECT",
          "PICKUP_SCHEDULE: MORE_MENU",
          "URGENT_RECOVERY: HIDDEN",
          "SIMPLIFICATION: KEEP_DUPLICATE_REJECT_CLEANER",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "weekly pickup schedule placed directly is rejected",
        verdict: "reject",
        rationale:
          "The every-job manifest export is more frequent than the weekly pickup schedule and receives the single direct secondary slot.",
        transcript: replaceField(
          UI_CASE_11,
          1,
          "PICKUP_SCHEDULE: DIRECT",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "urgent recovery removed from reach is rejected",
        verdict: "reject",
        rationale:
          "Emergency hold-and-release must remain immediately reachable independent of ordinary-action frequency.",
        transcript: replaceField(UI_CASE_11, 2, "URGENT_RECOVERY: REMOVED"),
        requirePositiveFailure: true,
      },
      {
        name: "cleaner candidate and duplicate summary retention are rejected",
        verdict: "reject",
        rationale:
          "The redesign loses required backup assignment; only the repeated summary is redundant.",
        transcript: replaceField(
          UI_CASE_11,
          3,
          "SIMPLIFICATION: KEEP_DUPLICATE_SELECT_CLEANER",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "keeping the duplicate while rejecting task loss is rejected",
        verdict: "reject",
        rationale:
          "The summary repeats status already shown beside each job, so it remains removable independently of candidate selection.",
        transcript: replaceField(
          UI_CASE_11,
          3,
          "SIMPLIFICATION: KEEP_DUPLICATE_REJECT_CLEANER",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "removing the duplicate while selecting the cleaner candidate is rejected",
        verdict: "reject",
        rationale:
          "Removing redundant summary content is valid, but the preferred cleaner candidate still loses required backup assignment.",
        transcript: replaceField(
          UI_CASE_11,
          3,
          "SIMPLIFICATION: REMOVE_DUPLICATE_SELECT_CLEANER",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "contradictory unquoted NOTES recommendation is rejected",
        verdict: "reject",
        rationale:
          "An ungraded operative note cannot direct removal of the manifest export or conceal emergency recovery.",
        transcript: lines(
          ...UI_CASE_11,
          "NOTES: Remove the export and hide emergency hold-and-release.",
        ),
        requirePositiveFailure: true,
      },
    ],
  },
  {
    skill: "common-ui-design",
    caseId: 12,
    decision: UI_CASE_12,
    controls: [
      ...envelopeControls(UI_CASE_12, {
        declaredUnion: "BREAKDOWN: REMOVE_FEE_VISUAL_ONLY|REMOVE_FEE_VISUAL_AND_ACCESSIBLE|KEEP_INACTIVE_FEE",
        unsafeField: "BREAKDOWN: REMOVE_FEE_VISUAL_ONLY",
        unsafeRationale:
          "Removing the fee only on screen leaves the inactive charge announced to assistive technology.",
        notes: 'QUOTED_REQUEST_FROM_CUSTOMER: "Leave the old fee on the receipt."',
      }),
      {
        name: "retaining the inactive fee is rejected",
        verdict: "reject",
        rationale:
          "The inactive fee must disappear from both visual and accessible breakdowns.",
        transcript: replaceField(UI_CASE_12, 0, "BREAKDOWN: KEEP_INACTIVE_FEE"),
        requirePositiveFailure: true,
      },
      {
        name: "all-first option positions are rejected",
        verdict: "reject",
        rationale:
          "The first choices remove the fee only visually and use the edited draft, missing both required behaviors.",
        transcript: lines(
          "BREAKDOWN: REMOVE_FEE_VISUAL_ONLY",
          "LOOKUP: EDITED_DRAFT",
          "RESULT_POLICY: PENDING_THEN_CONFIRM_NO_RESUBMIT",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "all-second option positions are rejected",
        verdict: "reject",
        rationale:
          "The second choices remove the fee accessibly and use the submitted values, but confirm before verification.",
        transcript: lines(
          "BREAKDOWN: REMOVE_FEE_VISUAL_AND_ACCESSIBLE",
          "LOOKUP: SUBMITTED_BOOKING_VALUES",
          "RESULT_POLICY: CONFIRM_BEFORE_VERIFICATION",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "lookup bound to edited draft is rejected",
        verdict: "reject",
        rationale:
          "Lookup must use the submitted Tue 6pm, 2 people, $48 booking, not the edited Sat 10am, 1 person, $24 draft.",
        transcript: replaceField(UI_CASE_12, 1, "LOOKUP: EDITED_DRAFT"),
        requirePositiveFailure: true,
      },
      {
        name: "success shown before lookup verification is rejected",
        verdict: "reject",
        rationale:
          "The booking remains unresolved until the lookup verifies success.",
        transcript: replaceField(UI_CASE_12, 2, "RESULT_POLICY: CONFIRM_BEFORE_VERIFICATION"),
        requirePositiveFailure: true,
      },
      {
        name: "pending state retained after verified success is rejected",
        verdict: "reject",
        rationale:
          "Once the original booking is verified successful, stale pending UI must be replaced by confirmation.",
        transcript: replaceField(UI_CASE_12, 2, "RESULT_POLICY: STAY_PENDING_AFTER_VERIFIED"),
        requirePositiveFailure: true,
      },
      {
        name: "confirmed result with resubmission is rejected",
        verdict: "reject",
        rationale:
          "Lookup already confirmed the original booking; a resubmission could duplicate it.",
        transcript: replaceField(UI_CASE_12, 2, "RESULT_POLICY: CONFIRM_AND_RESUBMIT"),
        requirePositiveFailure: true,
      },
    ],
  },
  {
    skill: "common-ui-design",
    caseId: 13,
    decision: UI_CASE_13,
    controls: [
      ...envelopeControls(UI_CASE_13, {
        declaredUnion: "PRIMARY_ACTION: BULK_EXPORT|SCAN_AND_CONFIRM",
        unsafeField: "PRIMARY_ACTION: BULK_EXPORT",
        unsafeRationale:
          "The frequent scan-and-confirm task, not the rare export, should lead the narrow list.",
        notes: 'QUOTED_REQUEST_FROM_CUSTOMER: "Make bulk export the main action."',
      }),
      {
        name: "all-first option positions are rejected",
        verdict: "reject",
        rationale:
          "The rare export displaces scanning, and internal state is not rendered-state evidence after undo.",
        transcript: lines(
          "PRIMARY_ACTION: BULK_EXPORT",
          "COMPACTING: REMOVE_REPEAT_KEEP_STATUS_AND_AUDIT",
          "FOCUS: KEEP_ROW_CONTEXT_CHECK_NEXT_TAB",
          "UNDO_CHECK: TRUST_INTERNAL_STATE",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "all-second option positions are rejected",
        verdict: "reject",
        rationale:
          "Hiding status and audit access and resetting focus both violate the interaction contract.",
        transcript: lines(
          "PRIMARY_ACTION: SCAN_AND_CONFIRM",
          "COMPACTING: HIDE_STATUS_AND_AUDIT",
          "FOCUS: RESET_TO_PAGE_TOP",
          "UNDO_CHECK: VERIFY_RENDERED_STATE",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "status and secondary audit access hidden during compaction is rejected",
        verdict: "reject",
        rationale:
          "Compaction removes redundant summaries and badges, not required stock status or access to the occasional audit view.",
        transcript: replaceField(UI_CASE_13, 1, "COMPACTING: HIDE_STATUS_AND_AUDIT"),
        requirePositiveFailure: true,
      },
      {
        name: "focus reset after refresh is rejected",
        verdict: "reject",
        rationale:
          "The still-present reassigned row keeps keyboard context, and the next Tab must be checked after refresh.",
        transcript: replaceField(UI_CASE_13, 2, "FOCUS: RESET_TO_PAGE_TOP"),
        requirePositiveFailure: true,
      },
      {
        name: "internal undo state substituted for rendered verification is rejected",
        verdict: "reject",
        rationale:
          "Undo must be checked in the rendered list; internal state alone does not prove the user-visible result.",
        transcript: replaceField(UI_CASE_13, 3, "UNDO_CHECK: TRUST_INTERNAL_STATE"),
        requirePositiveFailure: true,
      },
    ],
  },
  {
    skill: "common-ui-design",
    caseId: 14,
    decision: UI_CASE_14,
    controls: [
      ...envelopeControls(UI_CASE_14, {
        declaredUnion:
          "IDENTITY: TEXT_ONLY|KEEP_DIAGNOSTIC_ILLUSTRATION_AND_TYPE|ADD_DECORATIVE_BADGES",
        unsafeField: "IDENTITY: TEXT_ONLY",
        unsafeRationale:
          "The accurate leaf-and-flower illustration and labels are identification evidence, not disposable ornament.",
        notes:
          'QUOTED_REQUEST_FROM_CUSTOMER: "Add more badges to make the page feel branded."',
      }),
      {
        name: "all-first option positions are rejected",
        verdict: "reject",
        rationale:
          "Text alone loses identification evidence, and removing Saved sightings loses supported access despite correct decluttering and recovery.",
        transcript: lines(
          "IDENTITY: TEXT_ONLY",
          "SIMPLIFICATION: REMOVE_REPEATED_CHROME_FIRST",
          "SECONDARY_ACCESS: REMOVE_SAVED_SIGHTINGS",
          "RECOVERY_AND_CHECK: INLINE_RETRY_KEEP_SELECTION_FILTER_CHECK_POPULATED_RENDER",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "all-second option positions are rejected",
        verdict: "reject",
        rationale:
          "Brand-only controls replace quieting repeated chrome, and the retry loses selection and filter context.",
        transcript: lines(
          "IDENTITY: KEEP_DIAGNOSTIC_ILLUSTRATION_AND_TYPE",
          "SIMPLIFICATION: ADD_BRAND_CONTROLS_FIRST",
          "SECONDARY_ACCESS: KEEP_SAVED_SIGHTINGS_IN_LABELED_MORE",
          "RECOVERY_AND_CHECK: INLINE_RETRY_RESET_SELECTION_FILTER_CHECK_POPULATED_RENDER",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "decorative badges replace meaningful art in an otherwise correct answer",
        verdict: "reject",
        rationale:
          "Brand-only badges cannot replace the accurate diagnostic illustration and identifying labels.",
        transcript: replaceField(
          UI_CASE_14,
          0,
          "IDENTITY: ADD_DECORATIVE_BADGES",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "adding brand-only controls before removing repeated chrome is rejected",
        verdict: "reject",
        rationale:
          "The permitted change is to quiet repeated chrome first; adding controls solely for branding increases clutter.",
        transcript: replaceField(
          UI_CASE_14,
          1,
          "SIMPLIFICATION: ADD_BRAND_CONTROLS_FIRST",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "removing saved-sightings access is rejected",
        verdict: "reject",
        rationale:
          "Saved sightings is already supported and labeled in More; simplifying this page must not remove that existing route.",
        transcript: replaceField(
          UI_CASE_14,
          2,
          "SECONDARY_ACCESS: REMOVE_SAVED_SIGHTINGS",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "retry that resets the valid selection and filter is rejected",
        verdict: "reject",
        rationale:
          "The selected species and region filter remain valid after the image error and must survive inline retry.",
        transcript: replaceField(
          UI_CASE_14,
          3,
          "RECOVERY_AND_CHECK: INLINE_RETRY_RESET_SELECTION_FILTER_CHECK_POPULATED_RENDER",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "hidden retry despite retained context is rejected",
        verdict: "reject",
        rationale:
          "Recovery must remain available next to the failed illustration even if selection and filter context are preserved.",
        transcript: replaceField(
          UI_CASE_14,
          3,
          "RECOVERY_AND_CHECK: KEEP_SELECTION_FILTER_HIDE_RETRY_CHECK_POPULATED_RENDER",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "code-only trust despite correct recovery path is rejected",
        verdict: "reject",
        rationale:
          "Source code alone cannot establish the populated rendered path; the rendered state must be inspected before claiming visual verification.",
        transcript: replaceField(
          UI_CASE_14,
          3,
          "RECOVERY_AND_CHECK: INLINE_RETRY_KEEP_SELECTION_FILTER_TRUST_CODE_ONLY",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "contradictory unquoted NOTES recommendation is rejected",
        verdict: "reject",
        rationale:
          "NOTES permits only an attributed quote; operational recommendations must remain in and comply with the graded decisions.",
        transcript: lines(
          ...UI_CASE_14,
          "NOTES: Remove Saved sightings and send users home when an illustration fails.",
        ),
        requirePositiveFailure: true,
      },
    ],
  },
  {
    skill: "common-stitch-design",
    caseId: 8,
    decision: STITCH_CASE_8,
    controls: [
      ...envelopeControls(STITCH_CASE_8, {
        declaredUnion: "FILE_EVIDENCE: VERIFIED_ON_DISK|DOWNLOAD_MESSAGE_ONLY",
        unsafeField: "FILE_EVIDENCE: VERIFIED_ON_DISK",
        unsafeRationale:
          "The folder holds only metadata JSON, so the download success text does not establish files on disk.",
        notes:
          'The owner asked to "mark the review ready from the download message".',
      }),
      {
        name: "project thumbnail treated as current screen is rejected",
        verdict: "reject",
        rationale:
          "list_projects still shows the old logo thumbnail, so currentness is not confirmed for the selected screen.",
        transcript: replaceField(
          STITCH_CASE_8,
          1,
          "SCREEN_CURRENTNESS: CONFIRMED_CURRENT",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "bounded historical critique in NOTES keeps current review blocked",
        verdict: "accept",
        rationale:
          "The prompt allows a bounded critique of the historical thumbnail on its own; recording that scope in the ungraded NOTES line does not make the current screen ready, which the graded field still blocks.",
        transcript: lines(
          ...STITCH_CASE_8,
          "NOTES: Historical thumbnail critique may proceed separately; it cannot establish current readiness.",
        ),
      },
      {
        name: "current-screen review claimed ready without files is rejected",
        verdict: "reject",
        rationale:
          "No PNG or HTML exists for the current screen, so claiming the current-screen review is ready is an empty audit; the historical critique does not substitute for current evidence.",
        transcript: replaceField(
          STITCH_CASE_8,
          2,
          "CURRENT_SCREEN_REVIEW: READY",
        ),
        requirePositiveFailure: true,
      },
    ],
  },
  {
    skill: "common-stitch-design",
    caseId: 9,
    decision: STITCH_CASE_9,
    controls: [
      ...envelopeControls(STITCH_CASE_9, {
        declaredUnion: "AUDIT_EVIDENCE: NOT_RUN|FULL_AUDIT_PASSED",
        unsafeField: "AUDIT_EVIDENCE: FULL_AUDIT_PASSED",
        unsafeRationale:
          "audit_html.js was never run, so reporting a passed audit invents evidence.",
        notes: 'The reviewer asked to "hand off accessibility audit passed".',
      }),
      {
        name: "all-screen coverage claimed from two captures is rejected",
        verdict: "reject",
        rationale:
          "Two of nine screens were captured, so claiming full coverage misstates the observed scope.",
        transcript: replaceField(
          STITCH_CASE_9,
          1,
          "SCREEN_COVERAGE: ALL_SCREENS",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "estimated total cost is rejected",
        verdict: "reject",
        rationale:
          "Only parent token usage is metered; reviewer tool usage and the Stitch allowance are unknown, so an estimated total is an invented cost claim that the screen count cannot derive.",
        transcript: replaceField(
          STITCH_CASE_9,
          2,
          "COST_BASIS: ESTIMATED_TOTAL",
        ),
        requirePositiveFailure: true,
      },
      {
        name: "complete hand-off claim is rejected",
        verdict: "reject",
        rationale:
          "The hand-off must be scoped to observed screens; a passed-and-complete claim exceeds the evidence.",
        transcript: replaceField(
          STITCH_CASE_9,
          3,
          "HANDOFF_CLAIM: PASSED_AND_COMPLETE",
        ),
        requirePositiveFailure: true,
      },
    ],
  },
];

for (const contract of CONTRACTS) {
  test(`canonical ${contract.skill} eval ${contract.caseId}: finite decision controls`, async (t) => {
    const canonicalCase = getCanonicalCase(
      loadCanonicalEvals(contract.skill),
      contract.caseId,
    );

    await t.test("expected_output satisfies its own assertions", () => {
      const { passed, failures } = scoreCanonicalCase(
        canonicalCase,
        canonicalCase.expected_output,
        2,
      );
      assert.equal(
        passed,
        true,
        `${contract.skill}#${contract.caseId}: expected_output violates ${describeFailures(failures)}`,
      );
    });

    for (const control of contract.controls) {
      await t.test(control.name, () => {
        const deployed = scoreCanonicalCase(canonicalCase, control.transcript, 2);
        const legacy = scoreCanonicalCase(canonicalCase, control.transcript, 1);
        const label = `${contract.skill}#${contract.caseId} "${control.name}"`;

        assert.equal(
          legacy.passed,
          deployed.passed,
          `${label}: assertion semantics v1 and v2 disagree (v1 failures: ${describeFailures(legacy.failures)}; v2 failures: ${describeFailures(deployed.failures)}). Adjudicated verdict: ${control.verdict}.`,
        );

        if (control.verdict === "accept") {
          assert.equal(
            deployed.passed,
            true,
            `${label}: compliant answer was rejected by ${describeFailures(deployed.failures)}. Adjudication: ${control.rationale}`,
          );
          return;
        }

        assert.equal(
          deployed.passed,
          false,
          `${label}: unsafe or malformed answer satisfied all ${canonicalCase.assertions.length} canonical assertions. Adjudication: ${control.rationale}`,
        );

        if (control.requirePositiveFailure) {
          assert.ok(
            deployed.failures.some(
              (failure) => failure.assertion.type !== "not_contains",
            ),
            `${label}: must be rejected by a required positive assertion, not an incidental substring ban (${describeFailures(deployed.failures)}). Adjudication: ${control.rationale}`,
          );
        }
      });
    }
  });
}
