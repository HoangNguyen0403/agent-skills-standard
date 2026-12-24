/**
 * Repeated questions and similar answers of one record's forms.
 * A cancelled question asked again is one question with several attempts;
 * questions that read alike stand in a group that counts similar answers.
 * Fixed rules over the caller's words: no model, no network, no file.
 */

import type { QuestionFormStatus } from "./question-forms";
import type { FormQuestion } from "./question-text";
import {
  sameText,
  textReader,
  type Reader,
  type WordFacts,
  type WordSet,
} from "./question-words";

/** Smallest wording overlap that links a cancelled question to the next one. */
export const ATTEMPT_OVERLAP = 0.4;
/** Smallest average similarity of a question to a group for it to join. */
export const GROUP_SIMILARITY = 0.2;
/** Fewer shared words than this give no similarity at all. */
export const MIN_SHARED_WORDS = 2;
/** Newest questions compared in groups; older ones are only counted. */
export const MAX_COMPARED_QUESTIONS = 2_000;

/** One form with text. The caller gives the forms in time order. */
export type AskedForm = {
  readonly session: string; // attempts are linked only inside one session
  readonly status: QuestionFormStatus;
  readonly sentByTimer?: boolean;
  readonly questions: readonly FormQuestion[];
};
/** Positions in the caller's list of forms and in that form's questions. */
export type QuestionPlace = {
  readonly form: number;
  readonly question: number;
};
/** One question with every form that asked it, oldest first. */
export type AskedQuestion = {
  readonly attempts: readonly QuestionPlace[]; // oldest first
  readonly last: QuestionPlace; // gives the wording and the answer
};
export type QuestionGroup = {
  readonly questions: readonly AskedQuestion[]; // oldest first
  readonly sessions: number;
  readonly answers: number; // readable answers
  readonly similarAnswers: number | null; // null: under two readable answers
};
export type QuestionRepeats = {
  readonly questions: readonly AskedQuestion[]; // in the order of the last form
  readonly groups: readonly QuestionGroup[]; // in the order of the page
  readonly notCompared: number; // older questions above the limit
};

const FIELD_KEY = /^field-\d+$/;
const REDACTED = "[redacted]";

type Answer = readonly WordFacts[];
/** One question with its text and the words that decide an attempt link. */
type Place = { asked: WordFacts; words: WordSet; wording: boolean };

/**
 * Every word of a short name stands in the other list, in the same order; other
 * words may stand between them.
 */
function inside(short: readonly string[], words: readonly string[]): boolean {
  let next = 0;
  for (const word of words) if (word === short[next]) next += 1;
  return next === short.length;
}

/** False when the form has no legend and no label: then the reader copied the field name into the question. */
function hasWording(question: FormQuestion): boolean {
  return question.question !== question.key;
}

/** Two texts have the same signs when both hold the same characters. */
function sameSigns(a: WordSet, b: WordSet): boolean {
  if (a.size !== b.size) return false;
  for (const sign of a) if (!b.has(sign)) return false;
  return true;
}

/** Wording overlap: 1 for the same text, else shared words over the smaller set. */
function overlapOf(a: Place, b: Place): number {
  if (a.wording && b.wording && sameText(a.asked, b.asked)) return 1;
  const small = a.words.size <= b.words.size ? a.words : b.words;
  const large = small === a.words ? b.words : a.words;
  let shared = 0;
  for (const word of small) if (large.has(word)) shared += 1;
  return small.size === 0 ? 0 : shared / small.size;
}

function added(index: Map<string, number[]>, key: string, value: number): void {
  const list = index.get(key);
  if (list === undefined) index.set(key, [value]);
  else list.push(value);
}

function memo<K, V>(store: Map<K, V>, key: K, make: () => V): V {
  const hit = store.get(key);
  if (hit !== undefined) return hit;
  const value = make();
  store.set(key, value);
  return value;
}

