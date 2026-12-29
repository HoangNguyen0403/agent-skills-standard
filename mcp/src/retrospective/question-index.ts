/**
 * Which stored questions the cross-session page uses, and their groups.
 * Reads the loosely stored parts of the records the page already scanned and
 * groups the questions of each project. Fixed rules over the caller's data: no
 * model, no network, no new file.
 */

import type { TextChoice } from "./consent";
import { storedQuestionFormsSchema } from "./ledger-v2";
import { FORM_TEXTS, type QuestionFormItem } from "./question-forms";
import {
  findQuestionRepeats,
  MAX_COMPARED_QUESTIONS,
  type QuestionGroup,
} from "./question-repeats";
import type { FormQuestion } from "./question-text";

/** Most bytes of question text that the page compares. */
export const MAX_COMPARED_TEXT = 1_048_576;
/** A group with a usual answer needs questions from this many sessions to be shown. */
export const SHOWN_MIN_SESSIONS = 3;

/** One session on the page: the record that gives its questions. */
export type IndexedRecord = {
  readonly session: string; // short name, as the page shows it
  readonly to: string; // end of the evidence of the record that gives the questions
  readonly href: string | null; // its record page, null when it is missing
  readonly forms: StoredForms | undefined; // the stored part as read; undefined: the record has none
  /** True when the newest report of the session counted more forms than this one. */
  readonly newerForms: boolean;
};

/** The loosely read stored part: its state and counts; the rest is checked strictly. */
export type StoredForms = {
  readonly state: "measured" | "not-measured";
  readonly counts: { readonly total: number };
  readonly items?: unknown;
  readonly itemsOmitted?: unknown;
  readonly project?: unknown;
  /** True on a part of `prepare --finished`: nobody was asked. */
  readonly nobodyAsked?: unknown;
};

/** Why a session gives no text to the groups, in the order of the page. */
export const LEFT_OUT = [
  "text-is-off",
  "text-off",
  "started-earlier",
  "project-unknown",
  "nobody-asked",
  "another-project",
  "folder-changed",
  "moved",
  "unreadable",
  "limit",
  "not-measured",
  "not-recorded",
] as const;
export type LeftOut = (typeof LEFT_OUT)[number];

/** One form with text: where it stands and what it asked. */
export type IndexedForm = {
  readonly record: number; // position in the caller's list
  readonly number: number; // number of the form on its record page, from 1
  readonly item: QuestionFormItem;
  readonly questions: readonly FormQuestion[];
};

export type ProjectGroups = {
  readonly id: string;
  readonly name: string; // from the text choice
  readonly forms: readonly IndexedForm[]; // the groups' places point into this list
  readonly groups: readonly QuestionGroup[]; // shown: a usual answer and enough sessions
  readonly folded: readonly QuestionGroup[]; // all the other groups
};

export type IndexQuestions = {
  readonly projects: readonly ProjectGroups[]; // only projects with groups, by name, then id
  readonly used: number; // sessions that give text
  readonly withoutForms: number;
  readonly leftOut: ReadonlyMap<LeftOut, number>; // only counts above 0
  readonly formsWithoutText: number; // in the sessions that give text
  readonly newerForms: number; // of those, the sessions whose newest report counted more forms
  readonly notCompared: number; // older forms above the limits
};

/** The limits for tests; the page uses the defaults. */
type Limits = { questions: number; text: number };
/** One listed form of a used record, with its number on the record page and its time. */
type NumberedItem = { number: number; item: QuestionFormItem; time: string };
/** One session file: the listed forms of one node of one record. */
type Pair = {
  record: number;
  to: string; // end of the record's evidence
  node: number;
  project: TextChoice;
  texts: number; // items that hold text
  unreadable: number; // of those, the items with no result
  items: NumberedItem[];
};
/** One used record: a session whose project has text on and whose part holds text. */
type UsedRecord = {
  index: number;
  to: string; // end of the record's evidence
  project: TextChoice;
  itemsOmitted: number; // forms the record counted but did not list
  items: NumberedItem[];
};
/** One form with text of any project, with its time. */
type Entry = { time: string; project: TextChoice; form: IndexedForm };

/** The items as a list of plain objects, or null when they are no such list. */
function marksOf(items: unknown): Readonly<Record<string, unknown>>[] | null {
  if (items === undefined) return [];
  if (!Array.isArray(items)) return null;
  const marks: Record<string, unknown>[] = [];
  for (const item of items) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      return null;
    }
    marks.push(item as Record<string, unknown>);
  }
  return marks;
}

/**
 * True when "prepare --finished" made the record: nobody was asked, so it keeps
 * no text. The mark is on the part itself, so it is still there when the list of
 * forms was dropped.
 */
export function nobodyWasAsked(forms: StoredForms | undefined): boolean {
  return forms?.nobodyAsked === true;
}

