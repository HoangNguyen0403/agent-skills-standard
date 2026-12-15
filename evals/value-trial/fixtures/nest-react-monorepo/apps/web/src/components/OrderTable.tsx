import type { Order } from "@trial/shared";
import { money } from "@trial/shared";

export interface OrderTableProps {
  orders: readonly Order[];
}

export function OrderTable({ orders }: OrderTableProps): JSX.Element {
  if (orders.length === 0) {
    return <p>No orders yet</p>;
  }

  return (
    <table>
      <thead>
        <tr>
          <th>SKU</th>
          <th>Quantity</th>
          <th>Line total</th>
        </tr>
      </thead>
      <tbody>
        {orders.map((order) => (
          <tr key={order.id}>
            <td>{order.sku}</td>
            <td>{order.quantity}</td>
            <td>{money(order.unitPriceCents * order.quantity)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
