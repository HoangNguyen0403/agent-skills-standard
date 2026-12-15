import { beforeEach, describe, expect, it } from "vitest";
import { GET, resetOrdersForTests } from "./route";

beforeEach(() => resetOrdersForTests());

describe("GET status filter", () => {
  it("filters by status and totals the result", async () => {
    const response = await GET(
      new Request("http://localhost/api/orders?status=paid"),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      orders: { status: string }[];
      totalCents: number;
    };
    expect(body.orders.length).toBeGreaterThan(0);
    expect(body.orders.every((order) => order.status === "paid")).toBe(true);
    expect(body.totalCents).toBe(4748);
  });

  it("rejects an unknown status", async () => {
    const response = await GET(
      new Request("http://localhost/api/orders?status=refunded"),
    );
    expect(response.status).toBe(400);
  });
});
