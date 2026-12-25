/**
 * Repeated attempts and similar questions on one record's page.
 * The page calls `findQuestionRepeats` over the kept text and shows its result;
 * the result is never stored.
 */

import type { QuestionFormItem } from "../question-forms";
import {
  findQuestionRepeats,
  MAX_COMPARED_QUESTIONS,
  type AskedQuestion,
  type QuestionGroup,
  type QuestionPlace,
  type QuestionRepeats,
} from "../question-repeats";
import type { FormQuestion } from "../question-text";
import { escapeHtml, plural } from "./format";

/** One listed form whose question text the record keeps, with its number in the table. */
export type RepeatedForm = {
  readonly item: QuestionFormItem;
  readonly number: number;
  readonly questions: readonly FormQuestion[];
};

/**
 * What the page shows for one question: an earlier form is folded and names
 * the last one; the last form of several attempts gives the number and links.
 */
export type RepeatMark =
  | { readonly last: number }
  | { readonly attempts: number; readonly earlier: readonly number[] };

export type RepeatView = {
  /** Keyed by `<form number>:<question index>`. */
  readonly marks: ReadonlyMap<string, RepeatMark>;
  readonly countSentence: string;
  readonly similarQuestions: string;
};

/** "main" for node 0, "worker-1" for node 1, as both pages show it. */
export function questionFormSessionLabel(node: number): string {
  return node === 0 ? "main" : `worker-${node}`;
}

/** The mark of one question, or undefined when it was asked only once. */
export function markOf(
  view: RepeatView,
  form: number,
  question: number,
): RepeatMark | undefined {
  return view.marks.get(`${form}:${question}`);
}

/** The hint under a question in its last form, with every earlier form. */
export function renderAttemptHint(mark: {
  attempts: number;
  earlier: readonly number[];
}): string {
  const links = mark.earlier
    .map((number) => `<a href="#sec-form-${number}">form ${number}</a>`)
    .join(", ");
  return `<p class="hint">${plural(
    mark.attempts,
    "attempt",
  )}. Cancelled before in ${links}.</p>`;
}

/** The summary of a question folded in an earlier form, naming the last one. */
export function renderFoldSummary(question: string, last: number): string {
  return `<span class="q-text">${escapeHtml(
    question,
  )}</span> <span class="hint mark">asked again, last in <a href="#sec-form-${last}">form ${last}</a></span>`;
}

/** Works out the attempts and groups of the kept-text forms, in the list's order. */
export function buildRepeatView(forms: readonly RepeatedForm[]): RepeatView {
  const repeats = findQuestionRepeats(
    forms.map(({ item, questions }) => ({
      session: String(item.node),
      status: item.status,
      ...(item.sentByTimer === undefined
        ? {}
        : { sentByTimer: item.sentByTimer }),
      questions,
    })),
  );
  const marks = new Map<string, RepeatMark>();
  for (const asked of repeats.questions) {
    if (asked.attempts.length < 2) continue;
    const earlier = asked.attempts.slice(0, -1);
    const last = forms[asked.last.form].number;
    marks.set(`${last}:${asked.last.question}`, {
      attempts: asked.attempts.length,
      earlier: earlier.map((place) => forms[place.form].number),
    });
    for (const place of earlier)
      marks.set(`${forms[place.form].number}:${place.question}`, { last });
  }
  const repeated = repeats.questions.filter(
    (asked) => asked.attempts.length > 1,
  ).length;
  return {
    marks,
    countSentence: renderCount(repeats.questions.length, repeated),
    similarQuestions: renderSimilarQuestions(repeats, forms),
  };
}

function renderCount(questions: number, repeated: number): string {
  const again =
    repeated === 1
      ? " 1 of them was cancelled and asked again; it counts once."
      : ` ${repeated} of them were cancelled and asked again; each counts once.`;
  return `<p>${plural(questions, "question")} in the forms with text.${
    repeated === 0 ? "" : again
  }</p>`;
}

/** " 20 older questions were not compared.", or "" when none were left out. */
function notComparedText(count: number, noun = "question"): string {
  return count === 0
    ? ""
    : ` ${plural(count, `older ${noun}`)} ${
        count === 1 ? "was" : "were"
      } not compared.`;
}

/** The warning above groups, with the forms or questions that were not compared. */
export function similarWarning(notCompared: number, noun = "question"): string {
  return `Fixed rules compare the words of questions and answers. A group can miss a question or hold a wrong one, and answers that share words can still mean different things.${notComparedText(
    notCompared,
    noun,
  )}`;
}

