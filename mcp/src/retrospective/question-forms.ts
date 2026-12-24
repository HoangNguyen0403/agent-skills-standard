/**
 * Question-form events for one retrospective record.
 *
 * A *form* is one call to the host question tool. Counting needs only the tool
 * name, the call ID, the error flag and the row time. The first result also
 * gives the timer state, kept as one boolean. Arguments and the first result
 * are kept only with a row budget; addQuestionText is the only function that
 * turns them into text.
 */

import { readQuestionForm } from "./question-text";
import type { FormQuestion, RawQuestionForm } from "./question-text";
import type { TextRefusal } from "./question-text-rule";

/** Host question tool. Each call is one question form. */
export const QUESTION_FORM_TOOL = "ask";

/** Forms listed one by one in a record; the counts cover every form that was read. */
export const MAX_LISTED_QUESTION_FORMS = 1_000;

/** Latest timestamp a stored record can read back. */
const MAX_RECORDABLE_MS = 253_402_300_799_999; // 9999-12-31T23:59:59.999Z
/** Maximum question text bytes retained for one record. */
const MAX_QUESTION_TEXT_BYTES = 256 * 1024;

export type QuestionFormStatus = "answered" | "cancelled" | "unreadable";

export const FORM_TEXTS = [
  "included",
  "text-off",
  "started-earlier",
  "project-unknown",
  "nobody-asked",
  "another-project",
  "folder-changed",
  "moved",
  "unreadable",
  "limit",
] as const;

export type FormText = (typeof FORM_TEXTS)[number];

/** One form of one session, in file order. */
export type SessionQuestionForm = {
  /** Call time as an ISO string; null when the file gives no usable call time. */
  at: string | null;
  status: QuestionFormStatus;
  /** Time between the call and its first result; null when unknown. */
  openSeconds: number | null;
  /** True when the host's timer sent a first result that holds answers; absent otherwise. */
  sentByTimer?: boolean;
};

/** One listed form of a rolled-up tree; `node` is the session's index (0 = main). */
export type QuestionFormItem = SessionQuestionForm & {
  node: number;
  text?: FormText;
  questions?: FormQuestion[];
};

export type QuestionFormCounts = {
  total: number;
  answered: number;
  cancelled: number;
  unreadable: number;
};

/** One session's forms, counted in full and listed in call-time order. */
export type SessionQuestionForms = {
  counts: QuestionFormCounts;
  items: SessionQuestionForm[];
};

export type QuestionForms = {
  state: "measured" | "not-measured";
  /** Why nothing was counted, when a person can change it. */
  reason?: "needs-consent";
  /** Sessions whose host could not be measured. */
  sessionsNotMeasured: number;
  counts: QuestionFormCounts;
  items: QuestionFormItem[];
  /** Forms counted but not listed because of the listing cap. */
  itemsOmitted: number;
  project?: { id: string; name: string } | null;
  /** True when `prepare --finished` made the record: nobody was asked. It stays when the list goes. */
  nobodyAsked?: true;
};

type PendingForm = {
  callMs: number | null;
  firstResultMs: number | null;
  results: number;
  errors: number;
  /** Selected question arguments, retained only under a row budget. */
  args?: Record<string, unknown>;
  argsSeen: boolean;
  result?: { content: unknown; details: { answers?: unknown } };
  /** Whoever the first result says sent it; kept as a boolean only. */
  sentByTimer?: boolean;
  /** Retained question-data bytes charged to the shared budget. */
  bytes: number;
  /** True once this form exceeds the remaining shared budget. */
  limited: boolean;
};

/** Byte budget shared by all files of one retrospective record. */
export type QuestionRowBudget = { remainingBytes: number };
export type QuestionFormCollection = {
  forms: SessionQuestionForms;
  /** Same order/length as forms.items; outer null means no budget.
   * Row null means no arguments; "limit" means over budget. */
  rows: ReadonlyArray<RawQuestionForm | "limit" | null> | null;
};

