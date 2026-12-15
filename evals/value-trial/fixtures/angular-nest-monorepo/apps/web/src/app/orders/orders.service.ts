import { Injectable, signal } from "@angular/core";
import type { Order } from "./order.model";
import type { OrderGateway } from "./orders.gateway";

@Injectable()
export class OrdersService {
  readonly orders = signal<readonly Order[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  constructor(private readonly gateway: OrderGateway) {}

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.orders.set(await this.gateway.list());
    } catch (cause) {
      this.error.set(cause instanceof Error ? cause.message : "load failed");
    } finally {
      this.loading.set(false);
    }
  }
}
