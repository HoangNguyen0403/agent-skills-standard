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
/** Smallest part of the readable answers that the usual answer and its similar ones need. */
export const USUAL_ANSWER_SHARE = 2 / 3;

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
  readonly usualAnswer: string | null; // as written; null: no answer is usual
};
export type QuestionRepeats = {
  readonly questions: readonly AskedQuestion[]; // in the order of the last form
  readonly groups: readonly QuestionGroup[]; // in the order of the page
  readonly notCompared: number; // older questions above the limit
};

const FIELD_KEY = /^field-\d+$/;
const REDACTED = "[redacted]";

type Answer = readonly WordFacts[];
/** One readable answer: what its texts say, and the text as the person saw it. */
type ReadAnswer = { readonly facts: Answer; readonly text: string };
/** One question with its text and the words that decide an attempt link. */
type Place = { asked: WordFacts; words: WordSet; wording: boolean };

/**
 * Every word of a short name stands in the other list, in the same order; other
 * words may stand between them.
 */
function inside(short: readonly string[], words: readonly string[]): boolean {
  let at = 0;
  for (let next = 0; next < short.length; next += 1) {
    // Behind this word there must be room for the rest of the short name.
    const last = words.length - (short.length - next);
    while (at <= last && words[at] !== short[next]) at += 1;
    if (at > last) return false;
    at += 1;
  }
  return true;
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

function added<K>(index: Map<K, number[]>, key: K, value: number): void {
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
  // Only the short name says no: "Merge: no squash" still answers "Merge".
  if (a.shortNo !== b.shortNo) return false;
  if (a.signs.size > 0 && b.signs.size > 0 && !sameSigns(a.signs, b.signs)) {
    return false;
  }
  // A "no" anywhere: only the other's short name counts, before the small words
  // left it, because "Merge, not rebase" and "Rebase, not merge" hold the same words.
  const shortOnly = a.no || b.no;
  return (
    inside(a.short, shortOnly ? b.shortAll : b.all) ||
    inside(b.short, shortOnly ? a.shortAll : a.all)
  );
}

/** Each text of one answer has a similar text in the other, and the other way round. */
function answerSimilar(a: Answer, b: Answer): boolean {
  // The texts of `b` with a similar one in `a`, one bit each: at most 12 options and one typed text.
  let paired = 0;
  for (const one of a) {
    let found = false;
    for (let at = 0; at < b.length; at += 1) {
      // Both have a similar text already, so this pair says nothing new.
      if (found && (paired & (1 << at)) !== 0) continue;
      if (!textSimilar(one, b[at])) continue;
      found = true;
      paired |= 1 << at;
    }
    if (!found) return false;
  }
  return paired === (1 << b.length) - 1;
}

/**
 * The number of each readable answer with the answers similar to it. `known` gives
 * the number each answer has so far and the group it came from: pairs of one group
 * were counted before it joined another one, so only the pairs between groups are
 * compared.
 */
function similarCounts(
  answers: readonly Answer[],
  known: readonly { from: number; count: number }[] = [],
): number[] {
  // "Similar" has no direction, so each pair is compared once and both counts grow.
  const total = answers.map((_, at) => known[at]?.count ?? 1);
  for (let i = 0; i < answers.length; i += 1) {
    for (let j = i + 1; j < answers.length; j += 1) {
      if (known.length > 0 && known[i].from === known[j].from) continue;
      if (!answerSimilar(answers[i], answers[j])) continue;
      total[i] += 1;
      total[j] += 1;
    }
  }
  return total;
}

/** The highest number of one readable answer and the answers similar to it. */
function similarAnswers(counts: readonly number[]): number | null {
  if (counts.length < 2) return null;
  let best = 0;
  for (const count of counts) if (count > best) best = count;
  return best;
}

/** The answer of one question, or null when it is not readable. */
function readableAnswer(
  form: AskedForm,
  question: FormQuestion,
  read: Reader,
): ReadAnswer | null {
  if (form.status !== "answered" || form.sentByTimer === true) return null;
  const texts = question.options
    .filter((one) => one.chosen)
    .map((one) => one.label);
  if (question.typed !== null && question.typed.trim() !== "") {
    texts.push(question.typed);
  }
  if (texts.length === 0) return null;
  const facts = texts.map(read);
  if (facts.some((one) => one.trimmed.includes(REDACTED))) return null;
  return { facts, text: texts.join("; ") };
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

/** One compared question: which text it has, its words with the weight of each, and the weight of all. */
type Weighted = {
  text: number; // the same number for the same text; -1 without wording
  words: { word: string; weight: number }[];
  weight: number;
};

/** The words of each question with the weight of each: a rare word weighs more. */
function weighQuestions(work: Work, chains: readonly number[][]): Weighted[] {
  const texts = new Map<string, number>();
  const spread = new Map<string, number>();
  const data = chains.map((chain) => {
    const question = work.questionAt(chain[chain.length - 1]);
    const words = new Set<string>();
    if (!hasWording(question)) return { text: -1, words };
    const facts = work.read(question.question);
    for (const word of facts.topics) words.add(word);
    // A `field-3` key stands for a name AGS could not keep, so it gives no words.
    if (!FIELD_KEY.test(question.key)) {
      for (const word of work.read(question.key).topics) words.add(word);
    }
    for (const word of words) spread.set(word, (spread.get(word) ?? 0) + 1);
    // The same words in order are the same text; without words, the text itself counts.
    const text = facts.words.length > 0 ? `w${facts.key}` : `t${facts.trimmed}`;
    return { text: memo(texts, text, () => texts.size), words };
  });
  return data.map(({ text, words }) => {
    const weighed = Array.from(words, (word) => ({
      word,
      weight: Math.log((data.length + 1) / (spread.get(word) ?? 1)),
    }));
    return {
      text,
      words: weighed,
      weight: weighed.reduce((sum, one) => sum + one.weight, 0),
    };
  });
}

/** One group per set of questions that read alike: each joins its most similar group. */
function makeGroups(data: readonly Weighted[]): number[][] {
  // The earlier questions with each word and each text, so questions that share nothing cost nothing.
  const withWord = new Map<string, number[]>();
  const withText = new Map<number, number[]>();
  const members: number[][] = [];
  const groupOf = new Int32Array(data.length);
  // How many words each earlier question shares with the present one, and their weight.
  const shared = new Uint32Array(data.length);
  const weight = new Float64Array(data.length);
  data.forEach((one, i) => {
    const near: number[] = [];
    for (const entry of one.words) {
      for (const hit of withWord.get(entry.word) ?? []) {
        if (shared[hit] === 0) near.push(hit);
        shared[hit] += 1;
        weight[hit] += entry.weight;
      }
    }
    const sums = new Map<number, number>();
    const add = (hit: number, likeness: number) => {
      const group = groupOf[hit];
      sums.set(group, (sums.get(group) ?? 0) + likeness);
    };
    for (const hit of near) {
      const { text, weight: other } = data[hit];
      if (text !== one.text && shared[hit] >= MIN_SHARED_WORDS) {
        add(hit, weight[hit] / (other + one.weight - weight[hit]));
      }
      shared[hit] = 0;
      weight[hit] = 0;
    }
    for (const hit of withText.get(one.text) ?? []) add(hit, 1);
    let chosen = -1;
    let average = 0;
    members.forEach((group, index) => {
      const score = (sums.get(index) ?? 0) / group.length;
      if (score > average) {
        average = score;
        chosen = index;
      }
    });
    if (average < GROUP_SIMILARITY) chosen = members.push([]) - 1;
    members[chosen].push(i);
    groupOf[i] = chosen;
    for (const { word } of one.words) added(withWord, word, i);
    if (one.text >= 0) added(withText, one.text, i);
  });
  return members;
}

/** The usual answer of a group: its text, and its name when it has one. */
type UsualAnswer = {
  readonly text: string;
  readonly name: readonly string[] | null;
};

/** One answer as a candidate for the usual one, with what the order looks at. */
type Candidate = { at: number; named: boolean; words: number; length: number };

/** The name of an answer: the words of its only text's short name, when it has one. */
function answerName(answer: ReadAnswer): readonly string[] | null {
  if (answer.facts.length !== 1) return null;
  const text = answer.facts[0];
  if (text.shortNo || text.signs.size > 0) return null;
  const topics = new Set(text.topics);
  return text.short.some((word) => topics.has(word)) ? text.short : null;
}

/** A named answer first, then fewer short-name words, then shorter text, then older. */
function before(a: Candidate, b: Candidate): boolean {
  if (a.named !== b.named) return a.named;
  if (a.words !== b.words) return a.words < b.words;
  if (a.length !== b.length) return a.length < b.length;
  return a.at < b.at;
}

/**
 * The usual answer of a group: at least two answers, and at least two thirds of
 * the readable ones, say the same thing. Null when no answer reaches that.
 */
function usualAnswerOf(
  answers: readonly ReadAnswer[],
  counts: readonly number[],
): UsualAnswer | null {
  if (answers.length < 2) return null;
  const enough = Math.max(2, Math.ceil(answers.length * USUAL_ANSWER_SHARE));
  let best: Candidate | null = null;
  for (let at = 0; at < answers.length; at += 1) {
    if (counts[at] < enough) continue;
    const answer = answers[at];
    const candidate: Candidate = {
      at,
      named: answerName(answer) !== null,
      words: answer.facts.reduce((sum, text) => sum + text.short.length, 0),
      length: answer.text.length,
    };
    if (best === null || before(candidate, best)) best = candidate;
  }
  if (best === null) return null;
  const chosen = answers[best.at];
  return { text: chosen.text, name: answerName(chosen) };
}

/** One group of questions that read alike, with what the page shows of it. */
type GroupDraft = {
  members: number[]; // positions in the compared chains, oldest first
  counts: (number | null)[]; // per member: its number, or null with no readable answer
  sessions: number;
  answers: number;
  similar: number | null;
  usual: UsualAnswer | null;
  full: boolean; // one answer is similar to all the others
};

/** The sessions and the readable answers of one group of compared chains. */
function describeGroup(
  group: readonly number[],
  compared: readonly (readonly number[])[],
  work: Work,
  known: readonly { from: number; count: number }[] = [],
): GroupDraft {
  const sessions = new Set<string>();
  const readable: ReadAnswer[] = [];
  const slots: number[] = []; // where each member's answer stands in `readable`, or -1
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
    slots.push(answer === null ? -1 : readable.length);
    if (answer !== null) readable.push(answer);
  }
  const numbers = similarCounts(
    readable.map((one) => one.facts),
    known,
  );
  const similar = similarAnswers(numbers);
  return {
    members: [...group],
    counts: slots.map((at) => (at < 0 ? null : numbers[at])),
    sessions: sessions.size,
    answers: readable.length,
    similar,
    usual: usualAnswerOf(readable, numbers),
    full: similar !== null && similar === readable.length,
  };
}

/**
 * One group from several: its questions in time order, and only the answer pairs
 * of different groups compared, because the pairs of one group were counted before.
 */
function joinDrafts(
  parts: readonly GroupDraft[],
  compared: readonly (readonly number[])[],
  work: Work,
): GroupDraft {
  const all: { member: number; from: number; count: number | null }[] = [];
  parts.forEach((part, from) => {
    part.counts.forEach((count, at) => {
      all.push({ member: part.members[at], from, count });
    });
  });
  all.sort((a, b) => a.member - b.member);
  const known = all.flatMap((one) =>
    one.count === null ? [] : [{ from: one.from, count: one.count }],
  );
  return describeGroup(
    all.map((one) => one.member),
    compared,
    work,
    known,
  );
}

/**
 * Joins the groups whose usual answers have the same name and whose questions
 * share another word. A Map from name and word to a group and one union-find
 * keep this linear in the number of words.
 */
function joinGroups(
  drafts: readonly GroupDraft[],
  data: readonly Weighted[],
  compared: readonly (readonly number[])[],
  work: Work,
): GroupDraft[] {
  const parent = drafts.map((_, index) => index);
  const root = (index: number): number => {
    let at = index;
    while (parent[at] !== at) at = parent[at];
    while (parent[index] !== at) {
      const next = parent[index];
      parent[index] = at;
      index = next;
    }
    return at;
  };
  // The smallest index stays the root, so the result never depends on the order.
  const unite = (a: number, b: number): void => {
    const left = root(a);
    const right = root(b);
    if (left < right) parent[right] = left;
    else if (right < left) parent[left] = right;
  };
  // The name text once, then word -> the first group that had this name and word.
  const owner = new Map<string, Map<string, number>>();
  drafts.forEach((draft, index) => {
    const name = draft.usual?.name ?? null;
    if (name === null) return;
    const text = name.join("\u0000");
    let words = owner.get(text);
    if (words === undefined) {
      words = new Map<string, number>();
      owner.set(text, words);
    }
    const inName = new Set(name);
    const counted = new Set<string>();
    for (const member of draft.members) {
      for (const { word } of data[member].words) {
        if (inName.has(word) || counted.has(word)) continue;
        counted.add(word);
        const other = words.get(word);
        if (other === undefined) words.set(word, index);
        else unite(other, index);
      }
    }
  });
  const parts = new Map<number, GroupDraft[]>();
  drafts.forEach((draft, index) => {
    const at = root(index);
    const part = parts.get(at);
    if (part === undefined) parts.set(at, [draft]);
    else part.push(draft);
  });
  const joined: GroupDraft[] = [];
  parts.forEach((part) => {
    if (part.length === 1) joined.push(part[0]);
    else joined.push(joinDrafts(part, compared, work));
  });
  return joined;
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
 * alike. `forms` are the forms of one record or of one project, in time order.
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
  const data = weighQuestions(indexed, compared);
  const drafts = orderGroups(
    joinGroups(
      makeGroups(data)
        .filter((group) => group.length >= 2)
        .map((group) => describeGroup(group, compared, indexed)),
      data,
      compared,
      indexed,
    ),
  );
  return {
    questions: asked,
    groups: drafts.map((draft) => ({
      questions: draft.members.map((member) => asked[notCompared + member]),
      sessions: draft.sessions,
      answers: draft.answers,
      similarAnswers: draft.similar,
      usualAnswer: draft.usual?.text ?? null,
    })),
    notCompared,
  };
}
