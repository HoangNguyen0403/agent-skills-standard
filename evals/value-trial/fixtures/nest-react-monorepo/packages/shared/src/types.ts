export type OrderStatus = "pending" | "paid" | "cancelled";

export interface Order {
  id: string;
  sku: string;
  quantity: number;
  unitPriceCents: number;
  status: OrderStatus;
}

export interface OrderSummary {
  count: number;
  totalCents: number;
}
