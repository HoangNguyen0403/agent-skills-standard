import { describe, expect, it } from "vitest";
import {
  collectIndexQuestions,
  LEFT_OUT,
  nobodyWasAsked,
  type IndexedRecord,
  type IndexQuestions,
  type StoredForms,
} from "../src/retrospective/question-index";
import type { TextChoice } from "../src/retrospective/consent";

const PROJECT = "a".repeat(64);
const OTHER = "b".repeat(64);
const THIRD = "c".repeat(64);

/** One text choice of a project. */
function choice(
  projectId: string,
  text: "on" | "off",
  name = "ags",
): TextChoice {
  return {
    projectId,
    name,
    text,
    choiceId: `choice-${projectId.slice(0, 4)}`,
    onSince: text === "on" ? "2026-12-01T00:00:00Z" : null,
    changedAt: "2026-12-01T00:00:00Z",
  };
}

/** One made-up question with one chosen option. */
function question(key: string, text: string, answer = "Yes") {
  return {
    key,
    question: text,
    options: [
      { label: answer, preselected: null, recommended: false, chosen: true },
    ],
    typed: null,
    shortened: false,
  };
}

type ItemIn = {
  at?: string | null;
  node?: number;
  status?: "answered" | "cancelled" | "unreadable";
  sentByTimer?: boolean;
  text?: string;
  questions?: Array<{ key: string; question: string; answer?: string }>;
};

/** One made-up listed form, as the strict schema stores it. */
function item(input: ItemIn = {}) {
  const form: Record<string, unknown> = {
    at: input.at === undefined ? null : input.at,
    node: input.node ?? 0,
    status: input.status ?? "answered",
    openSeconds: null,
  };
  if (input.sentByTimer !== undefined) form.sentByTimer = input.sentByTimer;
  if (input.text === undefined) return form;
  form.text = input.text;
  if (input.text === "included") {
    form.questions = (input.questions ?? []).map((one) =>
      question(one.key, one.question, one.answer),
    );
  }
  return form;
}

/** One made-up stored part. */
function stored(input: {
  state?: "measured" | "not-measured";
  counts?: Partial<{
    total: number;
    answered: number;
    cancelled: number;
    unreadable: number;
  }>;
  items?: unknown;
  itemsOmitted?: number;
  project?: unknown;
  nobodyAsked?: true;
}): StoredForms {
  return {
    state: input.state ?? "measured",
    sessionsNotMeasured: 0,
    counts: {
      total: 1,
      answered: 1,
      cancelled: 0,
      unreadable: 0,
      ...input.counts,
    },
    ...(input.items === undefined ? {} : { items: input.items }),
    itemsOmitted: input.itemsOmitted ?? 0,
    project:
      input.project === undefined
        ? { id: PROJECT, name: "ags" }
        : input.project,
    ...(input.nobodyAsked === undefined
      ? {}
      : { nobodyAsked: input.nobodyAsked }),
  } as StoredForms;
}

/** One made-up session on the page. */
function record(
  forms: StoredForms | undefined,
  options: {
    to?: string;
    session?: string;
    href?: string | null;
    newerForms?: boolean;
  } = {},
): IndexedRecord {
  return {
    session: options.session ?? "2026-12-",
    to: options.to ?? "2026-12-20T12:00:00Z",
    href: options.href === undefined ? null : options.href,
    forms,
    newerForms: options.newerForms === true,
  };
}

/** The one question with text of a simple record: the same wording in every session. */
function answeredRecord(at: string, to?: string): IndexedRecord {
  return record(
    stored({
      items: [
        item({
          at,
          text: "included",
          questions: [
            { key: "deploy", question: "Deploy the database today?" },
          ],
        }),
      ],
    }),
    to === undefined ? {} : { to },
  );
}

const ON = [choice(PROJECT, "on")];

