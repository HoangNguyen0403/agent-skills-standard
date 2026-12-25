import { describe, expect, it } from "vitest";
import type {
  IndexedForm,
  IndexedRecord,
  IndexQuestions,
  ProjectGroups,
} from "../src/retrospective/question-index";
import type { LeftOut } from "../src/retrospective/question-index";
import type { QuestionFormItem } from "../src/retrospective/question-forms";
import type { QuestionGroup } from "../src/retrospective/question-repeats";
import type { FormQuestion } from "../src/retrospective/question-text";
import { renderIndexQuestions as render } from "../src/retrospective/views/question-index-html";

const option = (
  label: string,
  chosen = false,
): FormQuestion["options"][number] => ({
  label,
  preselected: false,
  recommended: false,
  chosen,
});

function question(
  text: string,
  extra: Partial<FormQuestion> = {},
): FormQuestion {
  return {
    key: "field-1",
    question: text,
    options: [],
    typed: null,
    shortened: false,
    ...extra,
  };
}

function item(
  at: string | null,
  questions: FormQuestion[],
  extra: Partial<QuestionFormItem> = {},
): QuestionFormItem {
  return {
    at,
    status: "answered",
    openSeconds: 5,
    node: 0,
    text: "included",
    questions,
    ...extra,
  };
}

function indexedForm(
  record: number,
  number: number,
  formItem: QuestionFormItem,
  questions: FormQuestion[],
): IndexedForm {
  return { record, number, item: formItem, questions };
}

/** One question, asked in `forms` (indexes into the project's forms). */
function asked(form: number, attempts = 1): QuestionGroup["questions"][number] {
  const places = Array.from({ length: attempts }, (_, offset) => ({
    form: form - attempts + offset + 1,
    question: 0,
  }));
  return { attempts: places, last: places[places.length - 1] };
}

const askedOnce = (form: number) => asked(form, 1);

function group(
  questions: QuestionGroup["questions"],
  extra: Partial<QuestionGroup> = {},
): QuestionGroup {
  return {
    questions,
    sessions: questions.length,
    answers: questions.length,
    similarAnswers: questions.length,
    usualAnswer: null,
    ...extra,
  };
}

function project(
  id: string,
  name: string,
  forms: IndexedForm[],
  groups: QuestionGroup[],
  folded: QuestionGroup[] = [],
): ProjectGroups {
  return { id, name, forms, groups, folded };
}

function record(
  session: string,
  href: string | null = `records/${session}.html`,
): IndexedRecord {
  return {
    session,
    to: "2026-12-23T16:00:00.000Z",
    href,
    forms: undefined,
    newerForms: false,
  };
}

function questions(
  projects: ProjectGroups[],
  extra: Partial<IndexQuestions> = {},
): IndexQuestions {
  return {
    projects,
    used: 2,
    withoutForms: 0,
    leftOut: new Map(),
    formsWithoutText: 0,
    newerForms: 0,
    notCompared: 0,
    ...extra,
  };
}

/** One project, one group of two questions in two sessions. */
function simple(): {
  data: IndexQuestions;
  records: IndexedRecord[];
} {
  const first = item("2026-12-23T15:40:00.000Z", [question("First question")]);
  const last = item("2026-12-23T15:41:00.000Z", [question("Second question")]);
  const forms = [
    indexedForm(0, 6, first, [question("First question")]),
    indexedForm(1, 3, last, [question("Second question")]),
  ];
  return {
    data: questions([
      project("a".repeat(64), "alpha", forms, [
        group([askedOnce(0), askedOnce(1)]),
      ]),
    ]),
    records: [record("01a2a5ee"), record("01a2a5ff")],
  };
}