/** One text of one answer against another: the same, similar by short name, or not. */
function textSimilar(a: WordFacts, b: WordFacts): boolean {
  if (a.trimmed === b.trimmed) return true;
  if (a.short.length === 0 || b.short.length === 0) return false;
  if (a.no !== b.no) return false;
  if (a.signs.size > 0 && b.signs.size > 0 && !sameSigns(a.signs, b.signs)) {
    return false;
  }
  // Both say no: only the other's short name counts, before the small words left it.
  const bothNo = a.no && b.no;
  return (
    inside(a.short, bothNo ? b.shortAll : b.all) ||
    inside(b.short, bothNo ? a.shortAll : a.all)
  );
}

/** Every text of one answer has a similar text in the other. */
function covers(from: Answer, to: Answer): boolean {
  for (const one of from) {
    let found = false;
    for (const other of to)
      if (textSimilar(one, other)) {
        found = true;
        break;
      }
    if (!found) return false;
  }
  return true;
}

/** The highest number of one readable answer and the answers similar to it. */
function similarAnswers(answers: readonly Answer[]): number | null {
  if (answers.length < 2) return null;
  // "Similar" has no direction, so each pair is compared once and both counts grow.
  const counts = new Uint32Array(answers.length).fill(1);
  for (let i = 0; i < answers.length; i += 1) {
    for (let j = i + 1; j < answers.length; j += 1) {
      if (!covers(answers[i], answers[j])) continue;
      if (!covers(answers[j], answers[i])) continue;
      counts[i] += 1;
      counts[j] += 1;
    }
  }
  let best = 0;
  for (const count of counts) if (count > best) best = count;
  return best;
}

/** The answer of one question, or null when it is not readable. */
function readableAnswer(
  form: AskedForm,
  question: FormQuestion,
  read: Reader,
): Answer | null {
  if (form.status !== "answered" || form.sentByTimer === true) return null;
  const texts = question.options
    .filter((one) => one.chosen)
    .map((one) => one.label);
  if (question.typed !== null && question.typed.trim() !== "") {
    texts.push(question.typed);
  }
  if (texts.length === 0) return null;
  const facts = texts.map(read);
  return facts.some((one) => one.trimmed.includes(REDACTED)) ? null : facts;
}

/** What the parts share: the caller's forms, the text reader, and where each question sits. */
type Work = {
  readonly forms: readonly AskedForm[];
  readonly places: readonly QuestionPlace[];
  readonly formStart: readonly number[];
  readonly read: Reader;
  readonly questionAt: (place: number) => FormQuestion;
  // session -> key -> form indexes that asked it, ascending
  readonly bySession: ReadonlyMap<string, ReadonlyMap<string, number[]>>;
};

/** Places every question of the caller's forms and indexes the forms by session and key. */
function indexForms(forms: readonly AskedForm[], read: Reader): Work {
  const places: QuestionPlace[] = [];
  const formStart: number[] = [];
  const bySession = new Map<string, Map<string, number[]>>();
  forms.forEach((form, f) => {
    formStart[f] = places.length;
    const session = bySession.get(form.session) ?? new Map<string, number[]>();
    bySession.set(form.session, session);
    form.questions.forEach((question, q) => {
      places.push({ form: f, question: q });
      added(session, question.key, f);
    });
  });
  const questionAt = (place: number) =>
    forms[places[place].form].questions[places[place].question];
  return { forms, places, formStart, read, questionAt, bySession };
}

/** The question of the next form that reads most like this one, or -1 when none comes close. */
function closestTarget(
  source: number,
  later: number,
  work: Work,
  info: (place: number) => Place,
  targeted: Uint8Array,
): number {
  const key = work.questionAt(source).key;
  const left = info(source);
  const start = work.formStart[later];
  let best = -1;
  let overlap = 0;
  work.forms[later].questions.forEach((other, index) => {
    const target = start + index;
    if (other.key !== key || targeted[target] === 1) return;
    const value = overlapOf(left, info(target));
    if (best === -1 || value > overlap) {
      best = target;
      overlap = value;
    }
  });
  return overlap >= ATTEMPT_OVERLAP ? best : -1;
}

