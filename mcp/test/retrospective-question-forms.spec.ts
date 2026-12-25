import { describe, expect, it, vi } from "vitest";
import {
  readQuestionForm,
  type FormQuestion,
  type FormReading,
  type RawQuestionForm,
} from "../src/retrospective/question-text";
import { redactCommand } from "../src/retrospective/permission-requests";
import {
  addQuestionText,
  createQuestionFormCollector,
  mergeQuestionForms,
  type SessionQuestionForms,
} from "../src/retrospective/question-forms";

type Result = NonNullable<RawQuestionForm["result"]>;

function htmlForm(html: string, result: Result | null = null): RawQuestionForm {
  return { args: { html }, result };
}

function listForm(
  questions: unknown,
  result: Result | null = null,
): RawQuestionForm {
  return { args: { questions }, result };
}

function textResult(...parts: string[]): Result {
  return {
    content: parts.map((text) => ({ type: "text", text })),
    details: null,
  };
}

function mapResult(answers: unknown, details: unknown = null): Result {
  return {
    content: [
      { type: "text", text: `User answers: ${JSON.stringify(answers)}` },
    ],
    details,
  };
}

function included(reading: FormReading): {
  questions: FormQuestion[];
} {
  if (reading.text !== "included") {
    throw new Error(`expected included reading, got ${reading.text}`);
  }
  return reading;
}

function questionsOf(reading: FormReading): FormQuestion[] {
  return included(reading).questions;
}

function labelsOf(question: FormQuestion): string[] {
  return question.options.map((option) => option.label);
}

function chosenOf(question: FormQuestion): boolean[] {
  return question.options.map((option) => option.chosen);
}

const ENV_FIELDSET = `<fieldset>
  <legend>Deploy where?</legend>
  <label><input type="radio" name="env" value="staging" checked> Staging</label>
  <label><input type="radio" name="env" value="prod"> Production (recommended)</label>
</fieldset>`;

describe("question text extraction", () => {
  it("matches per-node rows in item order, independent of mixed, equal, or missing times", () => {
    const part = {
      state: "measured" as const,
      sessionsNotMeasured: 0,
      counts: { total: 4, answered: 0, cancelled: 4, unreadable: 0 },
      items: [
        {
          node: 0,
          at: "2025-01-01T00:00:03Z",
          status: "cancelled" as const,
          openSeconds: 1,
        },
        {
          node: 1,
          at: "2025-01-01T00:00:01Z",
          status: "cancelled" as const,
          openSeconds: 1,
        },
        {
          node: 0,
          at: "2025-01-01T00:00:01Z",
          status: "cancelled" as const,
          openSeconds: 1,
        },
        { node: 1, at: null, status: "cancelled" as const, openSeconds: 1 },
      ],
      itemsOmitted: 0,
    };
    const before = structuredClone(part);
    const result = addQuestionText(
      part,
      [
        {
          text: "allowed",
          rows: [
            htmlForm('<label>First <input name="first"></label>'),
            htmlForm('<label>Third <input name="third"></label>'),
          ],
        },
        {
          text: "allowed",
          rows: [
            htmlForm('<label>Second <input name="second"></label>'),
            htmlForm('<label>Fourth <input name="fourth"></label>'),
          ],
        },
      ],
      { id: "p", name: "project" },
    );
    expect(
      result.items.map((item) => item.questions?.[0]?.key ?? item.text),
    ).toEqual(["first", "second", "third", "unreadable"]);
    expect(result.project).toEqual({ id: "p", name: "project" });
    expect(part).toEqual(before);
  });
});

describe("question text refusal attachment", () => {
  it("preserves refusal reasons and includes cancelled questions without answers", () => {
    const reasons = [
      "text-off",
      "started-earlier",
      "project-unknown",
      "another-project",
      "folder-changed",
      "moved",
      "unreadable",
      "limit",
      "allowed",
    ] as const;
    const part = {
      state: "measured" as const,
      sessionsNotMeasured: 0,
      counts: {
        total: reasons.length,
        answered: 0,
        cancelled: reasons.length,
        unreadable: 0,
      },
      items: reasons.map((_, node) => ({
        node,
        at: new Date(node + 1).toISOString(),
        status: "cancelled" as const,
        openSeconds: null,
      })),
      itemsOmitted: 0,
    };
    const raw = htmlForm(
      '<fieldset><legend>Cancelled question</legend><label><input type="radio" name="q" value="v" checked>Option</label></fieldset>',
    );
    const result = addQuestionText(
      part,
      reasons.map((reason) => ({
        text:
          reason === "unreadable" || reason === "limit" ? "allowed" : reason,
        rows:
          reason === "unreadable"
            ? [null]
            : reason === "limit"
              ? ["limit"]
              : [raw],
      })),
      { id: "p", name: "project" },
    );
    expect(result.items.slice(0, 6).map((item) => item.text)).toEqual(
      reasons.slice(0, 6),
    );
    expect(result.items[6]?.text).toBe("unreadable");
    expect(result.items[7]?.text).toBe("limit");
    expect(result.items[8]?.text).toBe("included");
    expect(result.items[8]?.questions?.[0]?.options[0]?.chosen).toBe(false);
    expect(result.items[8]?.questions?.[0]?.typed).toBeNull();
  });
});

describe("question text inclusion byte boundary", () => {
  it("includes exactly 256 KiB, limits +1 byte, and marks the next readable form as limit", () => {
    const limit = 256 * 1024;
    const rawAt = (length: number): RawQuestionForm =>
      listForm([{ id: "q", question: "x".repeat(length), options: [] }]);
    const sizeAt = (length: number): number => {
      const reading = readQuestionForm(rawAt(length), false);
      if (reading.text !== "included")
        throw new Error("fixture must be readable");
      return Buffer.byteLength(JSON.stringify(reading.questions), "utf8");
    };
    const fullBytes = sizeAt(2_000);
    const tailSizes = new Map<number, number>();
    for (let length = 1; length <= 2_000; length += 1)
      tailSizes.set(sizeAt(length), length);
    const makeInputs = (target: number): RawQuestionForm[] => {
      for (
        let fullCount = Math.floor(target / fullBytes);
        fullCount >= 0;
        fullCount -= 1
      ) {
        const tail = target - fullCount * fullBytes;
        const tailLength = tailSizes.get(tail);
        if (tailLength !== undefined) {
          return [
            ...Array.from({ length: fullCount }, () => rawAt(2_000)),
            rawAt(tailLength),
          ];
        }
      }
      throw new Error(`could not construct a ${target}-byte fixture`);
    };
    const add = (rawRows: RawQuestionForm[]) => {
      const items = rawRows.map((_, index) => ({
        node: 0,
        at: new Date(index + 1).toISOString(),
        status: "cancelled" as const,
        openSeconds: 1,
      }));
      const part = {
        state: "measured" as const,
        sessionsNotMeasured: 0,
        counts: {
          total: items.length,
          answered: 0,
          cancelled: items.length,
          unreadable: 0,
        },
        items,
        itemsOmitted: 0,
      };
      return addQuestionText(part, [{ text: "allowed", rows: rawRows }], {
        id: "p",
        name: "project",
      });
    };

    const exact = add(makeInputs(limit));
    expect(exact.items.every((item) => item.text === "included")).toBe(true);

    const aboveInputs = makeInputs(limit + 1);
    aboveInputs.push(
      htmlForm('<label>Readable afterwards <input name="after"></label>'),
    );
    const above = add(aboveInputs);
    expect(above.items.at(-2)?.text).toBe("limit");
    expect(above.items.at(-1)?.text).toBe("limit");
  });
});

