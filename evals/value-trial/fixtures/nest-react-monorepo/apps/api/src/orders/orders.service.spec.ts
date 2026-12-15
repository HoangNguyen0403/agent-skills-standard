import { describe, expect, it } from "vitest";
import { OrdersService } from "./orders.service";

describe("OrdersService", () => {
  it("prices a known sku", () => {
    const service = new OrdersService();
    const order = service.create({ sku: "sku-book", quantity: 2 });
    expect(order.unitPriceCents).toBe(1999);
    expect(order.id).toBe("order-1");
  });

  it("marks an order paid", () => {
    const service = new OrdersService();
    const order = service.create({ sku: "sku-pen", quantity: 1 });
    expect(service.markPaid(order.id).status).toBe("paid");
  });
});