describe("collectIndexQuestions: which sessions give text", () => {
  it("gives no part when text is on for no project", () => {
    expect(
      collectIndexQuestions([answeredRecord("2026-12-20T10:00:00Z")], []),
    ).toBeNull();
    expect(
      collectIndexQuestions(
        [answeredRecord("2026-12-20T10:00:00Z")],
        [choice(PROJECT, "off")],
      ),
    ).toBeNull();
  });

  it("reads the stored part through the strict schema", () => {
    const result = collectIndexQuestions(
      [answeredRecord("2026-12-20T10:00:00Z")],
      ON,
    );
    expect(result?.used).toBe(1);
    expect(result?.projects).toEqual([]);
  });

  it.each([
    ["no stored part", record(undefined), "not-recorded"],
    [
      "the forms were not measured",
      record(stored({ state: "not-measured" })),
      "not-measured",
    ],
    [
      "the items are no list of objects",
      record(stored({ items: "broken", counts: { total: 2 } })),
      "unreadable",
    ],
    [
      "the items hold something else than an object",
      record(
        stored({
          items: [item({ text: "text-off" }), 7],
          counts: { total: 2 },
        }),
      ),
      "unreadable",
    ],
    [
      "text is held but no project stands in the part",
      record(stored({ items: [item({ text: "included" })], project: null })),
      "project-unknown",
    ],
    [
      "text is held but the part has no project field",
      (() => {
        const part = stored({ items: [item({ text: "included" })] });
        const withoutProject = { ...part } as Record<string, unknown>;
        delete withoutProject.project;
        return record(withoutProject as StoredForms);
      })(),
      "project-unknown",
    ],
    [
      "text is held and the project's text is off",
      (() => {
        const forms = stored({
          items: [item({ text: "included" })],
          project: { id: OTHER, name: "other" },
        });
        return record(forms);
      })(),
      "text-is-off",
    ],
    [
      "text is held and the strict schema refuses the part",
      record(
        stored({
          // Text is held but the questions are missing: the strict schema says no.
          items: [
            {
              at: "2026-12-20T10:00:00Z",
              node: 0,
              status: "answered",
              openSeconds: null,
              text: "included",
            },
          ],
        }),
      ),
      "unreadable",
    ],
    [
      "no item holds text and no item is listed",
      record(stored({ items: [], counts: { total: 2 } })),
      "limit",
    ],
    [
      // Text is held but the questions are missing: the strict schema refuses it,
      // and the project still promises that its text comes back.
      "a damaged part of a project whose text is off",
      record(
        stored({
          items: [
            {
              at: "2026-12-20T10:00:00Z",
              node: 0,
              status: "answered",
              openSeconds: null,
              text: "included",
            },
          ],
          project: { id: OTHER, name: "other" },
        }),
      ),
      "text-is-off",
    ],
  ])("leaves a session out: %s", (_, session, reason) => {
    const result = collectIndexQuestions([session], ON);
    expect([...(result?.leftOut ?? new Map())]).toEqual([[reason, 1]]);
    expect(result?.used).toBe(0);
  });

  it.each([
    ["no mark at all", {}, "text-off"],
    ["text was off", { text: "text-off" }, "text-off"],
    ["text started earlier", { text: "started-earlier" }, "started-earlier"],
    ["nobody asked", { text: "nobody-asked" }, "nobody-asked"],
    ["another project", { text: "another-project" }, "another-project"],
    ["the folder changed", { text: "folder-changed" }, "folder-changed"],
    ["the session moved", { text: "moved" }, "moved"],
    ["the text is not readable", { text: "unreadable" }, "unreadable"],
    ["a size limit", { text: "limit" }, "limit"],
    ["an unknown mark", { text: "something-else" }, "unreadable"],
    ["a page-only reason", { text: "not-recorded" }, "unreadable"],
    ["another page-only reason", { text: "text-is-off" }, "unreadable"],
    ["null", { text: null }, "unreadable"],
    ["a number", { text: 5 }, "unreadable"],
    ["an object", { text: { toString: 1, valueOf: 1 } }, "unreadable"],
  ])("reads the mark of the first item: %s", (_, mark, reason) => {
    const forms = stored({
      items: [item(mark as ItemIn)],
      project: null, // a record without text needs no project
    });
    const result = collectIndexQuestions([record(forms)], ON);
    expect([...(result?.leftOut ?? new Map())]).toEqual([[reason, 1]]);
  });

  it("reads the mark of the first item of node 0, not of the first item", () => {
    const forms = stored({
      items: [
        item({ node: 1, text: "another-project" }),
        item({ node: 0, text: "text-off" }),
      ],
      counts: { total: 2 },
      project: null,
    });
    const result = collectIndexQuestions([record(forms)], ON);
    expect([...(result?.leftOut ?? new Map())]).toEqual([["text-off", 1]]);
  });

  it("reads nobody asked only from the mark on the part", () => {
    expect(
      nobodyWasAsked(stored({ items: "broken", counts: { total: 2 } })),
    ).toBe(false);
    expect(nobodyWasAsked(record(undefined).forms)).toBe(false);
    // The mark on an item is not the mark on the part: a dropped list carries none.
    expect(
      nobodyWasAsked(
        stored({
          items: [item({ text: "nobody-asked" })],
          counts: { total: 2 },
        }),
      ),
    ).toBe(false);
    expect(
      nobodyWasAsked(
        stored({ items: [], counts: { total: 2 }, nobodyAsked: true }),
      ),
    ).toBe(true);
    expect(
      nobodyWasAsked(
        stored({ items: [item({ text: "text-off" })], nobodyAsked: true }),
      ),
    ).toBe(true);
    // Only the boolean is the mark: a damaged value answers false.
    expect(nobodyWasAsked(stored({ nobodyAsked: "yes" }))).toBe(false);
    expect(nobodyWasAsked(stored({ nobodyAsked: 1 }))).toBe(false);
  });

  it("names nobody asked for a nightly part whose list was dropped", () => {
    const result = collectIndexQuestions(
      [record(stored({ items: [], counts: { total: 2 }, nobodyAsked: true }))],
      ON,
    );
    expect([...(result?.leftOut ?? new Map())]).toEqual([["nobody-asked", 1]]);
    expect(result?.used).toBe(0);
  });

  it("counts newer forms only for the sessions that give text", () => {
    const result = collectIndexQuestions(
      [
        record(stored({ items: [item({ text: "included" })] }), {
          newerForms: true,
        }),
        record(stored({ items: [item({ text: "included" })] })),
        record(stored({ items: [item({ text: "nobody-asked" })] }), {
          newerForms: true,
        }),
      ],
      ON,
    );
    expect(result?.used).toBe(2);
    expect(result?.newerForms).toBe(1);
  });

  it("counts a session without question forms apart from the left-out ones", () => {
    const result = collectIndexQuestions(
      [record(stored({ counts: { total: 0 } }))],
      ON,
    );
    expect(result?.withoutForms).toBe(1);
    expect(result?.leftOut.size).toBe(0);
  });

  it("keeps only the reasons that happened, in the page's order", () => {
    const result = collectIndexQuestions(
      [
        record(undefined),
        record(stored({ state: "not-measured" })),
        record(undefined),
      ],
      ON,
    );
    expect([...(result?.leftOut ?? new Map())].sort()).toEqual([
      ["not-measured", 1],
      ["not-recorded", 2],
    ]);
    expect(LEFT_OUT.indexOf("not-measured")).toBeLessThan(
      LEFT_OUT.indexOf("not-recorded"),
    );
  });
});