function renderSimilarQuestions(
  repeats: QuestionRepeats,
  forms: readonly RepeatedForm[],
): string {
  if (repeats.groups.length === 0)
    return repeats.notCompared === 0
      ? ""
      : `<h4>Similar questions</h4>
<p>No group among the newest ${MAX_COMPARED_QUESTIONS.toLocaleString(
          "en-US",
        )} questions.${notComparedText(repeats.notCompared)}</p>`;
  const groups = repeats.groups
    .map((group, index) => renderGroup(group, index, forms))
    .join("\n");
  return `<h4>Similar questions</h4>
<p>${similarWarning(repeats.notCompared)}</p>
${groups}`;
}

function renderGroup(
  group: QuestionGroup,
  index: number,
  forms: readonly RepeatedForm[],
): string {
  const newest = group.questions[group.questions.length - 1];
  const when = forms[newest.last.form].item.at ?? "time not measured";
  const items = group.questions
    .map((asked) => renderGroupItem(asked, forms))
    .join("");
  return `<section class="qa"><h5>Group ${index + 1} · ${plural(
    group.questions.length,
    "question",
  )} · ${plural(group.sessions, "session")} · ${similarAnswerText(
    group,
  )} · newest ${escapeHtml(when)}</h5>
<ul>${items}</ul></section>`;
}

/** White space becomes one space, trimmed; at most `max` code points, then "…". */
export function oneLine(text: string, max: number): string {
  const line = text.replace(/\s+/g, " ").trim();
  const points = Array.from(line);
  return points.length <= max ? line : `${points.slice(0, max).join("")}…`;
}

/** "3 of 4 answers similar", "all 4 …", "no two …", "not measured", and the usual answer. */
export function similarAnswerText(group: QuestionGroup): string {
  let text: string;
  if (group.similarAnswers === null) text = "similar answers: not measured";
  else if (group.similarAnswers === group.answers)
    text = `all ${group.answers} answers similar`;
  else if (group.similarAnswers === 1) text = "no two answers similar";
  else text = `${group.similarAnswers} of ${group.answers} answers similar`;
  if (group.usualAnswer === null) return text;
  // The answer is what a person typed: it is escaped here, where it joins the page.
  const usual = escapeHtml(oneLine(group.usualAnswer, 80));
  return `${text} · usual answer: “${usual}”`;
}

function renderGroupItem(
  asked: AskedQuestion,
  forms: readonly RepeatedForm[],
): string {
  const place: QuestionPlace = asked.last;
  const form = forms[place.form];
  const question = form.questions[place.question];
  return `<li><a href="#sec-form-${form.number}">Form ${
    form.number
  }</a> · ${escapeHtml(form.item.at ?? "time not measured")} · ${askedText(
    asked,
    form.item,
    question,
  )}</li>`;
}

/**
 * The question text, its attempts from two on, and its answer, as the group
 * list on both pages shows them after the link and the time.
 */
export function askedText(
  asked: AskedQuestion,
  item: QuestionFormItem,
  question: FormQuestion,
): string {
  const attempts =
    asked.attempts.length > 1
      ? ` · ${plural(asked.attempts.length, "attempt")}`
      : "";
  return `<span class="q-text">${escapeHtml(
    question.question,
  )}</span>${attempts} · ${questionAnswer(item, question)}`;
}

/** The answer of one question as the group list shows it. */
function questionAnswer(
  item: QuestionFormItem,
  question: FormQuestion,
): string {
  const labels = question.options
    .filter((option) => option.chosen)
    .map((option) => `<strong>${escapeHtml(option.label)}</strong>`);
  const typed = question.typed;
  const typedHtml =
    typed !== null && typed.trim() !== ""
      ? `<span class="q-text">${escapeHtml(typed)}</span>`
      : null;
  if (item.sentByTimer === true) {
    const value = [...labels, ...(typedHtml === null ? [] : [typedHtml])].join(
      "; ",
    );
    return `Sent by the host's timer, not counted${
      value === "" ? "" : `: ${value}`
    }`;
  }
  if (item.status === "cancelled") return "Cancelled";
  if (item.status === "unreadable") return "Not readable";
  const parts: string[] = [];
  if (labels.length > 0) parts.push(`Answer: ${labels.join("; ")}`);
  if (typedHtml !== null) parts.push(`Own answer: ${typedHtml}`);
  return parts.length === 0 ? "No answer" : parts.join("; ");
}
