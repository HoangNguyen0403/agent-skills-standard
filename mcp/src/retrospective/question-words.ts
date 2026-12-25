/**
 * What one text says: its normalised form, its words, its endings, its topic words,
 * its short name, whether it says no, its signs, and whether two texts are the same.
 * Fixed rules over the caller's text only: no model, no network, no file.
 */

/** One word as written, with the number of its code points. */
type Token = { text: string; length: number };
export type WordSet = ReadonlySet<string>;
/** What one text gives once. */
export type WordFacts = {
  trimmed: string; // normalised and trimmed
  words: string[]; // before endings are removed, in order
  key: string; // the same words joined, for "same words"
  topics: string[]; // topic words, without endings
  no: boolean; // says no
  signs: Set<string>; // the sign characters, each once
  all: string[]; // every word without endings, without "recommended", in order
  short: string[]; // words of the short name, without endings, in order
  shortAll: string[]; // the same before the small words and the "no" words left it
  shortNo: boolean; // the short name, with the markers kept before it, says no
};
export type Reader = (text: string) => WordFacts;

/**
 * Words that say nothing about the topic. The list loses its endings before use,
 * so base forms are enough. "Allow" and "approve" only ask for a permission.
 */
const COMMON_WORDS = `a an the and or of to for by as at it its is are was were be been
being this that these those i me my we us our ours you your yours he him his she her
they them their do does did doing done have has had having will would shall should can
could may might must let please so use used using but if then than from in into on onto
out over per up via with within about after again all also any before between
both during each either every here how just least less like more most much need
now once one only other same some still such there through too under until
very want what when where which while who whom whose why yes yet answer choice choose
option pick question recommended select
allow approval approve authorisation authorise authorization authorize grant permit`;
/** "No" words, written as they are: a word with an ending is another word ("notes"). */
const NO_WORDS: WordSet = new Set(
  `no non not nothing never none neither nor cannot without dont doesnt didnt
isnt arent wasnt werent hasnt havent hadnt wont wouldnt cant couldnt shouldnt mustnt
neednt mightnt shant aint`.split(/\s+/),
);
/** Left out of a short name as written. */
const SHORT_STOPS: WordSet = new Set("the an please".split(" "));
/** The apostrophes of other keyboards, all written as ' first. */
const APOSTROPHES = /[\u2018\u2019\u00B4\u0060\u02BC]/g;

