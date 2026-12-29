import { describe, expect, it } from "vitest";
import type { QuestionFormStatus } from "../src/retrospective/question-forms";
import type { FormQuestion } from "../src/retrospective/question-text";
import {
  ATTEMPT_OVERLAP,
  GROUP_SIMILARITY,
  MAX_COMPARED_QUESTIONS,
  MIN_SHARED_WORDS,
  findQuestionRepeats,
  type AskedForm,
  type QuestionPlace,
  type QuestionRepeats,
} from "../src/retrospective/question-repeats";

type Given = {
  labels?: string[];
  chosen?: string[];
  typed?: string;
};

/** One question of a form. Every label is chosen unless `chosen` says which. */
function question(key: string, text: string, given: Given = {}): FormQuestion {
  const labels = given.labels ?? [];
  const chosen = given.chosen ?? labels;
  return {
    key,
    question: text,
    options: labels.map((label) => ({
      label,
      preselected: null,
      recommended: false,
      chosen: chosen.includes(label),
    })),
    typed: given.typed ?? null,
    shortened: false,
  };
}

function form(
  session: string,
  status: QuestionFormStatus,
  questions: FormQuestion[],
  sentByTimer = false,
): AskedForm {
  return sentByTimer
    ? { session, status, questions, sentByTimer }
    : { session, status, questions };
}

type Entry = {
  question: string;
  labels?: string[];
  chosen?: string[];
  typed?: string;
  session?: string;
  status?: QuestionFormStatus;
  sentByTimer?: boolean;
};

/** One answered question in its own form, in the given order. */
function formsOf(entries: readonly Entry[]): AskedForm[] {
  return entries.map((entry, index) =>
    form(
      entry.session ?? `s${index}`,
      entry.status ?? "answered",
      [
        question(`k${index}`, entry.question, {
          labels: entry.labels ?? entry.chosen ?? [],
          chosen: entry.chosen,
          typed: entry.typed,
        }),
      ],
      entry.sentByTimer ?? false,
    ),
  );
}

/** The wording each question is last asked with, in the order of the result. */
function lastTexts(
  result: QuestionRepeats,
  forms: readonly AskedForm[],
): string[] {
  const at = (place: QuestionPlace): string =>
    forms[place.form].questions[place.question].question;
  return result.questions.map((asked) => at(asked.last));
}

function groupTexts(
  result: QuestionRepeats,
  forms: readonly AskedForm[],
): string[][] {
  const at = (place: QuestionPlace): string =>
    forms[place.form].questions[place.question].question;
  return result.groups.map((group) =>
    group.questions.map((asked) => at(asked.last)),
  );
}

function attempts(result: QuestionRepeats): number[] {
  return result.questions.map((asked) => asked.attempts.length);
}

