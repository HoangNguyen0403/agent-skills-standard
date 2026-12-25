/**
 * Reads one question form into plain questions, options and an answer.
 *
 * The input comes from an agent, so its markup may be broken or built to do
 * harm. Every walk is bounded and grows with the input: an element that never
 * closes is remembered as open, a comment that never closes ends the text, and
 * a failed search is not repeated. Nothing here loads, runs, writes or throws.
 *
 * This module is pure: no files, no logging, no new dependency.
 */
import { redactSecrets } from "./permission-requests";

/** Longest raw form text (html, questions list or result text) that is read. */
const MAX_FORM_INPUT_CHARS = 65_536;
/** Questions kept per form. */
const MAX_FORM_QUESTIONS = 20;
/** Options kept per question; chosen options are prioritized up to the limit. */
const MAX_QUESTION_OPTIONS = 12;
/** More than this many input options in one question makes the form too large to read. */
const MAX_FORM_OPTIONS_PER_QUESTION = 1_000;
/** Real forms need a few hundred label comparisons; cap work per form. */
const MAX_LABEL_COMPARISONS = 200_000;
/** Characters kept of a question or a typed answer. */
const MAX_QUESTION_CHARS = 2_000;
/** Characters kept of an option label. */
const MAX_OPTION_LABEL_CHARS = 300;

/** What a record may keep of one question. Plain text, known secrets removed, limited in length. */
export type FormQuestion = {
  key: string;
  question: string;
  options: Array<{
    label: string;
    preselected: boolean | null;
    recommended: boolean;
    chosen: boolean;
  }>;
  typed: string | null;
  shortened: boolean;
};

/** One form as the session file holds it. In memory only, never stored. */
export type RawQuestionForm = {
  args: unknown; // arguments of the call
  result: { content: unknown; details: unknown } | null; // its first result
};

export type FormReading =
  | { text: "included"; questions: FormQuestion[] }
  | { text: "unreadable" | "limit" };

const MAP_PREFIX = "User answers:";
const TIMEOUT_PREFIX =
  "No answer before the timeout; submitted the form's current values:";
const SELECTED_PREFIX = "User selected:";
const CUSTOM_INPUT_PREFIX = "User provided custom input:";

const INVISIBLE_FORMAT = /\p{Cf}/gu;
const SPACE_RUNS = /[\p{Cc}\s\u2028\u2029]+/gu;
const SAFE_KEY = /^[A-Za-z][A-Za-z0-9_.-]{0,39}$/;
const RECOMMENDED_WORD = /recommended/i;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// ---------------------------------------------------------------------------
// A small, forgiving html reader: text nodes plus lower-case element nodes.
// Raw text elements keep no children; nothing here ever runs or loads content.
// ---------------------------------------------------------------------------

type HtmlNode = {
  /** "#text" for a text node, otherwise the lower-case tag name. */
  name: string;
  text: string;
  attrs: Map<string, string> | null;
  parent: number;
  children: number[];
};

const VOID_TAGS = new Set(
  "area base br col embed hr img input link meta param source track wbr".split(
    " ",
  ),
);

const RAW_TEXT_TAGS = new Set("script style template textarea".split(" "));

const BLOCK_TAGS = new Set(
  "address article aside blockquote br caption dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section summary table tbody td tfoot th thead tr ul".split(
    " ",
  ),
);

/** Elements whose text is never part of a label. */
const LABEL_SKIP = new Set(
  "select option textarea script style template button".split(" "),
);

const CARD_TEXT_BLOCKS = new Set("p h1 h2 h3 h4 h5 h6 li".split(" "));

