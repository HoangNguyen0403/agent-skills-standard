import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import type { Order } from "./order.model";
import { CreateOrderDto } from "./dto/create-order.dto";
import { OrdersService } from "./orders.service";

@Controller("orders")
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  create(@Body() dto: CreateOrderDto): Order {
    return this.orders.create(dto);
  }

  @Get()
  list(): readonly Order[] {
    return this.orders.list();
  }

  @Post(":id/paid")
  markPaid(@Param("id") id: string): Order {
    return this.orders.markPaid(id);
  }
}
