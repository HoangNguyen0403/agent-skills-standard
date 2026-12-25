/**
 * Questions that came back in two or more sessions, on the cross-session page.
 * The page calls `collectIndexQuestions` over the stored records and shows the
 * result here; the result is never stored.
 */

import {
  LEFT_OUT,
  type IndexQuestions,
  type IndexedForm,
  type IndexedRecord,
  type LeftOut,
  type ProjectGroups,
} from "../question-index";
import type { QuestionGroup } from "../question-repeats";
import {
  askedText,
  oneLine,
  questionFormSessionLabel,
  similarAnswerText,
  similarWarning,
} from "./question-repeats-html";
import { escapeHtml, plural } from "./format";

const REASON_LABELS: Readonly<Record<LeftOut, string>> = {
  "text-is-off": "text is off for the project",
  "text-off": "text was off when the record was made",
  "started-earlier": "started before text was turned on",
  "project-unknown": "project unknown",
  "nobody-asked": 'only prepared by "prepare --finished", which asks nobody',
  "another-project": "another project",
  "folder-changed": "folder changed",
  moved: "session was moved",
  unreadable: "text not readable",
  limit: "over a size limit",
  "not-measured": "not measured",
  "not-recorded": "not recorded",
};

/** `at` up to the minute in UTC, or "time not measured". */
function indexTime(at: string | null): string {
  return at === null
    ? "time not measured"
    : `${at.slice(0, 16).replace("T", " ")} UTC`;
}

/** The date of `at`, or "time not measured". */
function indexDate(at: string | null): string {
  return at === null ? "time not measured" : at.slice(0, 10);
}

function countsLine(questions: IndexQuestions, total: number): string {
  const parts = [
    `${questions.used} of ${total} ${
      total === 1 ? "session" : "sessions"
    } ${questions.used === 1 ? "has" : "have"} question text to show.`,
  ];
  if (questions.withoutForms > 0)
    parts.push(
      `${plural(questions.withoutForms, "session")} ${
        questions.withoutForms === 1 ? "has" : "have"
      } no question forms.`,
    );
  const reasons = LEFT_OUT.filter(
    (reason) => (questions.leftOut.get(reason) ?? 0) > 0,
  ).map(
    (reason) => `${questions.leftOut.get(reason)} (${REASON_LABELS[reason]})`,
  );
  if (reasons.length > 0) parts.push(`Left out: ${reasons.join(", ")}.`);
  if (questions.formsWithoutText > 0)
    parts.push(
      `${plural(
        questions.formsWithoutText,
        "question form",
      )} in the sessions with text ${
        questions.formsWithoutText === 1 ? "has" : "have"
      } none.`,
    );
  if (questions.newerForms > 0)
    parts.push(
      questions.newerForms === 1
        ? 'For 1 session, newer questions can be missing: "prepare --finished" made its last report, and it keeps no question text. To add them, prepare this session with: ags retrospective prepare --session &lt;file&gt;'
        : `For ${questions.newerForms} sessions, newer questions can be missing: "prepare --finished" made their last report, and it keeps no question text. To add them, prepare these sessions with: ags retrospective prepare --session &lt;file&gt;`,
    );
  return `<p class="hint">${parts.join(" ")}</p>`;
}

function itemHtml(
  project: ProjectGroups,
  asked: QuestionGroup["questions"][number],
  records: readonly IndexedRecord[],
): string {
  const form: IndexedForm = project.forms[asked.last.form];
  const question = form.questions[asked.last.question];
  const record = records[form.record];
  const helper =
    form.item.node === 0 ? "" : ` ${questionFormSessionLabel(form.item.node)}`;
  const label = `${indexTime(form.item.at)} · ${record.session}${helper} · form ${
    form.number
  }${record.href === null ? " (record page missing)" : ""}`;
  const target =
    record.href === null
      ? escapeHtml(label)
      : `<a href="${escapeHtml(record.href)}#sec-form-${form.number}">${escapeHtml(
          label,
        )}</a>`;
  return `<li>${target} · ${askedText(asked, form.item, question)}</li>`;
}

function groupHtml(
  project: ProjectGroups,
  group: QuestionGroup,
  records: readonly IndexedRecord[],
): string {
  const newest = group.questions[group.questions.length - 1];
  const newestForm = project.forms[newest.last.form];
  // One line and at most 160 code points, as the page shows every question.
  const title = escapeHtml(
    oneLine(newestForm.questions[newest.last.question].question, 160),
  );
  const items = group.questions
    .map((asked) => itemHtml(project, asked, records))
    .join("");
  return `<details class="qa"><summary><span class="q-text">${title}</span> <span class="hint mark">${plural(
    group.questions.length,
    "question",
  )} · ${plural(group.sessions, "session")} · ${similarAnswerText(
    group,
  )} · newest ${escapeHtml(indexDate(newestForm.item.at))}</span></summary>
<ul>${items}</ul></details>`;
}

/**
 * The folded groups of one project below its shown ones, or "" when it has none.
 * A project without a shown group opens the part, so no group is hidden.
 */
function foldedHtml(
  project: ProjectGroups,
  records: readonly IndexedRecord[],
): string {
  if (project.folded.length === 0) return "";
  const count = project.folded.length;
  const open = project.groups.length === 0;
  const label = plural(count, open ? "group" : "more group");
  const groups = project.folded
    .map((group) => groupHtml(project, group, records))
    .join("\n");
  return `<details class="qa"${open ? " open" : ""}><summary><span class="hint mark">${label}</span> <span class="hint">from only two sessions, or without a usual answer</span></summary>
${groups}
</details>`;
}

/** The part on the cross-session page: the groups of every project with some. */
export function renderIndexQuestions(
  questions: IndexQuestions,
  records: readonly IndexedRecord[],
): string {
  const lines = [
    "<h2>Questions that came back</h2>",
    `<p>Similar questions from two or more sessions of one project. ${similarWarning(
      questions.notCompared,
      "question form",
    )}</p>`,
    countsLine(questions, records.length),
  ];
  if (questions.projects.length === 0)
    return `${lines.join("\n")}\n<p>No question came back in two or more sessions.</p>`;
  const shared = new Set(
    questions.projects
      .map((project) => project.name)
      .filter(
        (name, index, names) => names.indexOf(name) !== names.lastIndexOf(name),
      ),
  );
  for (const project of questions.projects) {
    lines.push(
      `<h3>Project: ${escapeHtml(project.name)}${
        shared.has(project.name)
          ? ` (${escapeHtml(project.id.slice(0, 12))})`
          : ""
      }</h3>`,
    );
    for (const group of project.groups)
      lines.push(groupHtml(project, group, records));
    const folded = foldedHtml(project, records);
    if (folded !== "") lines.push(folded);
  }
  return lines.join("\n");
}
