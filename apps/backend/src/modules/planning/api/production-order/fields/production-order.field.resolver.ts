// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Context, ID, Info, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { loaderFor, type RequestContext } from '@northmes/sdk/graphql';
import type { GraphQLResolveInfo } from 'graphql';
import {
  Article,
  type ArticleRecord,
  ArticleService,
  requestScope,
} from '../../../../core/public-api.ts';
import {
  type ProductionOrderRecord,
  ProductionOrderService,
} from '../../../core/production-order.service.ts';
import { OrderLateFacts } from '../types/order-late-facts.type.ts';
import { ProductionOrder } from '../types/production-order.type.ts';

/** Batch related records for all the production orders in one request. */
@Resolver(() => ProductionOrder)
export class ProductionOrderFieldResolver {
  constructor(
    @Inject(ArticleService) private readonly articles: ArticleService,
    @Inject(ProductionOrderService) private readonly orders: ProductionOrderService,
  ) {}

  @ResolveField(() => Int, {
    nullable: true,
    description:
      'For equal deadlines, lower numbers come first and null comes last. Needs planning.productionOrder:read.',
  })
  priority(@Parent() order: ProductionOrderRecord) {
    requestScope('planning.productionOrder:read');
    return order.priority;
  }

  @ResolveField(() => Boolean, {
    nullable: true,
    description:
      'Whether NorthMES recorded manual stock order creation. Needs planning.productionOrder:read.',
  })
  manualStockOrder(@Parent() order: ProductionOrderRecord) {
    requestScope('planning.productionOrder:read');
    return order.manualStockOrder;
  }

  @ResolveField(() => ID, {
    nullable: true,
    description: 'Linked parent ID at this plant, if any. Needs planning.productionOrder:read.',
  })
  parentOrderId(@Parent() order: ProductionOrderRecord) {
    requestScope('planning.productionOrder:read');
    return order.parentOrderId;
  }

  @ResolveField(() => ProductionOrder, {
    nullable: true,
    description:
      'The manually linked parent, even outside this page. Needs planning.productionOrder:read.',
  })
  parentOrder(
    @Parent() order: ProductionOrderRecord,
    @Context() context: RequestContext,
    @Info() info: GraphQLResolveInfo,
  ) {
    const id = this.parentOrderId(order);
    if (!id) return null;
    // Each top-level mutation can change a parent read by a previous mutation.
    let name = 'planning.parentOrder';
    if (info.operation.operation === 'mutation') {
      let root = info.path;
      while (root.prev) root = root.prev;
      name += `:${root.key}`;
    }
    return loaderFor(context, name, (ids: readonly string[]) => this.orders.byIds(ids)).load(id);
  }

  @ResolveField(() => OrderLateFacts, {
    nullable: true,
    description: 'Committed order timing at the request plant, if visible.',
  })
  lateFacts(
    @Parent() order: ProductionOrderRecord & { savedFacts?: OrderLateFacts | null },
    @Context() context: RequestContext,
  ) {
    if (order.savedFacts !== undefined) return order.savedFacts;
    return loaderFor(context, 'planning.lateFacts', (ids: readonly string[]) =>
      this.orders.lateFacts(ids),
    ).load(order.id);
  }

  /**
   * The request's core.article loader reads the articles of every order in a list with one query
   * of core's ArticleService.
   */
  @ResolveField(() => Article, {
    nullable: true,
    description:
      "The article the order makes, or null when core has none at the request's scopes. Without core.article:read it is null with core.forbidden.",
  })
  article(
    @Parent() order: ProductionOrderRecord,
    @Context() context: RequestContext,
  ): Promise<ArticleRecord | null> {
    return loaderFor(context, 'core.article', (ids: readonly string[]) =>
      this.articles.byIds(ids),
    ).load(order.articleId);
  }
}