describe("collectIndexQuestions: one session file in two records", () => {
  const at = "2026-12-20T10:00:00Z";
  const text = "Deploy the database today?";
  const form = (node: number, moment = at) =>
    item({
      node,
      at: moment,
      text: "included",
      questions: [{ key: "deploy", question: text }],
    });
  /** One more session file of the same project, so a group can show what was kept. */
  const later = record(stored({ items: [form(0, "2026-12-22T10:00:00Z")] }), {
    to: "2026-12-22T12:00:00Z",
  });
  /** The record of the question that the two files share. */
  const keptRecord = (result: ReturnType<typeof collectIndexQuestions>) => {
    const project = result?.projects[0];
    const group = project?.folded[0];
    if (project === undefined || group === undefined) return undefined;
    return project.forms[group.questions[0].last.form].record;
  };

  it.each([
    [
      "the pair with node 0 is kept",
      {
        firstNode: 1,
        firstTo: "2026-12-21T00:00:00Z",
        secondNode: 0,
        secondTo: "2026-12-20T00:00:00Z",
      },
      1,
    ],
    [
      "the pair of the record with later evidence is kept",
      {
        firstNode: 1,
        firstTo: "2026-12-21T00:00:00Z",
        secondNode: 1,
        secondTo: "2026-12-22T00:00:00Z",
      },
      1,
    ],
    [
      // Everything equal: the first copy in the list is kept.
      "the first record in the list is kept",
      {
        firstNode: 1,
        firstTo: "2026-12-21T00:00:00Z",
        secondNode: 1,
        secondTo: "2026-12-21T00:00:00Z",
      },
      0,
    ],
  ])("keeps one file: %s", (_, how, kept) => {
    const rows = [
      record(stored({ items: [form(how.firstNode)] }), { to: how.firstTo }),
      record(stored({ items: [form(how.secondNode)] }), { to: how.secondTo }),
      later,
    ];
    const result = collectIndexQuestions(rows, ON);
    expect(result?.used).toBe(3);
    expect(keptRecord(result)).toBe(kept);
    // One file of the two records, one of the third: two session files.
    expect(result?.projects[0]?.folded[0]?.sessions).toBe(2);
  });

  it("keeps the first node of one record when everything is equal", () => {
    const node = (value: number) =>
      item({
        node: value,
        at,
        text: "included",
        questions: [{ key: "deploy", question: text }],
      });
    // Two nodes of one record begin at the same time and hold the same number of
    // texts, so the first one is kept. The second record makes a group.
    const result = collectIndexQuestions(
      [
        record(stored({ items: [node(1), node(2)], counts: { total: 2 } })),
        record(stored({ items: [form(0, "2026-12-21T10:00:00Z")] }), {
          to: "2026-12-21T12:00:00Z",
        }),
      ],
      ON,
    );
    const project = result?.projects[0];
    expect(project?.forms).toHaveLength(2);
    const kept =
      project && project.forms[project.folded[0].questions[0].last.form];
    expect(kept?.record).toBe(0);
    expect(kept?.item.node).toBe(1);
  });

  it("keeps the copy with more forms that hold text", () => {
    // The own record has one form; a manifest copy has two.
    const result = collectIndexQuestions(
      [
        record(stored({ items: [form(0)] })),
        record(
          stored({
            counts: { total: 2 },
            items: [form(1), form(1, "2026-12-20T11:00:00Z")],
          }),
          { to: "2026-12-19T00:00:00Z" },
        ),
        later,
      ],
      ON,
    );
    expect(result?.projects[0]?.forms.map((one) => one.record)).toContain(1);
    expect(keptRecord(result)).toBe(1);
    expect(result?.projects[0]?.folded[0]?.sessions).toBe(2);
  });

  it("counts the answer of the copy that holds more text", () => {
    // The manifest copy lists the session as a helper, not as its main.
    const cancelled = item({
      at,
      node: 1,
      status: "cancelled",
      text: "included",
      questions: [{ key: "deploy", question: text }],
    });
    const answered = item({
      at: "2026-12-20T11:00:00Z",
      node: 1,
      text: "included",
      questions: [{ key: "deploy", question: text }],
    });
    const result = collectIndexQuestions(
      [
        // The own record holds the cancelled form only.
        record(stored({ items: [cancelled] }), { to: "2026-12-21T00:00:00Z" }),
        // The manifest copy holds the cancelled form and the answer.
        record(stored({ items: [cancelled, answered], counts: { total: 2 } }), {
          to: "2026-12-20T12:00:00Z",
        }),
        later,
      ],
      ON,
    );
    const group = result?.projects[0]?.folded[0];
    // The cancelled own copy gives no answer; the manifest copy does.
    expect(result?.projects[0]?.folded[0]?.sessions).toBe(2);
    expect(group?.answers).toBe(2);
    expect(group?.similarAnswers).toBe(2);
  });

  it("prefers the copy where fewer forms with text have no result", () => {
    const open = item({
      at,
      status: "unreadable",
      text: "included",
      questions: [{ key: "deploy", question: text }],
    });
    // The manifest copy lists the session as a helper, not as its main.
    const answered = item({
      at,
      node: 1,
      text: "included",
      questions: [{ key: "deploy", question: text }],
    });
    const result = collectIndexQuestions(
      [
        // The own record has the same form, still open when it was made.
        record(stored({ items: [open] }), { to: "2026-12-21T00:00:00Z" }),
        // The manifest copy has the answer.
        record(stored({ items: [answered] }), { to: "2026-12-20T12:00:00Z" }),
        later,
      ],
      ON,
    );
    expect(keptRecord(result)).toBe(1);
    const group = result?.projects[0]?.folded[0];
    expect(group?.sessions).toBe(2);
    expect(group?.answers).toBe(2);
  });

  it("counts a file without text in two records once", () => {
    const textless = (moment = at) => item({ at: moment, text: "text-off" });
    const result = collectIndexQuestions(
      [
        record(
          stored({
            counts: { total: 2 },
            items: [form(0), { ...textless("2026-12-20T11:00:00Z"), node: 1 }],
          }),
        ),
        record(
          stored({
            counts: { total: 2 },
            items: [
              form(0, "2026-12-21T10:00:00Z"),
              { ...textless("2026-12-20T11:00:00Z"), node: 1 },
            ],
          }),
          { to: "2026-12-21T12:00:00Z" },
        ),
      ],
      ON,
    );
    expect(result?.formsWithoutText).toBe(1);
  });

  it("does not count the forms without text of a dropped copy", () => {
    const second = "2026-12-20T11:00:00Z";
    const pair = stored({
      counts: { total: 2 },
      items: [form(0), { ...item({ at: second, text: "text-off" }), node: 1 }],
    });
    const result = collectIndexQuestions(
      [
        // The first record wins both files, so the second copy's textless form
        // is not counted; the first copy's own textless form is.
        record(pair, { to: "2026-12-21T12:00:00Z" }),
        record(pair, { to: "2026-12-20T12:00:00Z" }),
      ],
      ON,
    );
    expect(result?.formsWithoutText).toBe(1);
  });

  it("keeps a file with text over a later file without text", () => {
    const question = (key: string) =>
      item({
        at,
        text: "included",
        questions: [{ key, question: text }],
      });
    const result = collectIndexQuestions(
      [
        record(stored({ items: [question("deploy")] }), {
          to: "2026-12-20T12:00:00Z",
        }),
        record(
          stored({
            counts: { total: 2 },
            items: [
              // The same file at the same time, but with text off, and later
              // evidence: without the rule it would push the first one out.
              item({ at, text: "text-off" }),
              item({
                at: "2026-12-20T11:00:00Z",
                node: 1,
                text: "included",
                questions: [{ key: "deploy", question: text }],
              }),
            ],
          }),
          { to: "2026-12-21T12:00:00Z" },
        ),
      ],
      ON,
    );
    const project = result?.projects[0];
    expect(project?.forms.map((form) => form.record)).toEqual([0, 1]);
    expect(project?.folded[0]?.sessions).toBe(2);
  });

  it("keeps both pairs when the first item has no time", () => {
    const noTime = stored({ items: [form(0, null as unknown as string)] });
    const result = collectIndexQuestions([record(noTime), record(noTime)], ON);
    expect(result?.projects[0]?.folded[0]?.sessions).toBe(2);
    expect(result?.projects[0]?.forms).toHaveLength(2);
  });

  /**
   * One main session: a question at its first time and a form without text.
   * Two of these at the same first time are two sessions (C-24).
   */
  const mainRecord = (wording: string, moment: string) =>
    record(
      stored({
        counts: { total: 2 },
        items: [
          item({
            at: moment,
            text: "included",
            questions: [{ key: "ask", question: wording }],
          }),
          item({ at: moment, text: "text-off" }),
        ],
      }),
    );
  /** A second session of the same question, so the page can show it. */
  const secondSession = (wording: string, moment: string) =>
    record(
      stored({
        items: [
          item({
            at: moment,
            text: "included",
            questions: [{ key: "ask", question: wording }],
          }),
        ],
      }),
    );
  const DEPLOY = "Deploy the database today?";
  const REVIEW = "Review the parser release?";

  /** The wording of every question on the page, shown and folded, sorted. */
  const pageWordings = (result: IndexQuestions | null) => {
    const project = result?.projects[0];
    if (project === undefined) return [];
    return [...project.groups, ...project.folded]
      .flatMap((group) => group.questions)
      .map(
        (asked) =>
          project.forms[asked.last.form].questions[asked.last.question]
            .question,
      )
      .sort();
  };

  it("keeps two main sessions that begin at the same time", () => {
    const result = collectIndexQuestions(
      [
        mainRecord(DEPLOY, at),
        mainRecord(REVIEW, at),
        secondSession(DEPLOY, "2026-12-21T10:00:00Z"),
        secondSession(REVIEW, "2026-12-21T10:00:00Z"),
      ],
      ON,
    );
    // Both sessions keep their questions and their forms without text.
    expect(result?.formsWithoutText).toBe(2);
    expect(new Set(pageWordings(result))).toEqual(new Set([DEPLOY, REVIEW]));
    expect(result?.projects[0]?.folded.map((group) => group.sessions)).toEqual([
      2, 2,
    ]);
  });

  /** Every order of a few records. */
  const orders = <T>(items: readonly T[]): T[][] =>
    items.length <= 1
      ? [[...items]]
      : items.flatMap((one, at) =>
          orders([...items.slice(0, at), ...items.slice(at + 1)]).map(
            (rest) => [one, ...rest],
          ),
        );

  it("keeps two main sessions in every order, and the same numbers", () => {
    // A helper copy of A with more forms than A: it must not take the place of B.
    const helper = record(
      stored({
        counts: { total: 2 },
        items: [
          item({
            at,
            node: 1,
            text: "included",
            questions: [{ key: "ask", question: DEPLOY }],
          }),
          item({
            at: "2026-12-20T11:00:00Z",
            node: 1,
            text: "included",
            questions: [{ key: "ask", question: DEPLOY }],
          }),
        ],
      }),
    );
    const rest = [
      secondSession(DEPLOY, "2026-12-21T10:00:00Z"),
      secondSession(REVIEW, "2026-12-21T10:00:00Z"),
    ];
    const seen = orders([
      mainRecord(DEPLOY, at),
      mainRecord(REVIEW, at),
      helper,
    ]).map((three) => {
      const result = collectIndexQuestions([...three, ...rest], ON);
      return {
        wordings: pageWordings(result),
        formsWithoutText: result?.formsWithoutText,
        forms: result?.projects[0]?.forms.length,
      };
    });
    expect(seen).toHaveLength(6);
    for (const numbers of seen) {
      // Both main sessions keep their questions, one per session; the helper copy
      // is left out, so the group has two sessions, not three.
      expect(numbers.wordings).toEqual([DEPLOY, DEPLOY, REVIEW, REVIEW]);
      expect(numbers).toEqual(seen[0]);
      expect(numbers.formsWithoutText).toBe(2);
    }
  });

  it("keeps pairs of two projects apart", () => {
    const form = (at: string) =>
      item({
        at,
        text: "included",
        questions: [{ key: "deploy", question: "Deploy the database today?" }],
      });
    const mine = (at: string) => record(stored({ items: [form(at)] }));
    const theirs = (at: string) =>
      record(
        stored({
          items: [form(at)],
          project: { id: OTHER, name: "other" },
        }),
      );
    const result = collectIndexQuestions(
      [
        mine("2026-12-20T10:00:00Z"),
        mine("2026-12-20T11:00:00Z"),
        theirs("2026-12-20T10:00:00Z"),
        theirs("2026-12-20T11:00:00Z"),
      ],
      [choice(PROJECT, "on"), choice(OTHER, "on", "other")],
    );
    // The same two first times in both projects: one file each per project, not
    // one shared file for both.
    expect(result?.projects).toHaveLength(2);
    expect(
      result?.projects.map((project) => project.folded[0]?.sessions),
    ).toEqual([2, 2]);
  });
});

