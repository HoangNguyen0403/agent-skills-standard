import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Counter } from "./Counter";

describe("Counter", () => {
  it("increments and resets", () => {
    render(<Counter />);
    fireEvent.click(screen.getByText("Increment"));
    fireEvent.click(screen.getByText("Increment"));
    expect(screen.getByLabelText("counter-value").textContent).toBe("2");
    fireEvent.click(screen.getByText("Reset"));
    expect(screen.getByLabelText("counter-value").textContent).toBe("0");
  });
});