function isAsciiLetter(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isSpaceCode(code: number): boolean {
  return code === 9 || code === 10 || code === 12 || code === 13 || code === 32;
}

function isTagNameCode(code: number): boolean {
  return (
    isAsciiLetter(code) ||
    (code >= 48 && code <= 57) ||
    code === 45 ||
    code === 58 ||
    code === 95
  );
}

type ParsedStartTag = {
  name: string;
  attrs: Map<string, string>;
  selfClosing: boolean;
  end: number;
};

/** Reads one start tag; null when it never reaches its `>`. */
function parseStartTag(html: string, start: number): ParsedStartTag | null {
  const length = html.length;
  let cursor = start + 1;
  while (cursor < length && isTagNameCode(html.charCodeAt(cursor))) {
    cursor += 1;
  }
  const name = html.slice(start + 1, cursor).toLowerCase();
  const attrs = new Map<string, string>();
  while (cursor < length) {
    const code = html.charCodeAt(cursor);
    if (code === 62) {
      return { name, attrs, selfClosing: false, end: cursor + 1 };
    }
    if (code === 47) {
      if (html.charCodeAt(cursor + 1) === 62) {
        return { name, attrs, selfClosing: true, end: cursor + 2 };
      }
      cursor += 1;
      continue;
    }
    if (isSpaceCode(code)) {
      cursor += 1;
      continue;
    }
    let nameEnd = cursor;
    while (nameEnd < length) {
      const next = html.charCodeAt(nameEnd);
      if (isSpaceCode(next) || next === 61 || next === 62 || next === 47) {
        break;
      }
      nameEnd += 1;
    }
    if (nameEnd === cursor) {
      cursor += 1;
      continue;
    }
    const attrName = html.slice(cursor, nameEnd).toLowerCase();
    cursor = nameEnd;
    while (cursor < length && isSpaceCode(html.charCodeAt(cursor))) {
      cursor += 1;
    }
    let value = "";
    if (html.charCodeAt(cursor) === 61) {
      cursor += 1;
      while (cursor < length && isSpaceCode(html.charCodeAt(cursor))) {
        cursor += 1;
      }
      const quote = html.charCodeAt(cursor);
      if (quote === 34 || quote === 39) {
        const close = html.indexOf(String.fromCharCode(quote), cursor + 1);
        if (close === -1) {
          cursor = length;
        } else {
          value = html.slice(cursor + 1, close);
          cursor = close + 1;
        }
      } else {
        let valueEnd = cursor;
        while (valueEnd < length) {
          const next = html.charCodeAt(valueEnd);
          if (isSpaceCode(next) || next === 62) break;
          valueEnd += 1;
        }
        value = html.slice(cursor, valueEnd);
        cursor = valueEnd;
      }
    }
    if (!attrs.has(attrName)) attrs.set(attrName, value);
  }
  return null;
}

/** Position after the raw text content of `name`, or the end of the text. */
function skipRawText(html: string, from: number, name: string): number {
  let cursor = from;
  while (true) {
    const hit = html.indexOf("</", cursor);
    if (hit === -1) return html.length;
    const candidate = html.slice(hit + 2, hit + 2 + name.length);
    if (candidate.toLowerCase() === name) {
      const close = html.indexOf(">", hit);
      return close === -1 ? html.length : close + 1;
    }
    cursor = hit + 2;
  }
}

function closeElement(
  name: string,
  nodes: HtmlNode[],
  stack: number[],
  openByTag: Map<string, number[]>,
): void {
  const matches = openByTag.get(name);
  if (matches === undefined || matches.length === 0) return;
  const target = matches[matches.length - 1];
  while (stack.length > 1) {
    const node = stack.pop() as number;
    const siblings = openByTag.get(nodes[node].name);
    if (siblings !== undefined) siblings.pop();
    if (node === target) return;
  }
}

function parseHtml(html: string): HtmlNode[] {
  const nodes: HtmlNode[] = [
    { name: "#root", text: "", attrs: null, parent: -1, children: [] },
  ];
  const stack: number[] = [0];
  const openByTag = new Map<string, number[]>();
  const length = html.length;
  let index = 0;
  let textStart = 0;

  const flushText = (end: number): void => {
    if (end <= textStart) return;
    const text = html.slice(textStart, end);
    const parent = stack[stack.length - 1];
    const siblings = nodes[parent].children;
    const last = siblings[siblings.length - 1];
    if (last !== undefined && nodes[last].name === "#text") {
      nodes[last].text += text;
      return;
    }
    nodes.push({ name: "#text", text, attrs: null, parent, children: [] });
    siblings.push(nodes.length - 1);
  };

  while (index < length) {
    if (html.charCodeAt(index) !== 60) {
      index += 1;
      continue;
    }
    const next = html.charCodeAt(index + 1);
    if (!(next === 33 || next === 63 || next === 47 || isAsciiLetter(next))) {
      index += 1; // a lone '<' stays text
      continue;
    }
    flushText(index);
    if (next === 33) {
      if (html.startsWith("<!--", index)) {
        const close = html.indexOf("-->", index + 4);
        index = close === -1 ? length : close + 3;
      } else {
        const close = html.indexOf(">", index + 2);
        index = close === -1 ? length : close + 1;
      }
      textStart = index;
      continue;
    }
    if (next === 63) {
      const close = html.indexOf(">", index + 2);
      index = close === -1 ? length : close + 1;
      textStart = index;
      continue;
    }
    if (next === 47) {
      let cursor = index + 2;
      while (cursor < length && isTagNameCode(html.charCodeAt(cursor))) {
        cursor += 1;
      }
      const name = html.slice(index + 2, cursor).toLowerCase();
      const close = html.indexOf(">", cursor);
      index = close === -1 ? length : close + 1;
      textStart = index;
      if (name !== "") closeElement(name, nodes, stack, openByTag);
      continue;
    }
    const parsed = parseStartTag(html, index);
    if (parsed === null) {
      // The tag never reaches a '>': it and the rest stay text, and no later
      // '<' is parsed again, so hostile repeats stay linear.
      index = length;
      continue;
    }
    if (
      parsed.name === "option" ||
      parsed.name === "label" ||
      parsed.name === "legend"
    ) {
      closeElement(parsed.name, nodes, stack, openByTag);
    }
    index = parsed.end;
    textStart = index;
    const parent = stack[stack.length - 1];
    nodes.push({
      name: parsed.name,
      text: "",
      attrs: parsed.attrs,
      parent,
      children: [],
    });
    const node = nodes.length - 1;
    nodes[parent].children.push(node);
    if (parsed.selfClosing || VOID_TAGS.has(parsed.name)) continue;
    if (RAW_TEXT_TAGS.has(parsed.name)) {
      index = skipRawText(html, index, parsed.name);
      textStart = index;
      continue;
    }
    stack.push(node);
    const sameName = openByTag.get(parsed.name);
    if (sameName === undefined) openByTag.set(parsed.name, [node]);
    else sameName.push(node);
  }
  flushText(length);
  return nodes;
}

/** Depth-first descendants in document order; negative entries close block elements. */
function* descendants(
  nodes: HtmlNode[],
  root: number,
  skip: Set<string> | null = null,
): Generator<number> {
  const stack: number[] = [];
  for (let child = nodes[root].children.length - 1; child >= 0; child -= 1) {
    stack.push(nodes[root].children[child]);
  }
  while (stack.length > 0) {
    const index = stack.pop() as number;
    if (index < 0) {
      yield index;
      continue;
    }
    const node = nodes[index];
    if (skip?.has(node.name)) continue;
    yield index;
    if (BLOCK_TAGS.has(node.name)) stack.push(-(index + 1));
    for (let child = node.children.length - 1; child >= 0; child -= 1) {
      stack.push(node.children[child]);
    }
  }
}

/** Text of a node's subtree: inline tags vanish, block tags and `<br>` become spaces, `<img>` gives its alt. */
function renderText(
  nodes: HtmlNode[],
  root: number,
  skip: Set<string> | null,
): string {
  const rootNode = nodes[root];
  if (rootNode.name === "#text") return rootNode.text;
  if (rootNode.name === "img") return rootNode.attrs?.get("alt") ?? "";
  const out: string[] = [];
  for (const index of descendants(nodes, root, skip)) {
    if (index < 0) {
      out.push(" ");
      continue;
    }
    const node = nodes[index];
    if (node.name === "#text") out.push(node.text);
    else if (node.name === "img") {
      const alt = node.attrs?.get("alt");
      if (alt !== undefined) out.push(alt);
    } else if (BLOCK_TAGS.has(node.name)) out.push(" ");
  }
  return out.join("");
}

// ---------------------------------------------------------------------------
// Cleaning: tags, entities, spaces, secrets, then a cut.
// ---------------------------------------------------------------------------

const NAMED_ENTITIES: Record<string, string> = {
  aacute: "\u00e1",
  Aacute: "\u00c1",
  acirc: "\u00e2",
  Acirc: "\u00c2",
  agrave: "\u00e0",
  Agrave: "\u00c0",
  aelig: "\u00e6",
  AElig: "\u00c6",
  amp: "&",
  aring: "\u00e5",
  Aring: "\u00c5",
  asymp: "\u2248",
  atilde: "\u00e3",
  Atilde: "\u00c3",
  auml: "\u00e4",
  Auml: "\u00c4",
  apos: "'",
  bull: "•",
  ccedil: "\u00e7",
  Ccedil: "\u00c7",
  check: "\u2713",
  copy: "©",
  cross: "\u2717",
  darr: "\u2193",
  deg: "°",
  divide: "÷",
  eacute: "\u00e9",
  Eacute: "\u00c9",
  ecirc: "\u00ea",
  Ecirc: "\u00ca",
  egrave: "\u00e8",
  Egrave: "\u00c8",
  emsp: "\u2003",
  ensp: "\u2002",
  euml: "\u00eb",
  Euml: "\u00cb",
  euro: "€",
  frac12: "½",
  frac14: "¼",
  frac34: "¾",
  ge: "\u2265",
  gt: ">",
  harr: "\u2194",
  hellip: "…",
  iacute: "\u00ed",
  Iacute: "\u00cd",
  icirc: "\u00ee",
  Icirc: "\u00ce",
  infin: "\u221e",
  igrave: "\u00ec",
  Igrave: "\u00cc",
  iuml: "\u00ef",
  Iuml: "\u00cf",
  laquo: "«",
  larr: "\u2190",
  ldquo: "“",
  le: "\u2264",
  lsquo: "‘",
  lt: "<",
  mdash: "—",
  middot: "·",
  minus: "\u2212",
  nbsp: "\u00a0",
  ndash: "–",
  ne: "\u2260",
  ntilde: "\u00f1",
  Ntilde: "\u00d1",
  oacute: "\u00f3",
  Oacute: "\u00d3",
  ocirc: "\u00f4",
  Ocirc: "\u00d4",
  ograve: "\u00f2",
  Ograve: "\u00d2",
  oslash: "\u00f8",
  Oslash: "\u00d8",
  otilde: "\u00f5",
  Otilde: "\u00d5",
  ouml: "\u00f6",
  Ouml: "\u00d6",
  para: "¶",
  permil: "‰",
  plusmn: "±",
  pound: "£",
  quot: '"',
  rarr: "\u2192",
  raquo: "»",
  rdquo: "”",
  reg: "®",
  rsquo: "’",
  sect: "§",
  shy: "\u00ad",
  star: "\u2605",
  szlig: "\u00df",
  sup2: "²",
  sup3: "³",
  thinsp: "\u2009",
  times: "×",
  trade: "™",
  uacute: "\u00fa",
  Uacute: "\u00da",
  ucirc: "\u00fb",
  Ucirc: "\u00db",
  ugrave: "\u00f9",
  Ugrave: "\u00d9",
  uuml: "\u00fc",
  Uuml: "\u00dc",
  uarr: "\u2191",
  yacute: "\u00fd",
  Yacute: "\u00dd",
  yen: "¥",
  zwnj: "\u200c",
  zwj: "\u200d",
};

function decodeEntityBody(body: string): string | null {
  if (body.startsWith("#")) {
    const hex = body[1] === "x" || body[1] === "X";
    const digits = hex ? body.slice(2) : body.slice(1);
    if (digits === "") return null;
    const pattern = hex ? /^[0-9A-Fa-f]{1,6}$/ : /^[0-9]{1,7}$/;
    if (!pattern.test(digits)) return null;
    const code = Number.parseInt(digits, hex ? 16 : 10);
    if (code === 0 || code > 0x10ffff) return null;
    if (code >= 0xd800 && code <= 0xdfff) return null;
    return String.fromCodePoint(code);
  }
  return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, body)
    ? NAMED_ENTITIES[body]
    : null;
}

