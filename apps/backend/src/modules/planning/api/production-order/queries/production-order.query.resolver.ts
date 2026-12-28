// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Args, ID, Query, Resolver } from '@nestjs/graphql';
import {
  type ProductionOrderRecord,
  ProductionOrderService,
} from '../../../core/production-order.service.ts';
import { ProductionOrder } from '../types/production-order.type.ts';

/** planning's queries on ProductionOrder. */
@Resolver(() => ProductionOrder)
export class ProductionOrderQueryResolver {
  constructor(@Inject(ProductionOrderService) private readonly orders: ProductionOrderService) {}

  @Query(() => ProductionOrder, {
    nullable: true,
    description:
      'One order at the request plant, or null if absent. Needs planning.productionOrder:read.',
  })
  planningProductionOrder(
    @Args('id', { type: () => ID, description: 'Production order ID.' }) id: string,
  ) {
    return this.orders.one(id);
  }

  @Query(() => [ProductionOrder], {
    description:
      "The production orders at the request's plant, by number. Needs planning.productionOrder:read.",
  })
  planningProductionOrders(): Promise<ProductionOrderRecord[]> {
    return this.orders.list();
  }
}
