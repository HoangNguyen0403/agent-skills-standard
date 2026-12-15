import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ORDERS } from "../../lib/orders";
import { OrderForm } from "./OrderForm";

describe("OrderForm draft lines", () => {
  it("adds draft lines and includes them in the total", () => {
    render(<OrderForm orders={ORDERS} />);
    const add = screen.getByRole("button", { name: /add line/i });
    fireEvent.click(add);
    fireEvent.click(add);
    expect(screen.getByLabelText("draft-lines").textContent).toBe("2");
    expect(screen.getByLabelText("draft-total").textContent).toBe("10745");
  });
});
