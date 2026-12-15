import { describe, expect, it } from "vitest";
import { ORDERS, summarizeOrders } from "./orders";

describe("summarizeOrders", () => {
  it("counts statuses and paid revenue", () => {
    expect(summarizeOrders(ORDERS)).toEqual({
      pending: 1,
      paid: 2,
      cancelled: 0,
      revenueCents: 4748,
    });
  });

  it("returns zeros for no orders", () => {
    expect(summarizeOrders([])).toEqual({
      pending: 0,
      paid: 0,
      cancelled: 0,
      revenueCents: 0,
    });
  });
});