describe("layout A: one html form", () => {
  it("reads a legend and keeps preselected apart from recommended", () => {
    const [question] = questionsOf(
      readQuestionForm(htmlForm(ENV_FIELDSET), false),
    );
    expect(question.key).toBe("env");
    expect(question.question).toBe("Deploy where?");
    expect(question.options).toEqual([
      {
        label: "Staging",
        preselected: true,
        recommended: false,
        chosen: false,
      },
      {
        label: "Production (recommended)",
        preselected: false,
        recommended: true,
        chosen: false,
      },
    ]);
    expect(question.typed).toBeNull();
    expect(question.shortened).toBe(false);
  });

  it("groups several checkboxes with one name into one question", () => {
    const html = `<fieldset><legend>Checks</legend>
      <label><input type="checkbox" name="checks" value="lint" checked> Lint</label>
      <label><input type="checkbox" name="checks" value="test"> Test</label>
    </fieldset>`;
    const reading = included(readQuestionForm(htmlForm(html), false));
    expect(reading.questions).toHaveLength(1);
    expect(labelsOf(reading.questions[0])).toEqual(["Lint", "Test"]);
    expect(reading.questions[0].options.map((o) => o.preselected)).toEqual([
      true,
      false,
    ]);
  });

  it("reads a text field from its own label", () => {
    const html = `<form><label>Your name <input name="who" type="text"></label></form>`;
    const reading = included(readQuestionForm(htmlForm(html), false));
    expect(reading.questions).toHaveLength(1);
    expect(reading.questions[0].key).toBe("who");
    expect(reading.questions[0].question).toBe("Your name");
    expect(reading.questions[0].options).toEqual([]);
  });

  it("uses a text control's own label, then legend, then key", () => {
    const html = `<fieldset>
      <legend>Which branch?</legend>
      <label><input name="branch" type="text"></label>
      <label>Notes<textarea name="notes"></textarea></label>
    </fieldset>
    <label><input name="plain" type="text"></label>`;
    const questions = questionsOf(readQuestionForm(htmlForm(html), false));
    expect(questions.map((question) => question.question)).toEqual([
      "Which branch?",
      "Notes",
      "plain",
    ]);
  });

  it("uses a select's label without a legend and reads its options", () => {
    const html = `<form><label>Colour
      <select name="colour">
        <option value="red">Red</option>
        <option value="blue" selected>Blue</option>
      </select>
    </label></form>`;
    const reading = included(readQuestionForm(htmlForm(html), false));
    const [question] = reading.questions;
    expect(question.key).toBe("colour");
    expect(question.question).toBe("Colour");
    expect(question.options).toEqual([
      { label: "Red", preselected: false, recommended: false, chosen: false },
      { label: "Blue", preselected: true, recommended: false, chosen: false },
    ]);
  });

  it("uses a select label, then legend, then key like text fields", () => {
    const cases: Array<{
      name: string;
      html: string;
      expected: string[];
    }> = [
      {
        name: "label around a select",
        html: '<label>Which database? <select name="db"><option value="a">Alpha</option><option value="b" selected>Beta</option></select></label>',
        expected: ["Which database?"],
      },
      {
        name: "label after the select",
        html: '<label><select name="db"><option value="a">Alpha</option></select> Which database?</label>',
        expected: ["Which database?"],
      },
      {
        name: "label with for",
        html: '<label for="x">Which database?</label><select id="x" name="db"><option value="a">Alpha</option></select>',
        expected: ["Which database?"],
      },
      {
        name: "select in a fieldset with a legend",
        html: '<fieldset><legend>Which database?</legend><select name="db"><option value="a">Alpha</option></select></fieldset>',
        expected: ["Which database?"],
      },
      {
        name: "select in a fieldset, legend and label",
        html: '<fieldset><legend>Storage</legend><label>Which database? <select name="db"><option value="a">Alpha</option></select></label></fieldset>',
        expected: ["Which database?"],
      },
      {
        name: "text field with a label",
        html: '<label>Name of the branch <input type="text" name="branch"></label>',
        expected: ["Name of the branch"],
      },
      {
        name: "text area with a label",
        html: '<label>Notes for the reviewer <textarea name="notes"></textarea></label>',
        expected: ["Notes for the reviewer"],
      },
      {
        name: "single box",
        html: '<label><input type="checkbox" name="agree"> I agree with the plan</label>',
        expected: ["I agree with the plan"],
      },
      {
        name: "select without any label",
        html: '<select name="db"><option value="a">Alpha</option></select>',
        expected: ["db"],
      },
      {
        name: "paragraph before a select (help text)",
        html: '<p>Which database?</p><select name="db"><option value="a">Alpha</option></select>',
        expected: ["Which database?", "db"],
      },
    ];

    for (const { name, html, expected } of cases) {
      const [question] = questionsOf(readQuestionForm(htmlForm(html), false));
      expect(expected, name).toContain(question.question);
    }
  });

  it("keeps separate select labels in one fieldset", () => {
    const html = `<fieldset>
      <legend>Storage options</legend>
      <label>Primary database
        <select name="primary"><option value="a">Alpha</option></select>
      </label>
      <label>Fallback database
        <select name="fallback"><option value="b">Beta</option></select>
      </label>
    </fieldset>`;
    const questions = questionsOf(readQuestionForm(htmlForm(html), false));
    expect(questions.map((question) => question.question)).toEqual([
      "Primary database",
      "Fallback database",
    ]);
  });

  it("applies a label to a multiple select with more than one chosen option", () => {
    const html = `<label>Storage engines
      <select multiple name="engines">
        <option value="sql">SQL</option>
        <option value="kv">Key-value</option>
        <option value="doc">Document</option>
      </select>
    </label>`;
    const reading = included(
      readQuestionForm(
        htmlForm(html, mapResult({ engines: ["sql", "doc"] })),
        true,
      ),
    );
    expect(reading.questions[0].question).toBe("Storage engines");
    expect(chosenOf(reading.questions[0])).toEqual([true, false, true]);
  });

  it("shares one label's text between its select and text field", () => {
    const html = `<label>Choose both
      <select name="choice"><option value="a">Alpha</option></select>
      <input name="typed">
    </label>`;
    const questions = questionsOf(readQuestionForm(htmlForm(html), false));
    expect(
      questions.map((question) => [question.key, question.question]),
    ).toEqual([
      ["choice", "Choose both"],
      ["typed", "Choose both"],
    ]);
  });

  it("reads a single checkbox without a legend as its own question", () => {
    const html = `<label><input type="checkbox" name="agree"> I agree</label>`;
    const [question] = questionsOf(readQuestionForm(htmlForm(html), false));
    expect(question.key).toBe("agree");
    expect(question.question).toBe("I agree");
    expect(question.options).toEqual([
      { label: "Yes", preselected: false, recommended: false, chosen: false },
    ]);
  });

  it("reads a deck with one answered and one skipped card", () => {
    const html = `<booldeck yes="Go" no="Stop">
      <card name="cache"><p>Use the cache?</p></card>
      <card name="ship" yes="Ship" no="Hold"><p>Release now?</p></card>
    </booldeck>`;
    const reading = included(
      readQuestionForm(htmlForm(html, mapResult({ cache: true })), true),
    );
    expect(reading.questions).toHaveLength(2);
    const [cache, ship] = reading.questions;
    expect(cache.key).toBe("cache");
    expect(cache.question).toBe("Use the cache?");
    expect(labelsOf(cache)).toEqual(["Go", "Stop"]);
    expect(chosenOf(cache)).toEqual([true, false]);
    expect(ship.key).toBe("ship");
    expect(ship.question).toBe("Release now?");
    expect(labelsOf(ship)).toEqual(["Ship", "Hold"]);
    expect(chosenOf(ship)).toEqual([false, false]);
    expect(ship.options.every((option) => option.preselected === false)).toBe(
      true,
    );
  });

  it("ignores fields that stand inside a card", () => {
    const html = `<booldeck>
      <card name="only"><p>Really?</p>
        <label><input type="radio" name="inner" value="x">Inner</label>
      </card>
    </booldeck>`;
    const reading = included(readQuestionForm(htmlForm(html), false));
    expect(reading.questions).toHaveLength(1);
    expect(reading.questions[0].key).toBe("only");
  });

  it("falls back to the picture alt of a card and to the deck labels", () => {
    const html = `<booldeck yes="Yep" no="Nope">
      <card name="pic"><img src="a.png" alt="Open the gate?"></card>
    </booldeck>`;
    const [question] = questionsOf(readQuestionForm(htmlForm(html), false));
    expect(question.question).toBe("Open the gate?");
    expect(labelsOf(question)).toEqual(["Yep", "Nope"]);
  });

  it("ignores a field without a name and a hidden input", () => {
    const html = `<form>
      <input type="text">
      <input type="hidden" name="token" value="x">
      <label>Shown <input name="shown" type="text"></label>
    </form>`;
    const reading = included(readQuestionForm(htmlForm(html), false));
    expect(reading.questions.map((q) => q.key)).toEqual(["shown"]);
  });
});

describe("layout B: a list of questions", () => {
  it("reads one question with a recommended index", () => {
    const reading = included(
      readQuestionForm(
        listForm([
          {
            id: "framework",
            question: "Which framework?",
            options: [{ label: "React" }, { label: "Vue" }],
            recommended: 0,
          },
        ]),
        false,
      ),
    );
    expect(reading.questions).toHaveLength(1);
    const [question] = reading.questions;
    expect(question.key).toBe("framework");
    expect(question.question).toBe("Which framework?");
    expect(question.options).toEqual([
      { label: "React", preselected: null, recommended: true, chosen: false },
      { label: "Vue", preselected: null, recommended: false, chosen: false },
    ]);
  });

  it("reads several questions, a multi question and the word rule", () => {
    const reading = included(
      readQuestionForm(
        listForm([
          {
            id: "first",
            question: "First?",
            options: [{ label: "One" }, { label: "Two" }],
            multi: true,
          },
          {
            id: "second",
            question: "Second?",
            options: [{ label: "Three" }, { label: "Four (Recommended)" }],
          },
        ]),
        false,
      ),
    );
    expect(reading.questions.map((q) => q.key)).toEqual(["first", "second"]);
    expect(labelsOf(reading.questions[0])).toEqual(["One", "Two"]);
    expect(reading.questions[1].options.map((o) => o.recommended)).toEqual([
      false,
      true,
    ]);
  });

  it("keeps header, description and preview out of the text", () => {
    const reading = readQuestionForm(
      listForm([
        {
          id: "q",
          question: "Real question?",
          header: "HEADERMARK",
          description: "DESCRIPTIONMARK",
          preview: "PREVIEWMARK",
          options: [{ label: "One" }],
        },
      ]),
      false,
    );
    expect(JSON.stringify(reading)).not.toContain("MARK");
  });
});