describe("collectIndexQuestions: the forms of a session file", () => {
  const text = "Deploy the database today?";
  const included = (at: string | null, key = "deploy") =>
    item({ at, text: "included", questions: [{ key, question: text }] });

  it("numbers the forms of their record and counts the forms without text", () => {
    const forms = stored({
      counts: { total: 4 },
      items: [
        item({ at: "2026-12-20T09:00:00Z", text: "text-off" }),
        included("2026-12-20T10:00:00Z"),
        item({ at: "2026-12-20T11:00:00Z", text: "limit" }),
      ],
      itemsOmitted: 1,
    });
    const result = collectIndexQuestions(
      [record(forms), answeredRecord("2026-12-21T10:00:00Z")],
      ON,
    );
    expect(
      result?.projects[0]?.forms.map((form) => [form.record, form.number]),
    ).toEqual([
      [0, 2],
      [1, 1],
    ]);
    expect(result?.formsWithoutText).toBe(3);
  });

  it("gives a form without time the later of the record's end and the form before it", () => {
    const forms = stored({
      counts: { total: 3 },
      items: [
        included("2026-12-21T10:00:00Z"),
        included(null),
        included("2026-12-19T10:00:00Z"),
      ],
    });
    // The record ends on the 20th, so the form without a time keeps the 21st of
    // the form before it; the last one is older than both.
    const result = collectIndexQuestions(
      [record(forms), answeredRecord("2026-12-23T10:00:00Z")],
      ON,
    );
    expect(result?.projects[0]?.forms.map((form) => form.number)).toEqual([
      3, 1, 2, 1,
    ]);
  });

  it("gives a form without time the record's end when the form before it is older", () => {
    const result = collectIndexQuestions(
      [
        record(
          stored({
            counts: { total: 2 },
            items: [included("2026-12-19T10:00:00Z"), included(null)],
          }),
          { to: "2026-12-20T12:00:00Z" },
        ),
        record(stored({ items: [included("2026-12-20T11:00:00Z")] })),
      ],
      ON,
    );
    // The form without a time takes the record's end, which is later than the
    // form before it: 19th, 20th 11:00, 20th 12:00.
    expect(result?.projects[0]?.forms.map((form) => form.record)).toEqual([
      0, 1, 0,
    ]);
  });

  it("sorts forms of equal times by record, before their number", () => {
    const at = "2026-12-20T10:00:00Z";
    const result = collectIndexQuestions(
      [
        record(
          stored({
            // This record's form is number 2, and it begins earlier than the
            // next record's form, which is number 1.
            items: [
              item({ at: "2026-12-20T09:00:00Z", text: "text-off" }),
              included(at, "b"),
            ],
            counts: { total: 2 },
          }),
        ),
        record(stored({ items: [included(at, "c")] })),
      ],
      ON,
    );
    expect(
      result?.projects[0]?.forms.map((form) => [form.record, form.number]),
    ).toEqual([
      [0, 2],
      [1, 1],
    ]);
    expect(
      result?.projects[0]?.forms.map((form) => form.questions[0]?.key),
    ).toEqual(["b", "c"]);
  });
});

