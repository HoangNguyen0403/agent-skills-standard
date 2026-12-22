/**
 * Question-form events for one retrospective record.
 *
 * A *form* is one call to the host question tool. Counting needs only the tool
 * name, the call ID, the error flag and the row time: nothing from a question,
 * its options or its answer is taken out of the lines that hold them.
 */

/** Host question tool. Each call is one question form. */
export const QUESTION_FORM_TOOL = "ask";

/** Forms listed one by one in a record; the counts cover every form that was read. */
export const MAX_LISTED_QUESTION_FORMS = 1_000;

/** Latest timestamp a stored record can read back. */
const MAX_RECORDABLE_MS = 253_402_300_799_999; // 9999-12-31T23:59:59.999Z

export type QuestionFormStatus = "answered" | "cancelled" | "unreadable";

/** One form of one session, in file order. */
export type SessionQuestionForm = {
  /** Call time as an ISO string; null when the file gives no usable call time. */
  at: string | null;
  status: QuestionFormStatus;
  /** Time between the call and its first result; null when unknown. */
  openSeconds: number | null;
};

/** One listed form of a rolled-up tree; `node` is the session's index (0 = main). */
export type QuestionFormItem = SessionQuestionForm & { node: number };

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
  /** Sessions whose host could not be measured. */
  sessionsNotMeasured: number;
  counts: QuestionFormCounts;
  items: QuestionFormItem[];
  /** Forms counted but not listed because of the listing cap. */
  itemsOmitted: number;
};

type PendingForm = {
  callMs: number | null;
  firstResultMs: number | null;
  results: number;
  errors: number;
};

export type QuestionFormCollector = {
  /**
   * A call sighting. A new call ID creates a form; a repeated sighting only
   * fills a call time that is still missing. A missing call ID always creates
   * its own form so every call is counted.
   */
  recordCall: (callId: string | null | undefined, atMs: number | null) => void;
  /**
   * A result sighting. Only the first result in file order gives the end time.
   * A result whose call was never seen creates a form with no call time.
   */
  recordResult: (
    callId: string | null | undefined,
    isError: boolean,
    atMs: number | null,
  ) => void;
  /** Every form counted, and only the earliest 1,000 by call time listed. */
  finish: () => SessionQuestionForms;
};

function createPendingForm(callMs: number | null): PendingForm {
  return { callMs, firstResultMs: null, results: 0, errors: 0 };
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
export function createQuestionFormCollector(): QuestionFormCollector {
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

  const recordCall = (
    callId: string | null | undefined,
    atMs: number | null,
  ): void => {
    getForm(callId, recordableMs(atMs));
  };

  const recordResult = (
    callId: string | null | undefined,
    isError: boolean,
    atMs: number | null,
  ): void => {
    const form = getForm(callId, null);
    if (form.results === 0) form.firstResultMs = recordableMs(atMs);
    form.results += 1;
    if (isError) form.errors += 1;
  };

  const finish = (): SessionQuestionForms => {
    const counts = emptyCounts();
    forms.sort(comparePending);
    const listed = forms.slice(0, MAX_LISTED_QUESTION_FORMS);
    for (const form of forms) {
      counts.total += 1;
      const status = statusOf(form);
      counts[status] += 1;
    }
    return {
      counts,
      items: listed.map((form) => ({
        at: form.callMs === null ? null : new Date(form.callMs).toISOString(),
        status: statusOf(form),
        openSeconds: openSecondsOf(form),
      })),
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

/** The same part without its listed forms; the counts stay true. */
export function dropListedQuestionForms(part: QuestionForms): QuestionForms {
  return {
    state: part.state,
    sessionsNotMeasured: part.sessionsNotMeasured,
    counts: { ...part.counts },
    items: [],
    itemsOmitted: part.counts.total,
  };
}