/** Decodes decimal, hexadecimal and common named entities once. Unknown ones stay. */
function decodeEntities(text: string): string {
  if (!text.includes("&")) return text;
  const out: string[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const amp = text.indexOf("&", cursor);
    if (amp === -1) break;
    out.push(text.slice(cursor, amp));
    let semi = -1;
    const limit = Math.min(text.length, amp + 11);
    for (let index = amp + 1; index < limit; index += 1) {
      if (text.charCodeAt(index) === 59) {
        semi = index;
        break;
      }
    }
    if (semi === -1) {
      out.push("&");
      cursor = amp + 1;
      continue;
    }
    const decoded = decodeEntityBody(text.slice(amp + 1, semi));
    if (decoded === null) {
      out.push("&");
      cursor = amp + 1;
      continue;
    }
    out.push(decoded);
    cursor = semi + 1;
  }
  out.push(text.slice(cursor));
  return out.join("");
}

/** Plain text of one kept field, before secrets are removed and before the cut. */
function cleanPlain(raw: string): string {
  const withoutTags = raw.includes("<")
    ? renderText(parseHtml(raw), 0, null)
    : raw;
  return cleanPlainText(decodeEntities(withoutTags));
}

/** Normalizes plain text without interpreting tags or entity-like text. */
function cleanPlainText(text: string): string {
  return text.replace(INVISIBLE_FORMAT, "").replace(SPACE_RUNS, " ").trim();
}