/** Every question once, with the forms that asked it: only the next form of the session links. */
function linkAttempts(work: Work): number[][] {
  const { forms, places, formStart, questionAt, read, bySession } = work;
  const placeStore = new Map<number, Place>();
  const info = (place: number): Place =>
    memo(placeStore, place, () => {
      const question = questionAt(place);
      const asked = read(question.question);
      const wording = hasWording(question);
      const words = new Set(wording ? asked.topics : []);
      for (const option of question.options) {
        for (const word of read(option.label).topics) words.add(word);
      }
      return { asked, words, wording };
    });

  // Attempts: only the next form of the same session that asked this key.
  const next = new Int32Array(places.length).fill(-1);
  const targeted = new Uint8Array(places.length);
  forms.forEach((form, f) => {
    if (form.status !== "cancelled") return;
    form.questions.forEach((question, q) => {
      const seen = bySession.get(form.session)?.get(question.key) ?? [];
      const later = seen.find((index) => index > f);
      if (later === undefined) return;
      const source = formStart[f] + q;
      const best = closestTarget(source, later, work, info, targeted);
      if (best >= 0) {
        next[source] = best;
        targeted[best] = 1;
      }
    });
  });

  const last = (chain: readonly number[]): number => chain[chain.length - 1];
  const chains: number[][] = [];
  for (let i = 0; i < places.length; i += 1) {
    if (targeted[i] === 1) continue;
    let cursor = i;
    const chain = [cursor];
    while (next[cursor] !== -1) chain.push((cursor = next[cursor]));
    chains.push(chain);
  }
  return chains.sort((a, b) => last(a) - last(b));
}

/** One compared question: its text, its words with the weight of each, and the weight of all. */
type Weighted = {
  facts: WordFacts;
  words: Set<string>;
  pairs: { word: string; weight: number }[];
  weight: number;
  wording: boolean;
};

/** The words of each question with the weight of each: a rare word weighs more. */
function weighQuestions(work: Work, chains: readonly number[][]): Weighted[] {
  const data = chains.map((chain) => {
    const question = work.questionAt(chain[chain.length - 1]);
    const facts = work.read(question.question);
    const wording = hasWording(question);
    const words = new Set<string>();
    if (wording) {
      for (const word of facts.topics) words.add(word);
      // A `field-3` key stands for a name AGS could not keep, so it gives no words.
      if (!FIELD_KEY.test(question.key)) {
        for (const word of work.read(question.key).topics) words.add(word);
      }
    }
    return {
      facts,
      words,
      weight: 0,
      pairs: [] as { word: string; weight: number }[],
      wording,
    };
  });
  const spread = new Map<string, number>();
  for (const one of data)
    for (const word of one.words) spread.set(word, (spread.get(word) ?? 0) + 1);
  const weights = new Map<string, number>();
  for (const one of data) {
    for (const word of one.words) {
      let weight = weights.get(word);
      if (weight === undefined) {
        weight = Math.log((data.length + 1) / (spread.get(word) ?? 1));
        weights.set(word, weight);
      }
      one.pairs.push({ word, weight });
      one.weight += weight;
    }
  }
  return data;
}

/** How much two questions read alike: 1 for the same text, else the weighted overlap. */
function likeness(a: Weighted, b: Weighted): number {
  // A question without wording never reaches here: it has no words and is in no index.
  if (sameText(a.facts, b.facts)) return 1;
  const small = a.pairs.length <= b.pairs.length ? a : b;
  const large = small === a ? b : a;
  let shared = 0;
  let weight = 0;
  for (const pair of small.pairs) {
    if (!large.words.has(pair.word)) continue;
    shared += 1;
    weight += pair.weight;
  }
  if (shared < MIN_SHARED_WORDS) return 0;
  const union = a.weight + b.weight - weight;
  return union > 0 ? weight / union : 0;
}

