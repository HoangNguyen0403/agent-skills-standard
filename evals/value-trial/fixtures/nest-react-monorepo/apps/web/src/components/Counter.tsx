import { useCounter } from "../hooks/useCounter";

export function Counter(): JSX.Element {
  const { value, increment, decrement, reset } = useCounter({ initial: 0 });

  return (
    <section>
      <p aria-label="counter-value">{value}</p>
      <button onClick={() => increment()}>Increment</button>
      <button onClick={() => decrement()}>Decrement</button>
      <button onClick={() => reset()}>Reset</button>
    </section>
  );
}