describe("findQuestionRepeats: attempts", () => {
  it("counts five cancelled forms and the answering form once, with six attempts (AC-027)", () => {
    const text = "Deploy the release?";
    const forms = [
      ...Array.from({ length: 5 }, () =>
        form("s", "cancelled", [question("deploy", text)]),
      ),
      form("s", "answered", [question("deploy", text, { labels: ["Yes"] })]),
    ];
    const result = findQuestionRepeats(forms);
    expect(attempts(result)).toEqual([6]);
    expect(result.questions[0].last).toEqual({ form: 5, question: 0 });
    expect(result.questions[0].attempts[0]).toEqual({ form: 0, question: 0 });
    expect(result.groups).toHaveLength(0);
  });

  it("keeps the same key with other wording as two questions (AC-028)", () => {
    const forms = [
      form("s", "cancelled", [question("deploy", "Deploy the release?")]),
      form("s", "answered", [question("deploy", "Rotate the database keys")]),
    ];
    const result = findQuestionRepeats(forms);
    expect(attempts(result)).toEqual([1, 1]);
    expect(lastTexts(result, forms)).toEqual([
      "Deploy the release?",
      "Rotate the database keys",
    ]);
  });

  it("gives three questions that all come back two attempts each (AC-029)", () => {
    const keys = ["deploy", "rotate", "budget"];
    const texts = [
      "Deploy the release?",
      "Rotate the keys",
      "Approve the budget",
    ];
    const first = keys.map((key, index) => question(key, texts[index]));
    const again = keys.map((key, index) =>
      question(key, texts[index], { chosen: ["Yes"] }),
    );
    const result = findQuestionRepeats([
      form("s", "cancelled", first),
      form("s", "answered", again),
    ]);
    expect(attempts(result)).toEqual([2, 2, 2]);
    expect(result.questions.map((asked) => asked.last.form)).toEqual([1, 1, 1]);
  });

  it("links only the parts of a form that come back", () => {
    const forms = [
      form("s", "cancelled", [
        question("deploy", "Deploy the release?"),
        question("rotate", "Rotate the keys"),
        question("budget", "Approve the budget"),
      ]),
      form("s", "answered", [question("deploy", "Deploy the release?")]),
    ];
    const result = findQuestionRepeats(forms);
    expect(attempts(result)).toEqual([1, 1, 2]);
    expect(lastTexts(result, forms)).toEqual([
      "Rotate the keys",
      "Approve the budget",
      "Deploy the release?",
    ]);
  });

  it("does not link across sessions", () => {
    const text = "Deploy the release?";
    const result = findQuestionRepeats([
      form("one", "cancelled", [question("deploy", text)]),
      form("two", "answered", [question("deploy", text)]),
    ]);
    expect(attempts(result)).toEqual([1, 1]);
  });

  it("does not link across keys", () => {
    const text = "Deploy the release?";
    const result = findQuestionRepeats([
      form("s", "cancelled", [question("deploy", text)]),
      form("s", "answered", [question("ship", text)]),
    ]);
    expect(attempts(result)).toEqual([1, 1]);
  });

  it("never starts a link from a form that is not cancelled", () => {
    const text = "Deploy the release?";
    const forms = [
      form("s", "answered", [question("deploy", text)]),
      form("s", "cancelled", [question("deploy", text)]),
      form("s", "answered", [question("deploy", text)]),
    ];
    const result = findQuestionRepeats(forms);
    expect(attempts(result)).toEqual([1, 2]);
    expect(result.questions.map((asked) => asked.last.form)).toEqual([0, 2]);
  });

  it("links the same short text", () => {
    const result = findQuestionRepeats([
      form("s", "cancelled", [question("deploy", "Go?")]),
      form("s", "answered", [question("deploy", "go")]),
    ]);
    expect(attempts(result)).toEqual([2]);
  });

  it("does not link another short text", () => {
    const result = findQuestionRepeats([
      form("s", "cancelled", [question("deploy", "Go?")]),
      form("s", "answered", [question("deploy", "Wait")]),
    ]);
    expect(attempts(result)).toEqual([1, 1]);
  });

  it("links the same question with the other apostrophe", () => {
    const result = findQuestionRepeats([
      form("s", "cancelled", [question("deploy", "Don't merge it yet?")]),
      form("s", "answered", [question("deploy", "Don’t merge it yet?")]),
    ]);
    expect(attempts(result)).toEqual([2]);
  });

  it("links the same question with the other apostrophe and no topic word", () => {
    const result = findQuestionRepeats([
      form("s", "cancelled", [question("deploy", "Don't?")]),
      form("s", "answered", [question("deploy", "Don’t?")]),
    ]);
    expect(attempts(result)).toEqual([2]);
  });

  it("leaves words under three characters out of the wording", () => {
    const result = findQuestionRepeats([
      form("s", "cancelled", [question("move", "Go now")]),
      form("s", "answered", [question("move", "Go later")]),
    ]);
    expect(attempts(result)).toEqual([1, 1]);
  });

  it("leaves common words out of the wording", () => {
    const forms = [
      form("s", "cancelled", [question("plan", "Is the plan up to the task")]),
      form("s", "answered", [
        question("plan", "Approve plan, budget and timeline"),
      ]),
    ];
    const result = findQuestionRepeats(forms);
    expect(attempts(result)).toEqual([2]);
  });

  it("compares only the next form of the session that asked the key", () => {
    const forms = [
      form("s", "cancelled", [question("deploy", "Deploy the release?")]),
      form("s", "cancelled", [question("deploy", "Rotate the keys")]),
      form("s", "answered", [question("deploy", "Deploy the release?")]),
    ];
    const result = findQuestionRepeats(forms);
    expect(attempts(result)).toEqual([1, 1, 1]);
  });

  it("does not link a question that the later form asked under another key", () => {
    const text = "Deploy the release?";
    const forms = [
      form("s", "cancelled", [question("deploy", text)]),
      form("s", "answered", [
        question("deploy", "Rotate the keys"),
        question("ship", text),
      ]),
    ];
    const result = findQuestionRepeats(forms);
    expect(attempts(result)).toEqual([1, 1, 1]);
  });

  it("takes the question with the highest overlap among the same key in one form", () => {
    const forms = [
      form("s", "cancelled", [question("deploy", "Deploy the release?")]),
      form("s", "answered", [
        question("deploy", "Rotate the keys"),
        question("deploy", "Deploy the release?"),
      ]),
    ];
    const result = findQuestionRepeats(forms);
    expect(attempts(result)).toEqual([1, 2]);
    expect(result.questions.map((asked) => asked.last.question)).toEqual([
      0, 1,
    ]);
  });

  it("links the first of two questions with the same overlap", () => {
    const forms = [
      form("s", "cancelled", [question("deploy", "Alpha beta gamma")]),
      form("s", "answered", [
        question("deploy", "Alpha beta sigma"),
        question("deploy", "Alpha beta tau"),
      ]),
    ];
    const result = findQuestionRepeats(forms);
    // The chain ends at the first question; the second gets no attempt.
    expect(attempts(result)).toEqual([2, 1]);
    expect(result.questions[0].last).toEqual({ form: 1, question: 0 });
    expect(result.questions[1].last).toEqual({ form: 1, question: 1 });
  });

  it.each([
    [
      "one shared word of three (0.33) is not enough",
      "Alpha beta gamma",
      "Alpha delta omega",
      [1, 1],
    ],
    [
      "two shared words of five (0.4) are enough",
      "Alpha beta gamma delta omega",
      "Alpha beta sigma tau upsilon",
      [2],
    ],
  ])("links at the threshold only: %s", (_, before, after, expected) => {
    const forms = [
      form("s", "cancelled", [question("deploy", before)]),
      form("s", "answered", [question("deploy", after)]),
    ];
    expect(attempts(findQuestionRepeats(forms))).toEqual(expected);
  });

  it.each([
    ["a point joins only digits", "store.table", "store table", [2]],
    ["the order of the words counts", "Go on", "On go", [1, 1]],
    ["texts without words are not all the same", "👍?", "👎?", [1, 1]],
  ])("links only the same text: %s", (_, before, after, expected) => {
    const forms = [
      form("s", "cancelled", [question("deploy", before)]),
      form("s", "answered", [question("deploy", after)]),
    ];
    expect(attempts(findQuestionRepeats(forms))).toEqual(expected);
  });

  it("links nothing from a form that is not cancelled", () => {
    const text = "Deploy the release?";
    const result = findQuestionRepeats([
      form("s", "unreadable", [question("deploy", text)]),
      form("s", "answered", [question("deploy", text)]),
    ]);
    expect(attempts(result)).toEqual([1, 1]);
  });

  it("counts the option labels as words of the question", () => {
    const forms = [
      form("s", "cancelled", [
        question("deploy", "Approve the budget", {
          labels: ["Ship the release now"],
        }),
      ]),
      form("s", "answered", [
        question("deploy", "Rotate the access keys", {
          labels: ["Ship the release now"],
        }),
      ]),
    ];
    const result = findQuestionRepeats(forms);
    expect(attempts(result)).toEqual([2]);
  });

  it("links a question whose text has no words", () => {
    const result = findQuestionRepeats([
      form("s", "cancelled", [question("deploy", "👍?")]),
      form("s", "answered", [question("deploy", "👍?")]),
    ]);
    expect(attempts(result)).toEqual([2]);
  });

  it("links across a session that comes later in the list", () => {
    const forms = [
      form("0", "answered", [question("other", "Rotate the keys")]),
      form("1", "cancelled", [question("deploy", "Deploy?")]),
      form("1", "answered", [question("deploy", "Deploy?")]),
    ];
    const result = findQuestionRepeats(forms);
    expect(attempts(result)).toEqual([1, 2]);
    expect(result.questions[1].last).toEqual({ form: 2, question: 0 });
  });

  it("links across a form of another session", () => {
    const forms = [
      form("1", "cancelled", [question("deploy", "Deploy?")]),
      form("0", "answered", [question("deploy", "Deploy?")]),
      form("1", "answered", [question("deploy", "Deploy?")]),
    ];
    const result = findQuestionRepeats(forms);
    expect(attempts(result)).toEqual([1, 2]);
    expect(result.questions[1].last).toEqual({ form: 2, question: 0 });
  });

  it("links a question of the later form only once", () => {
    const text = "Deploy the release?";
    const forms = [
      form("s", "cancelled", [
        question("deploy", text),
        question("deploy", text),
      ]),
      form("s", "answered", [question("deploy", text)]),
    ];
    const result = findQuestionRepeats(forms);
    expect(attempts(result)).toEqual([1, 2]);
    expect(result.questions.map((asked) => asked.last.form)).toEqual([0, 1]);
  });

  it("keeps a chain that is never answered", () => {
    const text = "Deploy the release?";
    const forms = [
      form("s", "cancelled", [question("deploy", text)]),
      form("s", "cancelled", [question("deploy", text)]),
    ];
    const result = findQuestionRepeats(forms);
    expect(attempts(result)).toEqual([2]);
    expect(result.questions[0].last).toEqual({ form: 1, question: 0 });
  });

  it("asks the same question twice in a form without linking them", () => {
    const text = "Deploy the release?";
    const forms = [
      form("s", "answered", [
        question("deploy", text),
        question("deploy", text),
      ]),
    ];
    const result = findQuestionRepeats(forms);
    expect(attempts(result)).toEqual([1, 1]);
    expect(result.questions).toHaveLength(2);
  });

  it.each([
    [
      "the options link the same field name",
      "choice",
      ["Postgres", "SQLite"],
      [2],
    ],
    ["a field key holds two questions, not one", "field-1", [], [1, 1]],
  ])("reads a question without wording: %s", (_, key, labels, expected) => {
    const forms = [
      form("s", "cancelled", [question(key, key, { labels })]),
      form("s", "answered", [
        question(key, key, { labels, chosen: labels.slice(0, 1) }),
      ]),
    ];
    expect(attempts(findQuestionRepeats(forms))).toEqual(expected);
  });

  it("keeps the wording of a label that differs from the field name", () => {
    const result = findQuestionRepeats([
      form("s", "cancelled", [question("title", "Title")]),
      form("s", "cancelled", [question("title", "Title")]),
      form("s", "answered", [
        question("title", "Title", { labels: ["Yes", "No"], chosen: ["Yes"] }),
      ]),
    ]);
    expect(attempts(result)).toEqual([3]);
    expect(result.questions[0].last).toEqual({ form: 2, question: 0 });
  });

  it("links the same text that is also the field name", () => {
    const labels = ["Yes", "No"];
    const result = findQuestionRepeats([
      form("s", "cancelled", [question("deploy", "Deploy", { labels })]),
      form("s", "answered", [
        question("deploy", "Deploy", { labels, chosen: ["Yes"] }),
      ]),
    ]);
    expect(attempts(result)).toEqual([2]);
  });

  it("keeps the thresholds the page and the next step use", () => {
    expect(ATTEMPT_OVERLAP).toBe(0.4);
    expect(GROUP_SIMILARITY).toBe(0.2);
    expect(MIN_SHARED_WORDS).toBe(2);
    expect(MAX_COMPARED_QUESTIONS).toBe(2_000);
  });
});