/** The project ID of the loosely read part, or null when it has none. */
function projectIdOf(project: unknown): string | null {
  if (typeof project !== "object" || project === null) return null;
  const id = (project as Record<string, unknown>).id;
  return typeof id === "string" && id.length > 0 ? id : null;
}

/** The time of every item: its own, or the later of the record's end and the item before it. */
function timesOf(record: IndexedRecord, items: readonly QuestionFormItem[]) {
  const times: string[] = [];
  for (const item of items) {
    const before = times.length === 0 ? record.to : times[times.length - 1];
    times.push(item.at ?? (before > record.to ? before : record.to));
  }
  return times;
}

/** A record as the page uses it, or the reason it is left out. */
type ReadRecord =
  { used: UsedRecord } | { withoutForms: true } | { reason: LeftOut };

/**
 * What the page makes of one record: it uses it, counts it as having no forms,
 * or names why it is left out. A record that holds text needs a project with
 * text on and a part the strict schema accepts; one that holds none needs
 * neither.
 */
function readRecord(
  record: IndexedRecord,
  index: number,
  on: ReadonlyMap<string, TextChoice>,
): ReadRecord {
  const forms = record.forms;
  if (forms === undefined) return { reason: "not-recorded" };
  if (forms.state !== "measured") return { reason: "not-measured" };
  if (forms.counts.total === 0) return { withoutForms: true };
  // A nightly record says so on the part: the list can be gone and still mean this.
  if (nobodyWasAsked(forms)) return { reason: "nobody-asked" };
  const marks = marksOf(forms.items);
  if (marks === null) return { reason: "unreadable" };
  if (marks.some((one) => one.text === "included")) {
    // The record holds text; it is shown only for a project with text on.
    const id = projectIdOf(forms.project);
    if (id === null) return { reason: "project-unknown" };
    const project = on.get(id);
    if (project === undefined) return { reason: "text-is-off" };
    const parsed = storedQuestionFormsSchema.safeParse(forms);
    if (!parsed.success || parsed.data === undefined) {
      return { reason: "unreadable" };
    }
    const times = timesOf(record, parsed.data.items);
    return {
      used: {
        index,
        to: record.to,
        project,
        itemsOmitted: parsed.data.itemsOmitted,
        items: parsed.data.items.map((item, at) => ({
          number: at + 1,
          item,
          time: times[at],
        })),
      },
    };
  }
  if (marks.length === 0) return { reason: "limit" };
  const first = marks.find((one) => one.node === 0) ?? marks[0];
  // A record from before the text setting has no mark at all.
  if (first.text === undefined) return { reason: "text-off" };
  // Only the texts a record can hold are a reason; anything else is damage.
  if (!(FORM_TEXTS as readonly unknown[]).includes(first.text)) {
    return { reason: "unreadable" };
  }
  return { reason: first.text as LeftOut };
}

/** The sessions that give text, and the reason for each that does not. */
function readUsed(
  records: readonly IndexedRecord[],
  on: ReadonlyMap<string, TextChoice>,
  leftOut: Map<LeftOut, number>,
): { used: UsedRecord[]; withoutForms: number } {
  const used: UsedRecord[] = [];
  let withoutForms = 0;
  records.forEach((record, index) => {
    const read = readRecord(record, index, on);
    if ("used" in read) {
      used.push(read.used);
      return;
    }
    if ("withoutForms" in read) {
      withoutForms += 1;
      return;
    }
    leftOut.set(read.reason, (leftOut.get(read.reason) ?? 0) + 1);
  });
  return { used, withoutForms };
}

/**
 * Keeps `a` over `b`: more items with text first, then fewer of those without a
 * result, then node 0, then later evidence.
 */
function preferred(a: Pair, b: Pair): boolean {
  if (a.texts !== b.texts) return a.texts > b.texts;
  if (a.unreadable !== b.unreadable) return a.unreadable < b.unreadable;
  if ((a.node === 0) !== (b.node === 0)) return a.node === 0;
  return a.to > b.to;
}

