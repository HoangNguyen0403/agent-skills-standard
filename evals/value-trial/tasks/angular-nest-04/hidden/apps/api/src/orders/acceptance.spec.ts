import { NotFoundException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { OrdersController } from "./orders.controller";
import { OrdersService } from "./orders.service";

describe("OrdersService.remove", () => {
  it("removes an existing order once", () => {
    const service = new OrdersService();
    const order = service.create({ sku: "sku-book", quantity: 1 });
    expect(service.remove(order.id)).toBe(true);
    expect(service.remove(order.id)).toBe(false);
    expect(service.list()).toHaveLength(0);
  });
});

describe("OrdersController.remove", () => {
  it("returns nothing for a removed order", () => {
    const service = new OrdersService();
    const order = service.create({ sku: "sku-pen", quantity: 1 });
    expect(new OrdersController(service).remove(order.id)).toBeUndefined();
  });

  it("throws for an unknown id", () => {
    const controller = new OrdersController(new OrdersService());
    expect(() => controller.remove("order-404")).toThrow(NotFoundException);
  });
});