describe("findQuestionRepeats: groups", () => {
  it("groups similar questions among unrelated ones (AC-030)", () => {
    const forms = formsOf([
      { question: "Deploy the release to production" },
      { question: "Rotate the database credentials" },
      { question: "Deploy release to production" },
      { question: "Approve the budget" },
    ]);
    const result = findQuestionRepeats(forms);
    expect(groupTexts(result, forms)).toEqual([
      ["Deploy the release to production", "Deploy release to production"],
    ]);
  });

  it("leaves out a question whose average with the group is too low", () => {
    const forms = formsOf([
      { question: "worker release record folder?" },
      { question: "worker folder?" },
      { question: "release worker?" },
    ]);
    const result = findQuestionRepeats(forms);
    // The third shares two words with the first and one with the second, so its
    // average with the group is too low.
    expect(groupTexts(result, forms)).toEqual([
      ["worker release record folder?", "worker folder?"],
    ]);
  });

  it("counts the same text once, with a similarity of 1", () => {
    const forms = formsOf([
      { question: "review database parser release?" },
      { question: "release parser service?" },
      { question: "service branch parser?" },
      { question: "review release branch database?" },
      { question: "review database parser release?" },
    ]);
    const result = findQuestionRepeats(forms);
    // The last question is the same text as the first, but its average with the
    // first group is lower than 1, so it joins the fourth.
    expect(
      result.groups.map((group) =>
        group.questions.map((asked) => asked.last.form),
      ),
    ).toEqual([
      [0, 1, 2],
      [3, 4],
    ]);
  });

  it("keeps two texts without words apart", () => {
    const forms = formsOf([{ question: "!!!" }, { question: "…" }]);
    expect(findQuestionRepeats(forms).groups).toEqual([]);
  });

  it("joins the group with the highest average similarity", () => {
    const forms = formsOf([
      { question: "alpha beta" },
      { question: "alpha beta gamma" },
      { question: "zeta eta" },
      { question: "zeta eta" },
      { question: "alpha beta zeta eta" },
    ]);
    const result = findQuestionRepeats(forms);
    expect(groupTexts(result, forms)).toContainEqual([
      "zeta eta",
      "zeta eta",
      "alpha beta zeta eta",
    ]);
  });

  it("keeps the oldest group when two averages are equal", () => {
    const forms = formsOf([
      { question: "alpha beta" },
      { question: "gamma delta" },
      { question: "alpha beta gamma delta" },
    ]);
    const result = findQuestionRepeats(forms);
    expect(groupTexts(result, forms)).toEqual([
      ["alpha beta", "alpha beta gamma delta"],
    ]);
  });

  it("drops an apostrophe between two letters", () => {
    const forms = formsOf([{ question: "users" }, { question: "user's" }]);
    const result = findQuestionRepeats(forms);
    expect(groupTexts(result, forms)).toEqual([["users", "user's"]]);
  });

  it("keeps a point between two digits inside a word", () => {
    const forms = formsOf([
      { question: "Upgrade to v1.2.3" },
      { question: "Upgrade to v1.2.3 first" },
    ]);
    const result = findQuestionRepeats(forms);
    expect(groupTexts(result, forms)).toEqual([
      ["Upgrade to v1.2.3", "Upgrade to v1.2.3 first"],
    ]);
  });

  it.each([
    ["ss stays", "Pass the checks", "Passing the checks", 1],
    ["ll stays", "Call the server", "Calling the server", 1],
    [
      "-ed and -ing need three letters before them",
      "Red colour",
      "Ring colour",
      0,
    ],
    [
      "two characters are short, four UTF-16 units or not",
      "𠀀𠀁 alpha gamma",
      "𠀀𠀁 alpha delta",
      0,
    ],
    [
      "a verb with n't is no topic word",
      "Don't alpha gamma",
      "Don't alpha delta",
      0,
    ],
    [
      'a "no" word is no topic word',
      "Never alpha gamma",
      "Never alpha delta",
      0,
    ],
    [
      "notes is a topic word",
      "Write the release notes",
      "Update the release notes",
      1,
    ],
  ])(
    "groups questions of one wording: %s",
    (_, first, second, groups: number) => {
      const forms = formsOf([{ question: first }, { question: second }]);
      expect(findQuestionRepeats(forms).groups).toHaveLength(groups);
    },
  );

  it("compares only the options when the text is only the field name", () => {
    const forms = [
      form("s", "cancelled", [
        question("choice", "choice", { labels: ["Postgres", "SQLite"] }),
      ]),
      form("s", "answered", [
        question("choice", "choice", {
          labels: ["Yes", "No"],
          chosen: ["Yes"],
        }),
      ]),
      form("s", "answered", [
        question("choice", "choice", {
          labels: ["Yes", "No"],
          chosen: ["Yes"],
        }),
      ]),
    ];
    const result = findQuestionRepeats(forms);
    expect(attempts(result)).toEqual([1, 1, 1]);
    expect(result.groups).toHaveLength(0);
  });

  it("puts no question without wording in a group", () => {
    const forms = [
      form("a", "answered", [
        question("correction_round", "correction_round", {
          labels: ["Yes"],
          chosen: ["Yes"],
        }),
      ]),
      form("b", "answered", [
        question("correction_round", "correction_round", {
          labels: ["Yes"],
          chosen: ["Yes"],
        }),
      ]),
    ];
    const result = findQuestionRepeats(forms);
    expect(result.questions).toHaveLength(2);
    expect(result.groups).toHaveLength(0);
  });

  it("counts the answer of a question's last form", () => {
    const options = { labels: ["Postgres", "SQLite"] };
    const forms = [
      form("s", "cancelled", [question("deploy", "Which database?", options)]),
      form("s", "answered", [
        question("deploy", "Which database?", {
          ...options,
          chosen: ["Postgres"],
        }),
      ]),
      form("t", "answered", [
        question("other", "Which database?", {
          labels: ["Postgres"],
          chosen: ["Postgres"],
        }),
      ]),
    ];
    const result = findQuestionRepeats(forms);
    expect(attempts(result)).toEqual([2, 1]);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].answers).toBe(2);
    expect(result.groups[0].similarAnswers).toBe(2);
  });

  it("groups two questions whose label differs from the field name", () => {
    const forms = [
      form("a", "answered", [
        question("title", "Title", { labels: ["Yes"], chosen: ["Yes"] }),
      ]),
      form("b", "answered", [
        question("title", "Title", { labels: ["Yes"], chosen: ["Yes"] }),
      ]),
    ];
    const result = findQuestionRepeats(forms);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].questions).toHaveLength(2);
  });

  it("groups a question by the wording of its last form", () => {
    const forms = [
      form("one", "cancelled", [
        question("deploy", "Rotate the vault keys", {
          labels: ["Ship the release today"],
        }),
      ]),
      form("one", "answered", [
        question("deploy", "Merge the feature branch", {
          labels: ["Ship the release today"],
        }),
      ]),
      form("two", "answered", [
        question("deploy", "Merge the feature branch tomorrow"),
      ]),
    ];
    const result = findQuestionRepeats(forms);
    expect(groupTexts(result, forms)).toEqual([
      ["Merge the feature branch", "Merge the feature branch tomorrow"],
    ]);
  });

  it("groups questions with the same short text", () => {
    const forms = formsOf([{ question: "Go?" }, { question: "go" }]);
    const result = findQuestionRepeats(forms);
    expect(groupTexts(result, forms)).toEqual([["Go?", "go"]]);
  });

  it("groups words with accents", () => {
    const forms = formsOf([
      { question: "Vérifier données serveur" },
      { question: "Vérifier données client" },
    ]);
    const result = findQuestionRepeats(forms);
    expect(groupTexts(result, forms)).toEqual([
      ["Vérifier données serveur", "Vérifier données client"],
    ]);
  });

  it.each([
    ["Update the policies", "Update the policy"],
    ["Merged the branch", "Merge the branch"],
    ["Planning the release", "Plan the release"],
    ["Provide the docs", "Providing the docs"],
    ["Deploy the service", "Deployed the service"],
  ])("leaves endings out: %s and %s", (first, second) => {
    const forms = formsOf([{ question: first }, { question: second }]);
    const result = findQuestionRepeats(forms);
    expect(groupTexts(result, forms)).toEqual([[first, second]]);
  });

  it("does not group two questions that share fewer than two words", () => {
    const forms = formsOf([
      { question: "Deploy the release" },
      { question: "Release the budget" },
    ]);
    const result = findQuestionRepeats(forms);
    expect(result.groups).toHaveLength(0);
  });

  it("ignores a pair that shares only one word, even when it weighs much", () => {
    const entries: Entry[] = [
      { question: "alpha beta" },
      { question: "alpha gamma" },
    ];
    for (let index = 0; index < 8; index += 1)
      entries.push({ question: "beta gamma" });
    const result = findQuestionRepeats(formsOf(entries));
    expect(result.groups.map((group) => group.questions.length)).toEqual([8]);
  });

  it("takes no words from a field key", () => {
    const forms = [
      form("s", "answered", [question("field-3", "Alpha beta")]),
      form("t", "answered", [question("field-4", "Alpha gamma")]),
    ];
    const result = findQuestionRepeats(forms);
    expect(result.groups).toHaveLength(0);
  });

  it("takes words from a key that is a name", () => {
    const forms = [
      form("s", "answered", [question("database", "Alpha beta")]),
      form("t", "answered", [question("database", "Alpha gamma")]),
    ];
    const result = findQuestionRepeats(forms);
    expect(groupTexts(result, forms)).toEqual([["Alpha beta", "Alpha gamma"]]);
  });

  it("leaves a word that starts with a digit out", () => {
    const forms = formsOf([
      { question: "Deploy 2024 nodes" },
      { question: "Deploy 2024 pods" },
    ]);
    const result = findQuestionRepeats(forms);
    expect(result.groups).toHaveLength(0);
  });

  it("weighs words that many questions hold less than rare ones", () => {
    // Ten words in five of the six questions weigh little; two in all six weigh more.
    const wide = "nova orbit pixel quartz radar sigma tango unity vivid wagon";
    const texts = [
      "alpha beta",
      `alpha beta gamma delta ${wide}`,
      `${wide} extra1`,
      `${wide} extra2`,
      `${wide} extra3`,
      `${wide} extra4`,
    ];
    const forms = formsOf(texts.map((text) => ({ question: text })));
    const result = findQuestionRepeats(forms);
    // The pair weighted at 0.26 stays; the four at 0.46 would be 0.14 without weights.
    expect(result.groups.map((group) => group.questions.length)).toEqual([
      4, 2,
    ]);
  });

  it("counts a group's sessions", () => {
    const forms = formsOf([
      { question: "Alpha beta", session: "a" },
      { question: "Alpha beta", session: "a" },
      { question: "Alpha beta", session: "b" },
    ]);
    const result = findQuestionRepeats(forms);
    expect(result.groups[0].sessions).toBe(2);
    expect(result.questions).toHaveLength(3);
  });

  it("compares only the newest questions above the limit", () => {
    const entries: Entry[] = [
      { question: "alpha beta" },
      { question: "alpha beta" },
    ];
    for (let index = 0; index < MAX_COMPARED_QUESTIONS - 1; index += 1) {
      entries.push({
        question: `${String.fromCharCode(0x61 + (index % 26))}${index}zz`,
      });
    }
    const forms = formsOf(entries);
    const result = findQuestionRepeats(forms);
    expect(result.notCompared).toBe(1);
    expect(result.questions).toHaveLength(MAX_COMPARED_QUESTIONS + 1);
    expect(result.groups).toHaveLength(0);
  });

  it("compares every question at the limit", () => {
    const entries: Entry[] = Array.from(
      { length: MAX_COMPARED_QUESTIONS },
      (_, index) => ({
        question: `${String.fromCharCode(0x61 + (index % 26))}${index}zz`,
      }),
    );
    const result = findQuestionRepeats(formsOf(entries));
    expect(result.notCompared).toBe(0);
  });
});

