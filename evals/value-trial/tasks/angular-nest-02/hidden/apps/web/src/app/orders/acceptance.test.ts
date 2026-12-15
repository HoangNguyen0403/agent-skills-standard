import { describe, expect, it } from "vitest";
import type { Order } from "./order.model";
import { OrderListComponent } from "./order-list.component";

const order = (
  id: string,
  status: Order["status"],
  quantity: number,
): Order => ({
  id,
  sku: `sku-${id}`,
  quantity,
  unitPriceCents: 500,
  status,
});

describe("OrderListComponent filtering", () => {
  it("filters and totals the visible orders", () => {
    const component = new OrderListComponent();
    component.setOrders([order("a", "pending", 2), order("b", "paid", 3)]);
    component.setFilter("paid");
    expect(component.visibleOrders()).toHaveLength(1);
    expect(component.totalCents()).toBe(1500);
    component.setFilter(null);
    expect(component.visibleOrders()).toHaveLength(2);
    expect(component.totalCents()).toBe(2500);
  });
});