describe("collectIndexQuestions: groups", () => {
  const text = "Deploy the database today?";

  it("groups a question of two session files of one project", () => {
    const result = collectIndexQuestions(
      [
        answeredRecord("2026-12-20T10:00:00Z"),
        answeredRecord("2026-12-21T10:00:00Z", "2026-12-21T12:00:00Z"),
      ],
      ON,
    );
    expect(result?.projects).toHaveLength(1);
    expect(result?.projects[0]?.folded).toHaveLength(1);
    expect(result?.projects[0]?.folded[0]?.sessions).toBe(2);
  });

  it("keeps no group of one session file only", () => {
    const forms = stored({
      counts: { total: 2 },
      items: [
        item({
          at: "2026-12-20T10:00:00Z",
          text: "included",
          questions: [{ key: "deploy", question: text }],
        }),
        item({
          at: "2026-12-20T11:00:00Z",
          text: "included",
          questions: [{ key: "other", question: text }],
        }),
      ],
    });
    const result = collectIndexQuestions([record(forms)], ON);
    expect(result?.projects).toEqual([]);
  });

  it("never mixes two projects in one group", () => {
    const mine = stored({
      items: [
        item({
          at: "2026-12-20T10:00:00Z",
          text: "included",
          questions: [{ key: "deploy", question: text }],
        }),
      ],
    });
    const theirs = stored({
      items: [
        item({
          at: "2026-12-20T10:00:00Z",
          text: "included",
          questions: [{ key: "deploy", question: text }],
        }),
      ],
      project: { id: OTHER, name: "other" },
    });
    const result = collectIndexQuestions(
      [record(mine), record(theirs)],
      [choice(PROJECT, "on"), choice(OTHER, "on", "other")],
    );
    expect(result?.projects).toEqual([]);
  });

  it("links attempts only inside one session file", () => {
    const cancelled = (at: string) =>
      item({
        at,
        status: "cancelled",
        text: "included",
        questions: [{ key: "deploy", question: text }],
      });
    // Two records of different sessions: the cancelled form of one never links.
    const result = collectIndexQuestions(
      [
        record(stored({ items: [cancelled("2026-12-20T10:00:00Z")] })),
        record(stored({ items: [cancelled("2026-12-21T10:00:00Z")] })),
      ],
      ON,
    );
    expect(result?.projects[0]?.folded).toHaveLength(1);
    expect(result?.projects[0]?.folded[0]?.questions).toHaveLength(2);
  });

  it("keeps a question of two nodes of one record apart", () => {
    const form = (node: number, at: string, status: "answered" | "cancelled") =>
      item({
        node,
        at,
        status,
        text: "included",
        questions: [{ key: "deploy", question: text }],
      });
    const result = collectIndexQuestions(
      [
        record(
          stored({
            counts: { total: 2 },
            items: [
              form(0, "2026-12-20T10:00:00Z", "cancelled"),
              form(1, "2026-12-20T11:00:00Z", "answered"),
            ],
          }),
        ),
      ],
      ON,
    );
    const questions = result?.projects[0]?.folded[0]?.questions;
    // Two session files, so each node keeps its own question with one attempt.
    expect(questions?.map((question) => question.attempts.length)).toEqual([
      1, 1,
    ]);
  });

  it("counts no answer that the timer sent", () => {
    const form = (at: string, sentByTimer: boolean) =>
      record(
        stored({
          items: [
            item({
              at,
              text: "included",
              sentByTimer,
              questions: [{ key: "deploy", question: text }],
            }),
          ],
        }),
        { to: at },
      );
    const result = collectIndexQuestions(
      [form("2026-12-20T10:00:00Z", false), form("2026-12-21T10:00:00Z", true)],
      ON,
    );
    const group = result?.projects[0]?.folded[0];
    expect(group?.sessions).toBe(2);
    expect(group?.answers).toBe(1);
    expect(group?.similarAnswers).toBeNull();
  });

  it("orders projects of one name by their id", () => {
    const build = (id: string, at: string) =>
      record(
        stored({
          items: [
            item({
              at,
              text: "included",
              questions: [{ key: "deploy", question: text }],
            }),
          ],
          project: { id, name: "ags" },
        }),
      );
    const result = collectIndexQuestions(
      [
        // The higher id comes first in the list and still comes last.
        build(OTHER, "2026-12-20T10:00:00Z"),
        build(OTHER, "2026-12-21T10:00:00Z"),
        build(PROJECT, "2026-12-20T10:00:00Z"),
        build(PROJECT, "2026-12-21T10:00:00Z"),
      ],
      [choice(PROJECT, "on"), choice(OTHER, "on")],
    );
    expect(result?.projects.map((project) => project.id)).toEqual([
      PROJECT,
      OTHER,
    ]);
  });

  it("orders the projects by name, then id", () => {
    const build = (project: { id: string; name: string }, at: string) =>
      record(
        stored({
          items: [
            item({
              at,
              text: "included",
              questions: [{ key: "deploy", question: text }],
            }),
          ],
          project,
        }),
      );
    const result = collectIndexQuestions(
      [
        build({ id: OTHER, name: "beta" }, "2026-12-20T10:00:00Z"),
        build({ id: OTHER, name: "beta" }, "2026-12-21T10:00:00Z"),
        build({ id: THIRD, name: "alpha" }, "2026-12-20T10:00:00Z"),
        build({ id: THIRD, name: "alpha" }, "2026-12-21T10:00:00Z"),
      ],
      [choice(OTHER, "on", "beta"), choice(THIRD, "on", "alpha")],
    );
    expect(result?.projects.map((project) => project.name)).toEqual([
      "alpha",
      "beta",
    ]);
  });
});

