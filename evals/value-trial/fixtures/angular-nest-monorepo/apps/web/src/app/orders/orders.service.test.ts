import { describe, expect, it } from "vitest";
import type { Order } from "./order.model";
import type { OrderGateway } from "./orders.gateway";
import { OrdersService } from "./orders.service";

const order: Order = {
  id: "o1",
  sku: "sku-book",
  quantity: 2,
  unitPriceCents: 500,
  status: "pending",
};

const gateway = (list: () => Promise<Order[]>): OrderGateway => ({ list });

describe("OrdersService", () => {
  it("loads orders through the gateway", async () => {
    const service = new OrdersService(gateway(async () => [order]));
    await service.load();
    expect(service.orders()).toHaveLength(1);
    expect(service.loading()).toBe(false);
  });

  it("exposes a gateway failure as an error signal", async () => {
    const service = new OrdersService(
      gateway(async () => Promise.reject(new Error("offline"))),
    );
    await service.load();
    expect(service.error()).toBe("offline");
    expect(service.orders()).toHaveLength(0);
  });
});
