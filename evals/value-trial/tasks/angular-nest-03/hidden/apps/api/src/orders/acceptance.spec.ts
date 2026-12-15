import { BadRequestException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { OrdersController } from "./orders.controller";
import { OrdersService } from "./orders.service";

const seeded = (): OrdersService => {
  const service = new OrdersService();
  service.create({ sku: "sku-book", quantity: 2 });
  service.create({ sku: "sku-pen", quantity: 1 });
  return service;
};

describe("OrdersService filtering", () => {
  it("filters and summarizes", () => {
    const service = seeded();
    expect(service.list({ status: "pending" })).toHaveLength(2);
    expect(service.summary({ status: "pending" })).toEqual({
      count: 2,
      totalCents: 4248,
    });
    expect(service.summary({ status: "paid" })).toEqual({
      count: 0,
      totalCents: 0,
    });
  });
});

describe("OrdersController filtering", () => {
  it("returns the filtered page with its summary", () => {
    const controller = new OrdersController(seeded());
    const page = controller.list("paid");
    expect(page.orders).toHaveLength(0);
    expect(page.summary).toEqual({ count: 0, totalCents: 0 });
    expect(controller.list().orders).toHaveLength(2);
  });

  it("rejects an unknown status", () => {
    const controller = new OrdersController(seeded());
    expect(() => controller.list("refunded")).toThrow(BadRequestException);
  });
});