describe("collectIndexQuestions: shown and folded groups", () => {
  const text = "Deploy the database today?";

  /** One record that asks the question once, with the one answer the helper gives. */
  const answered = (at: string) =>
    record(
      stored({
        items: [
          item({
            at,
            text: "included",
            questions: [{ key: "deploy", question: text }],
          }),
        ],
      }),
    );

  it("shows a group that has a usual answer and three sessions (AC-054)", () => {
    const result = collectIndexQuestions(
      [
        answered("2026-12-20T10:00:00Z"),
        answered("2026-12-21T10:00:00Z"),
        answered("2026-12-22T10:00:00Z"),
      ],
      ON,
    );
    expect(result?.projects[0]?.folded).toEqual([]);
    expect(result?.projects[0]?.groups).toHaveLength(1);
    expect(result?.projects[0]?.groups[0]?.sessions).toBe(3);
    expect(result?.projects[0]?.groups[0]?.usualAnswer).toBe("Yes");
  });

  it("folds a group from three sessions without a usual answer", () => {
    const withAnswer = (at: string, answer: string) =>
      record(
        stored({
          items: [
            item({
              at,
              text: "included",
              questions: [{ key: "deploy", question: text, answer }],
            }),
          ],
        }),
      );
    const result = collectIndexQuestions(
      [
        withAnswer("2026-12-20T10:00:00Z", "Postgres"),
        withAnswer("2026-12-21T10:00:00Z", "MySQL"),
        withAnswer("2026-12-22T10:00:00Z", "SQLite"),
      ],
      ON,
    );
    expect(result?.projects[0]?.groups).toEqual([]);
    expect(result?.projects[0]?.folded).toHaveLength(1);
    expect(result?.projects[0]?.folded[0]?.sessions).toBe(3);
    expect(result?.projects[0]?.folded[0]?.usualAnswer).toBeNull();
  });

  it("folds a group that has a usual answer but two sessions", () => {
    const result = collectIndexQuestions(
      [answered("2026-12-20T10:00:00Z"), answered("2026-12-21T10:00:00Z")],
      ON,
    );
    expect(result?.projects[0]?.groups).toEqual([]);
    expect(result?.projects[0]?.folded).toHaveLength(1);
    expect(result?.projects[0]?.folded[0]?.sessions).toBe(2);
    expect(result?.projects[0]?.folded[0]?.usualAnswer).toBe("Yes");
  });
});

