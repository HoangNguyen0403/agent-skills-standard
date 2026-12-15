import { Component, signal } from "@angular/core";
import type { Order } from "./order.model";

@Component({
  selector: "trial-order-list",
  standalone: true,
  template: `
    <ul>
      @for (order of orders(); track order.id) {
        <li>{{ order.sku }} × {{ order.quantity }}</li>
      }
    </ul>
  `,
})
export class OrderListComponent {
  readonly orders = signal<readonly Order[]>([]);

  constructor() {}

  setOrders(orders: readonly Order[]): void {
    this.orders.set(orders);
  }
}