describe("findQuestionRepeats: answers", () => {
  it("counts three answers where the first and the last are similar only to the middle", () => {
    const forms = formsOf([
      { question: "Ship the change?", chosen: ["Approve plan"] },
      { question: "Ship the change?", chosen: ["Now please, approve plan"] },
      { question: "Ship the change?", chosen: ["Now please, later today"] },
    ]);
    const result = findQuestionRepeats(forms);
    expect(result.groups[0].answers).toBe(3);
    expect(result.groups[0].similarAnswers).toBe(3);
  });

  it.each([
    ["Approve", "Do not approve", 1],
    ["Merge now", "Merge later", 1],
    ["Turn it on", "Turn it off", 1],
    ["Without tests", "No tests", 2],
    ["Don't merge", "Do not merge", 2],
    ["Don't", "Don’t", 2],
    ["Don’t merge", "Merge", 1],
    ["Recommended: Postgres", "SQLite (recommended)", 1],
    ["Recommended: SQLite", "SQLite (recommended)", 2],
    ["Option A: Postgres", "Postgres", 2],
    ["A", "Option A", 1],
    ["10:30", "10:45", 1],
    ["10:30", " 10:30 ", 2],
    ["Approve (ships today)", "Approve", 2],
    ["Approve (ships today)", "Approve (ships tomorrow)", 2],
    ["Merge - now", "Merge", 2],
    ["Merge - now", "Merge - later", 2],
    ["v1.2.3", "v1.2.4", 1],
    ["v1.2.3", "v1", 1],
    ["Option A: Postgres", "Option B: SQLite", 1],
    ["Recommended: Postgres", "Recommended: SQLite", 1],
    ["The recommended", "SQLite (recommended)", 1],
    ["Use Postgres", "Postgres", 2],
    ["The parser", "Parser please", 2],
    ["An index", "Index now", 2],
    ["Merge the branch", "Merge this branch", 2],
    ["Please merge the branch", "Merge branch", 2],
    ["Do not merge", "Never merge", 2],
    ["Nothing", "Nothing else", 2],
    ["No", "No, keep it open", 2],
    ["Yes, one more round", "Yes", 2],
    ["Postgres: fast and known", "Postgres: slow but known", 2],
    ["Postgres. It is fast", "Postgres. It is old", 2],
    ["Postgres — fast", "Postgres – old", 2],
    ["Postgres", "postgres", 2],
    ["１０：３０", "10:30", 2],
    ["Ships today", "Ships tomorrow", 1],
    ["Merge, not rebase", "Rebase, not merge", 1],
    ["Merge the docs, not later", "Rebase, merge the docs", 1],
    ["Merge: yes", "Merge: no", 2], // a known limit: the short name alone decides (SRS-012)
    ["Merge", "Merge: no squash", 2],
    ["Merge", "Merge (recommended): one commit, no squash", 2],
    ["Merge", "Merge now, without tests", 2],
    ["Merge: no squash", "Merge: do not wait", 2],
    ["Merge", "Merge, but not today", 2],
    ["Merge", "Do not merge", 1],
    ["Do not merge", "Merge, not rebase", 1],
    ["Merge", "Rebase: do not merge", 1],
    ["Merge", "Stop. Do not merge", 1],
    ["Merge", "Stop; don't merge", 1],
    ["Keep it, do not delete", "Delete, do not keep it", 1],
    ["Dont merge", "Merge", 1],
    ["Don‘t merge", "Merge", 1],
    ["Don´t merge", "Merge", 1],
    ["Don`t merge", "Merge", 1],
    ["Donʼt merge", "Merge", 1],
    ["❤️", "❤️ Merge", 1],
    ["Option A: Postgres", "Option A: SQLite", 1],
    ["Recommended: Postgres", "Postgres now", 2],
    ["10 (seconds)", "30 (seconds)", 1],
    ["A (fast)", "B (fast)", 1],
    ["C++", "C#", 1],
    ["C", "C++", 1],
    ["> 100", "< 100", 1],
    ["C++", "C++ (recommended)", 2],
    ["Use C++", "C++", 2],
    ["✅ Deploy", "❌ Deploy", 1],
    ["👍️", "👎️", 1],
    ["1. Postgres", "1. SQLite", 1],
    ["✅ Deploy", "Deploy", 2],
    ["1. Postgres", "2. Postgres", 2],
    ["(A) Postgres", "Postgres", 2],
    ["Option A (Postgres)", "Option A: Postgres", 2],
    ["Dont merge", "Do not merge", 2],
    ["Don´t", "Don't", 2],
    ["`merge`", "merge", 2],
    ["Recommended (Postgres)", "Postgres", 2],
    ["A", "A", 2],
    ["👍", "👍", 2],
    ["Use recommended", "Recommend the store", 1],
    ["Plan A", "Plan B", 1],
    ["Very very good", "Very good one", 1],
    ["Phase I", "Phase II", 1],
    ["Deploy to US", "Deploy to EU", 1],
    ["Keep my changes", "Keep your changes", 1],
    ["Move to main", "Move from main", 1],
    ["Vote for it", "Vote against it", 1],
    ["Use Redis", "Remove Redis", 1],
    ["Release in May", "Release in June", 1],
    ["Merge", "Merge nothing", 1],
    ["Blocking", "Non-blocking", 1],
    ["Don't merge", "Merge and add a note", 1],
    ["Write the release notes", "Not now", 1],
    ["Team A first", "Team B first", 1],
    ["Without tests", "With tests", 1],
    ["Please don't", "Please never merge", 1],
    ["A (Postgres)", "A (SQLite)", 1],
    ["Option A (Postgres)", "Option A (SQLite)", 1],
    ["Option 1 (merge now)", "Option 1 (close the PR)", 1],
    ["10 (seconds)", "10 (minutes)", 1],
    ["10 (seconds)", "30 seconds", 1],
    ["5, with retries", "10, with retries", 1],
    ["A, please", "B, please", 1],
    ["A ((Postgres))", "A ((SQLite))", 1],
    ["1, 2, 3", "1, 2, 4", 1],
    ["A, B", "A, B, C", 1],
    ["Merge main into dev", "Merge dev into main", 1],
    ["Postgres instead of SQLite", "SQLite instead of Postgres", 1],
    ["Keep A not B", "Keep B not A", 1],
    ["10 (not 30)", "30 (not 10)", 1],
    ["A (Postgres)", "Postgres", 2],
    ["A, please", "A please", 2],
    ["Yes - one more round", "One more round", 2],
    ["One bounded correction round", "Allow one bounded correction round", 2],
    ["5 (default)", "5 (default, recommended)", 2],
    ["Step by step", "Step by hand", 1],
  ])("compares the answers %s and %s", (first, second, count) => {
    // Both directions: a rule may look at one answer differently from the other.
    for (const [a, b] of [
      [first, second],
      [second, first],
    ]) {
      const forms = formsOf([
        { question: "Which way?", chosen: [a] },
        { question: "Which way?", chosen: [b] },
      ]);
      const result = findQuestionRepeats(forms);
      expect(result.groups[0].answers).toBe(2);
      expect(result.groups[0].similarAnswers, `${a} then ${b}`).toBe(count);
    }
  });

  it("takes a typed text as one text more than twelve options", () => {
    const options = Array.from({ length: 12 }, (_, at) => `Option ${at + 1}`);
    const answer = (typed: string | null) => ({
      question: "Which way?",
      labels: options,
      chosen: options,
      typed,
    });
    for (const [first, second] of [
      [answer(null), answer("other text")],
      [answer("other text"), answer(null)],
    ] as const) {
      const forms = formsOf([
        { ...first, session: "a" },
        { ...second, session: "b" },
      ]);
      const result = findQuestionRepeats(forms);
      expect(result.groups[0].answers).toBe(2);
      expect(result.groups[0].similarAnswers).toBe(1);
    }
  });

  it("compares twelve chosen options and a typed text in both orders", () => {
    const options = Array.from({ length: 12 }, (_, at) => `Option ${at + 1}`);
    const answer = (typed: string) => ({
      question: "Which way?",
      labels: options,
      chosen: options,
      typed,
    });
    for (const [first, second, count] of [
      [answer("extra"), answer("extra"), 2],
      [answer("extra"), answer("other text"), 1],
      [answer("other text"), answer("extra"), 1],
    ] as const) {
      const forms = formsOf([
        { ...first, session: "a" },
        { ...second, session: "b" },
      ]);
      const result = findQuestionRepeats(forms);
      expect(result.groups[0].answers).toBe(2);
      expect(result.groups[0].similarAnswers).toBe(count);
    }
  });

  it("reads only the chosen options of an answer", () => {
    const forms = formsOf([
      { question: "Ship the change?", labels: ["Yes", "No"], chosen: ["Yes"] },
      { question: "Ship the change?", labels: ["Yes", "No"], chosen: ["No"] },
    ]);
    const result = findQuestionRepeats(forms);
    expect(result.groups[0].answers).toBe(2);
    expect(result.groups[0].similarAnswers).toBe(1);
  });

  it("needs the same options on both sides", () => {
    const forms = formsOf([
      { question: "Pick a store", chosen: ["Postgres"] },
      { question: "Pick a store", chosen: ["Postgres", "Redis"] },
      { question: "Pick a store", chosen: ["Other"] },
    ]);
    const result = findQuestionRepeats(forms);
    expect(result.groups[0].answers).toBe(3);
    expect(result.groups[0].similarAnswers).toBe(1);
  });

  it("needs a similar text for every chosen option", () => {
    const forms = formsOf([
      { question: "Pick a store", chosen: ["Postgres", "Redis"] },
      { question: "Pick a store", chosen: ["Postgres"] },
      { question: "Pick a store", chosen: ["Redis", "Postgres"] },
    ]);
    const result = findQuestionRepeats(forms);
    expect(result.groups[0].answers).toBe(3);
    expect(result.groups[0].similarAnswers).toBe(2);
  });

  it("compares the typed answer with the chosen ones", () => {
    const forms = formsOf([
      { question: "Pick a store", chosen: ["Postgres"], typed: "Postgres" },
      { question: "Pick a store", chosen: ["Postgres"] },
    ]);
    const result = findQuestionRepeats(forms);
    expect(result.groups[0].answers).toBe(2);
    expect(result.groups[0].similarAnswers).toBe(2);
  });

  it.each([
    ["the timer sent it", { sentByTimer: true }],
    ["nothing was chosen", { chosen: [] }],
    ["a secret stands in the typed text", { typed: "DEPLOY_TOKEN=[redacted]" }],
    ["a secret stands among other words", { typed: "Use [REDACTED] now" }],
    ["the form was cancelled", { status: "cancelled" as QuestionFormStatus }],
  ])("does not count an answer when %s", (_, entry: Entry) => {
    const forms = formsOf([
      { question: "Deploy the release?", chosen: ["Yes"], ...entry },
      { question: "Deploy the release?", chosen: ["Yes"], ...entry },
    ]);
    const result = findQuestionRepeats(forms);
    expect(result.groups[0].answers).toBe(0);
    expect(result.groups[0].similarAnswers).toBeNull();
  });

  it("gives null with fewer than two readable answers", () => {
    const forms = formsOf([
      { question: "Deploy the release?", chosen: ["Yes"] },
      { question: "Deploy the release?", chosen: [] },
    ]);
    const result = findQuestionRepeats(forms);
    expect(result.groups[0].answers).toBe(1);
    expect(result.groups[0].similarAnswers).toBeNull();
  });

  it("gives the highest count of one answer and its similar answers", () => {
    const forms = formsOf([
      { question: "Deploy the release?", chosen: ["Approve"] },
      { question: "Deploy the release?", chosen: ["Approve"] },
      { question: "Deploy the release?", chosen: ["Reject"] },
    ]);
    const result = findQuestionRepeats(forms);
    expect(result.groups[0].answers).toBe(3);
    expect(result.groups[0].similarAnswers).toBe(2);
  });

  it("orders full groups first, then more sessions, then the newest", () => {
    const forms = formsOf([
      { question: "alpha beta", chosen: ["alpha beta"], session: "a" },
      { question: "alpha beta", chosen: ["alpha beta"], session: "b" },
      { question: "gamma delta", chosen: ["gamma delta"], session: "c" },
      { question: "gamma delta", chosen: ["gamma delta"], session: "d" },
      { question: "zeta eta", chosen: ["zeta eta"], session: "e" },
      { question: "zeta eta", chosen: ["zeta eta"], session: "e" },
      { question: "iota kappa", chosen: ["iota kappa"], session: "f" },
      { question: "iota kappa", chosen: ["omega psi"], session: "g" },
    ]);
    const result = findQuestionRepeats(forms);
    expect(groupTexts(result, forms)).toEqual([
      ["gamma delta", "gamma delta"],
      ["alpha beta", "alpha beta"],
      ["zeta eta", "zeta eta"],
      ["iota kappa", "iota kappa"],
    ]);
    expect(result.groups.map((group) => group.sessions)).toEqual([2, 2, 1, 2]);
  });
});

