import type { Order } from "./types";

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

export function money(cents: number): string {
  return usd.format(cents / 100);
}

export function totalCents(orders: readonly Order[]): number {
  return orders.reduce(
    (sum, order) => sum + order.unitPriceCents * order.quantity,
    0,
  );
}