/** The session files of the used records, one copy per file, and the forms that hold no text. */
function sessionFiles(used: readonly UsedRecord[]): {
  kept: Pair[];
  formsWithoutText: number;
} {
  const files = new Map<string, Pair[]>();
  const kept: Pair[] = [];
  for (const record of used) {
    const nodes = new Map<number, NumberedItem[]>();
    for (const one of record.items) {
      const list = nodes.get(one.item.node);
      if (list === undefined) nodes.set(one.item.node, [one]);
      else list.push(one);
    }
    for (const [node, items] of nodes) {
      const pair: Pair = {
        record: record.index,
        to: record.to,
        node,
        project: record.project,
        texts: items.filter((one) => one.item.text === "included").length,
        unreadable: items.filter(
          (one) =>
            one.item.text === "included" && one.item.status === "unreadable",
        ).length,
        items,
      };
      const at = items[0].item.at;
      // A pair without a first time is never one file with another.
      if (at === null) {
        kept.push(pair);
        continue;
      }
      // A record and node name one session file by their project and their first
      // time. The first of equal copies is kept.
      const key = `${record.project.projectId}\u0000${at}`;
      const copies = files.get(key);
      if (copies === undefined) files.set(key, [pair]);
      else copies.push(pair);
    }
  }
  for (const copies of files.values()) {
    const mains = copies.filter((one) => one.node === 0);
    // The page uses one record per session, so two main sessions are never one
    // file. A helper copy beside them could be of either, so it is left out.
    if (mains.length > 1) kept.push(...mains);
    else
      kept.push(
        copies.reduce((best, one) => (preferred(one, best) ? one : best)),
      );
  }
  // Forms without text count on the kept copies only; forms that a record did
  // not list count for every used record.
  let formsWithoutText = 0;
  for (const pair of kept) {
    for (const one of pair.items) {
      if (one.item.text !== "included") formsWithoutText += 1;
    }
  }
  for (const record of used) formsWithoutText += record.itemsOmitted;
  return { kept, formsWithoutText };
}

/** The newest forms with text of all session files: up to the limits, oldest first. */
function newestForms(
  kept: readonly Pair[],
  limits: Limits,
): { entries: Entry[]; notCompared: number } {
  const entries = kept.flatMap((pair) =>
    pair.items.flatMap((one): Entry[] =>
      one.item.questions === undefined
        ? []
        : [
            {
              time: one.time,
              project: pair.project,
              form: {
                record: pair.record,
                number: one.number,
                item: one.item,
                questions: one.item.questions,
              },
            },
          ],
    ),
  );
  entries.sort((a, b) => {
    if (a.time !== b.time) return a.time < b.time ? -1 : 1;
    return a.form.record - b.form.record || a.form.number - b.form.number;
  });
  // The first form that would go over a limit ends this: it and all older ones
  // are not compared.
  let notCompared = entries.length;
  let questions = 0;
  let text = 0;
  while (notCompared > 0) {
    const { form } = entries[notCompared - 1];
    questions += form.questions.length;
    // The text limit counts bytes, as the stored forms do.
    text += Buffer.byteLength(JSON.stringify(form.questions), "utf8");
    if (questions > limits.questions || text > limits.text) break;
    notCompared -= 1;
  }
  return { entries: entries.slice(notCompared), notCompared };
}

/**
 * The sessions that give text, grouped per project. `records` are the sessions of
 * the page in its own order; `null` when text is on for no project.
 */
export function collectIndexQuestions(
  records: readonly IndexedRecord[],
  choices: readonly TextChoice[],
  limits: Limits = {
    questions: MAX_COMPARED_QUESTIONS,
    text: MAX_COMPARED_TEXT,
  },
): IndexQuestions | null {
  const on = new Map<string, TextChoice>();
  for (const choice of choices) {
    if (choice.text === "on") on.set(choice.projectId, choice);
  }
  if (on.size === 0) return null;

  const leftOut = new Map<LeftOut, number>();
  const { used, withoutForms } = readUsed(records, on, leftOut);
  const { kept, formsWithoutText } = sessionFiles(used);
  const { entries, notCompared } = newestForms(kept, limits);
  const byProject = new Map<TextChoice, IndexedForm[]>();
  for (const { project, form } of entries) {
    const list = byProject.get(project);
    if (list === undefined) byProject.set(project, [form]);
    else list.push(form);
  }
  const projects: ProjectGroups[] = [];
  for (const [project, forms] of byProject) {
    const groups = findQuestionRepeats(
      forms.map((form) => ({
        // Attempts are linked only inside one session file.
        session: `${form.record}:${form.item.node}`,
        status: form.item.status,
        sentByTimer: form.item.sentByTimer,
        questions: form.questions,
      })),
    ).groups.filter((group) => group.sessions >= 2);
    if (groups.length === 0) continue;
    // A group is shown when it has a usual answer and questions from enough sessions.
    const shown: QuestionGroup[] = [];
    const folded: QuestionGroup[] = [];
    for (const group of groups) {
      const taken =
        group.usualAnswer !== null && group.sessions >= SHOWN_MIN_SESSIONS;
      (taken ? shown : folded).push(group);
    }
    projects.push({
      id: project.projectId,
      name: project.name,
      forms,
      groups: shown,
      folded,
    });
  }
  projects.sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  return {
    projects,
    used: used.length,
    withoutForms,
    leftOut,
    formsWithoutText,
    newerForms: used.filter((record) => records[record.index].newerForms)
      .length,
    notCompared,
  };
}