describe("collectIndexQuestions: bytes", () => {
  it("counts bytes, not letters, against the text limit", () => {
    // Letters of three bytes: they fit by characters, but not by bytes.
    const word = "あ".repeat(299);
    const questions = [
      {
        key: "deploy",
        question: "Deploy the database today?",
        options: Array.from({ length: 12 }, (_, at) => ({
          label: `${at}${word}`,
          preselected: null,
          recommended: false,
          chosen: at === 0,
        })),
        typed: null,
        shortened: false,
      },
    ];
    const size = JSON.stringify(questions);
    const byChars = size.length;
    const byBytes = Buffer.byteLength(size, "utf8");
    expect(byBytes).toBeGreaterThan(byChars * 2);
    const rows = [
      record(
        stored({
          items: [
            {
              at: "2026-12-20T10:00:00Z",
              node: 0,
              status: "answered",
              openSeconds: null,
              text: "included",
              questions,
            },
          ],
        }),
      ),
    ];
    const fits = collectIndexQuestions(rows, ON, {
      questions: 10,
      text: byBytes,
    });
    expect(fits?.notCompared).toBe(0);
    const byLetters = collectIndexQuestions(rows, ON, {
      questions: 10,
      text: byChars,
    });
    expect(byLetters?.notCompared).toBe(1);
  });
});

describe("collectIndexQuestions: the normal limits", () => {
  const question = (key: string, text = "Deploy the database today?") => ({
    key,
    question: text,
    options: [
      { label: "Yes", preselected: null, recommended: false, chosen: true },
    ],
    typed: null,
    shortened: false,
  });
  const form = (at: string, count: number, one = question) =>
    record(
      stored({
        items: [
          {
            at,
            node: 0,
            status: "answered",
            openSeconds: null,
            text: "included",
            questions: Array.from({ length: count }, (_, index) =>
              one(`k${index}`),
            ),
          },
        ],
      }),
      { to: at },
    );

  it("compares 2,000 questions and not one more", () => {
    const forms = Array.from({ length: 100 }, (_, index) =>
      form(
        `2026-12-${String((index % 28) + 1).padStart(2, "0")}T10:${String(index % 60).padStart(2, "0")}:00Z`,
        20,
      ),
    );
    expect(collectIndexQuestions(forms, ON)?.notCompared).toBe(0);
    const oneMore = [form("2026-11-01T10:00:00Z", 1), ...forms];
    const result = collectIndexQuestions(oneMore, ON);
    // The oldest form would make it 2,001.
    expect(result?.notCompared).toBe(1);
  });

  it("compares 1 MiB of text and not more", () => {
    const word = "あ".repeat(299);
    const big = (key: string) => ({
      key,
      question: "Deploy the database today?",
      options: Array.from({ length: 12 }, (_, at) => ({
        label: `${at}${word}`,
        preselected: null,
        recommended: false,
        chosen: at === 0,
      })),
      typed: null,
      shortened: false,
    });
    const forms = Array.from({ length: 5 }, (_, index) =>
      form(`2026-12-0${index + 1}T10:00:00Z`, 20, (key) => big(key)),
    );
    // Four forms fit under 1 MiB; the fifth would go over.
    const result = collectIndexQuestions(forms, ON);
    expect(result?.notCompared).toBe(1);
  });
});

