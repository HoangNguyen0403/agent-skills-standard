import { Counter } from "./components/Counter";
import { OrderTable } from "./components/OrderTable";
import type { Order } from "@trial/shared";

const orders: Order[] = [
  {
    id: "order-1",
    sku: "sku-book",
    quantity: 1,
    unitPriceCents: 1999,
    status: "pending",
  },
];

export function App(): JSX.Element {
  return (
    <main>
      <h1>Orders</h1>
      <Counter />
      <OrderTable orders={orders} />
    </main>
  );
}