describe("renderIndexQuestions", () => {
  it("writes the warning, and the older forms only when there are some", () => {
    const { data, records } = simple();
    const html = render(data, records);
    expect(html).toContain(
      "<p>Similar questions from two or more sessions of one project. Fixed rules compare the words of questions and answers. A group can miss a question or hold a wrong one, and answers that share words can still mean different things.</p>",
    );
    expect(html).not.toContain("not compared");

    const older = render({ ...data, notCompared: 20 }, records);
    expect(older).toContain(" 20 older question forms were not compared.</p>");
    const one = render({ ...data, notCompared: 1 }, records);
    expect(one).toContain(" 1 older question form was not compared.</p>");
  });

  it("writes each counts sentence only when its number is above 0", () => {
    const data = questions([]);
    const base = render(
      {
        ...data,
        used: 12,
        withoutForms: 0,
        formsWithoutText: 0,
      },
      Array.from({ length: 25 }, (_, index) => record(`s${index}`)),
    );
    expect(base).toContain(
      '<p class="hint">12 of 25 sessions have question text to show.</p>',
    );

    const many = render(
      {
        ...data,
        used: 12,
        withoutForms: 9,
        formsWithoutText: 4,
        leftOut: new Map([["started-earlier", 1]]),
      },
      Array.from({ length: 25 }, (_, index) => record(`s${index}`)),
    );
    expect(many).toContain(
      '<p class="hint">12 of 25 sessions have question text to show. 9 sessions have no question forms. Left out: 1 (started before text was turned on). 4 question forms in the sessions with text have none.</p>',
    );

    const one = render(
      {
        ...data,
        used: 1,
        withoutForms: 1,
        formsWithoutText: 1,
        leftOut: new Map([["text-is-off", 1]]),
      },
      [record("only")],
    );
    expect(one).toContain(
      '<p class="hint">1 of 1 session has question text to show. 1 session has no question forms. Left out: 1 (text is off for the project). 1 question form in the sessions with text has none.</p>',
    );

    const none = render(
      { ...data, used: 0, withoutForms: 0, formsWithoutText: 0 },
      Array.from({ length: 3 }, (_, index) => record(`s${index}`)),
    );
    expect(none).toContain(
      '<p class="hint">0 of 3 sessions have question text to show.</p>',
    );
  });

  it("lists the reasons in the order of LEFT_OUT", () => {
    const { data, records } = simple();
    const counts = new Map<LeftOut, number>([
      ["not-recorded", 1],
      ["moved", 2],
      ["text-is-off", 3],
    ]);
    const html = render({ ...data, leftOut: counts }, records);
    expect(html).toContain(
      "Left out: 3 (text is off for the project), 2 (session was moved), 1 (not recorded).",
    );
  });

  it("names a daily report that asked nobody", () => {
    const { data, records } = simple();
    const html = render(
      { ...data, leftOut: new Map<LeftOut, number>([["nobody-asked", 1]]) },
      records,
    );
    expect(html).toContain(
      'Left out: 1 (only prepared by "prepare --finished", which asks nobody).',
    );
  });

  it("names the sessions whose newest report keeps no text", () => {
    const { data, records } = simple();
    const two = render({ ...data, newerForms: 2 }, records);
    expect(two).toContain(
      'For 2 sessions, newer questions can be missing: "prepare --finished" made their last report, and it keeps no question text. To add them, prepare these sessions with: ags retrospective prepare --session &lt;file&gt;',
    );
    expect(two).not.toContain("<file>");

    const one = render({ ...data, newerForms: 1 }, records);
    expect(one).toContain(
      'For 1 session, newer questions can be missing: "prepare --finished" made its last report, and it keeps no question text. To add them, prepare this session with: ags retrospective prepare --session &lt;file&gt;',
    );

    const none = render(data, records);
    expect(none).not.toContain("newer questions can be missing");
  });

  it("adds the short ID to a name that two shown projects share", () => {
    const make = (id: string) => {
      const formItem = item("2026-12-23T15:40:00.000Z", [question("Gap")]);
      return project(
        id,
        "alpha",
        [indexedForm(0, 1, formItem, [question("Gap")])],
        [group([askedOnce(0)])],
      );
    };
    const records = [record("one"), record("two")];
    const two = render(
      questions([
        make("a".repeat(64)),
        project(
          "b".repeat(64),
          "beta",
          make("b".repeat(64)).forms,
          make("b".repeat(64)).groups,
        ),
      ]),
      records,
    );
    expect(two).not.toContain("(aaaaaaaaaaaa)");
    expect(two).not.toContain("(bbbbbbbbbbbb)");

    const shared = render(
      questions([make("a".repeat(64)), make("b".repeat(64))]),
      records,
    );
    expect(shared).toContain("<h3>Project: alpha (aaaaaaaaaaaa)</h3>");
    expect(shared).toContain("<h3>Project: alpha (bbbbbbbbbbbb)</h3>");
  });

  it("makes the newest question the title: one line, trimmed, 160 code points", () => {
    const title = (text: string) => {
      const formItem = item("2026-12-23T15:41:00.000Z", [question(text)]);
      const html = render(
        questions([
          project(
            "a".repeat(64),
            "alpha",
            [indexedForm(0, 1, formItem, [question(text)])],
            [group([askedOnce(0)])],
          ),
        ]),
        [record("one")],
      );
      return html.slice(
        html.indexOf('<span class="q-text">') + '<span class="q-text">'.length,
        html.indexOf("</span> <span", html.indexOf('<span class="q-text">')),
      );
    };
    expect(title("  first\n\tsecond   third ")).toBe("first second third");
    expect(Array.from(title("x".repeat(161))).length).toBe(161);
    expect(title("x".repeat(161)).endsWith("…")).toBe(true);
    const emoji = title("😀".repeat(161));
    expect(Array.from(emoji).length).toBe(161);
    expect(emoji.endsWith("…")).toBe(true);
    expect(emoji).not.toContain("\uFFFD");
  });

  it("writes items with and without a page, a time, attempts, and every answer", () => {
    const texts = [
      "Chosen",
      "Typed",
      "Timer",
      "Cancelled",
      "Nothing",
      "Attempted",
    ];
    const formItems = [
      item("2026-12-23T15:40:00.000Z", [
        question("Chosen", { options: [option("Alpha", true)] }),
      ]),
      item("2026-12-23T15:41:00.000Z", [
        question("Typed", { typed: "own words" }),
      ]),
      item("2026-12-23T15:42:00.000Z", [question("Timer")], {
        sentByTimer: true,
      }),
      item("2026-12-23T15:43:00.000Z", [question("Cancelled")], {
        status: "cancelled",
      }),
      item(null, [question("Nothing")]),
      item("2026-12-23T15:45:00.000Z", [question("Attempted")]),
    ];
    const forms = formItems.map((formItem, index) =>
      indexedForm(index, index + 1, formItem, [
        question(texts[index], formItem.questions?.[0] ?? {}),
      ]),
    );
    const askedQuestions = [
      askedOnce(0),
      askedOnce(1),
      askedOnce(2),
      askedOnce(3),
      askedOnce(4),
      asked(5, 2),
    ];
    const html = render(
      questions([
        project("a".repeat(64), "alpha", forms, [group(askedQuestions)]),
      ]),
      formItems.map((formItem, index) =>
        index === 4 ? record("gone", null) : record(`s${index}`),
      ),
    );
    expect(html).toContain(
      '<li><a href="records/s0.html#sec-form-1">2026-12-23 15:40 UTC · s0 · form 1</a> · <span class="q-text">Chosen</span> · Answer: <strong>Alpha</strong></li>',
    );
    expect(html).toContain(
      '<span class="q-text">Typed</span> · Own answer: <span class="q-text">own words</span>',
    );
    expect(html).toContain("Sent by the host's timer, not counted</li>");
    expect(html).toContain('<span class="q-text">Cancelled</span> · Cancelled');
    expect(html).toContain("2026-12-23 15:43 UTC · s3 · form 4");
    expect(html).toContain(
      "time not measured · gone · form 5 (record page missing) · ",
    );
    expect(html).toContain('<span class="q-text">Nothing</span> · No answer');
    expect(html).toContain(
      '<span class="q-text">Attempted</span> · 2 attempts · No answer',
    );
    expect(html).toContain("newest 2026-12-23");
  });

  it("escapes hostile text in every place", () => {
    const hostile = '<script>alert("x")</script>';
    const formItem = item("2026-12-23T15:41:00.000Z", [
      question(hostile, {
        options: [option(`<img onerror=bad>${hostile}`, true)],
        typed: `"${hostile}"`,
      }),
    ]);
    const forms = [
      indexedForm(0, 1, formItem, [
        question(hostile, {
          options: [option(`<img onerror=bad>${hostile}`, true)],
          typed: `"${hostile}"`,
        }),
      ]),
    ];
    const html = render(
      questions([
        project("a".repeat(64), `<b>${hostile}</b>`, forms, [
          group([askedOnce(0)]),
        ]),
      ]),
      [
        {
          session: hostile,
          to: "2026-12-23T16:00:00.000Z",
          href: `records/"${hostile}.html`,
          forms: undefined,
        },
      ],
    );
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img onerror=bad>");
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(html).toContain(
      '<a href="records/&quot;&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;.html#sec-form-1">',
    );
  });

  it("names a helper session in a link, and leaves out main", () => {
    const main = item("2026-12-23T15:40:00.000Z", [question("Gap")]);
    const helper = item("2026-12-23T15:41:00.000Z", [question("Gap")], {
      node: 1,
    });
    const html = render(
      questions([
        project(
          "a".repeat(64),
          "alpha",
          [
            indexedForm(0, 1, main, [question("Gap")]),
            indexedForm(0, 2, helper, [question("Gap")]),
          ],
          [group([askedOnce(0), askedOnce(1)], { sessions: 1 })],
        ),
      ]),
      [record("same")],
    );
    expect(html).toContain(
      '<li><a href="records/same.html#sec-form-1">2026-12-23 15:40 UTC · same · form 1</a>',
    );
    expect(html).toContain(
      '<li><a href="records/same.html#sec-form-2">2026-12-23 15:41 UTC · same worker-1 · form 2</a>',
    );
    expect(html).not.toContain("· same main ·");
  });

  it("links each entry to its own record page", () => {
    const { data } = simple();
    const html = render(data, [
      record("01a2a5ee", "records/first.html"),
      record("01a2a5ff", "records/second.html"),
    ]);
    expect(html).toContain('<a href="records/first.html#sec-form-6">');
    expect(html).toContain('<a href="records/second.html#sec-form-3">');
    expect((html.match(/records\/first\.html/g) ?? []).length).toBe(1);
    expect((html.match(/records\/second\.html/g) ?? []).length).toBe(1);
  });

  it("takes the title and the newest date from the newest question", () => {
    const oldest = item("2026-12-20T09:00:00.000Z", [question("Old wording")]);
    const newest = item("2026-12-23T15:41:00.000Z", [
      question("Newest wording"),
    ]);
    const html = render(
      questions([
        project(
          "a".repeat(64),
          "alpha",
          [
            indexedForm(0, 1, oldest, [question("Old wording")]),
            indexedForm(1, 2, newest, [question("Newest wording")]),
          ],
          [group([askedOnce(0), askedOnce(1)])],
        ),
      ]),
      [record("one"), record("two")],
    );
    expect(html).toContain(
      '<summary><span class="q-text">Newest wording</span>',
    );
    expect(html).toContain("newest 2026-12-23");
    expect(html).not.toContain("Old wording</span> <span");
    expect(html).not.toContain("newest 2026-12-20");
  });

  it("counts three questions in two sessions", () => {
    const forms = Array.from({ length: 3 }, (_, index) => {
      const formItem = item(`2026-12-2${index + 1}T10:00:00.000Z`, [
        question(`Topic ${index}`),
      ]);
      return indexedForm(0, index + 1, formItem, [question(`Topic ${index}`)]);
    });
    const html = render(
      questions([
        project("a".repeat(64), "alpha", forms, [
          group([askedOnce(0), askedOnce(1), askedOnce(2)], { sessions: 2 }),
        ]),
      ]),
      [record("one")],
    );
    expect(html).toContain("3 questions · 2 sessions");
  });

  it("shows both groups of one project in their given order", () => {
    const first = item("2026-12-22T10:00:00.000Z", [question("First group")]);
    const second = item("2026-12-23T10:00:00.000Z", [question("Second group")]);
    const html = render(
      questions([
        project(
          "a".repeat(64),
          "alpha",
          [
            indexedForm(0, 1, first, [question("First group")]),
            indexedForm(1, 2, second, [question("Second group")]),
          ],
          [group([askedOnce(0)]), group([askedOnce(1)])],
        ),
      ]),
      [record("one"), record("two")],
    );
    const firstAt = html.indexOf("First group</span>");
    const secondAt = html.indexOf("Second group</span>");
    expect(firstAt).toBeGreaterThan(0);
    expect(secondAt).toBeGreaterThan(firstAt);
    expect((html.match(/<details class="qa">/g) ?? []).length).toBe(2);
  });

  /** One project whose groups ask one question each, in their own forms. */
  function pageOf(
    specs: {
      title: string;
      sessions: number;
      usual: string | null;
      folded?: boolean;
    }[],
  ): { data: IndexQuestions; records: IndexedRecord[] } {
    const forms: IndexedForm[] = [];
    const shown: QuestionGroup[] = [];
    const folded: QuestionGroup[] = [];
    specs.forEach((spec, at) => {
      const formItem = item(`2026-12-2${at + 1}T10:00:00.000Z`, [
        question(spec.title),
      ]);
      forms.push(indexedForm(at, at + 1, formItem, [question(spec.title)]));
      const one = group([askedOnce(at)], {
        sessions: spec.sessions,
        answers: spec.sessions,
        similarAnswers: spec.sessions,
        usualAnswer: spec.usual,
      });
      (spec.folded === true ? folded : shown).push(one);
    });
    return {
      data: questions([project("a".repeat(64), "alpha", forms, shown, folded)]),
      records: specs.map((_, at) => record(`s${at}`)),
    };
  }

  it("shows a usual answer from three sessions and folds the rest (AC-054)", () => {
    const { data, records } = pageOf([
      { title: "Shown question", sessions: 3, usual: "Merge the docs" },
      {
        title: "Two sessions",
        sessions: 2,
        usual: "Merge the docs",
        folded: true,
      },
      { title: "No usual answer", sessions: 3, usual: null, folded: true },
    ]);
    const html = render(data, records);
    expect(html).toContain(
      '<details class="qa"><summary><span class="hint mark">2 more groups</span> <span class="hint">from only two sessions, or without a usual answer</span></summary>',
    );
    expect(html).not.toContain('<details class="qa" open>');
    expect(html.indexOf("Shown question")).toBeLessThan(
      html.indexOf("2 more groups"),
    );
    // No group is missing or doubled: one title and one listed question each.
    for (const title of ["Shown question", "Two sessions", "No usual answer"])
      expect((html.match(new RegExp(title, "g")) ?? []).length).toBe(2);
    expect((html.match(/class="qa"/g) ?? []).length).toBe(4);
  });

  it("opens the folded part, without more, when no group is shown", () => {
    const { data, records } = pageOf([
      {
        title: "First group",
        sessions: 2,
        usual: "Merge the docs",
        folded: true,
      },
      { title: "Second group", sessions: 3, usual: null, folded: true },
    ]);
    const html = render(data, records);
    expect(html).toContain(
      '<details class="qa" open><summary><span class="hint mark">2 groups</span> <span class="hint">from only two sessions, or without a usual answer</span></summary>',
    );
    expect(html).not.toContain("more groups");
  });

  it("says one more group for a single folded group", () => {
    const { data, records } = pageOf([
      { title: "Shown group", sessions: 3, usual: "Merge the docs" },
      {
        title: "Folded group",
        sessions: 2,
        usual: "Merge the docs",
        folded: true,
      },
    ]);
    const html = render(data, records);
    expect(html).toContain('<span class="hint mark">1 more group</span>');
    expect(html).not.toContain("1 more groups");
  });

  it("writes no empty part without folded groups", () => {
    const { data, records } = pageOf([
      { title: "Shown group", sessions: 3, usual: "Merge the docs" },
    ]);
    const html = render(data, records);
    expect(html).not.toContain("from only two sessions");
    expect(html).not.toContain("0 more groups");
    expect((html.match(/class="qa"/g) ?? []).length).toBe(1);
  });

  it("writes the usual answer escaped, on one line, cut after 80 code points", () => {
    const usual = (text: string) => {
      const { data, records } = pageOf([
        { title: "Group", sessions: 3, usual: text },
      ]);
      return render(data, records);
    };
    const hostile = usual('<img src=x onerror=alert(1)> "quoted"');
    expect(hostile).toContain(
      "usual answer: “&lt;img src=x onerror=alert(1)&gt; &quot;quoted&quot;”",
    );
    expect(hostile).not.toContain("<img src=x");
    expect(usual("Merge\n\t the   docs")).toContain(
      "usual answer: “Merge the docs”",
    );
    expect(usual("x".repeat(81))).toContain(
      `usual answer: “${"x".repeat(80)}…”`,
    );
    expect(usual("x".repeat(81))).not.toContain(
      `usual answer: “${"x".repeat(81)}`,
    );
    expect(usual("😀".repeat(81))).toContain(
      `usual answer: “${"😀".repeat(80)}…”`,
    );
  });

  it("escapes the session of a record without a page", () => {
    const formItem = item("2026-12-23T10:00:00.000Z", [question("Gap")]);
    const html = render(
      questions([
        project(
          "a".repeat(64),
          "alpha",
          [indexedForm(0, 1, formItem, [question("Gap")])],
          [group([askedOnce(0)])],
        ),
      ]),
      [record('<b>&"', null)],
    );
    expect(html).toContain(
      "2026-12-23 10:00 UTC · &lt;b&gt;&amp;&quot; · form 1 (record page missing) · ",
    );
    expect(html).not.toContain('<b>&"');
    expect(html).not.toContain("<b>");
  });
});
