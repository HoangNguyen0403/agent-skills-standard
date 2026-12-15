import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Counter } from "./Counter";
import { useCounter } from "../hooks/useCounter";

describe("clamped counter", () => {
  it("clamps the hook to 0..max", () => {
    const { result } = renderHook(() => useCounter({ initial: 1, max: 3 }));
    act(() => result.current.increment(5));
    expect(result.current.value).toBe(3);
    act(() => result.current.decrement(10));
    expect(result.current.value).toBe(0);
  });

  it("disables increment at the maximum", () => {
    render(<Counter />);
    const increment = screen.getByText("Increment") as HTMLButtonElement;
    fireEvent.click(increment);
    fireEvent.click(increment);
    fireEvent.click(increment);
    expect(screen.getByLabelText("counter-value").textContent).toBe("3");
    expect(increment.disabled).toBe(true);
  });
});
