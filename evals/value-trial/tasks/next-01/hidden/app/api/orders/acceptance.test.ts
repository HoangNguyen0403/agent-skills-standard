import { beforeEach, describe, expect, it } from "vitest";
import { GET, resetOrdersForTests } from "./route";

beforeEach(() => resetOrdersForTests());

describe("GET pagination", () => {
  it("slices the orders and reports the total", async () => {
    const response = await GET(
      new Request("http://localhost/api/orders?limit=1&offset=1"),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      orders: unknown[];
      total: number;
      limit: number;
      offset: number;
    };
    expect(body.total).toBe(3);
    expect(body.orders).toHaveLength(1);
    expect(body.limit).toBe(1);
    expect(body.offset).toBe(1);
  });

  it("rejects an invalid limit", async () => {
    const response = await GET(
      new Request("http://localhost/api/orders?limit=0"),
    );
    expect(response.status).toBe(400);
  });
});
