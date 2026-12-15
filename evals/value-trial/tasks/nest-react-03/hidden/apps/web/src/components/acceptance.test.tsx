import { fireEvent, render, screen } from "@testing-library/react";
import type { Order } from "@trial/shared";
import { describe, expect, it } from "vitest";
import { OrderTable } from "./OrderTable";

const order = (id: string, sku: string, quantity: number): Order => ({
  id,
  sku,
  quantity,
  unitPriceCents: 100,
  status: "pending",
});

const firstColumn = (): string[] =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => row.querySelector("td")?.textContent ?? "");

describe("OrderTable sorting", () => {
  it("toggles line-total order", () => {
    render(<OrderTable orders={[order("a", "small", 1), order("b", "big", 5)]} />);
    const header = screen.getByRole("button", { name: /line total/i });
    fireEvent.click(header);
    expect(firstColumn()).toEqual(["big", "small"]);
    fireEvent.click(header);
    expect(firstColumn()).toEqual(["small", "big"]);
  });
});
