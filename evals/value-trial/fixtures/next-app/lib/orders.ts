export type OrderStatus = "pending" | "paid" | "cancelled";

export interface Order {
  id: string;
  sku: string;
  title: string;
  quantity: number;
  unitPriceCents: number;
  status: OrderStatus;
}

export const ORDERS: readonly Order[] = [
  {
    id: "order-1",
    sku: "sku-book",
    title: "Paper book",
    quantity: 1,
    unitPriceCents: 1999,
    status: "pending",
  },
  {
    id: "order-2",
    sku: "sku-pen",
    title: "Blue pen",
    quantity: 3,
    unitPriceCents: 250,
    status: "paid",
  },
  {
    id: "order-3",
    sku: "sku-book",
    title: "Paper book",
    quantity: 2,
    unitPriceCents: 1999,
    status: "paid",
  },
];

export function lineTotalCents(order: Order): number {
  return order.quantity * order.unitPriceCents;
}

export function findBySku(sku: string): Order | undefined {
  return ORDERS.find((order) => order.sku === sku);
}