describe("answers", () => {
  it("reads a map answer and ignores names that are no question", () => {
    const reading = included(
      readQuestionForm(
        htmlForm(ENV_FIELDSET, mapResult({ env: "prod", other: "ignored" })),
        true,
      ),
    );
    expect(chosenOf(reading.questions[0])).toEqual([false, true]);
    expect(reading.questions[0].typed).toBeNull();
  });

  it("keeps an own answer in a radio group as typed text", () => {
    const reading = included(
      readQuestionForm(
        htmlForm(ENV_FIELDSET, mapResult({ env: "my machine" })),
        true,
      ),
    );
    expect(chosenOf(reading.questions[0])).toEqual([false, false]);
    expect(reading.questions[0].typed).toBe("my machine");
  });

  it("preserves plain text across HTML answers and the list layout", () => {
    const radio = `<fieldset><legend>Which type?</legend>
      <label><input type="radio" name="q" value="a"> List&lt;String&gt;</label>
      <label><input type="radio" name="q" value="b"> Set</label>
    </fieldset>`;
    const list = [
      {
        id: "q",
        question: "Use List<String> or Map<K, V>?",
        options: [
          { label: "List<String>" },
          { label: "Map<K, V> (Recommended)" },
        ],
        recommended: 1,
      },
    ];
    const secret = `ghp_${"a1B2".repeat(9)}`;
    const cases: Array<{
      name: string;
      form: RawQuestionForm;
      inspect: (question: FormQuestion) => unknown;
      expected: unknown;
    }> = [
      {
        name: "own answer with a generic type",
        form: htmlForm(radio, mapResult({ q: "Map<string, number>" })),
        inspect: (question) => question.typed,
        expected: "Map<string, number>",
      },
      {
        name: "own answer with a comparison",
        form: htmlForm(radio, mapResult({ q: "if a < b and c > d" })),
        inspect: (question) => question.typed,
        expected: "if a < b and c > d",
      },
      {
        name: "own answer with a tag",
        form: htmlForm(radio, mapResult({ q: "wrap it in <details> please" })),
        inspect: (question) => question.typed,
        expected: "wrap it in <details> please",
      },
      {
        name: "own answer with entity words",
        form: htmlForm(radio, mapResult({ q: "write &lt; as text" })),
        inspect: (question) => question.typed,
        expected: "write &lt; as text",
      },
      {
        name: "own answer in a text field",
        form: htmlForm(
          '<label>Type <input name="q"></label>',
          mapResult({ q: "Promise<void>" }),
        ),
        inspect: (question) => question.typed,
        expected: "Promise<void>",
      },
      {
        name: "own answer over several lines",
        form: htmlForm(radio, mapResult({ q: "one\n  two" })),
        inspect: (question) => question.typed,
        expected: "one two",
      },
      {
        name: "option from HTML, chosen by value",
        form: htmlForm(radio, mapResult({ q: "a" })),
        inspect: (question) =>
          question.options.map((option) => [option.label, option.chosen]),
        expected: [
          ["List<String>", true],
          ["Set", false],
        ],
      },
      {
        name: "question of the list layout",
        form: listForm(list, textResult("User selected: List<String>")),
        inspect: (question) => question.question,
        expected: "Use List<String> or Map<K, V>?",
      },
      {
        name: "options of the list layout",
        form: listForm(list, textResult("User selected: List<String>")),
        inspect: (question) =>
          question.options.map((option) => [option.label, option.chosen]),
        expected: [
          ["List<String>", true],
          ["Map<K, V> (Recommended)", false],
        ],
      },
      {
        name: "own answer of the list layout",
        form: listForm(
          list,
          textResult("User provided custom input: use Set<String>"),
        ),
        inspect: (question) => question.typed,
        expected: "use Set<String>",
      },
      {
        name: "a secret in an own answer is removed",
        form: htmlForm(radio, mapResult({ q: `token ${secret} here` })),
        inspect: (question) => question.typed?.includes(secret) ?? false,
        expected: false,
      },
      {
        name: "a secret in a tag in an own answer is removed",
        form: htmlForm(
          radio,
          mapResult({ q: `<a href="https://x.example/?token=${secret}">` }),
        ),
        inspect: (question) => question.typed?.includes(secret) ?? false,
        expected: false,
      },
    ];

    for (const { name, form, inspect, expected } of cases) {
      const reading = readQuestionForm(form, true);
      expect(reading.text, name).toBe("included");
      const [question] = questionsOf(reading);
      expect(inspect(question), name).toEqual(expected);
    }
  });

  it("keeps tags in an own answer while removing secrets", () => {
    const secret = `ghp_${"a1B2".repeat(9)}`;
    const reading = included(
      readQuestionForm(
        htmlForm(
          '<label>Answer <input name="q"></label>',
          mapResult({ q: `<b>${secret}</b>` }),
        ),
        true,
      ),
    );
    expect(reading.questions[0].typed).toContain("<b>");
    expect(reading.questions[0].typed).not.toContain(secret);
  });

  it("matches a plain list label with angle brackets in structured answers", () => {
    const reading = included(
      readQuestionForm(
        listForm(
          [
            {
              id: "q",
              question: "Which type?",
              options: [{ label: "List<String>" }, { label: "List" }],
            },
          ],
          {
            content: null,
            details: { answers: [{ name: "q", answer: "List" }] },
          },
        ),
        true,
      ),
    );
    expect(reading.questions[0].options.map((option) => option.label)).toEqual([
      "List<String>",
      "List",
    ]);
    expect(chosenOf(reading.questions[0])).toEqual([false, true]);
  });

  it("keeps a plain own answer that consists only of tags", () => {
    const reading = included(
      readQuestionForm(
        htmlForm(
          '<label>Answer <input name="q"></label>',
          mapResult({ q: "<b></b>" }),
        ),
        true,
      ),
    );
    expect(reading.questions[0].typed).toBe("<b></b>");
  });

  it("joins several typed values and turns numbers and booleans into text", () => {
    const html = `<form>
      <label>Free <input name="free" type="text"></label>
      <label>Count <input name="count" type="number"></label>
      <label>Flag <input name="flag" type="text"></label>
    </form>`;
    const reading = included(
      readQuestionForm(
        htmlForm(
          html,
          mapResult({ free: ["one", "two"], count: 42, flag: false }),
        ),
        true,
      ),
    );
    const byKey = new Map(reading.questions.map((q) => [q.key, q]));
    expect(byKey.get("free")?.typed).toBe("one, two");
    expect(byKey.get("count")?.typed).toBe("42");
    expect(byKey.get("flag")?.typed).toBe("false");
  });

  it("drops everything after the map, including option notes", () => {
    const result: Result = {
      content: [
        { type: "text", text: `User answers: {"env":"prod"}` },
        { type: "text", text: "Option notes: OPTIONMARK" },
      ],
      details: null,
    };
    const reading = included(
      readQuestionForm(htmlForm(ENV_FIELDSET, result), true),
    );
    expect(chosenOf(reading.questions[0])).toEqual([false, true]);
    expect(JSON.stringify(reading)).not.toContain("OPTIONMARK");
  });

  it("handles brackets inside strings when reading the map", () => {
    const result = textResult(
      'User answers: {"free":"a } b","skip":"ignored"} trailing',
    );
    const html = `<label>Free <input name="free" type="text"></label>`;
    const reading = included(readQuestionForm(htmlForm(html, result), true));
    expect(reading.questions[0].typed).toBe("a } b");
  });

  it("reads structured answers, several labels and Other", () => {
    const details = {
      answers: [
        {
          name: "env",
          question: "QUESTIONMARK",
          answer: "Staging, Production (recommended)",
        },
        { name: "free", answer: "Other: my own" },
      ],
    };
    const html = `<form>${ENV_FIELDSET}
      <label>Free <input name="free" type="text"></label>
    </form>`;
    const result: Result = { content: null, details };
    const reading = included(readQuestionForm(htmlForm(html, result), true));
    const byKey = new Map(reading.questions.map((q) => [q.key, q]));
    expect(chosenOf(byKey.get("env")!)).toEqual([true, true]);
    expect(byKey.get("free")?.typed).toBe("my own");
    expect(JSON.stringify(reading)).not.toContain("QUESTIONMARK");
  });

  it("keeps a structured own answer as typed text", () => {
    const result: Result = {
      content: null,
      details: {
        answers: [{ name: "env", question: "MARK", answer: "my own machine" }],
      },
    };
    const reading = included(
      readQuestionForm(htmlForm(ENV_FIELDSET, result), true),
    );
    expect(chosenOf(reading.questions[0])).toEqual([false, false]);
    expect(reading.questions[0].typed).toBe("my own machine");
  });

  it("reads User selected and User provided custom input for one question", () => {
    const questions = [
      {
        id: "framework",
        question: "Which?",
        options: [{ label: "React" }, { label: "Vue" }],
      },
    ];
    const selected = included(
      readQuestionForm(
        listForm(questions, textResult("User selected: React")),
        true,
      ),
    );
    expect(chosenOf(selected.questions[0])).toEqual([true, false]);

    const own = included(
      readQuestionForm(
        listForm(questions, textResult("User selected: Svelte")),
        true,
      ),
    );
    expect(own.questions[0].typed).toBe("Svelte");

    const custom = included(
      readQuestionForm(
        listForm(questions, textResult("User provided custom input: my own")),
        true,
      ),
    );
    expect(custom.questions[0].typed).toBe("my own");
  });

  it("reads lines after User answers with quotes, brackets and line breaks", () => {
    const questions = [
      {
        id: "framework",
        question: "Which?",
        options: [{ label: "React" }, { label: "Vue" }],
      },
      { id: "notes", question: "Notes?" },
      {
        id: "picks",
        question: "Picks?",
        options: [{ label: "One" }, { label: "Two" }],
      },
    ];
    const result = textResult(
      "User answers:",
      'framework: "React"',
      "notes: first line",
      "  second line",
      "picks: [One, Two]",
    );
    const reading = included(
      readQuestionForm(listForm(questions, result), true),
    );
    const byKey = new Map(reading.questions.map((q) => [q.key, q]));
    expect(byKey.get("framework")?.typed).toBe("React");
    expect(byKey.get("notes")?.typed).toBe("first line second line");
    expect(chosenOf(byKey.get("picks")!)).toEqual([true, true]);
  });

  it("turns a quoted empty answer in the lines layout into null", () => {
    const reading = included(
      readQuestionForm(
        listForm(
          [{ id: "a", question: "Answer?" }],
          textResult("User answers:", 'a: ""'),
        ),
        true,
      ),
    );
    expect(reading.questions[0].typed).toBeNull();
  });

  it("does not read layout B answer lines for a layout A form", () => {
    const reading = readQuestionForm(
      htmlForm(ENV_FIELDSET, textResult("User selected: prod")),
      true,
    );
    expect(reading).toEqual({ text: "unreadable" });
  });

  it("reads timed-out answer maps without storing timer metadata", () => {
    const timeout = included(
      readQuestionForm(
        htmlForm(
          ENV_FIELDSET,
          textResult(
            `No answer before the timeout; submitted the form's current values: {"env":"prod"}`,
          ),
        ),
        true,
      ),
    );
    expect(chosenOf(timeout.questions[0])).toEqual([false, true]);
    expect(timeout).not.toHaveProperty("sentByTimer");
  });
});

