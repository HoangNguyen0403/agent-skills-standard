"use client";

import { useState } from "react";
import type { Order } from "../../lib/orders";
import { lineTotalCents } from "../../lib/orders";

export interface OrderFormProps {
  orders: readonly Order[];
}

export function OrderForm({ orders }: OrderFormProps): React.ReactElement {
  const [sku, setSku] = useState("sku-book");
  const [quantity, setQuantity] = useState(1);
  const total = orders.reduce(
    (sum, order) => sum + lineTotalCents(order),
    0,
  );

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
      }}
    >
      <label>
        SKU
        <input value={sku} onChange={(event) => setSku(event.target.value)} />
      </label>
      <label>
        Quantity
        <input
          type="number"
          value={quantity}
          onChange={(event) => setQuantity(Number(event.target.value))}
        />
      </label>
      <p aria-label="draft-total">{total}</p>
    </form>
  );
}