/** Removes secrets, then cuts; never halves a surrogate pair and ends a cut with an ellipsis. */
function finalizeField(
  plain: string,
  max: number,
): { text: string; cut: boolean } {
  const redacted = redactSecrets(plain);
  if (redacted.length <= max) return { text: redacted, cut: false };
  const code = redacted.charCodeAt(max - 1);
  const cutLength = code >= 0xd800 && code <= 0xdbff ? max - 1 : max;
  return { text: redacted.slice(0, cutLength) + "…", cut: true };
}

function formKey(rawName: string, position: number): string {
  if (SAFE_KEY.test(rawName) && redactSecrets(rawName) === rawName) {
    return rawName;
  }
  return `field-${position}`;
}

// ---------------------------------------------------------------------------
// Questions in progress, before answers and limits are applied.
// ---------------------------------------------------------------------------

type OptionDraft = {
  label: string;
  /** The text an answer map compares with. */
  value: string;
  preselected: boolean | null;
  recommended: boolean;
  chosen: boolean;
};
function optionDraft(
  label: string,
  value: string,
  preselected: boolean | null,
): OptionDraft {
  return {
    label,
    value,
    preselected,
    recommended: RECOMMENDED_WORD.test(label),
    chosen: false,
  };
}

type QuestionDraft = {
  rawName: string;
  key: string;
  question: string;
  options: OptionDraft[];
  typed: string | null;
  password: boolean;
  shortened: boolean;
  card: boolean;
};

type FieldKind = "radio" | "checkbox" | "select" | "text" | "textarea" | "card";

type Field = {
  index: number;
  kind: FieldKind;
  name: string;
  /** Nearest ancestor `<label>`, or -1. */
  label: number;
  /** Legend of the innermost ancestor fieldset that has one, or -1. */
  legend: number;
  /** Nearest ancestor `<booldeck>`, or -1. */
  deck: number;
};

const INPUT_SKIP_TYPES = new Set("hidden submit button reset image".split(" "));
const FIELD_TAGS = new Set("input select textarea card".split(" "));

function firstLegend(nodes: HtmlNode[], fieldset: number): number {
  const children = nodes[fieldset].children;
  for (const child of children) {
    if (nodes[child].name === "legend") return child;
  }
  return -1;
}

function collectFields(nodes: HtmlNode[]): Field[] {
  const count = nodes.length;
  const labelOf = new Int32Array(count).fill(-1);
  const legendOf = new Int32Array(count).fill(-1);
  const cardOf = new Int32Array(count).fill(-1);
  const deckOf = new Int32Array(count).fill(-1);
  const labelsByFor = new Map<string, number>();
  const fields: Field[] = [];
  for (let index = 1; index < count; index += 1) {
    if (nodes[index].name !== "label") continue;
    const target = nodes[index].attrs?.get("for");
    if (target !== undefined && target !== "" && !labelsByFor.has(target)) {
      labelsByFor.set(target, index);
    }
  }
  for (let index = 1; index < count; index += 1) {
    const node = nodes[index];
    const parent = node.parent;
    labelOf[index] = node.name === "label" ? index : labelOf[parent];
    cardOf[index] = node.name === "card" ? index : cardOf[parent];
    deckOf[index] = node.name === "booldeck" ? index : deckOf[parent];
    const first = node.name === "fieldset" ? firstLegend(nodes, index) : -1;
    legendOf[index] =
      first !== -1 ? first : node.name === "legend" ? index : legendOf[parent];
    if (!FIELD_TAGS.has(node.name)) continue;
    const name = node.attrs?.get("name") ?? "";
    if (name.trim() === "") continue;
    const isCard = node.name === "card";
    if (cardOf[parent] !== -1) continue;
    let kind: FieldKind;
    let label = -1;
    let legend = -1;
    let deck = -1;
    if (isCard) {
      kind = "card";
      deck = deckOf[parent];
    } else {
      if (node.name === "select") kind = "select";
      else if (node.name === "textarea") kind = "textarea";
      else {
        const type = (node.attrs?.get("type") ?? "text").trim().toLowerCase();
        if (INPUT_SKIP_TYPES.has(type)) continue;
        kind = type === "radio" || type === "checkbox" ? type : "text";
      }
      label = labelOf[parent];
      if (kind === "select" && label === -1) {
        const id = node.attrs?.get("id");
        if (id !== undefined) label = labelsByFor.get(id) ?? -1;
      }
      legend = legendOf[parent];
    }
    fields.push({ index, kind, name, label, legend, deck });
  }
  return fields;
}

function groupedFields(fields: Field[]): {
  groups: Field[][];
  capped: boolean;
} {
  const groups = new Map<string, Field[]>();
  let capped = false;
  for (const field of fields) {
    const group = groups.get(field.name);
    if (group !== undefined) {
      group.push(field);
    } else if (groups.size < MAX_FORM_QUESTIONS) {
      groups.set(field.name, [field]);
    } else {
      capped = true;
    }
  }
  return { groups: [...groups.values()], capped };
}

function cleanNodeText(
  nodes: HtmlNode[],
  index: number,
  cache: Map<number, string>,
): string {
  const cached = cache.get(index);
  if (cached !== undefined) return cached;
  const text = cleanPlain(renderText(nodes, index, LABEL_SKIP));
  cache.set(index, text);
  return text;
}

function labelOfField(
  nodes: HtmlNode[],
  field: Field,
  cleanedLabels: Map<number, string>,
): string {
  return field.label === -1
    ? ""
    : cleanNodeText(nodes, field.label, cleanedLabels);
}

function selectOptions(nodes: HtmlNode[], select: number): number[] {
  const options: number[] = [];
  for (const index of descendants(nodes, select)) {
    if (index >= 0 && nodes[index].name === "option") options.push(index);
  }
  return options;
}