describe("explanations are never kept", () => {
  it("drops text before, inside and after a fieldset", () => {
    const html = `<form>BEFOREMARK
      <fieldset><legend>Question?</legend>INSIDEMARK
        <label><input type="radio" name="q" value="a">A</label>
      </fieldset>AFTERMARK</form>`;
    const reading = readQuestionForm(
      htmlForm(html, mapResult({ q: "a" })),
      true,
    );
    expect(included(reading).questions[0].question).toBe("Question?");
    expect(labelsOf(included(reading).questions[0])).toEqual(["A"]);
    expect(JSON.stringify(reading)).not.toContain("MARK");
  });
});

describe("a cancelled form", () => {
  it("keeps questions and options but no answer", () => {
    const html = `<fieldset><legend>Cancelled?</legend>
      <label><input type="radio" name="c" value="yes" checked>Yes</label>
    </fieldset>`;
    const reading = included(
      readQuestionForm(
        htmlForm(html, textResult('User answers: {"c":"yes"}', "RESULTMARK")),
        false,
      ),
    );
    expect(reading.questions[0].options[0].preselected).toBe(true);
    expect(chosenOf(reading.questions[0])).toEqual([false]);
    expect(reading.questions[0].typed).toBeNull();
    expect(JSON.stringify(reading)).not.toContain("RESULTMARK");
  });
});

describe("secrets", () => {
  const SK = "sk-abcdefghijklmnopqrstuvwx";

  it("removes a secret from a question", () => {
    const html = `<fieldset><legend>Use ${SK}?</legend>
      <label><input type="radio" name="s" value="a">A</label>
    </fieldset>`;
    const reading = included(readQuestionForm(htmlForm(html), false));
    expect(reading.questions[0].question).not.toContain("sk-");
    expect(reading.questions[0].question).toContain("[redacted]");
  });

  it("removes a secret from an option and from a typed answer", () => {
    const html = `<fieldset><legend>Pick</legend>
      <label><input type="radio" name="s" value="a">Use ${SK}</label>
    </fieldset>`;
    const result = mapResult({ s: "ghp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" });
    const reading = included(readQuestionForm(htmlForm(html, result), true));
    expect(reading.questions[0].options[0].label).not.toContain("sk-");
    expect(reading.questions[0].typed).not.toContain("ghp_");
    expect(reading.questions[0].typed).toBe("[redacted]");
  });

  it("removes a secret that tags split and that entities hide", () => {
    const split = `<fieldset><legend>Key sk-<b>abcdefghijklmnop</b></legend>
      <label><input type="radio" name="s" value="a">A</label>
    </fieldset>`;
    const splitReading = included(readQuestionForm(htmlForm(split), false));
    expect(splitReading.questions[0].question).not.toContain("sk-");

    const entity = `<fieldset><legend>Key &#115;k-abcdefghijklmnop</legend>
      <label><input type="radio" name="s" value="a">A</label>
    </fieldset>`;
    const entityReading = included(readQuestionForm(htmlForm(entity), false));
    expect(entityReading.questions[0].question).not.toContain("sk-");
  });

  it("removes a secret that stands across the cut", () => {
    const legend = "a".repeat(1999) + " " + SK;
    const html = `<fieldset><legend>${legend}</legend>
      <label><input type="radio" name="s" value="a">A</label>
    </fieldset>`;
    const reading = included(readQuestionForm(htmlForm(html), false));
    expect(reading.questions[0].question).not.toContain("sk-");
    expect(reading.questions[0].shortened).toBe(true);
  });

  it("replaces a field name that looks like a secret by its position", () => {
    const html = `<label>Name <input name="${SK}" type="text"></label>`;
    const [question] = questionsOf(readQuestionForm(htmlForm(html), false));
    expect(question.key).toBe("field-1");
    expect(question.question).toBe("Name");
  });

  it("always redacts what was typed into a password field", () => {
    const html = `<label>API key <input type="password" name="key"></label>`;
    const reading = included(
      readQuestionForm(htmlForm(html, mapResult({ key: "hunter2" })), true),
    );
    expect(reading.questions[0].typed).toBe("[redacted]");
    expect(JSON.stringify(reading)).not.toContain("hunter2");
  });
});

describe("markup", () => {
  it("drops script content and keeps surrounding text", () => {
    const html = `<fieldset><legend>Safe<script>alert("MARK")</script>text</legend>
      <label><input type="radio" name="m" value="a">A</label>
    </fieldset>`;
    const reading = included(readQuestionForm(htmlForm(html), false));
    expect(reading.questions[0].question).toBe("Safetext");
    expect(JSON.stringify(reading)).not.toContain("MARK");
  });

  it("keeps an image alt but not its handler, and a link text but not its address", () => {
    const html = `<fieldset><legend>Pick</legend>
      <label><input type="radio" name="m" value="a"><img src="x" onerror="MARK()" alt="Picture"> <a href="https://example.test/a">Link</a></label>
    </fieldset>`;
    const reading = included(readQuestionForm(htmlForm(html), false));
    expect(reading.questions[0].options[0].label).toBe("Picture Link");
    const stored = JSON.stringify(reading);
    expect(stored).not.toContain("MARK");
    expect(stored).not.toContain("example.test");
  });

  it("survives a broken tag, a tag that is never closed and a comment that is never closed", () => {
    const broken = `<fieldset><legend>Broken?</legend>
      <label><input type="radio" name="m" value="a">A</label>
    </fieldset><div></span></form>`;
    expect(
      included(readQuestionForm(htmlForm(broken), false)).questions[0].question,
    ).toBe("Broken?");

    const neverClosed = `<label>Question?<input name="m" type="text"></label><div`;
    expect(
      included(readQuestionForm(htmlForm(neverClosed), false)).questions[0]
        .question,
    ).toBe("Question?");

    const openComment = `<label>Question?<input name="m" type="text"></label><!-- MARK`;
    const reading = readQuestionForm(htmlForm(openComment), false);
    expect(included(reading).questions[0].question).toBe("Question?");
    expect(JSON.stringify(reading)).not.toContain("MARK");
  });
});

