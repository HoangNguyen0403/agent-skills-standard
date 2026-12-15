import { render, screen } from "@testing-library/react";
import type { Order } from "@trial/shared";
import { describe, expect, it } from "vitest";
import { OrderTable } from "./OrderTable";

const order: Order = {
  id: "o1",
  sku: "sku-book",
  quantity: 2,
  unitPriceCents: 500,
  status: "pending",
};

describe("OrderTable", () => {
  it("shows an empty state", () => {
    render(<OrderTable orders={[]} />);
    expect(screen.getByText("No orders yet")).toBeTruthy();
  });

  it("renders line totals", () => {
    render(<OrderTable orders={[order]} />);
    expect(screen.getByText("sku-book")).toBeTruthy();
    expect(screen.getByText("$10.00")).toBeTruthy();
  });
});
