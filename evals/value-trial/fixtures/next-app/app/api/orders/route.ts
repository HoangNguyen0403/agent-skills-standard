import type { Order } from "../../../lib/orders";
import { ORDERS, findBySku } from "../../../lib/orders";
import { slugify } from "../../../lib/slug";

let created: Order[] = [];
let sequence = 0;

export function resetOrdersForTests(): void {
  created = [];
  sequence = 0;
}

export async function GET(): Promise<Response> {
  return Response.json({ orders: [...ORDERS, ...created] });
}

export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as {
    sku?: unknown;
    quantity?: unknown;
  } | null;
  if (!body || typeof body.sku !== "string") {
    return Response.json({ error: "sku is required" }, { status: 400 });
  }
  const quantity = Number(body.quantity);
  if (!Number.isInteger(quantity) || quantity < 1) {
    return Response.json(
      { error: "quantity must be a positive integer" },
      { status: 400 },
    );
  }
  const known = findBySku(body.sku);
  if (!known) {
    return Response.json({ error: "unknown sku" }, { status: 404 });
  }
  const order: Order = {
    id: `order-${ORDERS.length + ++sequence}`,
    sku: body.sku,
    title: known.title,
    quantity,
    unitPriceCents: known.unitPriceCents,
    status: "pending",
  };
  created.push(order);
  return Response.json({ order, slug: slugify(order.title) }, { status: 201 });
}
