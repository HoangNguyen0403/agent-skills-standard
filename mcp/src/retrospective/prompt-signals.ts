export type PromptSignalReason =
  | "needs-consent"
  | "started-before-30-november"
  | "unknown-notice"
  | "host-not-supported"
  | "no-records";

export type PromptCounts =
  | {
      state: "measured";
      typedPrompts: number;
      goAheadPrompts: number;
      corrections: number;
    }
  | {
      state: "not-measured";
      reason: PromptSignalReason;
      typedPrompts: null;
      goAheadPrompts: null;
      corrections: null;
    };

type FinishCounts =
  | {
      state: "measured";
      passed: number;
      reminded: number;
      notVerified: number;
      last: "passed" | "reminded" | "not_verified";
    }
  | {
      state: "not-measured";
      reason: PromptSignalReason;
      passed: null;
      reminded: null;
      notVerified: null;
      last: null;
    };

export type PromptSignals = {
  prompts: PromptCounts;
  finishChecks: FinishCounts;
};
export function notMeasuredPromptSignals(
  reason: PromptSignalReason,
): PromptSignals {
  return {
    prompts: notMeasuredPromptCounts(reason),
    finishChecks: {
      state: "not-measured",
      reason,
      passed: null,
      reminded: null,
      notVerified: null,
      last: null,
    },
  };
}

export function noFinishRecords(): FinishCounts {
  return {
    state: "not-measured",
    reason: "no-records",
    passed: null,
    reminded: null,
    notVerified: null,
    last: null,
  };
}

export function notMeasuredPromptCounts(
  reason: PromptSignalReason,
): PromptCounts {
  return {
    state: "not-measured",
    reason,
    typedPrompts: null,
    goAheadPrompts: null,
    corrections: null,
  };
}

const GO_AHEAD_PHRASES = [
  "continue",
  "proceed",
  "go ahead",
  "carry on",
  "keep going",
  "resume",
  "do it",
  "do them",
  "do the next",
  "do the rest",
  "approve",
  "approved",
  "what's next",
  "what next",
  "next step",
] as const;