function draftFromGroup(
  nodes: HtmlNode[],
  group: Field[],
  position: number,
  card: boolean,
  cleanedLabels: Map<number, string>,
): QuestionDraft {
  const rawName = group[0].name;
  const key = formKey(rawName, position);
  if (card) {
    const node = nodes[group[0].index];
    const deck = group[0].deck === -1 ? null : nodes[group[0].deck];
    const question = cardQuestion(nodes, group[0].index) || key;
    const yesLabel =
      cleanPlain(node.attrs?.get("yes") ?? deck?.attrs?.get("yes") ?? "Yes") ||
      "Yes";
    const noLabel =
      cleanPlain(node.attrs?.get("no") ?? deck?.attrs?.get("no") ?? "No") ||
      "No";
    return {
      rawName,
      key,
      question,
      options: [
        optionDraft(yesLabel, "true", false),
        optionDraft(noLabel, "false", false),
      ],
      typed: null,
      password: false,
      shortened: false,
      card: true,
    };
  }

  const singleCheckbox = group.length === 1 && group[0].kind === "checkbox";
  const choice = group.find(
    (field) =>
      field.kind === "radio" ||
      field.kind === "checkbox" ||
      field.kind === "select",
  );
  const textField = group.find(
    (field) => field.kind === "text" || field.kind === "textarea",
  );
  let question = "";
  if (choice?.kind === "select") {
    question = labelOfField(nodes, choice, cleanedLabels);
    if (question === "" && choice.legend !== -1) {
      question = cleanNodeText(nodes, choice.legend, cleanedLabels);
    }
  } else if (choice !== undefined) {
    if (choice.legend !== -1) {
      question = cleanNodeText(nodes, choice.legend, cleanedLabels);
    }
    if (question === "" && singleCheckbox) {
      question = labelOfField(nodes, choice, cleanedLabels);
    }
  } else if (textField !== undefined) {
    question = labelOfField(nodes, textField, cleanedLabels);
    if (question === "" && textField.legend !== -1) {
      question = cleanNodeText(nodes, textField.legend, cleanedLabels);
    }
  }
  if (question === "") question = key;

  const options: OptionDraft[] = [];
  let password = false;
  for (const field of group) {
    if (field.kind === "text" || field.kind === "textarea") {
      const type = decodeEntities(nodes[field.index].attrs?.get("type") ?? "")
        .trim()
        .toLowerCase();
      if (type === "password") password = true;
      continue;
    }
    if (field.kind === "select") {
      for (const optionIndex of selectOptions(nodes, field.index)) {
        const optionNode = nodes[optionIndex];
        const valueAttr = optionNode.attrs?.get("value");
        const label = cleanPlain(renderText(nodes, optionIndex, null));
        const optionsValue = valueAttr ?? label;
        const display = label || cleanPlain(valueAttr ?? "");
        options.push(
          optionDraft(
            display,
            decodeEntities(optionsValue),
            optionNode.attrs?.has("selected") === true,
          ),
        );
      }
      continue;
    }
    const valueAttr = nodes[field.index].attrs?.get("value");
    const rawValue = valueAttr ?? "on";
    const label =
      singleCheckbox && field.legend === -1
        ? "Yes"
        : labelOfField(nodes, field, cleanedLabels) ||
          cleanPlain(valueAttr ?? "");
    options.push(
      optionDraft(
        label,
        decodeEntities(rawValue),
        nodes[field.index].attrs?.has("checked") === true,
      ),
    );
  }

  return {
    rawName,
    key,
    question,
    options,
    typed: null,
    password,
    shortened: false,
    card: false,
  };
}

/** The card's first text block, else the alt of its first picture. */
function cardQuestion(nodes: HtmlNode[], card: number): string {
  type CloseEvent = {
    index: number;
    kind: "candidate" | "skip" | "block";
  };
  const stack: Array<number | CloseEvent> = [];
  for (let index = nodes[card].children.length - 1; index >= 0; index -= 1) {
    stack.push(nodes[card].children[index]);
  }
  let candidate = -1;
  let skipped = 0;
  const text: string[] = [];
  let skippedText = "";
  let alt: string | null = null;
  while (stack.length > 0) {
    const event = stack.pop();
    if (event === undefined) continue;
    if (typeof event !== "number") {
      if (event.kind === "skip") {
        skipped -= 1;
      } else if (event.kind === "block" && skipped === 0) {
        text.push(" ");
      } else {
        const question = cleanPlain(text.join(""));
        if (question !== "") return question;
        if (skippedText !== "") return skippedText;
        candidate = -1;
        text.length = 0;
        skippedText = "";
      }
      continue;
    }
    const node = nodes[event];
    if (candidate === -1) {
      if (node.name === "#text") {
        const plain = cleanPlain(node.text);
        if (plain !== "") return plain;
      } else if (node.name === "img") {
        if (alt === null) alt = cleanPlain(node.attrs?.get("alt") ?? "");
      } else if (CARD_TEXT_BLOCKS.has(node.name)) {
        candidate = event;
        stack.push({ index: event, kind: "candidate" });
      }
    } else {
      if (LABEL_SKIP.has(node.name)) {
        skipped += 1;
        stack.push({ index: event, kind: "skip" });
      } else if (skipped > 0) {
        if (node.name === "#text" && skippedText === "") {
          skippedText = cleanPlain(node.text);
        } else if (node.name === "img" && alt === null) {
          alt = cleanPlain(node.attrs?.get("alt") ?? "");
        }
      } else if (node.name === "#text") {
        text.push(node.text);
      } else if (node.name === "img") {
        const imageAlt = node.attrs?.get("alt");
        if (alt === null) alt = cleanPlain(imageAlt ?? "");
        if (imageAlt !== undefined) text.push(imageAlt);
      } else if (BLOCK_TAGS.has(node.name)) {
        text.push(" ");
        stack.push({ index: event, kind: "block" });
      }
    }
    for (let child = node.children.length - 1; child >= 0; child -= 1) {
      stack.push(node.children[child]);
    }
  }
  return alt ?? "";
}