describe("findQuestionRepeats: the whole page", () => {
  it("puts 2,000 questions with one wording and one answer into one group", () => {
    const forms: AskedForm[] = [];
    for (let index = 0; index < 100; index += 1) {
      const questions = Array.from({ length: 20 }, (_, at) =>
        question(
          `field-${index * 20 + at}`,
          `Review the change ${index} of service ${at} before the next release`,
          { labels: ["Approve"] },
        ),
      );
      forms.push(form(`s${index}`, "answered", questions));
    }
    const result = findQuestionRepeats(forms);
    expect(result.questions).toHaveLength(2_000);
    expect(result.notCompared).toBe(0);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].questions).toHaveLength(2_000);
    expect(result.groups[0].sessions).toBe(100);
    expect(result.groups[0].answers).toBe(2_000);
    expect(result.groups[0].similarAnswers).toBe(2_000);
  });

  it("puts 220 questions with 12 chosen options each into one group", () => {
    const words = Array.from({ length: 66 }, (_, index) => `word${index}`);
    const labels = Array.from({ length: 11 }, (_, index) =>
      words.slice(index * 6, index * 6 + 6).join(" "),
    );
    labels.push(words.join(" "));
    const forms = Array.from({ length: 220 }, (_, index) =>
      form(`s${index}`, "answered", [
        question(`q${index}`, "Ship the change?", { labels }),
      ]),
    );
    const result = findQuestionRepeats(forms);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].questions).toHaveLength(220);
    expect(result.groups[0].sessions).toBe(220);
    expect(result.groups[0].answers).toBe(220);
    expect(result.groups[0].similarAnswers).toBe(220);
  });
});