describe("collectIndexQuestions: the limits", () => {
  /** A limit that no text reaches. */
  const ROOM = 10_000_000;

  it("keeps the newest forms up to the question limit and counts the rest", () => {
    const rows = [
      answeredRecord("2026-12-20T10:00:00Z"),
      answeredRecord("2026-12-21T10:00:00Z", "2026-12-21T12:00:00Z"),
      answeredRecord("2026-12-22T10:00:00Z", "2026-12-22T12:00:00Z"),
    ];
    const exactly = collectIndexQuestions(rows, ON, {
      questions: 2,
      text: ROOM,
    });
    expect(exactly?.notCompared).toBe(1);
    expect(exactly?.projects[0]?.forms).toHaveLength(2);
    const oneMore = collectIndexQuestions(rows, ON, {
      questions: 3,
      text: ROOM,
    });
    expect(oneMore?.notCompared).toBe(0);
    expect(oneMore?.projects[0]?.forms).toHaveLength(3);
  });

  it("keeps the newest forms up to the text limit and counts the rest", () => {
    const rows = [
      answeredRecord("2026-12-20T10:00:00Z"),
      answeredRecord("2026-12-21T10:00:00Z", "2026-12-21T12:00:00Z"),
      answeredRecord("2026-12-22T10:00:00Z", "2026-12-22T12:00:00Z"),
    ];
    const room = collectIndexQuestions(rows, ON, {
      questions: 1_000,
      text: ROOM,
    });
    const size = room?.projects[0]?.forms.map(
      (form) => JSON.stringify(form.questions).length,
    );
    expect(size).toHaveLength(3);
    const exactly = collectIndexQuestions(rows, ON, {
      questions: 1_000,
      text: size![1] + size![2],
    });
    expect(exactly?.projects[0]?.forms).toHaveLength(2);
    const oneShort = collectIndexQuestions(rows, ON, {
      questions: 1_000,
      text: size![1] + size![2] - 1,
    });
    // One form left: no group, so the project does not reach the page.
    expect(oneShort?.projects).toEqual([]);
    expect(oneShort?.notCompared).toBe(2);
  });

  it("counts a form with several questions whole", () => {
    const forms = stored({
      counts: { total: 1 },
      items: [
        item({
          at: "2026-12-22T10:00:00Z",
          text: "included",
          questions: [
            { key: "a", question: "Deploy the database today?" },
            { key: "b", question: "Rotate the vault keys now?" },
            { key: "c", question: "Merge the feature branch?" },
          ],
        }),
      ],
    });
    const rows = [answeredRecord("2026-12-20T10:00:00Z"), record(forms)];
    const exactly = collectIndexQuestions(rows, ON, {
      questions: 4,
      text: ROOM,
    });
    expect(exactly?.projects[0]?.forms).toHaveLength(2);
    const oneShort = collectIndexQuestions(rows, ON, {
      questions: 3,
      text: ROOM,
    });
    // The older form would bring the four questions to four: it is left out.
    expect(oneShort?.projects).toEqual([]);
    expect(oneShort?.notCompared).toBe(1);
  });

  it("ends at the first form that would go over, in all projects", () => {
    const other = (at: string) =>
      record(
        stored({
          items: [
            item({
              at,
              text: "included",
              questions: [
                { key: "deploy", question: "Deploy the database today?" },
              ],
            }),
          ],
          project: { id: OTHER, name: "other" },
        }),
      );
    const rows = [
      answeredRecord("2026-12-20T10:00:00Z"),
      answeredRecord("2026-12-21T10:00:00Z", "2026-12-21T12:00:00Z"),
      other("2026-12-22T10:00:00Z"),
      other("2026-12-23T10:00:00Z"),
    ];
    const result = collectIndexQuestions(
      rows,
      [...ON, choice(OTHER, "on", "other")],
      {
        questions: 3,
        text: ROOM,
      },
    );
    // The newest three forms are two of the other project and one of this one:
    // this project keeps a single form, which is no group.
    expect(result?.notCompared).toBe(1);
    expect(result?.projects).toHaveLength(1);
    expect(result?.projects[0]?.name).toBe("other");
    expect(result?.projects[0]?.forms).toHaveLength(2);
  });

  it("counts no attempt of a form above the limit", () => {
    const text = "Deploy the database today?";
    const cancelled = (at: string) =>
      item({
        at,
        status: "cancelled",
        text: "included",
        questions: [{ key: "deploy", question: text }],
      });
    const answered = (at: string) =>
      item({
        at,
        text: "included",
        questions: [{ key: "deploy", question: text }],
      });
    const rows = [
      record(
        stored({
          counts: { total: 2 },
          items: [
            cancelled("2026-12-20T10:00:00Z"),
            answered("2026-12-20T11:00:00Z"),
          ],
        }),
      ),
      record(stored({ items: [answered("2026-12-21T10:00:00Z")] }), {
        to: "2026-12-21T12:00:00Z",
      }),
    ];
    const above = collectIndexQuestions(rows, ON, {
      questions: 1,
      text: ROOM,
    });
    expect(above?.notCompared).toBe(2);
    expect(above?.projects).toEqual([]);
    const across = collectIndexQuestions(rows, ON, {
      questions: 2,
      text: ROOM,
    });
    // The cancelled form is above the limit: the question keeps one attempt.
    expect(
      across?.projects[0]?.folded[0]?.questions.map(
        (question) => question.attempts.length,
      ),
    ).toEqual([1, 1]);
    const all = collectIndexQuestions(rows, ON, {
      questions: 3,
      text: ROOM,
    });
    expect(
      all?.projects[0]?.folded[0]?.questions.map(
        (question) => question.attempts.length,
      ),
    ).toEqual([2, 1]);
  });

  it("compares nothing with a limit of zero", () => {
    const result = collectIndexQuestions(
      [
        answeredRecord("2026-12-20T10:00:00Z"),
        answeredRecord("2026-12-21T10:00:00Z"),
      ],
      ON,
      { questions: 0, text: ROOM },
    );
    expect(result?.notCompared).toBe(2);
    expect(result?.projects).toEqual([]);
  });
});