function layoutAQuestions(nodes: HtmlNode[]): QuestionDraft[] {
  const grouped = groupedFields(collectFields(nodes));
  const drafts: QuestionDraft[] = [];
  const cleanedLabels = new Map<number, string>();
  for (let position = 0; position < grouped.groups.length; position += 1) {
    const group = grouped.groups[position];
    drafts.push(
      draftFromGroup(
        nodes,
        group,
        position + 1,
        group[0].kind === "card",
        cleanedLabels,
      ),
    );
  }
  if (grouped.capped) drafts[drafts.length - 1].shortened = true;
  return drafts;
}

function layoutBQuestions(entries: unknown[]): QuestionDraft[] | null {
  const drafts: QuestionDraft[] = [];
  const keptEntries = entries.slice(0, MAX_FORM_QUESTIONS);
  for (let position = 0; position < keptEntries.length; position += 1) {
    const entry = keptEntries[position];
    if (!isObject(entry)) return null;
    const questionText =
      typeof entry.question === "string" ? cleanPlainText(entry.question) : "";
    if (questionText === "") return null;
    const id = typeof entry.id === "string" ? entry.id : "";
    const recommendedIndex =
      typeof entry.recommended === "number" ? entry.recommended : -1;
    const rawOptions = Array.isArray(entry.options) ? entry.options : [];
    const options: OptionDraft[] = [];
    for (let index = 0; index < rawOptions.length; index += 1) {
      const raw = rawOptions[index];
      if (!isObject(raw)) continue; // other fields of an option are ignored
      const label =
        typeof raw.label === "string" ? cleanPlainText(raw.label) : "";
      const option = optionDraft(label, label, null);
      if (index === recommendedIndex) {
        option.recommended = true;
      }
      options.push(option);
    }
    drafts.push({
      rawName: id,
      key: formKey(id, position + 1),
      question: questionText,
      options,
      typed: null,
      password: false,
      shortened: false,
      card: false,
    });
  }
  if (entries.length > MAX_FORM_QUESTIONS) {
    drafts[drafts.length - 1].shortened = true;
  }
  return drafts;
}

// ---------------------------------------------------------------------------
// Answers: a map, structured answers, one selected label, typed text, lines.
// ---------------------------------------------------------------------------

function isPrimitiveAnswer(value: unknown): boolean {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  );
}

function isReadableAnswer(value: unknown): boolean {
  return (
    isPrimitiveAnswer(value) ||
    (Array.isArray(value) && value.every(isPrimitiveAnswer))
  );
}

function answerText(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return null;
}

