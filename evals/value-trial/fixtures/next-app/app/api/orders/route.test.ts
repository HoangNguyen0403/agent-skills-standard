import { beforeEach, describe, expect, it } from "vitest";
import { GET, POST, resetOrdersForTests } from "./route";

beforeEach(() => resetOrdersForTests());

describe("orders route", () => {
  it("lists known orders", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    const body = (await response.json()) as { orders: unknown[] };
    expect(body.orders).toHaveLength(3);
  });

  it("creates a pending order", async () => {
    const response = await POST(
      new Request("http://localhost/api/orders", {
        method: "POST",
        body: JSON.stringify({ sku: "sku-pen", quantity: 2 }),
      }),
    );
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      order: { quantity: number };
    };
    expect(body.order.quantity).toBe(2);
  });

  it("rejects an unknown sku", async () => {
    const response = await POST(
      new Request("http://localhost/api/orders", {
        method: "POST",
        body: JSON.stringify({ sku: "missing", quantity: 1 }),
      }),
    );
    expect(response.status).toBe(404);
  });
});