describe("findQuestionRepeats: joined groups", () => {
  const answer = "Merge the docs";

  /** Two groups of two questions: each pair shares words, and the pairs share "parser" only. */
  function twoGroups(one: string[], two: string[] = one): AskedForm[] {
    return formsOf([
      { question: "Review parser release", chosen: one },
      { question: "Review parser release code", chosen: one },
      { question: "Check parser deployment", chosen: two },
      { question: "Check parser deployment script", chosen: two },
    ]);
  }

  it("joins two groups with one usual answer name and one shared word (AC-053)", () => {
    const forms = twoGroups([answer]);
    const result = findQuestionRepeats(forms);
    expect(result.groups).toHaveLength(1);
    const [group] = result.groups;
    expect(group.questions.map((asked) => asked.last.form)).toEqual([
      0, 1, 2, 3,
    ]);
    expect(group.sessions).toBe(4);
    expect(group.answers).toBe(4);
    expect(group.similarAnswers).toBe(4);
    expect(group.usualAnswer).toBe(answer);
  });

  it("joins a group of one session with a group of two other sessions", () => {
    const forms = formsOf([
      { question: "Review parser release", chosen: [answer], session: "a" },
      {
        question: "Review parser release code",
        chosen: [answer],
        session: "a",
      },
      { question: "Check parser deployment", chosen: [answer], session: "b" },
      {
        question: "Check parser deployment script",
        chosen: [answer],
        session: "c",
      },
    ]);
    const group = findQuestionRepeats(forms).groups[0];
    expect(group.sessions).toBe(3);
    expect(group.questions).toHaveLength(4);
    expect(group.usualAnswer).toBe(answer);
  });

  it("joins two groups whose usual answers differ only in the explanation (C-23)", () => {
    const forms = formsOf([
      { question: "Review parser release", chosen: [answer] },
      { question: "Review parser release code", chosen: [answer] },
      { question: "Check parser deployment", chosen: [`${answer}: no squash`] },
      {
        question: "Check parser deployment script",
        chosen: [`${answer}: no squash`],
      },
    ]);
    const result = findQuestionRepeats(forms);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].answers).toBe(4);
    expect(result.groups[0].similarAnswers).toBe(4);
    expect(result.groups[0].usualAnswer).toBe(answer);
  });

  it("keeps the groups of an answer apart whose short name says no", () => {
    const forms = twoGroups([`Do not ${answer}`]);
    const result = findQuestionRepeats(forms);
    expect(result.groups).toHaveLength(2);
    expect(result.groups.map((one) => one.usualAnswer)).toEqual([
      `Do not ${answer}`,
      `Do not ${answer}`,
    ]);
  });

  it("keeps two groups apart without a shared word", () => {
    const forms = formsOf([
      { question: "Review parser release", chosen: [answer] },
      { question: "Review parser release code", chosen: [answer] },
      { question: "Check index deployment", chosen: [answer] },
      { question: "Check index deployment script", chosen: [answer] },
    ]);
    const result = findQuestionRepeats(forms);
    expect(result.groups).toHaveLength(2);
    expect(result.groups.map((one) => one.questions.length)).toEqual([2, 2]);
  });

  const apart: [string, string[], string[]][] = [
    [
      "the only shared word is in the name",
      ["Deploy parser service"],
      ["Deploy parser service"],
    ],
    ["the names are different", ["Merge the docs"], ["Ship the notes"]],
    ["the usual answer is only Yes", ["Yes"], ["Yes"]],
    ["the usual answer only approves", ["Approve"], ["Approve"]],
    ["it says no", ["Do not merge the docs"], ["Do not merge the docs"]],
    ["it holds a sign", ["✅ Merge the docs"], ["✅ Merge the docs"]],
    [
      "it is two chosen options",
      ["Merge the docs", "Keep the notes"],
      ["Merge the docs", "Keep the notes"],
    ],
  ];

  it.each(apart)("keeps two groups apart when %s", (_, one, two) => {
    const result = findQuestionRepeats(twoGroups(one, two));
    expect(result.groups).toHaveLength(2);
    expect(result.groups.map((group) => group.questions.length)).toEqual([
      2, 2,
    ]);
    // Each group still has a usual answer: the name, not the answer, keeps them apart.
    expect(result.groups.map((group) => group.usualAnswer !== null)).toEqual([
      true,
      true,
    ]);
  });

  it("keeps two groups apart when the answer is an option and a typed text", () => {
    const forms = formsOf([
      {
        question: "Review parser release",
        chosen: ["Merge the docs"],
        typed: "and the notes",
      },
      {
        question: "Review parser release code",
        chosen: ["Merge the docs"],
        typed: "and the notes",
      },
      {
        question: "Check parser deployment",
        chosen: ["Merge the docs"],
        typed: "and the notes",
      },
      {
        question: "Check parser deployment script",
        chosen: ["Merge the docs"],
        typed: "and the notes",
      },
    ]);
    const result = findQuestionRepeats(forms);
    expect(result.groups).toHaveLength(2);
    expect(result.groups.map((group) => group.usualAnswer)).toEqual([
      "Merge the docs; and the notes",
      "Merge the docs; and the notes",
    ]);
  });

  it("lists a joined group in time order", () => {
    const forms = formsOf([
      { question: "Review parser release", chosen: [answer] },
      { question: "Check parser deployment", chosen: [answer] },
      { question: "Review parser release code", chosen: [answer] },
      { question: "Check parser deployment script", chosen: [answer] },
    ]);
    const result = findQuestionRepeats(forms);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].questions.map((asked) => asked.last.form)).toEqual([
      0, 1, 2, 3,
    ]);
  });

  it("keeps the numbers when a joined question has no answer", () => {
    const forms = formsOf([
      // Group two asks first and the form is cancelled: it counts, but has no answer.
      { question: "Check parser deployment", status: "cancelled" },
      { question: "Check parser deployment", chosen: [answer] },
      { question: "Review parser release", chosen: [answer] },
      { question: "Check parser deployment script", chosen: [answer] },
      { question: "Review parser release code", chosen: [answer] },
    ]);
    const result = findQuestionRepeats(forms);
    expect(result.groups).toHaveLength(1);
    const [group] = result.groups;
    expect(group.questions.map((asked) => asked.last.form)).toEqual([
      0, 1, 2, 3, 4,
    ]);
    expect(group.answers).toBe(4);
    expect(group.similarAnswers).toBe(4);
    expect(group.usualAnswer).toBe(answer);
  });

  const blocks = [
    ["Ship alpha release", "Ship alpha release code"],
    ["Check alpha beta", "Check alpha beta gamma"],
    ["Audit beta delta", "Audit beta delta script"],
  ];

  it.each([
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ])("joins three groups over one shared word in the order %j", (...order) => {
    const entries = order.flatMap((block) =>
      blocks[block].map((questionText) => ({
        question: questionText,
        chosen: ["Merge the docs"],
      })),
    );
    const forms = formsOf(entries);
    const result = findQuestionRepeats(forms);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].questions.map((asked) => asked.last.form)).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
    expect(result.groups[0].sessions).toBe(6);
    expect(result.groups[0].usualAnswer).toBe("Merge the docs");
  });
});