describe("limits", () => {
  const BASE = `<input name="q" type="text">`;

  function atLength(length: number): string {
    return BASE + "x".repeat(length - BASE.length);
  }

  it("stops at 65,536 characters of html and answers 65,537 with limit", () => {
    const under = readQuestionForm(htmlForm(atLength(65_536)), false);
    expect(under.text).toBe("included");

    const over = readQuestionForm(htmlForm(atLength(65_537)), false);
    expect(over).toEqual({ text: "limit" });
  });

  it("stops at 65,536 characters of the questions list and of the result text", () => {
    const list = [{ id: "q", question: "a".repeat(70_000), options: [] }];
    expect(readQuestionForm(listForm(list), false)).toEqual({ text: "limit" });

    const longResult: Result = {
      content: [{ type: "text", text: atLength(65_537) }],
      details: null,
    };
    expect(readQuestionForm(htmlForm(BASE, longResult), true)).toEqual({
      text: "limit",
    });
  });

  it("keeps the first 20 questions and marks the last as shortened", () => {
    const fields = Array.from(
      { length: 21 },
      (_, index) =>
        `<label>Q${index + 1}<input name="q${index + 1}" type="text"></label>`,
    ).join("");
    const reading = included(readQuestionForm(htmlForm(fields), false));
    expect(reading.questions).toHaveLength(20);
    expect(reading.questions[19].key).toBe("q20");
    expect(reading.questions[19].shortened).toBe(true);
    expect(reading.questions[18].shortened).toBe(false);
  });

  it("keeps chosen options first and marks a cut option list as shortened", () => {
    const radios = Array.from(
      { length: 13 },
      (_, index) =>
        `<label><input type="radio" name="choice" value="v${index + 1}">V${index + 1}</label>`,
    ).join("");
    const reading = included(
      readQuestionForm(htmlForm(radios, mapResult({ choice: "v13" })), true),
    );
    const [question] = reading.questions;
    expect(question.options).toHaveLength(12);
    expect(labelsOf(question)).toEqual([
      "V1",
      "V2",
      "V3",
      "V4",
      "V5",
      "V6",
      "V7",
      "V8",
      "V9",
      "V10",
      "V11",
      "V13",
    ]);
    expect(question.options[11].chosen).toBe(true);
    expect(question.shortened).toBe(true);
  });

  it("caps chosen options at 12 while keeping them in form order", () => {
    const makeQuestion = (optionCount: number, chosenIndexes: number[]) => {
      const fields = Array.from(
        { length: optionCount },
        (_, index) =>
          `<label><input type="checkbox" name="pick" value="v${index + 1}">Option ${index + 1}</label>`,
      ).join("");
      const answer = chosenIndexes.map((index) => `v${index + 1}`);
      return questionsOf(
        readQuestionForm(htmlForm(fields, mapResult({ pick: answer })), true),
      )[0];
    };

    for (const [optionCount, chosenIndexes] of [
      [13, Array.from({ length: 13 }, (_, index) => index)],
      [30, Array.from({ length: 14 }, (_, index) => index * 2)],
    ] as const) {
      const question = makeQuestion(optionCount, [...chosenIndexes]);
      expect(question.options).toHaveLength(12);
      expect(labelsOf(question)).toEqual(
        chosenIndexes.slice(0, 12).map((index) => `Option ${index + 1}`),
      );
      expect(chosenOf(question)).toEqual(
        Array.from({ length: 12 }, () => true),
      );
      expect(question.shortened).toBe(true);
    }
  });

  it("decodes the complete named-entity table and preserves unknown names", () => {
    const entities: Array<[string, string]> = [
      ["amp", "\u0026"],
      ["apos", "\u0027"],
      ["bull", "\u2022"],
      ["copy", "\u00a9"],
      ["deg", "\u00b0"],
      ["divide", "\u00f7"],
      ["euro", "\u20ac"],
      ["frac12", "\u00bd"],
      ["frac14", "\u00bc"],
      ["frac34", "\u00be"],
      ["gt", "\u003e"],
      ["hellip", "\u2026"],
      ["laquo", "\u00ab"],
      ["ldquo", "\u201c"],
      ["lsquo", "\u2018"],
      ["lt", "\u003c"],
      ["mdash", "\u2014"],
      ["middot", "\u00b7"],
      ["nbsp", "\u0020"],
      ["ndash", "\u2013"],
      ["para", "\u00b6"],
      ["permil", "\u2030"],
      ["plusmn", "\u00b1"],
      ["pound", "\u00a3"],
      ["quot", "\u0022"],
      ["raquo", "\u00bb"],
      ["rdquo", "\u201d"],
      ["reg", "\u00ae"],
      ["rsquo", "\u2019"],
      ["sect", "\u00a7"],
      ["sup2", "\u00b2"],
      ["sup3", "\u00b3"],
      ["times", "\u00d7"],
      ["trade", "\u2122"],
      ["yen", "\u00a5"],
      ["shy", ""],
      ["zwj", ""],
      ["zwnj", ""],
      ["ensp", "\u0020"],
      ["emsp", "\u0020"],
      ["thinsp", "\u0020"],
      ["larr", "\u2190"],
      ["uarr", "\u2191"],
      ["rarr", "\u2192"],
      ["darr", "\u2193"],
      ["harr", "\u2194"],
      ["le", "\u2264"],
      ["ge", "\u2265"],
      ["ne", "\u2260"],
      ["asymp", "\u2248"],
      ["infin", "\u221e"],
      ["minus", "\u2212"],
      ["check", "\u2713"],
      ["cross", "\u2717"],
      ["star", "\u2605"],
      ["agrave", "\u00e0"],
      ["aacute", "\u00e1"],
      ["acirc", "\u00e2"],
      ["atilde", "\u00e3"],
      ["auml", "\u00e4"],
      ["aring", "\u00e5"],
      ["aelig", "\u00e6"],
      ["ccedil", "\u00e7"],
      ["egrave", "\u00e8"],
      ["eacute", "\u00e9"],
      ["ecirc", "\u00ea"],
      ["euml", "\u00eb"],
      ["igrave", "\u00ec"],
      ["iacute", "\u00ed"],
      ["icirc", "\u00ee"],
      ["iuml", "\u00ef"],
      ["ntilde", "\u00f1"],
      ["ograve", "\u00f2"],
      ["oacute", "\u00f3"],
      ["ocirc", "\u00f4"],
      ["otilde", "\u00f5"],
      ["ouml", "\u00f6"],
      ["oslash", "\u00f8"],
      ["ugrave", "\u00f9"],
      ["uacute", "\u00fa"],
      ["ucirc", "\u00fb"],
      ["uuml", "\u00fc"],
      ["yacute", "\u00fd"],
      ["szlig", "\u00df"],
      ["Agrave", "\u00c0"],
      ["Aacute", "\u00c1"],
      ["Acirc", "\u00c2"],
      ["Atilde", "\u00c3"],
      ["Auml", "\u00c4"],
      ["Aring", "\u00c5"],
      ["AElig", "\u00c6"],
      ["Ccedil", "\u00c7"],
      ["Egrave", "\u00c8"],
      ["Eacute", "\u00c9"],
      ["Ecirc", "\u00ca"],
      ["Euml", "\u00cb"],
      ["Igrave", "\u00cc"],
      ["Iacute", "\u00cd"],
      ["Icirc", "\u00ce"],
      ["Iuml", "\u00cf"],
      ["Ntilde", "\u00d1"],
      ["Ograve", "\u00d2"],
      ["Oacute", "\u00d3"],
      ["Ocirc", "\u00d4"],
      ["Otilde", "\u00d5"],
      ["Ouml", "\u00d6"],
      ["Oslash", "\u00d8"],
      ["Ugrave", "\u00d9"],
      ["Uacute", "\u00da"],
      ["Ucirc", "\u00db"],
      ["Uuml", "\u00dc"],
      ["Yacute", "\u00dd"],
    ];
    const html = `<fieldset><legend>${entities.map(([name]) => `A&${name};B`).join("|")}</legend>
      <label><input type="radio" name="q" value="v">Choice</label></fieldset>`;
    const [question] = questionsOf(readQuestionForm(htmlForm(html), false));
    expect(question.question).toBe(
      entities.map(([, value]) => `A${value}B`).join("|"),
    );

    const unknown = `<fieldset><legend>A&toString;B|A&NBSP;B</legend>
      <label><input type="radio" name="q" value="v">Choice</label></fieldset>`;
    expect(
      questionsOf(readQuestionForm(htmlForm(unknown), false))[0].question,
    ).toBe("A&toString;B|A&NBSP;B");
  });

  it("cuts a question at 2,000 characters and never splits an emoji", () => {
    const exact = `<fieldset><legend>${"a".repeat(2_000)}</legend><label><input type="radio" name="q" value="a">A</label></fieldset>`;
    const exactReading = included(readQuestionForm(htmlForm(exact), false));
    expect(exactReading.questions[0].shortened).toBe(false);
    expect(exactReading.questions[0].question).toHaveLength(2_000);

    const longer = `<fieldset><legend>${"a".repeat(2_001)}</legend><label><input type="radio" name="q" value="a">A</label></fieldset>`;
    const longerReading = included(readQuestionForm(htmlForm(longer), false));
    const cut = longerReading.questions[0];
    expect(cut.shortened).toBe(true);
    expect(cut.question.endsWith("…")).toBe(true);

    const emoji = `<fieldset><legend>${"a".repeat(1_999)}😀bbb</legend><label><input type="radio" name="q" value="a">A</label></fieldset>`;
    const emojiReading = included(readQuestionForm(htmlForm(emoji), false));
    const emojiQuestion = emojiReading.questions[0].question;
    expect(emojiQuestion.endsWith("…")).toBe(true);
    expect(/[\uD800-\uDFFF]/.test(emojiQuestion)).toBe(false);
  });

  it("cuts an option label at 300 characters", () => {
    const html = `<fieldset><legend>Pick</legend><label><input type="radio" name="q" value="a">${"b".repeat(301)}</label></fieldset>`;
    const reading = included(readQuestionForm(htmlForm(html), false));
    expect(reading.questions[0].shortened).toBe(true);
    expect(reading.questions[0].options[0].label.endsWith("…")).toBe(true);
  });
});

describe("unreadable", () => {
  it("gives unreadable for arguments that are no form", () => {
    expect(readQuestionForm({ args: null, result: null }, false)).toEqual({
      text: "unreadable",
    });
    expect(readQuestionForm({ args: [], result: null }, false)).toEqual({
      text: "unreadable",
    });
    expect(readQuestionForm({ args: {}, result: null }, false)).toEqual({
      text: "unreadable",
    });
    expect(
      readQuestionForm(
        { args: { html: "<p>no fields</p>" }, result: null },
        false,
      ),
    ).toEqual({
      text: "unreadable",
    });
  });

  it("gives unreadable when a list entry has no question text", () => {
    expect(
      readQuestionForm(listForm([{ id: "a", options: [] }]), false),
    ).toEqual({
      text: "unreadable",
    });
    expect(
      readQuestionForm(
        listForm([{ id: "a", question: "   ", options: [] }]),
        false,
      ),
    ).toEqual({ text: "unreadable" });
  });

  it("gives unreadable when an answered form holds no known answer form", () => {
    const reading = readQuestionForm(
      htmlForm(
        '<input name="q" type="text">',
        textResult("this tool says something else"),
      ),
      true,
    );
    expect(reading).toEqual({ text: "unreadable" });
  });
});

