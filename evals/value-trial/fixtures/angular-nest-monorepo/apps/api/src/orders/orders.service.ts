import { Injectable, NotFoundException } from "@nestjs/common";
import type { Order } from "./order.model";
import { CreateOrderDto } from "./dto/create-order.dto";

const PRICE_BY_SKU: Record<string, number> = {
  "sku-book": 1999,
  "sku-pen": 250,
};

@Injectable()
export class OrdersService {
  private readonly orders: Order[] = [];
  private sequence = 0;

  create(dto: CreateOrderDto): Order {
    const unitPriceCents = PRICE_BY_SKU[dto.sku];
    if (unitPriceCents === undefined) {
      throw new NotFoundException(`Unknown sku: ${dto.sku}`);
    }
    const order: Order = {
      id: `order-${++this.sequence}`,
      sku: dto.sku,
      quantity: dto.quantity,
      unitPriceCents,
      status: "pending",
    };
    this.orders.push(order);
    return order;
  }

  list(): readonly Order[] {
    return this.orders;
  }

  markPaid(id: string): Order {
    const order = this.orders.find((candidate) => candidate.id === id);
    if (!order) {
      throw new NotFoundException(`Unknown order: ${id}`);
    }
    order.status = "paid";
    return order;
  }
}