const CONFIRMATION_WORDS: Record<string, true> = {
  yes: true,
  yep: true,
  ok: true,
  okay: true,
  sure: true,
  go: true,
  agreed: true,
  agree: true,
  confirmed: true,
  confirm: true,
  yeah: true,
  yup: true,
};
const FILLER_WORDS: Record<string, true> = {
  please: true,
  thanks: true,
  thank: true,
  you: true,
  the: true,
  it: true,
  that: true,
  this: true,
  do: true,
  "let's": true,
};
const CORRECTION_PATTERNS = [
  /\bthat['’]s wrong\b/i,
  /\bnot correct\b/i,
  /\bnot what i\b/i,
  /\byou (?:missed|forgot|ignored|didn['’]t|should have)\b/i,
  /\bstill\s+(?:not|broken|failing|get|ask)\b/i,
  /\bdoesn['’]t work\b/i,
  /\bnot working\b/i,
  /\bwhy\b(?!\s+not\b).{0,80}\b(?:not|still)\b/i,
  /\bi said\b/i,
  /\bas i said\b/i,
  /\bi already asked\b/i,
  /\bundo that\b/i,
  /\brevert this\b/i,
  /^\s*no\s*,/i,
  /\bdon['’]t do that\b/i,
  /\b(?:stupid|useless|wtf)\b/i,
] as const;

const PART_TAG =
  /<paseo-message\s+kind="([^"]+)"\s+[^>]*?length="(\d+)"\s*\/>$/;
const TERMINAL_PART_TAG = /<paseo-message\b[^>]*\/>$/;
const KNOWN_KINDS: Record<string, true> = {
  "user-message": true,
  "agent-message": true,
  "agent-notification": true,
  schedule: true,
  "change-request-update": true,
};
const AGENT_PREFIXES = [
  "──── From: ",
  "[Orca: ",
  "You are working inside Orca, a multi-agent IDE",
] as const;
const SYSTEM_PREFIXES = [
  "<system-notice",
  "<system-reminder",
  "<chat-history-summary",
  "<paseo-system",
] as const;

const AGENT_MESSAGE_KIND = /\bkind="(?:agent-notification|agent-message)"/;

/**
 * True when a row is an agent-delivered message rather than a typed prompt:
 * its final paseo-message tag (self-closing or closing) names an agent kind.
 * A tag mentioned mid-body, or a trailing user-message part, stays typed.
 */
export function isAgentDeliveredPromptText(text: string): boolean {
  const trimmed = text.trimEnd();
  if (trimmed.endsWith("</paseo-message>")) {
    const opening = trimmed.lastIndexOf("<paseo-message");
    if (opening === -1) return false;
    return AGENT_MESSAGE_KIND.test(trimmed.slice(opening));
  }
  const selfClosing = /<paseo-message\b[^>]*\/>$/.exec(trimmed);
  return selfClosing !== null && AGENT_MESSAGE_KIND.test(selfClosing[0]);
}

function normalizePrompt(text: string): string {
  return text.replaceAll("’", "'").trim().toLowerCase();
}

function matchesGoAheadPhrase(text: string): boolean {
  const phrasePattern = GO_AHEAD_PHRASES.map((phrase) =>
    phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll(" ", "\\s+"),
  ).join("|");
  const unnegated = text
    .replace(
      new RegExp(
        `\\b(?:don't|do\\s+not|not|never)\\s+(?:${phrasePattern})\\b`,
        "gi",
      ),
      " ",
    )
    .replace(
      /\b(?:don't|do\s+not|not|never)\s+(?:do|as|like)\b.{0,40}\b(?:suggested|recommended)\b/gi,
      " ",
    );
  return (
    GO_AHEAD_PHRASES.some((phrase) =>
      new RegExp(`\\b${phrase.replaceAll(" ", "\\s+")}\\b`, "i").test(
        unnegated,
      ),
    ) ||
    /\b(?:do|as|like)\b.{0,40}\b(?:suggested|recommended)\b/i.test(unnegated)
  );
}

export function isGoAheadPrompt(text: string): boolean {
  const normalized = normalizePrompt(text);
  if (normalized.length === 0 || normalized.split(/\s+/).length > 12)
    return false;

  const isQuestion =
    normalized.endsWith("?") ||
    /^(?:how|why|what|when|where|who|which|does|did|is|are|should)\b/i.test(
      normalized,
    );
  const nextStepQuestion =
    /\b(?:what's\s+next|what\s+next|what's\s+(?:(?:the|our|my)\s+)?next\s+steps?|what\s+(?:is|are)\s+(?:(?:the|our|my)\s+)?next\s+steps?)\s*\??$/i.test(
      normalized,
    ) ||
    /^(?:(?:so|and|ok|okay|then|now|the|our|my)\s+){0,2}next\s+steps?\s*\??$/i.test(
      normalized,
    );
  if (isQuestion && nextStepQuestion) return true;
  if (/^(?:can|could|would) you (?:please )?/i.test(normalized)) {
    const request = normalized
      .replace(/^(?:can|could|would) you (?:please )?/i, "")
      .replace(/[?.!]+$/, "");
    return (
      GO_AHEAD_PHRASES.some(
        (phrase) =>
          request.startsWith(phrase) &&
          (request.length === phrase.length ||
            /\s/.test(request[phrase.length])),
      ) ||
      /^(?:do|as|like)\b.{0,40}\b(?:suggested|recommended)\b/i.test(request)
    );
  }
  if (isQuestion) return false;
  if (matchesGoAheadPhrase(normalized)) return true;
  const words = normalized
    .replace(/[.!?,]+/g, " ")
    .trim()
    .split(/\s+/);
  return (
    words.some((word) => Object.hasOwn(CONFIRMATION_WORDS, word)) &&
    words.every(
      (word) =>
        Object.hasOwn(CONFIRMATION_WORDS, word) ||
        Object.hasOwn(FILLER_WORDS, word),
    )
  );
}

export function isCorrectionPrompt(text: string): boolean {
  const normalized = text.replaceAll("’", "'").trim();
  return (
    normalized.length <= 600 &&
    !isGoAheadPrompt(normalized) &&
    CORRECTION_PATTERNS.some((pattern) => pattern.test(normalized))
  );
}

type PartResult = { kind: string; body: string };

function parseTaggedParts(text: string): PartResult[] | null {
  const parts: PartResult[] = [];
  let cursor = text.length;
  while (cursor > 0) {
    const tag = PART_TAG.exec(text.slice(0, cursor));
    if (tag === null || tag.index === undefined) return null;
    const separatorStart = tag.index - 2;
    if (separatorStart < 0 || text.slice(separatorStart, tag.index) !== "\n\n")
      return null;
    const bodyEnd = separatorStart;
    const bodyStart = bodyEnd - Number(tag[2]);
    if (bodyStart < 0) return null;
    const body = text.slice(bodyStart, bodyEnd);
    const previousBoundary =
      bodyStart === 0 || text.slice(bodyStart - 2, bodyStart) === "\n\n";
    if (!previousBoundary) return null;
    parts.push({ kind: tag[1], body });
    cursor = bodyStart === 0 ? 0 : bodyStart - 2;
  }
  return parts;
}

function textParts(content: unknown): string[] {
  if (typeof content === "string") return [content];
  if (!Array.isArray(content)) return [];
  return content.flatMap((part) =>
    typeof part === "object" &&
    part !== null &&
    "type" in part &&
    part.type === "text" &&
    "text" in part &&
    typeof part.text === "string"
      ? [part.text]
      : [],
  );
}

function classifyMessage(message: unknown): PromptCounts {
  if (
    typeof message !== "object" ||
    message === null ||
    !("content" in message)
  ) {
    return notMeasuredPromptCounts("unknown-notice");
  }
  const texts = textParts(message.content);
  if (texts.length === 0) {
    const imageOnly =
      Array.isArray(message.content) &&
      message.content.some(
        (part) =>
          typeof part === "object" &&
          part !== null &&
          "type" in part &&
          part.type === "image",
      );
    return imageOnly
      ? {
          state: "measured",
          typedPrompts: 1,
          goAheadPrompts: 0,
          corrections: 0,
        }
      : notMeasuredPromptCounts("unknown-notice");
  }
  let typedPrompts = 0;
  let goAheadPrompts = 0;
  let corrections = 0;
  const text = texts.join("");
  if (isAgentDeliveredPromptText(text)) {
    return { state: "measured", typedPrompts, goAheadPrompts, corrections };
  }
  if (!TERMINAL_PART_TAG.test(text)) {
    if (SYSTEM_PREFIXES.some((prefix) => text.startsWith(prefix)))
      return { state: "measured", typedPrompts, goAheadPrompts, corrections };
    if (/^<[a-z]+-[a-z-]+\b/i.test(text))
      return notMeasuredPromptCounts("unknown-notice");
    if (AGENT_PREFIXES.some((prefix) => text.startsWith(prefix)))
      return { state: "measured", typedPrompts, goAheadPrompts, corrections };
    typedPrompts += 1;
    if (isGoAheadPrompt(text)) goAheadPrompts += 1;
    if (isCorrectionPrompt(text)) corrections += 1;
  } else {
    const parts = parseTaggedParts(text);
    if (
      parts === null ||
      parts.some((part) => !Object.hasOwn(KNOWN_KINDS, part.kind))
    ) {
      return notMeasuredPromptCounts("unknown-notice");
    }
    for (const part of parts) {
      if (part.kind !== "user-message") continue;
      typedPrompts += 1;
      if (isGoAheadPrompt(part.body)) goAheadPrompts += 1;
      if (isCorrectionPrompt(part.body)) corrections += 1;
    }
  }
  return { state: "measured", typedPrompts, goAheadPrompts, corrections };
}

export function countPromptSignals(messages: readonly unknown[]): PromptCounts {
  let typedPrompts = 0;
  let goAheadPrompts = 0;
  let corrections = 0;
  for (const message of messages) {
    const counts = classifyMessage(message);
    if (counts.state === "not-measured") return counts;
    typedPrompts += counts.typedPrompts;
    goAheadPrompts += counts.goAheadPrompts;
    corrections += counts.corrections;
  }
  return { state: "measured", typedPrompts, goAheadPrompts, corrections };
}
