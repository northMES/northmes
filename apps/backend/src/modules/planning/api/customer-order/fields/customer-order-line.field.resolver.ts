// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Context, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { loaderFor, type RequestContext } from '@northmes/sdk/graphql';
import { Article, ArticleService, requestScope } from '../../../../core/public-api.ts';
import { CustomerOrderService } from '../../../core/customer-order.service.ts';
import { CustomerOrder } from '../types/customer-order.type.ts';
import { CustomerOrderLine } from '../types/customer-order-line.type.ts';

@Resolver(() => CustomerOrderLine)
export class CustomerOrderLineFieldResolver {
  constructor(
    @Inject(ArticleService) private readonly articles: ArticleService,
    @Inject(CustomerOrderService) private readonly orders: CustomerOrderService,
  ) {}
  @ResolveField(() => Article, {
    nullable: true,
    description: 'Requested article when visible at this plant. Needs core.article:read.',
  })
  article(
    @Parent() line: CustomerOrderLine & { authorizedCompanyId?: string },
    @Context() context: RequestContext,
  ) {
    if (line.authorizedCompanyId)
      return this.articles.byId(line.articleId, line.authorizedCompanyId);
    requestScope('core.article:read');
    return loaderFor(context, 'core.article', (ids: readonly string[]) =>
      this.articles.byIds(ids),
    ).load(line.articleId);
  }
  @ResolveField(() => CustomerOrder, {
    nullable: true,
    description: 'Header at the request plant. Needs planning.customerOrder:read.',
  })
  customerOrder(
    @Parent() line: CustomerOrderLine & { authorizedCompanyId?: string },
    @Context() context: RequestContext,
  ) {
    if (line.authorizedCompanyId)
      return this.orders.companyHeader(line.customerOrderId, line.authorizedCompanyId);
    return loaderFor(context, 'planning.customerOrder', (ids: readonly string[]) =>
      this.orders.byIds(ids),
    ).load(line.customerOrderId);
  }
}