describe("findQuestionRepeats: the usual answer", () => {
  const text = "Ship the release";

  /** `count` groups of one question each, with the answers in the given order. */
  function answered(chosen: readonly string[]): AskedForm[] {
    return formsOf(
      chosen.map((label) => ({ question: text, chosen: [label] })),
    );
  }

  it("takes one answer in two of three", () => {
    const group = findQuestionRepeats(
      answered(["Merge the docs", "Merge the docs", "Keep the notes"]),
    ).groups[0];
    expect(group.answers).toBe(3);
    expect(group.similarAnswers).toBe(2);
    expect(group.usualAnswer).toBe("Merge the docs");
  });

  it("takes no answer in three of five", () => {
    const group = findQuestionRepeats(
      answered([
        "Merge the docs",
        "Merge the docs",
        "Merge the docs",
        "Keep the notes",
        "Keep the notes",
      ]),
    ).groups[0];
    expect(group.answers).toBe(5);
    expect(group.similarAnswers).toBe(3);
    expect(group.usualAnswer).toBeNull();
  });

  it("takes one answer in four of six", () => {
    const group = findQuestionRepeats(
      answered([
        "Merge the docs",
        "Merge the docs",
        "Merge the docs",
        "Merge the docs",
        "Keep the notes",
        "Keep the notes",
      ]),
    ).groups[0];
    expect(group.answers).toBe(6);
    expect(group.usualAnswer).toBe("Merge the docs");
  });

  it("takes a named answer before a shorter one without a name", () => {
    const group = findQuestionRepeats(
      answered(["✅ Docs", "Merge the docs", "Merge the docs"]),
    ).groups[0];
    expect(group.usualAnswer).toBe("Merge the docs");
  });

  it("takes the answer with fewer words in its short name", () => {
    const group = findQuestionRepeats(
      answered(["Merge the docs, and the code too", "Merge all docs"]),
    ).groups[0];
    expect(group.usualAnswer).toBe("Merge the docs, and the code too");
  });

  it("takes the shorter text", () => {
    const group = findQuestionRepeats(
      answered(["Merge the docs", "Merge docs"]),
    ).groups[0];
    expect(group.usualAnswer).toBe("Merge docs");
  });

  it("takes the older of two equal texts", () => {
    const first = findQuestionRepeats(
      answered(["merge the docs", "Merge the docs"]),
    ).groups[0];
    const second = findQuestionRepeats(
      answered(["Merge the docs", "merge the docs"]),
    ).groups[0];
    expect(first.usualAnswer).toBe("merge the docs");
    expect(second.usualAnswer).toBe("Merge the docs");
  });

  it("gives no usual answer under two readable answers", () => {
    const forms = formsOf([
      { question: text, chosen: ["Merge the docs"] },
      { question: text, status: "cancelled" },
    ]);
    const group = findQuestionRepeats(forms).groups[0];
    expect(group.answers).toBe(1);
    expect(group.usualAnswer).toBeNull();
  });
});

