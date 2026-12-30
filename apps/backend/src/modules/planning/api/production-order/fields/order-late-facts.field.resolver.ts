// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Context, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { loaderFor, type RequestContext } from '@northmes/sdk/graphql';
import { ProductionOrderService } from '../../../core/production-order.service.ts';
import { OrderLateFacts } from '../types/order-late-facts.type.ts';

@Resolver(() => OrderLateFacts)
export class OrderLateFactsFieldResolver {
  constructor(@Inject(ProductionOrderService) private readonly orders: ProductionOrderService) {}

  @ResolveField(() => [String], {
    description:
      'Conflict kinds confirmed at the last save of each placed job. These are historical, not a live check.',
  })
  confirmedConflictKinds(
    @Parent() facts: OrderLateFacts & { savedConflictKinds?: string[] },
    @Context() context: RequestContext,
  ) {
    if (facts.savedConflictKinds) return facts.savedConflictKinds;
    return loaderFor(context, 'planning.confirmedConflictKinds', (ids: readonly string[]) =>
      this.orders.confirmedConflictKinds(ids),
    ).load(facts.productionOrderId);
  }
}
