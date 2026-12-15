import { describe, expect, it } from "vitest";
import type { Order } from "./order.model";
import type { OrderGateway } from "./orders.gateway";
import { OrdersService } from "./orders.service";

const order: Order = {
  id: "o1",
  sku: "sku-book",
  quantity: 1,
  unitPriceCents: 500,
  status: "pending",
};

const sequence = (
  results: (Error | Order[])[],
): { gateway: OrderGateway; calls: () => number } => {
  let index = 0;
  return {
    gateway: {
      list: async () => {
        const next = results[Math.min(index++, results.length - 1)];
        if (next instanceof Error) throw next;
        return next;
      },
    },
    calls: () => index,
  };
};

describe("OrdersService.refresh", () => {
  it("recovers on the first retry", async () => {
    const { gateway, calls } = sequence([
      new Error("offline"),
      [order],
    ]);
    const service = new OrdersService(gateway);
    await service.refresh();
    expect(calls()).toBe(2);
    expect(service.orders()).toEqual([order]);
    expect(service.error()).toBeNull();
    expect(service.loading()).toBe(false);
  });

  it("stops after one retry", async () => {
    const { gateway, calls } = sequence([new Error("still offline")]);
    const service = new OrdersService(gateway);
    await service.refresh();
    expect(calls()).toBe(2);
    expect(service.error()).toBe("still offline");
  });
});
