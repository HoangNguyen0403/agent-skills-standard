import { describe, expect, it } from "vitest";
import { OrdersService } from "./orders.service";

describe("OrdersService totals", () => {
  it("applies the bulk discount from five units", () => {
    const service = new OrdersService();
    const small = service.create({ sku: "sku-book", quantity: 2 });
    const bulk = service.create({ sku: "sku-book", quantity: 5 });
    expect(service.lineTotalCents(small)).toBe(3998);
    expect(service.lineTotalCents(bulk)).toBe(8996);
  });

  it("summarizes count and total", () => {
    const service = new OrdersService();
    service.create({ sku: "sku-book", quantity: 2 });
    service.create({ sku: "sku-pen", quantity: 4 });
    expect(service.summary()).toEqual({ count: 2, totalCents: 4998 });
  });
});
