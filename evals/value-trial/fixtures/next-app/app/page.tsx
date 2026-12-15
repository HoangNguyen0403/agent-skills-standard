import { ORDERS, lineTotalCents } from "../lib/orders";

export default async function Home(): Promise<React.ReactElement> {
  const total = ORDERS.reduce(
    (sum, order) => sum + lineTotalCents(order),
    0,
  );

  return (
    <main>
      <h1>Orders</h1>
      <p>Total lines: {ORDERS.length}</p>
      <p>Total cents: {total}</p>
    </main>
  );
}
