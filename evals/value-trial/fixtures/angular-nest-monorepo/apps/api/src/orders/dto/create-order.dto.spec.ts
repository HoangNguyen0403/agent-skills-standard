import "reflect-metadata";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { describe, expect, it } from "vitest";
import { CreateOrderDto } from "./create-order.dto";

describe("CreateOrderDto", () => {
  it("accepts a positive quantity", async () => {
    const dto = plainToInstance(CreateOrderDto, {
      sku: "sku-pen",
      quantity: 1,
    });
    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it("rejects a missing sku", async () => {
    const dto = plainToInstance(CreateOrderDto, { quantity: 1 });
    expect(await validate(dto)).not.toHaveLength(0);
  });
});