/** Position of the `}` that closes the object at `start`, or -1. */
function objectEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function readMapAnswer(text: string): Record<string, unknown> | null {
  const prefix = text.startsWith(MAP_PREFIX)
    ? MAP_PREFIX
    : text.startsWith(TIMEOUT_PREFIX)
      ? TIMEOUT_PREFIX
      : null;
  if (prefix === null) return null;
  let cursor = prefix.length;
  while (cursor < text.length && isSpaceCode(text.charCodeAt(cursor))) {
    cursor += 1;
  }
  if (text[cursor] !== "{") return null;
  const end = objectEnd(text, cursor);
  if (end === -1) return null;
  try {
    const parsed: unknown = JSON.parse(text.slice(cursor, end + 1));
    return isObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

type OptionMatchQueue = { options: OptionDraft[]; next: number };

function optionMatchIndex(
  options: OptionDraft[],
  keyFor: (option: OptionDraft) => string,
): Map<string, OptionMatchQueue> {
  const index = new Map<string, OptionMatchQueue>();
  for (const option of options) {
    const key = cleanPlainText(keyFor(option));
    const queue = index.get(key);
    if (queue === undefined) index.set(key, { options: [option], next: 0 });
    else queue.options.push(option);
  }
  return index;
}

function chooseOption(
  index: Map<string, OptionMatchQueue>,
  key: string,
): boolean {
  const queue = index.get(key);
  if (queue === undefined) return false;
  while (
    queue.next < queue.options.length &&
    queue.options[queue.next].chosen
  ) {
    queue.next += 1;
  }
  const option = queue.options[queue.next];
  if (option !== undefined) {
    option.chosen = true;
    queue.next += 1;
  }
  return true;
}

function exactOptionValueIndex(
  options: OptionDraft[],
): Map<string, OptionMatchQueue> {
  const index = new Map<string, OptionMatchQueue>();
  for (const option of options) {
    const queue = index.get(option.value);
    if (queue === undefined) {
      index.set(option.value, { options: [option], next: 0 });
    } else {
      queue.options.push(option);
    }
  }
  return index;
}

function applyMap(
  questions: QuestionDraft[],
  answers: Record<string, unknown>,
): Set<string> {
  const unsupported = new Set<string>();
  for (const question of questions) {
    if (!Object.prototype.hasOwnProperty.call(answers, question.rawName)) {
      continue;
    }
    const raw = answers[question.rawName];
    if (!isReadableAnswer(raw)) {
      unsupported.add(question.rawName);
      continue;
    }
    const values = Array.isArray(raw) ? raw : [raw];
    const typed: string[] = [];
    const exactValues = exactOptionValueIndex(question.options);
    const optionsByValue = optionMatchIndex(
      question.options,
      (option) => option.value,
    );
    const optionsByLabel = optionMatchIndex(
      question.options,
      (option) => option.label,
    );
    for (const value of values) {
      const text = answerText(value);
      if (text === null || chooseOption(exactValues, text)) continue;
      const plain = cleanPlainText(text);
      const normalizedMatch =
        chooseOption(optionsByValue, plain) ||
        chooseOption(optionsByLabel, plain);
      const decoded = cleanPlainText(decodeEntities(plain));
      const decodedMatch =
        normalizedMatch ||
        (decoded !== plain &&
          (chooseOption(optionsByValue, decoded) ||
            chooseOption(optionsByLabel, decoded)));
      if (!decodedMatch) typed.push(plain);
    }
    question.typed = typed.filter((text) => text !== "").join(", ");
  }
  return unsupported;
}

/** Matches labels in form order; each option is considered at most once. */
function applyLabelAnswer(
  question: QuestionDraft,
  answer: unknown,
  budget: { left: number },
  cleanedLabels: Map<QuestionDraft, string[]>,
): boolean | "limit" {
  const values = Array.isArray(answer) ? answer : [answer];
  const typed: string[] = [];
  let labels: string[] | undefined;
  let nextOption = 0;
  for (const value of values) {
    const raw = answerText(value);
    if (raw === null) continue;
    const text = cleanPlainText(raw);
    if (text === "") continue;
    let rest = text;
    const selected: number[] = [];
    let valid = true;
    while (rest !== "") {
      if (rest.startsWith("Other: ")) {
        typed.push(rest.slice("Other: ".length));
        break;
      }
      if (labels === undefined) {
        labels = cleanedLabels.get(question);
        if (labels === undefined) {
          labels = question.options.map((option) =>
            cleanPlainText(option.label),
          );
          cleanedLabels.set(question, labels);
        }
      }
      let match = -1;
      let matchLength = 0;
      for (let index = nextOption; index < labels.length; index += 1) {
        const label = labels[index];
        if (budget.left === 0) return "limit";
        budget.left -= 1;
        if (label === "") continue;
        if (
          label.length > matchLength &&
          (rest === label || rest.startsWith(`${label}, `))
        ) {
          match = index;
          matchLength = label.length;
        }
      }
      if (match === -1) {
        typed.push(text);
        valid = false;
        break;
      }
      selected.push(match);
      nextOption = match + 1;
      if (rest === labels[match]) break;
      rest = rest.slice(matchLength + 2);
    }
    if (valid) {
      for (const index of selected) question.options[index].chosen = true;
    }
  }
  if (typed.length > 0) {
    question.typed = typed
      .map(cleanPlainText)
      .filter((text) => text !== "")
      .join(", ");
  }
  return true;
}

function applyStructured(
  questions: QuestionDraft[],
  answers: unknown[],
  budget: { left: number },
  cleanedLabels: Map<QuestionDraft, string[]>,
  requiredNames: Set<string> | null = null,
): boolean | "limit" {
  const found = new Set<string>();
  for (const item of answers) {
    if (!isObject(item) || typeof item.name !== "string") continue;
    if (requiredNames !== null && !requiredNames.has(item.name)) continue;
    const question = questions.find((draft) => draft.rawName === item.name);
    if (question === undefined || item.answer === undefined) continue;
    found.add(item.name);
    if (!isReadableAnswer(item.answer)) return false;
  }
  if (
    requiredNames !== null &&
    [...requiredNames].some((name) => !found.has(name))
  ) {
    return false;
  }
  for (const item of answers) {
    if (!isObject(item) || typeof item.name !== "string") continue;
    if (requiredNames !== null && !requiredNames.has(item.name)) continue;
    const question = questions.find((draft) => draft.rawName === item.name);
    if (question !== undefined && item.answer !== undefined) {
      if (
        applyLabelAnswer(question, item.answer, budget, cleanedLabels) ===
        "limit"
      ) {
        return "limit";
      }
    }
  }
  return true;
}

function afterPrefix(text: string, prefix: string): string | null {
  return text.startsWith(prefix) ? text.slice(prefix.length).trim() : null;
}

function applyLineValue(
  question: QuestionDraft,
  value: string,
  budget: { left: number },
  cleanedLabels: Map<QuestionDraft, string[]>,
): boolean | "limit" {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    question.typed = cleanPlainText(trimmed.slice(1, -1));
    return true;
  }
  const answer =
    trimmed.startsWith("[") && trimmed.endsWith("]")
      ? trimmed.slice(1, -1)
      : trimmed;
  return applyLabelAnswer(question, answer, budget, cleanedLabels);
}

function applyLines(
  questions: QuestionDraft[],
  text: string,
  budget: { left: number },
  cleanedLabels: Map<QuestionDraft, string[]>,
): boolean | "limit" {
  if (!text.startsWith(MAP_PREFIX)) return false;
  const known = questions.filter((question) => question.rawName !== "");
  const entries: Array<{ question: QuestionDraft; value: string }> = [];
  let current: QuestionDraft | null = null;
  let lines: string[] = [];
  const flush = (): void => {
    if (current === null) return;
    entries.push({ question: current, value: lines.join(" ").trim() });
    current = null;
    lines = [];
  };
  for (const line of text.slice(MAP_PREFIX.length).split("\n")) {
    const match = known.find((question) =>
      line.startsWith(`${question.rawName}: `),
    );
    if (match !== undefined) {
      flush();
      current = match;
      lines = [line.slice(match.rawName.length + 2)];
      continue;
    }
    if (current !== null) lines.push(line);
  }
  flush();

  for (const entry of entries) {
    if (
      applyLineValue(entry.question, entry.value, budget, cleanedLabels) ===
      "limit"
    ) {
      return "limit";
    }
  }
  return entries.length > 0;
}

function applyAnswers(
  questions: QuestionDraft[],
  result: { content: unknown; details: unknown } | null,
  text: string,
  layoutB: boolean,
): boolean | "limit" {
  const map = readMapAnswer(text);
  const details =
    result !== null && isObject(result.details) ? result.details : null;
  const structured =
    details !== null && Array.isArray(details.answers) ? details.answers : null;
  const budget = { left: MAX_LABEL_COMPARISONS };
  const cleanedLabels = new Map<QuestionDraft, string[]>();
  if (map !== null) {
    const unsupported = applyMap(questions, map);
    if (unsupported.size === 0) return true;
    if (structured === null) return false;
    return applyStructured(
      questions,
      structured,
      budget,
      cleanedLabels,
      unsupported,
    );
  }
  if (structured !== null) {
    return applyStructured(questions, structured, budget, cleanedLabels);
  }
  if (!layoutB) return false;
  if (questions.length === 1) {
    const selected = afterPrefix(text, SELECTED_PREFIX);
    if (selected !== null) {
      return applyLabelAnswer(questions[0], selected, budget, cleanedLabels);
    }
    const custom = afterPrefix(text, CUSTOM_INPUT_PREFIX);
    if (custom !== null) {
      questions[0].typed = cleanPlainText(custom);
      return true;
    }
  }
  return applyLines(questions, text, budget, cleanedLabels);
}

function resultTextOf(
  result: { content: unknown; details: unknown } | null,
): string {
  if (result === null) return "";
  const content = result.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const part of content) {
    if (isObject(part) && typeof part.text === "string") parts.push(part.text);
  }
  return parts.join("\n");
}

