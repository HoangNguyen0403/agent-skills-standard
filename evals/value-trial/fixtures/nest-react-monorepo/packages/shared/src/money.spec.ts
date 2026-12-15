import { describe, expect, it } from "vitest";
import { money, totalCents } from "./money";
import type { Order } from "./types";

const order = (quantity: number, unitPriceCents: number): Order => ({
  id: "o1",
  sku: "sku-1",
  quantity,
  unitPriceCents,
  status: "pending",
});

describe("money", () => {
  it("renders cents as USD", () => {
    expect(money(1234)).toBe("$12.34");
  });

  it("sums order lines", () => {
    expect(totalCents([order(2, 500), order(1, 250)])).toBe(1250);
  });
});
