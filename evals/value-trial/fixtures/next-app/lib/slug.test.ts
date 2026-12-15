import { describe, expect, it } from "vitest";
import { slugify } from "./slug";

describe("slugify", () => {
  it("normalizes titles", () => {
    expect(slugify("  Paper Book! ")).toBe("paper-book");
  });
});