describe("work in line with the input", () => {
  function measure(html: string): number {
    const start = performance.now();
    readQuestionForm(htmlForm(html), true);
    return performance.now() - start;
  }

  it("finishes quickly on 60,000 characters of hostile filler", () => {
    readQuestionForm(htmlForm("<b>warm</b>"), true);
    const inputs: Array<[string, string]> = [
      ["<", "<"],
      ["<!--", "<!--"],
      ["&", "&"],
      ["<label>", "<label>"],
      ["attribute quotes", '<input name="'],
    ];
    for (const [name, token] of inputs) {
      const filler = token === '<input name="' ? `${token}"` : token;
      const once = measure(filler.repeat(Math.ceil(60_000 / filler.length)));
      expect(once, `${name} at 60,000`).toBeLessThan(1_000);
    }
    for (const [name, token] of inputs) {
      const filler = token === '<input name="' ? `${token}"` : token;
      const small = filler.repeat(Math.ceil(24_000 / filler.length));
      const once = measure(small);
      const twice = measure(small + small);
      expect(twice, `${name} at twice the size`).toBeLessThan(
        Math.max(once * 3, once + 50),
      );
    }
  });
});

describe("correction regressions", () => {
  it("returns limit for oversized structured answers on an answered form", () => {
    const result: Result = {
      content: null,
      details: { answers: [{ name: "q", answer: "x".repeat(65_537) }] },
    };
    expect(
      readQuestionForm(
        htmlForm('<label>Q <input name="q" type="text"></label>', result),
        true,
      ),
    ).toEqual({ text: "limit" });
  });

  it("uses browser defaults for missing radio, checkbox, and option values", () => {
    const html = `<fieldset><legend>Pick</legend>
      <label><input type="radio" name="r">Radio</label>
      <label><input type="checkbox" name="c">Check</label>
      <select name="s"><option selected>Choice</option></select>
    </fieldset>`;
    const result = mapResult({ r: "on", c: "on", s: "Choice" });
    const questions = questionsOf(
      readQuestionForm(htmlForm(html, result), true),
    );
    expect(questions.map((question) => question.options[0].chosen)).toEqual([
      true,
      true,
      true,
    ]);
  });

  it("chooses duplicate values in order, one unused option per answer", () => {
    const html = `<label><input type="checkbox" name="pick" value="same">First</label>
      <label><input type="checkbox" name="pick" value="same">Second</label>`;
    const question = questionsOf(
      readQuestionForm(htmlForm(html, mapResult({ pick: "same" })), true),
    )[0];
    expect(chosenOf(question)).toEqual([true, false]);
  });

  it("matches exact decoded values without stripping tags or joining spaces", () => {
    const html = `<label><input type="radio" name="q" value="a&amp;b"><b>A &amp; B</b></label>
      <label><input type="radio" name="q" value="a b">A <i>B</i></label>`;
    const question = questionsOf(
      readQuestionForm(htmlForm(html, mapResult({ q: "a&b" })), true),
    )[0];
    expect(chosenOf(question)).toEqual([true, false]);
  });

  it("keeps the exact decoded option value ahead of whitespace normalization", () => {
    const html = `<fieldset><legend>Pick</legend>
      <label><input type="radio" name="q" value="a  b">Two spaces</label>
      <label><input type="radio" name="q" value="a b">One space</label>
    </fieldset>`;
    const question = questionsOf(
      readQuestionForm(htmlForm(html, mapResult({ q: "a b" })), true),
    )[0];
    expect(chosenOf(question)).toEqual([false, true]);
  });

  it.each([
    ["object", { value: 3 }],
    ["list of objects", [{ value: 3 }]],
    ["nested list", [["3"]]],
  ])("marks a known field with %s as unreadable", (_name, answer) => {
    const result = readQuestionForm(
      htmlForm(
        '<label>Count <input type="text" name="count"></label>',
        mapResult({ count: answer }),
      ),
      true,
    );
    expect(result).toEqual({ text: "unreadable" });
  });

  it("uses structured answers when a map answer is not understood", () => {
    const result = mapResult(
      { count: { value: 3 } },
      { answers: [{ name: "count", answer: 4 }] },
    );
    const question = questionsOf(
      readQuestionForm(
        htmlForm(
          '<label>Count <input type="text" name="count"></label>',
          result,
        ),
        true,
      ),
    )[0];
    expect(question.typed).toBe("4");
  });

  it("keeps readable map fields when one field falls back to structured data", () => {
    const result = mapResult(
      { count: { value: 3 }, note: "keep this" },
      { answers: [{ name: "count", answer: 3 }] },
    );
    const reading = included(
      readQuestionForm(
        htmlForm(
          '<input name="count" type="text"><input name="note" type="text">',
          result,
        ),
        true,
      ),
    );
    const byKey = new Map(
      reading.questions.map((question) => [question.key, question]),
    );
    expect(byKey.get("count")?.typed).toBe("3");
    expect(byKey.get("note")?.typed).toBe("keep this");
  });

  it("is unreadable when only another field has a structured fallback", () => {
    const result = mapResult(
      { count: { value: 3 }, note: "keep this" },
      { answers: [{ name: "note", answer: "structured note" }] },
    );
    expect(
      readQuestionForm(
        htmlForm(
          '<input name="count" type="text"><input name="note" type="text">',
          result,
        ),
        true,
      ),
    ).toEqual({ text: "unreadable" });
  });

  it("marks an unreadable structured answer as unreadable", () => {
    const result: Result = {
      content: null,
      details: { answers: [{ name: "count", answer: { value: 3 } }] },
    };
    expect(
      readQuestionForm(
        htmlForm(
          '<label>Count <input type="text" name="count"></label>',
          result,
        ),
        true,
      ),
    ).toEqual({ text: "unreadable" });
  });

  it.each([
    ["text", "words", "words"],
    ["number", 3, "3"],
    ["true", true, "true"],
    ["false", false, "false"],
    ["null", null, null],
    ["empty text", "", null],
    ["empty list", [], null],
  ])("reads %s answer values", (_name, answer, typed) => {
    const question = questionsOf(
      readQuestionForm(
        htmlForm(
          '<label>Count <input type="text" name="count"></label>',
          mapResult({ count: answer }),
        ),
        true,
      ),
    )[0];
    expect(question.typed).toBe(typed);
  });

  it("accepts a list of primitive answers and ignores unknown fields", () => {
    const result = mapResult({
      count: [3, true, null, "x"],
      unused: { value: 3 },
    });
    const question = questionsOf(
      readQuestionForm(
        htmlForm(
          '<label>Count <input type="text" name="count"></label>',
          result,
        ),
        true,
      ),
    )[0];
    expect(question.typed).toBe("3, true, x");
  });

  it.each([1_000, 1_001])("checks the option limit at %i options", (count) => {
    const options = '<input type="radio" name="q" value="x">'.repeat(count);
    const reading = readQuestionForm(
      htmlForm(options, mapResult({ q: "x" })),
      true,
    );
    expect(reading.text).toBe(count === 1_000 ? "included" : "limit");
    if (count === 1_000) {
      expect(
        questionsOf(reading)[0].options.some((option) => option.chosen),
      ).toBe(true);
    }
  });

  it("matches forty selected labels in one structured text", () => {
    const options = Array.from({ length: 40 }, () => ({ label: "A" }));
    const answer = Array.from({ length: 40 }, () => "A").join(", ");
    const question = included(
      readQuestionForm(
        listForm([{ id: "q", question: "Pick?", options }], {
          content: null,
          details: { answers: [{ name: "q", answer }] },
        }),
        true,
      ),
    ).questions[0];

    expect(question.typed).toBeNull();
    expect(question.options).toHaveLength(12);
    expect(question.options.every((option) => option.chosen)).toBe(true);
    expect(question.shortened).toBe(true);
  });

  it("limits matching work with one form-wide comparison budget and keeps the answered count", () => {
    const options = "<option>A".repeat(1_000);
    const answer = Array.from({ length: 20 }, () => "A").join(",\u0001");
    const raw = htmlForm(`<select name="q">${options}</select>`, {
      content: null,
      details: {
        answers: Array.from({ length: 18 }, () => ({ name: "q", answer })),
      },
    });
    const started = performance.now();
    expect(readQuestionForm(raw, true)).toEqual({ text: "limit" });
    expect(performance.now() - started).toBeLessThan(180);

    const part = {
      state: "measured" as const,
      sessionsNotMeasured: 0,
      counts: { total: 1, answered: 1, cancelled: 0, unreadable: 0 },
      items: [
        {
          node: 0,
          at: "2026-10-01T00:00:00.000Z",
          status: "answered" as const,
          openSeconds: 1,
        },
      ],
      itemsOmitted: 0,
    };
    const updated = addQuestionText(part, [{ text: "allowed", rows: [raw] }], {
      id: "p",
      name: "project",
    });
    expect(updated.items[0]?.text).toBe("limit");
    expect(updated.counts).toEqual(part.counts);
  });

  it("spends the matching budget on options with empty labels", () => {
    const raw = htmlForm(
      `<select name="q">${"<option></option>".repeat(1_000)}</select>`,
      {
        content: null,
        details: {
          answers: [
            {
              name: "q",
              answer: Array.from({ length: 16_000 }, () => 0),
            },
          ],
        },
      },
    );
    expect(readQuestionForm(raw, true)).toEqual({ text: "limit" });
  });

  it("keeps many empty structured entries below the hostile-input time limit", () => {
    const raw = htmlForm(
      `<select name="q">${"<option>A".repeat(1_000)}</select>`,
      {
        content: null,
        details: {
          answers: Array.from({ length: 2_500 }, () => ({
            name: "q",
            answer: [],
          })),
        },
      },
    );
    const started = performance.now();
    expect(readQuestionForm(raw, true).text).toBe("included");
    expect(performance.now() - started).toBeLessThan(200);
  });

  it("keeps changed preselection before other option fallbacks", () => {
    const boxes = Array.from(
      { length: 13 },
      (_, index) =>
        `<label><input type="checkbox" name="c" value="v${index + 1}"${
          index === 0 || index === 12 ? " checked" : ""
        }>Box ${index + 1}</label>`,
    ).join("");
    const question = questionsOf(
      readQuestionForm(
        htmlForm(
          `<fieldset><legend>Boxes</legend>${boxes}</fieldset>`,
          mapResult({ c: ["v1"] }),
        ),
        true,
      ),
    )[0];
    expect(labelsOf(question)).toEqual([
      "Box 1",
      "Box 2",
      "Box 3",
      "Box 4",
      "Box 5",
      "Box 6",
      "Box 7",
      "Box 8",
      "Box 9",
      "Box 10",
      "Box 11",
      "Box 13",
    ]);
    expect(chosenOf(question)).toEqual([
      true,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(question.options.map((option) => option.preselected)).toEqual([
      true,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
    ]);
    expect(question.shortened).toBe(true);
  });

  it("keeps a chosen option when thirteen preselected options are truncated", () => {
    const boxes = Array.from(
      { length: 13 },
      (_, index) =>
        `<label><input type="checkbox" name="c" value="v${index + 1}" checked>Box ${index + 1}</label>`,
    ).join("");
    const question = questionsOf(
      readQuestionForm(
        htmlForm(
          `<fieldset><legend>Boxes</legend>${boxes}</fieldset>`,
          mapResult({ c: ["v13"] }),
        ),
        true,
      ),
    )[0];
    expect(labelsOf(question)).toEqual([
      "Box 1",
      "Box 2",
      "Box 3",
      "Box 4",
      "Box 5",
      "Box 6",
      "Box 7",
      "Box 8",
      "Box 9",
      "Box 10",
      "Box 11",
      "Box 13",
    ]);
    expect(chosenOf(question)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
    ]);
  });

  it("retains a dropped difference from preselection without losing chosen options", () => {
    const boxes = Array.from(
      { length: 13 },
      (_, index) =>
        `<label><input type="checkbox" name="c" value="v${index + 1}"${
          index < 12 ? " checked" : ""
        }>Box ${index + 1}</label>`,
    ).join("");
    const question = questionsOf(
      readQuestionForm(
        htmlForm(
          `<fieldset><legend>Boxes</legend>${boxes}</fieldset>`,
          mapResult({
            c: Array.from({ length: 13 }, (_, index) => `v${index + 1}`),
          }),
        ),
        true,
      ),
    )[0];
    expect(labelsOf(question)).toEqual([
      "Box 1",
      "Box 2",
      "Box 3",
      "Box 4",
      "Box 5",
      "Box 6",
      "Box 7",
      "Box 8",
      "Box 9",
      "Box 10",
      "Box 11",
      "Box 13",
    ]);
    expect(chosenOf(question)).toEqual(Array(12).fill(true));
  });

  it("redacts an entity-encoded password input type", () => {
    const question = questionsOf(
      readQuestionForm(
        htmlForm(
          '<label>API key <input type="pass&#119;ord" name="key"></label>',
          mapResult({ key: "hunter2" }),
        ),
        true,
      ),
    )[0];
    expect(question.typed).toBe("[redacted]");
  });

  it("treats empty custom answers and skipped-card answers as unanswered", () => {
    const questions = [{ id: "q", question: "Q?", options: [] }];
    const empty = included(
      readQuestionForm(
        listForm(questions, textResult("User provided custom input:   ")),
        true,
      ),
    );
    expect(empty.questions[0].typed).toBeNull();

    const card = included(
      readQuestionForm(
        htmlForm(
          "<card name='c'><p>Question?</p></card>",
          mapResult({ c: " " }),
        ),
        true,
      ),
    );
    expect(card.questions[0].typed).toBeNull();
  });

  it("parses comma-bearing structured labels from the left and preserves Other commas", () => {
    const questions = [
      {
        id: "q",
        question: "Q?",
        options: [{ label: "One, two" }, { label: "Three" }],
      },
    ];
    const answer = "One, two, Three, Other: terraform, safely\nnext";
    const question = questionsOf(
      readQuestionForm(
        listForm(questions, {
          content: null,
          details: { answers: [{ name: "q", answer }] },
        }),
        true,
      ),
    )[0];
    expect(chosenOf(question)).toEqual([true, true]);
    expect(question.typed).toBe("terraform, safely next");
  });

  it("keeps all lines after the custom-input prefix", () => {
    const question = questionsOf(
      readQuestionForm(
        listForm(
          [{ id: "q", question: "Q?", options: [] }],
          textResult("User provided custom input: first line\nsecond line"),
        ),
        true,
      ),
    )[0];
    expect(question.typed).toBe("first line second line");
  });

  it("normalizes text of an option without a value like a browser", () => {
    const question = questionsOf(
      readQuestionForm(
        htmlForm(
          '<select name="s"><option>\n  Beta\n</option></select>',
          mapResult({ s: "Beta" }),
        ),
        true,
      ),
    )[0];
    expect(labelsOf(question)).toEqual(["Beta"]);
    expect(chosenOf(question)).toEqual([true]);
  });

  it("closes an open option when a new option starts", () => {
    const question = questionsOf(
      readQuestionForm(
        htmlForm(
          '<select name="s"><option>First<option>Second</select>',
          mapResult({ s: "Second" }),
        ),
        true,
      ),
    )[0];
    expect(labelsOf(question)).toEqual(["First", "Second"]);
    expect(chosenOf(question)).toEqual([false, true]);
  });

  it("does not keep sentByTimer on a form reading", () => {
    const reading = readQuestionForm(
      htmlForm('<input name="q" type="text">', mapResult({ q: "x" })),
      true,
    );
    expect(reading).toEqual({
      text: "included",
      questions: [
        {
          key: "q",
          question: "q",
          options: [],
          typed: "x",
          shortened: false,
        },
      ],
    });
  });

  it("redacts generic secret runs longer than 4,000 characters", () => {
    const text = "A9".repeat(2_001);
    const reading = included(
      readQuestionForm(
        htmlForm('<input name="q" type="text">', mapResult({ q: text })),
        true,
      ),
    );
    expect(reading.questions[0].typed).toBe("[redacted]");
  });

  it("keeps hostile 60,000-character forms below 200 ms each", () => {
    const shapes = [
      "<".repeat(60_000),
      "<!--".repeat(15_000),
      "&".repeat(60_000),
      "<label>".repeat(8_500),
      '<input name="' + '"'.repeat(60_000),
    ];
    for (const [index, html] of shapes.entries()) {
      const start = performance.now();
      readQuestionForm(htmlForm(html), false);
      expect(performance.now() - start, `hostile shape ${index}`).toBeLessThan(
        200,
      );
    }
  });

  it.each([
    "HTML options x structured values that fit none",
    "list options x structured values that fit none",
    "list options x one selected text",
  ])("limits the hostile growth-answers shape: %s", (shape) => {
    const options = Array.from(
      { length: 1_001 },
      (_, index) => `<option value="v${index}">Option ${index}</option>`,
    );
    const values = Array.from({ length: 1_001 }, () => "not-an-option");
    let form: RawQuestionForm;
    if (shape === "HTML options x structured values that fit none") {
      form = htmlForm(`<select name="q">${options.join("")}</select>`, {
        content: null,
        details: { answers: [{ name: "q", answer: values }] },
      });
    } else {
      const questions = [
        {
          id: "q",
          question: "Pick?",
          options: options.map((_, index) => ({ label: `Option ${index}` })),
        },
      ];
      const result: Result =
        shape === "list options x structured values that fit none"
          ? {
              content: null,
              details: { answers: [{ name: "q", answer: values }] },
            }
          : textResult(
              `User selected: ${Array.from({ length: 1_001 }, () => "Option 0").join(", ")}`,
            );
      form = listForm(questions, result);
    }
    const start = performance.now();
    const reading = readQuestionForm(form, true);
    expect(reading.text, shape).toBe("limit");
    expect(performance.now() - start, shape).toBeLessThan(180);
  });

  it.each(["p", "h1", "li"])(
    "scans nested card <%s> blocks once with size-linear growth",
    (tag) => {
      const nestedCard = (size: number): string => {
        const prefix = '<booldeck><card name="q">';
        const suffix = "</card></booldeck>";
        const open = `<${tag}>`;
        const close = `</${tag}>`;
        const count = Math.floor(
          (size - prefix.length - suffix.length) / (open.length + close.length),
        );
        const padding =
          size -
          prefix.length -
          suffix.length -
          count * (open.length + close.length);
        return `${prefix}${open.repeat(count)}${close.repeat(count)}${" ".repeat(padding)}${suffix}`;
      };
      const measure = (html: string): number => {
        const start = performance.now();
        readQuestionForm(htmlForm(html), false);
        return performance.now() - start;
      };
      const measureBest = (html: string): number =>
        Math.min(measure(html), measure(html));
      const small = nestedCard(32_000);
      const large = nestedCard(65_000);
      readQuestionForm(htmlForm(nestedCard(1_000)), false);
      const smallTime = measureBest(small);
      const largeTime = measureBest(large);
      expect(large.length).toBe(65_000);
      expect(largeTime, `<${tag}> at 65 KB`).toBeLessThan(180);
      expect(largeTime, `<${tag}> size growth`).toBeLessThan(
        smallTime * 3 + 20,
      );
    },
  );
});

describe("who sent the answer", () => {
  const answerDetails = { answers: [{ key: "q", value: "yes" }] };
  const timerDetails = {
    answers: [{ key: "q", value: "yes" }],
    timedOut: true,
  };

  it.each([
    ["a person answered", false, answerDetails, false] as const,
    [
      "the host says it did not time out",
      false,
      { answers: [{ key: "q", value: "yes" }], timedOut: false },
      false,
    ] as const,
    [
      "the timer fired while a required field was still empty",
      false,
      { answers: [], timedOut: true },
      undefined,
    ] as const,
    [
      "the host refused the form before showing it",
      false,
      { answers: [] },
      undefined,
    ] as const,
    ["the timer sent it", false, timerDetails, true] as const,
    ["a person cancelled", true, {}, undefined] as const,
    ["the older list layout", false, {}, undefined] as const,
    ["a result without details", false, null, undefined] as const,
  ])("%s, with and without a row budget", (_, isError, details, expected) => {
    for (const budget of [undefined, { remainingBytes: 10_000 }]) {
      const collector = createQuestionFormCollector(budget);
      collector.recordCall("form", 1_000);
      collector.recordResult("form", isError, 2_000, {
        content: [{ type: "text", text: "User answers: {}" }],
        details,
      });
      const item = collector.finish().forms.items[0];
      expect(item?.status).toBe(isError ? "cancelled" : "answered");
      if (expected === undefined) {
        expect(item).not.toHaveProperty("sentByTimer");
      } else {
        expect(item?.sentByTimer).toBe(expected);
      }
    }
  });

  it("lets the first result decide", () => {
    const answeredFirst = createQuestionFormCollector();
    answeredFirst.recordCall("form", 1);
    answeredFirst.recordResult("form", false, 2, {
      content: "",
      details: answerDetails,
    });
    answeredFirst.recordResult("form", false, 3, {
      content: "",
      details: timerDetails,
    });
    expect(answeredFirst.finish().forms.items[0]?.sentByTimer).toBe(false);

    const timerFirst = createQuestionFormCollector();
    timerFirst.recordCall("form", 1);
    timerFirst.recordResult("form", false, 2, {
      content: "",
      details: timerDetails,
    });
    timerFirst.recordResult("form", false, 3, {
      content: "",
      details: answerDetails,
    });
    expect(timerFirst.finish().forms.items[0]?.sentByTimer).toBe(true);
  });

  it("never marks a cancelled or unreadable form", () => {
    const cancelled = createQuestionFormCollector();
    cancelled.recordCall("cancelled", 1);
    cancelled.recordResult("cancelled", true, 2, {
      content: "",
      details: timerDetails,
    });
    const cancelledItem = cancelled.finish().forms.items[0];
    expect(cancelledItem?.status).toBe("cancelled");
    expect(cancelledItem).not.toHaveProperty("sentByTimer");

    const unreadable = createQuestionFormCollector();
    unreadable.recordCall("unreadable", 1);
    unreadable.recordResult("unreadable", false, 2, {
      content: "",
      details: timerDetails,
    });
    unreadable.recordResult("unreadable", true, 3, {
      content: "",
      details: {},
    });
    const unreadableItem = unreadable.finish().forms.items[0];
    expect(unreadableItem?.status).toBe("unreadable");
    expect(unreadableItem).not.toHaveProperty("sentByTimer");

    const noResult = createQuestionFormCollector();
    noResult.recordCall("unfinished", 1);
    const noResultItem = noResult.finish().forms.items[0];
    expect(noResultItem?.status).toBe("unreadable");
    expect(noResultItem).not.toHaveProperty("sentByTimer");
  });

  it("keeps only the boolean without a row budget", () => {
    const collector = createQuestionFormCollector();
    collector.recordCall("form", 1, { html: "QUESTION-MARKER" });
    collector.recordResult("form", false, 2, {
      content: "ANSWER-MARKER",
      details: { answers: [{ value: "DETAIL-MARKER" }], timedOut: true },
    });
    const collected = collector.finish();
    expect(collected.rows).toBeNull();
    expect(collected.forms.items[0]?.sentByTimer).toBe(true);
    expect(JSON.stringify(collected)).not.toMatch(
      /QUESTION-MARKER|ANSWER-MARKER|DETAIL-MARKER/,
    );
  });

  it("carries the state through the roll-up", () => {
    const measured: SessionQuestionForms = {
      counts: { total: 2, answered: 2, cancelled: 0, unreadable: 0 },
      items: [
        {
          at: "2026-10-01T10:00:00.000Z",
          status: "answered",
          openSeconds: 1,
          sentByTimer: true,
        },
        {
          at: "2026-10-01T10:01:00.000Z",
          status: "answered",
          openSeconds: 1,
        },
      ],
    };
    const merged = mergeQuestionForms([measured]);
    expect(merged.items[0]?.sentByTimer).toBe(true);
    expect(merged.items[1]).not.toHaveProperty("sentByTimer");
  });
});

describe("redactCommand keeps its old results", () => {
  const cases: Array<[string, string]> = [
    ["git status", "git status"],
    [
      "GITHUB_TOKEN=abc123 curl https://x.test",
      "GITHUB_TOKEN=[redacted] curl https://x.test",
    ],
    [
      "curl -H 'Authorization: Bearer abcdefghijklmnop' https://x.test",
      "curl -H 'Authorization: [redacted]' https://x.test",
    ],
    ["echo sk-1234567890abcdefghij", "echo [redacted]"],
    ['cat "quoted file.txt"', 'cat "quoted file.txt"'],
  ];
  it.each(cases)("%s", (input, expected) => {
    expect(redactCommand(input)).toBe(expected);
  });
});

describe("bounded form row retention", () => {
  it.each(["arguments", "result"] as const)(
    "limits a %s part when stringify throws and refunds the budget",
    (part) => {
      const budget = { remainingBytes: 4_096 };
      const initialBudget = budget.remainingBytes;
      const collector = createQuestionFormCollector(budget);

      if (part === "arguments") {
        collector.recordResult("limited-call", false, 2, {
          content: "prepaid",
          details: {},
        });
      } else {
        collector.recordCall("limited-call", 1, { html: "prepaid" });
      }
      const stringify = vi
        .spyOn(JSON, "stringify")
        .mockImplementationOnce(() => {
          throw new RangeError("Maximum call stack size exceeded");
        });
      try {
        if (part === "arguments") {
          collector.recordCall("limited-call", 1, { html: "failing-part" });
        } else {
          collector.recordResult("limited-call", false, 2, {
            content: "failing-part",
            details: {},
          });
        }
      } finally {
        stringify.mockRestore();
      }
      expect(budget.remainingBytes).toBe(initialBudget);

      collector.recordCall("next-call", 3, { html: "next" });
      collector.recordResult("next-call", false, 4, {
        content: "ok",
        details: {},
      });
      const collected = collector.finish();
      expect(collected.forms.counts).toEqual({
        total: 2,
        answered: 2,
        cancelled: 0,
        unreadable: 0,
      });
      expect(collected.rows?.[0]).toBe("limit");
      expect(collected.rows?.[1]).toEqual({
        args: { html: "next" },
        result: { content: "ok", details: {} },
      });
      expect(budget.remainingBytes).toBeLessThan(initialBudget);
    },
  );

  it.each(["arguments", "result"] as const)(
    "counts a deeply nested %s without throwing",
    (part) => {
      let nested: unknown = "leaf";
      for (let index = 0; index < 20_000; index += 1) nested = [nested];
      const collector = createQuestionFormCollector({
        remainingBytes: 8 * 1024 * 1024,
      });
      collector.recordCall(
        "deep-call",
        1,
        part === "arguments" ? { questions: nested } : { html: "small" },
      );
      collector.recordResult(
        "deep-call",
        false,
        2,
        part === "result"
          ? { content: nested, details: {} }
          : { content: "ok", details: {} },
      );

      expect(collector.finish().forms.counts).toEqual({
        total: 1,
        answered: 1,
        cancelled: 0,
        unreadable: 0,
      });
    },
  );

  it("does not parse forms after the shared text budget is exhausted", () => {
    const largeRows = Array.from({ length: 140 }, () =>
      listForm([{ id: "q", question: "x".repeat(2_000), options: [] }]),
    );
    const poison: RawQuestionForm = {
      get args(): unknown {
        throw new Error("a form after the exhausted budget was read");
      },
      result: null,
    };
    const rows = [...largeRows, poison];
    const part = {
      state: "measured" as const,
      sessionsNotMeasured: 0,
      counts: {
        total: rows.length,
        answered: 0,
        cancelled: rows.length,
        unreadable: 0,
      },
      items: rows.map((_, index) => ({
        node: 0,
        at: new Date(index + 1).toISOString(),
        status: "cancelled" as const,
        openSeconds: null,
      })),
      itemsOmitted: 0,
    };

    const result = addQuestionText(part, [{ text: "allowed", rows }], {
      id: "project-id",
      name: "project",
    });
    expect(result.items.at(-1)?.text).toBe("limit");
  });
});