const PLAIN_WORD = /^[a-z0-9]+$/;
const WORD_CHAR = /^[\p{L}\p{M}\p{N}]$/u;
const WORD_START = /^[\p{L}\p{N}]$/u;
const DIGIT_CHAR = /^\p{N}$/u;
const SIGN_CHAR = /^[\p{S}#]$/u;
/** Brackets, long dashes, " - ", and a point before a space or the end. */
const SHORT_CUT = /([()[\]{}—–]| - |[:,.](?= |$))/u;
/** A marker belongs to the short name before these. */
const JOINS: WordSet = new Set(["(", "[", "{", ","]);
/** A part that is only a marker: one letter, a small number, or "recommended". */
const MARKER =
  /^(?:[a-z]|\d{1,2}|(?:option|choice)\s+(?:[a-z]|\d{1,2})|recommended)$/;

/** Kinds of one code point: word, digit, word start, sign. Kept small and reused. */
const CHAR_KIND = new Map<string, number>();
const WORD = 1;
const DIGIT = 2;
const START = 4;
const SIGN = 8;

function charKind(ch: string | undefined): number {
  if (ch === undefined) return 0;
  const known = CHAR_KIND.get(ch);
  if (known !== undefined) return known;
  const kind =
    (WORD_CHAR.test(ch) ? WORD : 0) |
    (DIGIT_CHAR.test(ch) ? DIGIT : 0) |
    (WORD_START.test(ch) ? START : 0) |
    (SIGN_CHAR.test(ch) ? SIGN : 0);
  CHAR_KIND.set(ch, kind);
  return kind;
}

const wordChar = (ch: string | undefined) => (charKind(ch) & WORD) !== 0;
const digitChar = (ch: string | undefined) => (charKind(ch) & DIGIT) !== 0;

/** A text with one kind of apostrophe, then NFKC, then lower case. */
function normalise(text: string): string {
  return text.replace(APOSTROPHES, "'").normalize("NFKC").toLowerCase();
}

/** Removes the endings of one word, in the fixed order; other words stay as they are. */
function stem(word: string): string {
  if (!PLAIN_WORD.test(word)) return word;
  let rest = word;
  if (rest.length > 3 && rest.endsWith("s") && !rest.endsWith("ss"))
    rest = rest.slice(0, -1);
  const cut = rest.endsWith("ing") ? 3 : rest.endsWith("ed") ? 2 : 0;
  if (cut > 0 && rest.length - cut >= 3) {
    rest = rest.slice(0, -cut);
    const last = rest[rest.length - 1];
    const doubled = rest.length > 3 && last === rest[rest.length - 2];
    if (doubled && !"lsz".includes(last)) rest = rest.slice(0, -1);
  }
  if (rest.length > 3 && rest.endsWith("e")) rest = rest.slice(0, -1);
  if (rest.length > 3 && rest.endsWith("y")) rest = `${rest.slice(0, -1)}i`;
  return rest;
}

/** The common list holds words without their endings, so both sides are stripped. */
function stemmedSet(words: string): WordSet {
  return new Set(words.split(/\s+/).map(stem));
}

const COMMONS = stemmedSet(COMMON_WORDS);
const RECOMMENDED = stem("recommended");

/** A word that says no: a "no" word as written. */
function saysNo(token: Token): boolean {
  return NO_WORDS.has(token.text);
}

/**
 * Splits a normalised text into words: a word starts with a letter or a digit and
 * goes on with letters, marks and digits; an apostrophe inside a word is dropped,
 * and a point between two digits stays in the word.
 */
function tokensOf(norm: string): Token[] {
  const chars = Array.from(norm);
  const tokens: Token[] = [];
  for (let i = 0; i < chars.length; i += 1) {
    if ((charKind(chars[i]) & START) === 0) continue;
    let text = "";
    while (i < chars.length) {
      const ch = chars[i];
      const next = chars[i + 1];
      if (wordChar(ch)) {
        text += ch;
        i += 1;
      } else if (ch === "'" && wordChar(next)) {
        i += 1; // an apostrophe inside a word is dropped
      } else if (
        (ch === "." || ch === "," || ch === ":") &&
        digitChar(chars[i - 1]) &&
        digitChar(next)
      ) {
        text += ch; // a point between two digits stays in the word: "10:30"
        i += 1;
      } else break;
    }
    tokens.push({ text, length: Array.from(text).length });
  }
  return tokens;
}

/** Words of the short name, without endings, in its fixed order of preference. */
function preference(tokens: readonly Token[]): string[] {
  const named = tokens.filter((token) => !SHORT_STOPS.has(token.text));
  const plain = named.filter((token) => !saysNo(token));
  const chosen = plain.length > 0 ? plain : named.length > 0 ? named : tokens;
  return chosen.map((token) => stem(token.text));
}

/**
 * The short name of one text: the first part that is no marker, with its words, and
 * the markers kept before it. A marker belongs to the short name only before an
 * opening bracket or a comma: "10 (seconds)" and "A, please", not "1. Postgres".
 */
function shortWords(norm: string): {
  short: string[];
  all: string[];
  no: boolean;
} {
  const pieces = norm.split(SHORT_CUT);
  const kept: Token[] = [];
  for (let at = 0; at < pieces.length; at += 2) {
    const part = pieces[at];
    const tokens = tokensOf(part);
    if (tokens.length === 0) continue;
    if (MARKER.test(part.trim())) {
      if (JOINS.has(pieces[at + 1] ?? "")) kept.push(...tokens);
      continue;
    }
    kept.push(...tokens);
    return {
      short: preference(kept),
      all: kept.map((token) => stem(token.text)),
      no: kept.some(saysNo),
    };
  }
  // Every part is a marker ("Option A", "1, 2, 3") or there is no word ("👍").
  return { short: [], all: [], no: false };
}

function readFacts(text: string): WordFacts {
  const norm = normalise(text);
  const tokens = tokensOf(norm);
  const stems = tokens.map((token) => stem(token.text));
  const seen = new Set<string>();
  const topics = stems.filter((word, at) => {
    const token = tokens[at];
    if (saysNo(token) || token.length < 3) return false;
    if (digitChar(token.text[0])) return false;
    if (COMMONS.has(word) || seen.has(word)) return false;
    seen.add(word);
    return true;
  });
  const signs = new Set<string>();
  for (const ch of norm) if ((charKind(ch) & SIGN) !== 0) signs.add(ch);
  const { short, all, no: shortNo } = shortWords(norm);
  const words = tokens.map((token) => token.text);
  return {
    trimmed: norm.trim(),
    words,
    key: words.join("\u0001"),
    topics,
    no: tokens.some(saysNo),
    signs,
    all: stems.filter((word) => word !== RECOMMENDED),
    short,
    shortAll: all,
    shortNo,
  };
}

/** One reader per call of the caller: the same text is read once. */
export function textReader(): Reader {
  const known = new Map<string, WordFacts>();
  return (text) => {
    const hit = known.get(text);
    if (hit !== undefined) return hit;
    const facts = readFacts(text);
    known.set(text, facts);
    return facts;
  };
}

/** Two texts are the same with the same words in order, or the same trimmed text. */
export function sameText(a: WordFacts, b: WordFacts): boolean {
  if (a.trimmed === b.trimmed) return true;
  return a.words.length > 0 && a.key === b.key;
}