export type QuestionFormCollector = {
  /**
   * A call sighting. A new call ID creates a form; a repeated sighting only
   * fills a call time that is still missing. A missing call ID always creates
   * its own form so every call is counted.
   */
  recordCall: (
    callId: string | null | undefined,
    atMs: number | null,
    args?: unknown,
  ) => void;
  /**
   * A result sighting. Only the first result in file order gives the end time.
   * A result whose call was never seen creates a form with no call time.
   */
  recordResult: (
    callId: string | null | undefined,
    isError: boolean,
    atMs: number | null,
    result?: unknown,
  ) => void;
  /** Every form counted, and only the earliest 1,000 by call time listed. */
  finish: () => QuestionFormCollection;
};

function createPendingForm(callMs: number | null): PendingForm {
  return {
    callMs,
    firstResultMs: null,
    results: 0,
    errors: 0,
    argsSeen: false,
    bytes: 0,
    limited: false,
  };
}

function objectValue(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function hasCallId(callId: string | null | undefined): callId is string {
  return typeof callId === "string" && callId.length > 0;
}

function statusOf(form: PendingForm): QuestionFormStatus {
  if (form.results === 0) return "unreadable";
  if (form.errors === 0) return "answered";
  if (form.errors === form.results) return "cancelled";
  return "unreadable";
}

/** A time a stored record can read back, or null when it cannot. */
function recordableMs(ms: number | null): number | null {
  if (ms === null || ms > MAX_RECORDABLE_MS) {
    return null;
  }
  return ms;
}

function openSecondsOf(form: PendingForm): number | null {
  if (form.callMs === null || form.firstResultMs === null) return null;
  // A result stamped before its call gives no usable duration.
  if (form.firstResultMs < form.callMs) return null;
  return Math.round((form.firstResultMs - form.callMs) / 1000);
}

/** Ascending call time, forms without one last; equal times keep array order. */
function comparePending(left: PendingForm, right: PendingForm): number {
  if (left.callMs === right.callMs) return 0;
  if (left.callMs === null) return 1;
  if (right.callMs === null) return -1;
  return left.callMs < right.callMs ? -1 : 1;
}

/** Ascending `at`, forms without a time last; equal times keep reading order. */
function compareFormTime(
  left: QuestionFormItem,
  right: QuestionFormItem,
): number {
  if (left.at === right.at) return 0;
  if (left.at === null) return 1;
  if (right.at === null) return -1;
  return left.at < right.at ? -1 : 1;
}

function emptyCounts(): QuestionFormCounts {
  return { total: 0, answered: 0, cancelled: 0, unreadable: 0 };
}

/** Collects every form in reading order, then lists the earliest 1,000. */
export function createQuestionFormCollector(
  budget?: QuestionRowBudget,
): QuestionFormCollector {
  const byCallId = new Map<string, PendingForm>();
  const forms: PendingForm[] = [];

  const getForm = (
    callId: string | null | undefined,
    callMs: number | null,
  ): PendingForm => {
    if (!hasCallId(callId)) {
      const form = createPendingForm(callMs);
      forms.push(form);
      return form;
    }
    const existing = byCallId.get(callId);
    if (existing !== undefined) {
      if (existing.callMs === null && callMs !== null) {
        existing.callMs = callMs;
      }
      return existing;
    }
    const form = createPendingForm(callMs);
    forms.push(form);
    byCallId.set(callId, form);
    return form;
  };

  const retain = (form: PendingForm, part: unknown): boolean => {
    if (!budget || form.limited || part === undefined) return false;
    const markLimited = (): false => {
      budget.remainingBytes += form.bytes;
      form.bytes = 0;
      form.args = undefined;
      form.result = undefined;
      form.limited = true;
      return false;
    };
    let serialized: string;
    try {
      const measured = JSON.stringify(part);
      if (measured === undefined) return markLimited();
      serialized = measured;
    } catch {
      return markLimited();
    }
    const bytes = Buffer.byteLength(serialized, "utf8");
    if (bytes > budget.remainingBytes) return markLimited();
    budget.remainingBytes -= bytes;
    form.bytes += bytes;
    return true;
  };

  const recordCall = (
    callId: string | null | undefined,
    atMs: number | null,
    args?: unknown,
  ): void => {
    const form = getForm(callId, recordableMs(atMs));
    if (!budget) return;
    const values = objectValue(args);
    if (values && !form.argsSeen) {
      form.argsSeen = true;
      const selected: Record<string, unknown> = {};
      if (typeof values.html === "string") selected.html = values.html;
      if (Array.isArray(values.questions))
        selected.questions = values.questions;
      if (Object.keys(selected).length > 0 && retain(form, selected))
        form.args = selected;
    }
  };

  const recordResult = (
    callId: string | null | undefined,
    isError: boolean,
    atMs: number | null,
    result?: unknown,
  ): void => {
    const form = getForm(callId, null);
    const firstResult = form.results === 0;
    if (firstResult) {
      form.firstResultMs = recordableMs(atMs);
      const values = objectValue(result);
      const details = values === null ? null : objectValue(values.details);
      if (details !== null) {
        const answers = details.answers;
        // A result with no answer says nothing about who sent it: the timer
        // can fire before a form is shown or while a field is still empty.
        if (Array.isArray(answers) && answers.length > 0) {
          form.sentByTimer = details.timedOut === true;
        }
      }
    }
    form.results += 1;
    if (isError) form.errors += 1;
    if (!budget || !firstResult) return;
    const values = objectValue(result);
    if (values) {
      const selected: { content: unknown; details: { answers?: unknown } } = {
        content: values.content,
        details: {},
      };
      const details = objectValue(values.details);
      if (details && Object.hasOwn(details, "answers")) {
        selected.details.answers = details.answers;
      }
      if (retain(form, selected)) form.result = selected;
    }
  };

  const finish = (): QuestionFormCollection => {
    const counts = emptyCounts();
    forms.sort(comparePending);
    const listed = forms.slice(0, MAX_LISTED_QUESTION_FORMS);
    for (const form of forms) {
      counts.total += 1;
      const status = statusOf(form);
      counts[status] += 1;
    }
    return {
      forms: {
        counts,
        items: listed.map((form) => {
          const status = statusOf(form);
          return {
            at:
              form.callMs === null ? null : new Date(form.callMs).toISOString(),
            status,
            openSeconds: openSecondsOf(form),
            ...(status === "answered" && form.sentByTimer !== undefined
              ? { sentByTimer: form.sentByTimer }
              : {}),
          };
        }),
      },
      rows: budget
        ? listed.map((form) =>
            form.limited
              ? "limit"
              : form.args === undefined
                ? null
                : { args: form.args, result: form.result ?? null },
          )
        : null,
    };
  };

  return { recordCall, recordResult, finish };
}

/** The value a record carries when this host's forms were not measured. */
export function emptyQuestionForms(): QuestionForms {
  return {
    state: "not-measured",
    sessionsNotMeasured: 0,
    counts: emptyCounts(),
    items: [],
    itemsOmitted: 0,
  };
}

/**
 * The value a record carries when the accepted consent text does not cover
 * question forms: nothing was read, and the reason names what a person can do.
 */
export function uncountedQuestionForms(sessions: number): QuestionForms {
  return {
    ...emptyQuestionForms(),
    sessionsNotMeasured: sessions,
    reason: "needs-consent",
  };
}

/**
 * Joins the forms of every session of one tree, in roll-up order. `undefined`
 * means that session's host was not measured at all; every other entry is a
 * measured session, even when it has no forms.
 */
export function mergeQuestionForms(
  sessions: ReadonlyArray<SessionQuestionForms | undefined>,
): QuestionForms {
  const counts = emptyCounts();
  const collected: QuestionFormItem[] = [];
  let measured = false;
  let sessionsNotMeasured = 0;

  sessions.forEach((forms, node) => {
    if (forms === undefined) {
      sessionsNotMeasured += 1;
      return;
    }
    measured = true;
    counts.total += forms.counts.total;
    counts.answered += forms.counts.answered;
    counts.cancelled += forms.counts.cancelled;
    counts.unreadable += forms.counts.unreadable;
    for (const form of forms.items) {
      collected.push({
        at: form.at,
        status: form.status,
        openSeconds: form.openSeconds,
        ...(form.sentByTimer === undefined
          ? {}
          : { sentByTimer: form.sentByTimer }),
        node,
      });
    }
  });

  if (!measured) {
    return { ...emptyQuestionForms(), sessionsNotMeasured };
  }

  // Sorted in place: this array was built above and nothing else holds it.
  collected.sort(compareFormTime);
  const items =
    collected.length > MAX_LISTED_QUESTION_FORMS
      ? collected.slice(0, MAX_LISTED_QUESTION_FORMS)
      : collected;
  return {
    state: "measured",
    sessionsNotMeasured,
    counts,
    items,
    itemsOmitted: counts.total - items.length,
  };
}

/** Remove every included question payload while preserving reason and project data. */
export function dropQuestionFormText(part: QuestionForms): QuestionForms {
  return {
    ...part,
    counts: { ...part.counts },
    items: part.items.map((item) => {
      if (item.text !== "included") return { ...item };
      const limited = { ...item, text: "limit" as const };
      delete limited.questions;
      return limited;
    }),
  };
}

/** The same part without its listed forms; the counts stay true. */
export function dropListedQuestionForms(part: QuestionForms): QuestionForms {
  return {
    state: part.state,
    ...(part.reason === undefined ? {} : { reason: part.reason }),
    sessionsNotMeasured: part.sessionsNotMeasured,
    counts: { ...part.counts },
    items: [],
    itemsOmitted: part.counts.total,
    ...(part.project === undefined ? {} : { project: part.project }),
    ...(part.nobodyAsked === true ? { nobodyAsked: true as const } : {}),
  };
}

/** Add eligible question text without mutating the measured count part. */
export function addQuestionText(
  part: QuestionForms,
  sessions: ReadonlyArray<{
    text: "allowed" | TextRefusal;
    rows: ReadonlyArray<RawQuestionForm | "limit" | null>;
  }>,
  project: { id: string; name: string } | null,
): QuestionForms {
  // The nightly command asks nobody; the part says so once, so it survives a
  // dropped list of forms.
  const askedNobody =
    sessions.length > 0 && sessions.every((one) => one.text === "nobody-asked");
  const mark = askedNobody ? { nobodyAsked: true as const } : {};
  if (part.state === "not-measured") return { ...part, project };
  let keptBytes = 0;
  let exhausted = false;
  const perNodeIndex = new Map<number, number>();
  const items = part.items.map((item) => {
    const session = sessions[item.node];
    const rowIndex = perNodeIndex.get(item.node) ?? 0;
    perNodeIndex.set(item.node, rowIndex + 1);
    // Items of each node retain its session order, even when timestamps mix or tie.
    if (!session) return { ...item, text: "project-unknown" as const };
    if (session.text !== "allowed") return { ...item, text: session.text };
    if (exhausted) return { ...item, text: "limit" as const };
    if (item.at === null) return { ...item, text: "unreadable" as const };
    const raw = session.rows[rowIndex];
    if (raw === "limit") return { ...item, text: "limit" as const };
    if (raw === null || raw === undefined)
      return { ...item, text: "unreadable" as const };
    const reading = readQuestionForm(raw, item.status === "answered");
    if (reading.text !== "included") return { ...item, text: reading.text };
    const bytes = Buffer.byteLength(JSON.stringify(reading.questions), "utf8");
    if (keptBytes + bytes > MAX_QUESTION_TEXT_BYTES) {
      exhausted = true;
      return { ...item, text: "limit" as const };
    }
    keptBytes += bytes;
    return { ...item, text: "included" as const, questions: reading.questions };
  });
  return { ...part, items, project, ...mark };
}
