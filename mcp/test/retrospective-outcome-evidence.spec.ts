import { describe, expect, it } from "vitest";
import {
  MAX_OUTCOME_ATTEMPTS,
  OUTCOME_EVIDENCE_REVISION,
  linkRetries,
  linkVerifications,
  outcomeDeclarationSchema,
  parseOutcomeDeclaration,
  projectOutcomeEvidence,
  type OutcomeEvidence,
} from "../src/retrospective/outcome-evidence";

const TREE = "tree-a";

function declaration(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    checkRef: "chk-lint",
    attemptRef: "att-1",
    outcome: "failed",
    source: "agent-declaration",
    ...overrides,
  };
}

function invocation(
  attemptRef: string,
  result: "ok" | "error" | "missing",
): Record<string, unknown> {
  return { attemptRef, result };
}

describe("projectOutcomeEvidence", () => {
  it("links a failing check to an explicit retry and an independent verification across actors", () => {
    const implementation = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-impl",
      invocations: [
        invocation("att-impl-1", "error"),
        invocation("att-impl-2", "ok"),
      ],
      declarations: [
        declaration({ attemptRef: "att-impl-1", outcome: "failed" }),
        declaration({
          attemptRef: "att-impl-2",
          outcome: "passed",
          retryOf: "att-impl-1",
        }),
      ],
    });
    const review = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-review",
      invocations: [invocation("att-review-1", "ok")],
      declarations: [
        declaration({
          attemptRef: "att-review-1",
          outcome: "passed",
          verifies: "att-impl-2",
        }),
      ],
    });

    expect(implementation.capture).toBe("declared");
    expect(implementation.attempts).toEqual([
      {
        attemptRef: "att-impl-1",
        actorRef: "actor-impl",
        checkRef: "chk-lint",
        retryOf: null,
        verifies: null,
        source: "agent-declaration",
        invocation: "error",
        outcome: "failed",
      },
      {
        attemptRef: "att-impl-2",
        actorRef: "actor-impl",
        checkRef: "chk-lint",
        retryOf: "att-impl-1",
        verifies: null,
        source: "agent-declaration",
        invocation: "ok",
        outcome: "passed",
      },
    ]);

    expect(linkRetries([implementation, review])).toEqual([
      {
        treeRef: TREE,
        attemptRef: "att-impl-2",
        checkRef: "chk-lint",
        retryOf: "att-impl-1",
        retryActorRef: "actor-impl",
        targetActorRef: "actor-impl",
        targetOutcome: "failed",
        sameCheck: true,
      },
    ]);
    expect(linkVerifications([implementation, review])).toEqual([
      {
        treeRef: TREE,
        attemptRef: "att-review-1",
        checkRef: "chk-lint",
        verifies: "att-impl-2",
        verifierActorRef: "actor-review",
        targetActorRef: "actor-impl",
        targetOutcome: "passed",
        independence: "independent",
        outcome: "passed",
      },
    ]);
  });

  it("keeps a successful first attempt without requiring a retry or verification", () => {
    const evidence = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-impl",
      invocations: [invocation("att-build-1", "ok")],
      declarations: [
        declaration({
          checkRef: "chk-build",
          attemptRef: "att-build-1",
          outcome: "passed",
        }),
      ],
    });

    expect(evidence.attempts).toEqual([
      expect.objectContaining({
        attemptRef: "att-build-1",
        outcome: "passed",
        retryOf: null,
        verifies: null,
      }),
    ]);
    expect(linkRetries([evidence])).toEqual([]);
    expect(linkVerifications([evidence])).toEqual([]);
  });

  it("keeps uncorrelated similar checks separate when no retry edge is declared", () => {
    const evidence = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-impl",
      declarations: [
        declaration({
          checkRef: "chk-a",
          attemptRef: "att-a",
          outcome: "failed",
        }),
        declaration({
          checkRef: "chk-b",
          attemptRef: "att-b",
          outcome: "failed",
        }),
        declaration({
          checkRef: "chk-c",
          attemptRef: "att-c",
          outcome: "failed",
        }),
      ],
    });

    expect(evidence.attempts).toHaveLength(3);
    expect(linkRetries([evidence])).toEqual([]);
    expect(linkVerifications([evidence])).toEqual([]);
  });

  it("leaves a failed check without a verification record unknown", () => {
    const evidence = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-impl",
      declarations: [
        declaration({ attemptRef: "att-fail", outcome: "failed" }),
      ],
    });

    expect(evidence.attempts[0]?.outcome).toBe("failed");
    expect(linkVerifications([evidence])).toEqual([]);
  });

  it("does not turn a successful invocation into a passed check", () => {
    const evidence = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-impl",
      invocations: [
        invocation("att-1", "ok"),
        invocation("att-2", "error"),
        invocation("att-3", "missing"),
      ],
    });

    expect(evidence.capture).toBe("invocation-only");
    expect(evidence.attempts).toEqual([]);
    expect(evidence.invocationCounts).toEqual({
      ok: 1,
      error: 1,
      missing: 1,
    });
  });

  it("records a referenced invocation target without inventing an outcome", () => {
    const evidence = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-impl",
      invocations: [invocation("att-1", "ok")],
      declarations: [
        declaration({
          attemptRef: "att-2",
          outcome: "passed",
          retryOf: "att-1",
        }),
      ],
    });

    expect(evidence.attempts).toEqual([
      expect.objectContaining({
        attemptRef: "att-2",
        source: "agent-declaration",
        invocation: "missing",
        outcome: "passed",
      }),
      expect.objectContaining({
        attemptRef: "att-1",
        source: "observed-tool-result",
        invocation: "ok",
        outcome: "unknown",
        checkRef: null,
      }),
    ]);
    expect(linkRetries([evidence])).toEqual([
      expect.objectContaining({
        attemptRef: "att-2",
        targetActorRef: "actor-impl",
        targetOutcome: "unknown",
        sameCheck: null,
      }),
    ]);
  });

  it("reports empty evidence without claiming zero failures", () => {
    const evidence = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-impl",
    });

    expect(evidence).toEqual({
      revision: OUTCOME_EVIDENCE_REVISION,
      treeRef: TREE,
      capture: "empty",
      attempts: [],
      invocationCounts: { ok: 0, error: 0, missing: 0 },
      omitted: 0,
    });
  });

  it("preserves attributed-correction provenance distinctly", () => {
    const evidence = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-impl",
      declarations: [
        declaration({
          attemptRef: "att-corrected",
          source: "attributed-correction",
        }),
      ],
    });

    expect(evidence.attempts[0]?.source).toBe("attributed-correction");
  });

  it("omits duplicate declarations deterministically, keeping the first", () => {
    const evidence = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-impl",
      declarations: [
        declaration({ attemptRef: "att-1", outcome: "failed" }),
        declaration({ attemptRef: "att-1", outcome: "passed" }),
      ],
    });

    expect(evidence.attempts).toHaveLength(1);
    expect(evidence.attempts[0]?.outcome).toBe("failed");
    expect(evidence.omitted).toBe(1);
  });

  it("bounds retained attempts and reports the omitted remainder", () => {
    const declarations = Array.from({ length: 3 }, (_, index) =>
      declaration({
        checkRef: `chk-${index + 1}`,
        attemptRef: `att-${index + 1}`,
      }),
    );

    const limited = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-impl",
      declarations,
      limit: 2,
    });
    expect(limited.capture).toBe("declared");
    expect(limited.attempts.map((attempt) => attempt.attemptRef)).toEqual([
      "att-1",
      "att-2",
    ]);
    expect(limited.omitted).toBe(1);

    const none = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-impl",
      declarations,
      limit: 0,
    });
    expect(none.attempts).toEqual([]);
    expect(none.omitted).toBe(3);
  });

  it("rejects free text, unknown fields and contradictory relationships without leaking them", () => {
    const raw = [
      declaration({ command: "SECRET-COMMAND" }),
      declaration({ message: "SECRET-MESSAGE" }),
      declaration({ output: "SECRET-OUTPUT" }),
      declaration({ attemptRef: "attempt with spaces" }),
      declaration({ outcome: "unknown" }),
      declaration({ retryOf: "att-1" }),
      declaration({ retryOf: "att-1", verifies: "att-0" }),
      declaration({ source: "user-row" }),
    ];

    const evidence = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-impl",
      declarations: raw,
    });

    expect(evidence.capture).toBe("empty");
    expect(evidence.attempts).toEqual([]);
    expect(evidence.omitted).toBe(raw.length);
    const serialized = JSON.stringify(evidence);
    expect(serialized).not.toContain("SECRET-");
    expect(serialized).not.toContain("command");
    expect(serialized).not.toContain("message");
    expect(serialized).not.toContain("output");
  });

  it("rejects invalid actor references and limits", () => {
    expect(() =>
      projectOutcomeEvidence({ treeRef: TREE, actorRef: "actor with spaces" }),
    ).toThrow(RangeError);
    expect(() =>
      projectOutcomeEvidence({
        treeRef: TREE,
        actorRef: "actor-impl",
        limit: -1,
      }),
    ).toThrow(RangeError);
    expect(() =>
      projectOutcomeEvidence({
        treeRef: TREE,
        actorRef: "actor-impl",
        limit: 1.5,
      }),
    ).toThrow(RangeError);
    expect(MAX_OUTCOME_ATTEMPTS).toBe(256);
  });
});

