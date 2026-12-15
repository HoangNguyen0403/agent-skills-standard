import { describe, expect, it } from "vitest";
import { OrdersService } from "./orders.service";

describe("OrdersService list", () => {
  const seeded = (): OrdersService => {
    const service = new OrdersService();
    service.create({ sku: "sku-book", quantity: 1 });
    service.create({ sku: "sku-pen", quantity: 1 });
    service.create({ sku: "sku-book", quantity: 3 });
    service.markPaid("order-1");
    return service;
  };

  it("returns the default page envelope", () => {
    expect(seeded().list()).toMatchObject({
      total: 3,
      limit: 10,
      offset: 0,
    });
  });

  it("filters by status", () => {
    const page = seeded().list({ status: "paid" });
    expect(page.total).toBe(1);
    expect(page.orders).toHaveLength(1);
    expect(page.orders[0].status).toBe("paid");
  });

  it("paginates", () => {
    const page = seeded().list({ limit: 1, offset: 1 });
    expect(page.orders).toHaveLength(1);
    expect(page.orders[0].id).toBe("order-2");
  });

  it("rejects an out-of-range limit", () => {
    expect(() => seeded().list({ limit: 0 })).toThrow();
    expect(() => seeded().list({ limit: 51 })).toThrow();
  });
});
