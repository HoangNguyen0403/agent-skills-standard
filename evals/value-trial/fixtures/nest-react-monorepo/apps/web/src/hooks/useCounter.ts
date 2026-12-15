import { useState } from "react";

export interface UseCounterOptions {
  initial?: number;
  max?: number;
}

export interface CounterControls {
  value: number;
  increment: (step?: number) => void;
  decrement: (step?: number) => void;
  reset: () => void;
}

export function useCounter(options: UseCounterOptions = {}): CounterControls {
  const initial = options.initial ?? 0;
  const [value, setValue] = useState(initial);

  return {
    value,
    increment: (step = 1) => setValue((current) => current + step),
    decrement: (step = 1) => setValue((current) => current - step),
    reset: () => setValue(initial),
  };
}