describe("findQuestionRepeats: words that ask for a permission", () => {
  const permissions = `allow approval approve authorisation authorise authorization authorize grant permit`;
  const permissionForms = [
    ...permissions.split(" "),
    "approved",
    "allows",
    "permitted",
    "authorizing",
  ];

  it.each(permissionForms)(
    "keeps two questions apart when only %s is shared",
    (word) => {
      const forms = formsOf([
        { question: `${word} the parser change`, chosen: ["Merge the docs"] },
        { question: `${word} the parser request`, chosen: ["Merge the docs"] },
      ]);
      expect(findQuestionRepeats(forms).groups).toEqual([]);
    },
  );

  it("keeps two questions apart when only such words are shared (C-20)", () => {
    const forms = formsOf([
      { question: "Allow and approve the change", chosen: ["Merge the docs"] },
      { question: "Approve the allow request", chosen: ["Merge the docs"] },
    ]);
    expect(findQuestionRepeats(forms).groups).toEqual([]);
  });

  it("still groups two such questions that share a topic word", () => {
    const forms = formsOf([
      {
        question: "Allow the deploy of the service",
        chosen: ["Merge the docs"],
      },
      {
        question: "Approve the deploy of the service",
        chosen: ["Merge the docs"],
      },
    ]);
    expect(findQuestionRepeats(forms).groups).toHaveLength(1);
  });

  it("still links two attempts that share only topic words", () => {
    const forms = [
      form("s", "cancelled", [
        question("deploy", "Allow the deploy of the service"),
      ]),
      form("s", "answered", [
        question("deploy", "Approve the deploy of the service", {
          labels: ["Yes"],
        }),
      ]),
    ];
    expect(attempts(findQuestionRepeats(forms))).toEqual([2]);
  });
});
