import { describe, expect, it } from "vitest";
import { storedLedgerV2FieldsSchema } from "../src/retrospective/ledger-v2";
import {
  dropListedQuestionForms,
  dropQuestionFormText,
  FORM_TEXTS,
  type QuestionFormItem,
  type QuestionForms,
} from "../src/retrospective/question-forms";

const listedForm: QuestionFormItem = {
  at: "2026-10-01T10:00:00.000Z",
  status: "answered",
  openSeconds: 5,
  node: 0,
  text: "included",
  questions: [
    {
      key: "choice",
      question: "Made-up question text",
      options: [
        {
          label: "Made-up option",
          preselected: true,
          recommended: false,
          chosen: true,
        },
      ],
      typed: null,
      shortened: false,
    },
  ],
};

const partWithText: QuestionForms = {
  state: "measured",
  sessionsNotMeasured: 0,
  counts: { total: 2, answered: 1, cancelled: 1, unreadable: 0 },
  items: [
    listedForm,
    {
      at: null,
      status: "cancelled",
      openSeconds: null,
      node: 0,
      text: "text-off",
    },
  ],
  itemsOmitted: 0,
  project: { id: "a".repeat(64), name: "Made-up project" },
};

describe("question-form storage fallbacks", () => {
  it("drops included text to a limit marker without changing counts or the source", () => {
    const limited = dropQuestionFormText(partWithText);

    expect(limited.items).toEqual([
      {
        at: listedForm.at,
        status: "answered",
        openSeconds: 5,
        node: 0,
        text: "limit",
      },
      partWithText.items[1],
    ]);
    expect(limited.counts).toEqual(partWithText.counts);
    expect(limited.project).toEqual(partWithText.project);
    expect(listedForm.questions?.[0].question).toBe("Made-up question text");
  });

  it("requires questions exactly when the text reason is included", () => {
    const fields = {
      treeCoverage: {
        state: "complete",
        agentsCreated: 1,
        agentsRead: 1,
        unlinked: 0,
        task: { created: 1, read: 1 },
        hostAgents: {
          created: 0,
          read: 0,
          source: "call-count",
          truncated: false,
        },
      },
      activity: null,
      failureRuns: null,
      time: null,
      decisions: null,
    };
    const questionForms = {
      state: "measured",
      sessionsNotMeasured: 0,
      counts: { total: 1, answered: 1, cancelled: 0, unreadable: 0 },
      itemsOmitted: 0,
    };
    const question = {
      key: "q",
      question: "Made-up question",
      options: [],
      typed: null,
      shortened: false,
    };
    const itemFields = {
      at: null,
      node: 0,
      status: "answered",
      openSeconds: null,
    };
    const accepts = (item: Record<string, unknown>) =>
      storedLedgerV2FieldsSchema.safeParse({
        ...fields,
        questionForms: { ...questionForms, items: [item] },
      }).success;

    expect(accepts({ ...itemFields, text: "included" })).toBe(false);
    for (const text of FORM_TEXTS) {
      if (text !== "included") {
        expect(accepts({ ...itemFields, text, questions: [question] })).toBe(
          false,
        );
      }
    }
    expect(accepts({ ...itemFields, questions: [question] })).toBe(false);
  });

  it("keeps whether the timer sent an answered form when text is dropped", () => {
    const timed = {
      ...partWithText,
      items: [{ ...listedForm, sentByTimer: true }, partWithText.items[1]],
    };
    const limited = dropQuestionFormText(timed);

    expect(limited.items[0]?.sentByTimer).toBe(true);
    expect(limited.items[1]).not.toHaveProperty("sentByTimer");
  });

  it("drops the listed forms while preserving true counts and project identity", () => {
    const countsOnly = dropListedQuestionForms(partWithText);

    expect(countsOnly).toEqual({
      state: "measured",
      sessionsNotMeasured: 0,
      counts: partWithText.counts,
      items: [],
      itemsOmitted: 2,
      project: partWithText.project,
    });
    expect(partWithText.items).toHaveLength(2);
  });
});

describe("who sent the answer in a stored record", () => {
  const fields = {
    treeCoverage: {
      state: "complete",
      agentsCreated: 1,
      agentsRead: 1,
      unlinked: 0,
      task: { created: 1, read: 1 },
      hostAgents: {
        created: 0,
        read: 0,
        source: "call-count",
        truncated: false,
      },
    },
    activity: null,
    failureRuns: null,
    time: null,
    decisions: null,
  };
  const item = {
    at: null,
    node: 0,
    status: "answered",
    openSeconds: null,
  };
  const accepts = (stored: Record<string, unknown>): boolean =>
    storedLedgerV2FieldsSchema.safeParse({
      ...fields,
      questionForms: {
        state: "measured",
        sessionsNotMeasured: 0,
        counts: { total: 1, answered: 1, cancelled: 0, unreadable: 0 },
        items: [stored],
        itemsOmitted: 0,
      },
    }).success;

  it("accepts an answered form with and without the field", () => {
    expect(accepts(item)).toBe(true);
    expect(accepts({ ...item, sentByTimer: true })).toBe(true);
    expect(accepts({ ...item, sentByTimer: false })).toBe(true);
  });

  it("refuses the field on a cancelled or unreadable form", () => {
    expect(accepts({ ...item, status: "cancelled", sentByTimer: true })).toBe(
      false,
    );
    expect(
      accepts({ ...item, status: "unreadable", sentByTimer: false }),
    ).toBe(false);
    expect(accepts({ ...item, status: "cancelled" })).toBe(true);
  });
});
