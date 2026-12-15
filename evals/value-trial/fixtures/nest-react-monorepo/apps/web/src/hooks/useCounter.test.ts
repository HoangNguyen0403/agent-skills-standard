import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useCounter } from "./useCounter";

describe("useCounter", () => {
  it("counts up and resets to the initial value", () => {
    const { result } = renderHook(() => useCounter({ initial: 5 }));
    act(() => result.current.increment(2));
    expect(result.current.value).toBe(7);
    act(() => result.current.reset());
    expect(result.current.value).toBe(5);
  });
});