describe("linkVerifications", () => {
  it("classifies same-actor verification as not independent", () => {
    const evidence = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-impl",
      declarations: [
        declaration({ attemptRef: "att-1", outcome: "failed" }),
        declaration({
          attemptRef: "att-2",
          outcome: "passed",
          retryOf: undefined,
          verifies: "att-1",
        }),
      ],
    });

    expect(linkVerifications([evidence])).toEqual([
      expect.objectContaining({
        attemptRef: "att-2",
        verifies: "att-1",
        independence: "same-actor",
      }),
    ]);
  });

  it("does not link a verification with an absent target", () => {
    const evidence: OutcomeEvidence = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-review",
      declarations: [
        declaration({
          attemptRef: "att-review-1",
          outcome: "passed",
          verifies: "att-missing",
        }),
      ],
    });

    expect(linkVerifications([evidence])).toEqual([]);
  });

  it("does not link a different-actor verification whose check reference mismatches", () => {
    const implementation = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-impl",
      declarations: [declaration({ attemptRef: "att-1", outcome: "failed" })],
    });
    const review = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-review",
      declarations: [
        declaration({
          checkRef: "chk-typecheck",
          attemptRef: "att-review-1",
          outcome: "passed",
          verifies: "att-1",
        }),
      ],
    });

    expect(linkVerifications([implementation, review])).toEqual([]);
  });

  it("does not link a different-actor verification when the target check is unknown", () => {
    const implementation = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-impl",
      invocations: [invocation("att-1", "ok")],
      declarations: [
        declaration({
          attemptRef: "att-2",
          outcome: "passed",
          retryOf: "att-1",
        }),
      ],
    });
    const review = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-review",
      declarations: [
        declaration({
          attemptRef: "att-review-1",
          outcome: "passed",
          verifies: "att-1",
        }),
      ],
    });

    expect(linkVerifications([implementation, review])).toEqual([]);
  });

  it("keeps a target claimed by two actors unlinked instead of guessing", () => {
    const first = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-a",
      declarations: [
        declaration({ attemptRef: "att-shared", outcome: "failed" }),
      ],
    });
    const second = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-b",
      declarations: [
        declaration({ attemptRef: "att-shared", outcome: "failed" }),
      ],
    });
    const review = projectOutcomeEvidence({
      treeRef: TREE,
      actorRef: "actor-review",
      declarations: [
        declaration({
          attemptRef: "att-review-1",
          outcome: "passed",
          verifies: "att-shared",
        }),
      ],
    });

    expect(linkVerifications([first, second, review])).toEqual([]);
  });
});

describe("outcomeDeclarationSchema", () => {
  it("accepts a minimal declared outcome and rejects an unknown outcome value", () => {
    expect(parseOutcomeDeclaration(declaration())).not.toBeNull();
    expect(
      outcomeDeclarationSchema.safeParse(declaration({ outcome: "unknown" }))
        .success,
    ).toBe(false);
  });

  it("rejects self-referential retry and verification references", () => {
    expect(
      outcomeDeclarationSchema.safeParse(
        declaration({ attemptRef: "att-1", retryOf: "att-1" }),
      ).success,
    ).toBe(false);
    expect(
      outcomeDeclarationSchema.safeParse(
        declaration({ attemptRef: "att-1", verifies: "att-1" }),
      ).success,
    ).toBe(false);
  });
});
