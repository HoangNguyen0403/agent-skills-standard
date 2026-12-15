import { describe, expect, it } from "vitest";
import { ORDERS, lineTotalCents } from "./orders";

describe("orders", () => {
  it("computes a line total", () => {
    expect(lineTotalCents(ORDERS[1])).toBe(750);
  });
});
