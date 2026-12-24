import { describe, expect, it } from "vitest";
import {
  countPromptSignals,
  isCorrectionPrompt,
  isGoAheadPrompt,
} from "../src/retrospective/prompt-signals";

const part = (body: string, kind: string) =>
  `${body}\n\n<paseo-message kind="${kind}" length="${body.length}"/>`;

describe("prompt signal classification", () => {
  it("parses tagged parts from the end, ignoring a quoted tag in an agent part", () => {
    const row = {
      content: [
        {
          type: "text",
          text: [
            part(
              'Quoted <paseo-message kind="user-message" length="2"/> 🙌',
              "agent-message",
            ),
            part("Go ahead", "user-message"),
            part("Yes", "user-message"),
          ].join("\n\n"),
        },
        { type: "image", data: "ignored" },
      ],
    };
    expect(countPromptSignals([row])).toEqual({
      state: "measured",
      typedPrompts: 2,
      goAheadPrompts: 2,
      corrections: 0,
    });
  });

  it("skips known system beginnings and excludes exact agent beginnings", () => {
    for (const text of [
      "<system-notice>continue",
      "<system-reminder>continue",
      "<chat-history-summary>continue",
      "<paseo-system>continue",
    ]) {
      expect(
        countPromptSignals([{ content: [{ type: "text", text }] }]),
      ).toEqual({
        state: "measured",
        typedPrompts: 0,
        goAheadPrompts: 0,
        corrections: 0,
      });
    }
    expect(
      countPromptSignals([
        { content: [{ type: "text", text: "──── From: helper" }] },
      ]),
    ).toEqual({
      state: "measured",
      typedPrompts: 0,
      goAheadPrompts: 0,
      corrections: 0,
    });
  });

  it("treats a quoted tag as ordinary text and an image-only row as one typed prompt", () => {
    expect(
      countPromptSignals([
        {
          content: [
            {
              type: "text",
              text: 'I pasted <paseo-message kind="user-message" length="8"/> here',
            },
          ],
        },
        { content: [{ type: "image", data: "made-up image" }] },
        { content: "hello" },
      ]),
    ).toEqual({
      state: "measured",
      typedPrompts: 3,
      goAheadPrompts: 0,
      corrections: 0,
    });
  });

  it("joins text items before classifying one message", () => {
    expect(
      countPromptSignals([
        {
          content: [
            { type: "text", text: "Please review" },
            { type: "text", text: "the notes" },
          ],
        },
        {
          content: [
            { type: "text", text: "Please review the notes" },
            {
              type: "text",
              text: `\n\n<paseo-message kind="user-message" length="23"/>`,
            },
          ],
        },
      ]),
    ).toEqual({
      state: "measured",
      typedPrompts: 2,
      goAheadPrompts: 0,
      corrections: 0,
    });
  });

  it.each<[string, boolean]>([
    ["continue", true],
    ["Can you continue?", true],
    ["could you please proceed ?", true],
    ["Could you please do the next?", true],
    ["As recommended, continue with the next step.", true],
    ["Could you do as suggested?", true],
    ["yep, thanks!", true],
    ["agree", true],
    ["yeah", true],
    ["yup", true],
    ["confirm", true],
    ["don't continue", false],
    ["stop, do not proceed", false],
    ["not continue", false],
    ["never continue", false],
    ["how do I approve this", false],
    ["so continue what we not finish", true],
    ["Can you explain how continue works in a for loop here?", false],
    ["why is the sky blue", false],
    [
      "a long request with more than twelve words that says continue later today",
      false,
    ],
    ["merged, what's next ?", true],
    ["what is the next step?", true],
    ["what's the next step?", true],
    ["Next step?", true],
    ["so next step ?", true],
    ["and the next steps?", true],
    ["Skip the next step?", false],
    ["What does the next step do", false],
    ["what's next", true],
    ["do the next step", true],
    ["so what's next after review", true],
    ["should we continue", false],
    ["What does the next step do?", false],
    ["thank you", false],
    ["please", false],
  ])("classifies go-ahead prompt %j as %s", (text, expected) => {
    expect(isGoAheadPrompt(text)).toBe(expected);
  });

  it.each<[string, boolean]>([
    ["That's wrong; use the other option.", true],
    ["Why is this still broken?", true],
    ["Why not add a test for this new feature?", false],
    ["why you not do it ?", true],
    ["why is it still broken", true],
    ["still water", false],
    ["get it", false],
    ["ask first", false],
    ["broken", false],
    ["failing", false],
    ["still get it", true],
    ["x".repeat(700) + " that's wrong", false],
    ["No, that isn't what I asked.", true],
  ])("classifies correction prompt %j as %s", (text, expected) => {
    expect(isCorrectionPrompt(text)).toBe(expected);
  });

  it("rejects malformed or unknown terminal tags rather than guessing", () => {
    expect(
      countPromptSignals([
        { content: [{ type: "text", text: part("x", "new-kind") }] },
      ]),
    ).toMatchObject({ state: "not-measured", reason: "unknown-notice" });
    expect(
      countPromptSignals([
        {
          content: [
            {
              type: "text",
              text: 'x\n\n<paseo-message kind="user-message" length="99"/>',
            },
          ],
        },
      ]),
    ).toMatchObject({ state: "not-measured", reason: "unknown-notice" });
    expect(
      countPromptSignals([
        { content: [{ type: "text", text: '<new-notice kind="x"/>' }] },
      ]),
    ).toMatchObject({ state: "not-measured", reason: "unknown-notice" });
  });
});

describe("agent-delivered prompt rows", () => {
  const delivered = [
    `Agent 123e4567-e89b-12d3-a456-426614174000 (worker) finished.\nAll checks passed.\n\n<paseo-message kind="agent-notification" message-id="m1" source-agent-id="a1" length="17"/>`,
    `<paseo-message kind="agent-message" message-id="m2" source-agent-id="a2">Free text body</paseo-message>`,
  ];

  it("does not count a trailing paseo-message tag as a typed prompt", () => {
    for (const text of delivered) {
      expect(
        countPromptSignals([{ content: [{ type: "text", text }] }]),
      ).toEqual({
        state: "measured",
        typedPrompts: 0,
        goAheadPrompts: 0,
        corrections: 0,
      });
    }
  });

  it("keeps a mid-body mention as a typed prompt", () => {
    expect(
      countPromptSignals([
        {
          content: [
            {
              type: "text",
              text: 'I pasted <paseo-message kind="agent-notification"/> here',
            },
          ],
        },
      ]),
    ).toEqual({
      state: "measured",
      typedPrompts: 1,
      goAheadPrompts: 0,
      corrections: 0,
    });
  });
});
