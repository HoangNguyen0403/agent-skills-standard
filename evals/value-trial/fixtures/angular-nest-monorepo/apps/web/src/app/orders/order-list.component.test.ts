import { describe, expect, it } from "vitest";
import { OrderListComponent } from "./order-list.component";

describe("OrderListComponent", () => {
  it("stores the orders it is given", () => {
    const component = new OrderListComponent();
    component.setOrders([
      {
        id: "o1",
        sku: "sku-pen",
        quantity: 3,
        unitPriceCents: 250,
        status: "paid",
      },
    ]);
    expect(component.orders()[0].sku).toBe("sku-pen");
  });
});