// ---------------------------------------------------------------------------
// Limits and output.
// ---------------------------------------------------------------------------

function keepOptions(options: OptionDraft[]): OptionDraft[] {
  if (options.length <= MAX_QUESTION_OPTIONS) return options;
  const keep = new Set<number>();
  const priority: number[] = [];
  const add = (index: number): void => {
    if (keep.size >= MAX_QUESTION_OPTIONS || keep.has(index)) return;
    keep.add(index);
    priority.push(index);
  };
  for (let index = 0; index < options.length; index += 1) {
    if (options[index].chosen) add(index);
  }
  for (let index = 0; index < options.length; index += 1) {
    if (options[index].preselected && !options[index].chosen) add(index);
  }
  for (let index = 0; index < options.length; index += 1) add(index);

  const differs = (option: OptionDraft): boolean =>
    option.chosen !== (option.preselected === true);
  if (
    !priority.some((index) => differs(options[index])) &&
    options.some((option) => differs(option))
  ) {
    const difference = options.findIndex(
      (option, index) => differs(option) && !keep.has(index),
    );
    let replacement = -1;
    const chosenCount = priority.filter(
      (index) => options[index].chosen,
    ).length;
    for (let index = priority.length - 1; index >= 0; index -= 1) {
      if (!options[priority[index]].chosen || chosenCount > 1) {
        replacement = priority[index];
        break;
      }
    }
    if (difference >= 0 && replacement >= 0) {
      keep.delete(replacement);
      keep.add(difference);
    }
  }
  return options.filter((_, index) => keep.has(index));
}

function finalizeQuestions(drafts: QuestionDraft[]): FormQuestion[] {
  const questions: FormQuestion[] = [];
  for (let position = 0; position < drafts.length; position += 1) {
    const draft = drafts[position];
    const questionText = finalizeField(draft.question, MAX_QUESTION_CHARS);
    let shortened = draft.shortened || questionText.cut;
    let typed: string | null = null;
    if (draft.typed !== null) {
      const value = finalizeField(
        cleanPlainText(draft.typed),
        MAX_QUESTION_CHARS,
      );
      if (value.text !== "") {
        typed = draft.password ? "[redacted]" : value.text;
        shortened = shortened || value.cut;
      }
    }
    const keptOptions = keepOptions(draft.options);
    if (keptOptions.length !== draft.options.length) shortened = true;
    const options = keptOptions.map((option) => {
      const label = finalizeField(option.label, MAX_OPTION_LABEL_CHARS);
      shortened = shortened || label.cut;
      return {
        label: label.text,
        preselected: option.preselected,
        recommended: option.recommended,
        chosen: option.chosen,
      };
    });
    questions.push({
      key: draft.key,
      question: questionText.text,
      options,
      typed,
      shortened,
    });
  }
  return questions;
}

function jsonLength(value: unknown): number {
  try {
    return JSON.stringify(value)?.length ?? 0;
  } catch {
    return 0;
  }
}

/**
 * Reads one question form. `answered` is false for a cancelled or unreadable
 * form: its result is then never looked at.
 */
export function readQuestionForm(
  raw: RawQuestionForm,
  answered: boolean,
): FormReading {
  const args = raw.args;
  if (!isObject(args)) return { text: "unreadable" };
  const html = typeof args.html === "string" ? args.html : null;
  const list = Array.isArray(args.questions) ? args.questions : null;
  if (html === null && list === null) return { text: "unreadable" };
  if (html !== null && html.length > MAX_FORM_INPUT_CHARS) {
    return { text: "limit" };
  }
  if (list !== null && jsonLength(list) > MAX_FORM_INPUT_CHARS) {
    return { text: "limit" };
  }
  if (
    answered &&
    isObject(raw.result?.details) &&
    Array.isArray(raw.result.details.answers) &&
    jsonLength(raw.result.details.answers) > MAX_FORM_INPUT_CHARS
  ) {
    return { text: "limit" };
  }
  const text = answered ? resultTextOf(raw.result) : "";
  if (text.length > MAX_FORM_INPUT_CHARS) return { text: "limit" };

  const nodes = html === null ? [] : parseHtml(html);
  let drafts: QuestionDraft[] | null;
  if (html !== null) {
    drafts = layoutAQuestions(nodes);
  } else {
    drafts = layoutBQuestions(list as unknown[]);
  }
  if (drafts === null || drafts.length === 0) return { text: "unreadable" };
  if (
    drafts.some(
      (question) => question.options.length > MAX_FORM_OPTIONS_PER_QUESTION,
    )
  ) {
    return { text: "limit" };
  }
  if (answered) {
    const answerResult = applyAnswers(drafts, raw.result, text, html === null);
    if (answerResult === "limit") return { text: "limit" };
    if (!answerResult) return { text: "unreadable" };
  }
  return {
    text: "included",
    questions: finalizeQuestions(drafts),
  };
}
