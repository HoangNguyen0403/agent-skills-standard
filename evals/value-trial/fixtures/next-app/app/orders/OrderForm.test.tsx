import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { OrderForm } from "./OrderForm";
import { ORDERS } from "../../lib/orders";

describe("OrderForm", () => {
  it("shows the draft total", () => {
    render(<OrderForm orders={ORDERS} />);
    expect(screen.getByLabelText("draft-total").textContent).toBe("6747");
  });

  it("updates the quantity field", () => {
    render(<OrderForm orders={ORDERS} />);
    const quantity = screen.getByLabelText("Quantity");
    fireEvent.change(quantity, { target: { value: "4" } });
    expect((quantity as HTMLInputElement).value).toBe("4");
  });
});
