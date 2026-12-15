import type { Order } from "./order.model";

export interface OrderGateway {
  list(): Promise<Order[]>;
}

export const ORDER_GATEWAY = Symbol("OrderGateway");