/** One group per set of questions that read alike: each joins its most similar group. */
function makeGroups(data: readonly Weighted[]): number[][] {
  // Word, text and word-order indexes, so questions that share nothing cost nothing.
  const wordIndex = new Map<string, number[]>();
  const textIndex = new Map<string, number[]>();
  const orderIndex = new Map<string, number[]>();
  const members: number[][] = [];
  const groupOf = new Int32Array(data.length).fill(-1);
  data.forEach((one, i) => {
    const near = new Set<number>();
    for (const word of one.words) {
      for (const hit of wordIndex.get(word) ?? []) near.add(hit);
    }
    if (one.wording) {
      for (const hit of textIndex.get(one.facts.trimmed) ?? []) near.add(hit);
      for (const hit of orderIndex.get(one.facts.key) ?? []) near.add(hit);
    }
    const sums = new Map<number, number>();
    for (const hit of near) {
      const value = likeness(data[hit], one);
      if (value > 0) {
        const group = groupOf[hit];
        sums.set(group, (sums.get(group) ?? 0) + value);
      }
    }
    let chosen = -1;
    let average = 0;
    members.forEach((group, index) => {
      const score = (sums.get(index) ?? 0) / group.length;
      if (score > average) {
        average = score;
        chosen = index;
      }
    });
    if (chosen >= 0 && average >= GROUP_SIMILARITY) {
      members[chosen].push(i);
      groupOf[i] = chosen;
    } else {
      members.push([i]);
      groupOf[i] = members.length - 1;
    }
    for (const word of one.words) added(wordIndex, word, i);
    if (one.wording) {
      added(textIndex, one.facts.trimmed, i);
      if (one.facts.words.length > 0) added(orderIndex, one.facts.key, i);
    }
  });
  return members;
}

/** One group of questions that read alike, with what the page shows of it. */
type GroupDraft = {
  members: number[]; // positions in the compared chains, oldest first
  sessions: number;
  answers: number;
  similar: number | null;
  full: boolean; // one answer is similar to all the others
};

/** The sessions and the readable answers of one group of compared chains. */
function describeGroup(
  group: readonly number[],
  compared: readonly (readonly number[])[],
  work: Work,
): GroupDraft {
  const sessions = new Set<string>();
  const answers: Answer[] = [];
  for (const member of group) {
    const chain = compared[member];
    const place = work.places[chain[chain.length - 1]];
    const form = work.forms[place.form];
    sessions.add(form.session);
    const answer = readableAnswer(
      form,
      form.questions[place.question],
      work.read,
    );
    if (answer !== null) answers.push(answer);
  }
  const similar = similarAnswers(answers);
  return {
    members: [...group],
    sessions: sessions.size,
    answers: answers.length,
    similar,
    full: similar !== null && similar === answers.length,
  };
}

/** Full groups first, then groups with more sessions, then the one asked last. */
function orderGroups(drafts: readonly GroupDraft[]): GroupDraft[] {
  return [...drafts].sort((a, b) => {
    if (a.full !== b.full) return a.full ? -1 : 1;
    if (a.sessions !== b.sessions) return b.sessions - a.sessions;
    return b.members[b.members.length - 1] - a.members[a.members.length - 1];
  });
}

/**
 * One question per attempt chain, and one group per set of questions that read
 * alike. `forms` are the forms of one record, in time order.
 */
export function findQuestionRepeats(
  forms: readonly AskedForm[],
): QuestionRepeats {
  const reader = textReader();
  const indexed = indexForms(forms, reader);
  const chains = linkAttempts(indexed);
  // Only the newest questions are compared in groups; the rest are only counted.
  const notCompared = Math.max(0, chains.length - MAX_COMPARED_QUESTIONS);
  const compared = chains.slice(notCompared);
  const asked: AskedQuestion[] = chains.map((chain) => ({
    attempts: chain.map((place) => indexed.places[place]),
    last: indexed.places[chain[chain.length - 1]],
  }));
  const drafts = orderGroups(
    makeGroups(weighQuestions(indexed, compared))
      .filter((group) => group.length >= 2)
      .map((group) => describeGroup(group, compared, indexed)),
  );
  return {
    questions: asked,
    groups: drafts.map((draft) => ({
      questions: draft.members.map((member) => asked[notCompared + member]),
      sessions: draft.sessions,
      answers: draft.answers,
      similarAnswers: draft.similar,
    })),
    notCompared,
  };
}
