// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Args, ID, Query, Resolver } from '@nestjs/graphql';
import { CustomerOrderService } from '../../../core/customer-order.service.ts';
import { CustomerOrder } from '../types/customer-order.type.ts';
import { CustomerOrderLine } from '../types/customer-order-line.type.ts';
import {
  type DemandArgs,
  demandList,
  type HeaderArgs,
  headerList,
  type LineArgs,
  lineList,
} from './customer-order.list.ts';

@Resolver()
export class CustomerOrderQueryResolver {
  constructor(@Inject(CustomerOrderService) private readonly orders: CustomerOrderService) {}
  @Query(() => CustomerOrder, {
    nullable: true,
    description: 'One company order header. Needs planning.customerOrder:read.',
  })
  planningCustomerOrder(
    @Args('id', { type: () => ID, description: 'Customer order ID.' }) id: string,
  ) {
    return this.orders.header(id);
  }
  @Query(() => headerList.Connection, {
    description: 'Company orders by number or buyer reference. Needs planning.customerOrder:read.',
  })
  planningCustomerOrders(
    @Args({ type: () => headerList.Args }) args: HeaderArgs,
    @Args('customerId', { type: () => ID, nullable: true, description: 'Only this customer.' })
    customerId?: string | null,
  ) {
    return this.orders.headers(args, customerId);
  }
  @Query(() => CustomerOrderLine, {
    nullable: true,
    description: 'One visible line. Needs planning.customerOrder:read.',
  })
  planningCustomerOrderLine(
    @Args('id', { type: () => ID, description: 'Customer order line ID.' }) id: string,
  ) {
    return this.orders.line(id);
  }
  @Query(() => lineList.Connection, {
    description:
      'Lines delivered by this plant or still at company scope. Needs planning.customerOrder:read.',
  })
  planningCustomerOrderLines(
    @Args({ type: () => lineList.Args }) args: LineArgs,
    @Args('customerOrderId', {
      type: () => ID,
      nullable: true,
      description: 'Only lines on this order.',
    })
    customerOrderId?: string | null,
    @Args('articleId', {
      type: () => ID,
      nullable: true,
      description: 'Only lines for this article.',
    })
    articleId?: string | null,
    @Args('customerId', { type: () => ID, nullable: true, description: 'Only this customer.' })
    customerId?: string | null,
    @Args('outstandingOnly', {
      type: () => Boolean,
      defaultValue: false,
      description: 'Only lines that need more supply.',
    })
    outstandingOnly?: boolean,
  ) {
    return this.orders.lines(args, { customerOrderId, articleId, customerId, outstandingOnly });
  }

  @Query(() => demandList.Connection, {
    description:
      'Active links at this plant. Needs planning.productionOrder:read and planning.customerOrder:read.',
  })
  planningProductionOrderDemands(
    @Args({ type: () => demandList.Args }) args: DemandArgs,
    @Args('productionOrderId', {
      type: () => ID,
      nullable: true,
      description: 'Only allocations of this production order.',
    })
    orderId?: string | null,
    @Args('customerOrderLineId', {
      type: () => ID,
      nullable: true,
      description: 'Only allocations for this line.',
    })
    lineId?: string | null,
  ) {
    return this.orders.demands(orderId, lineId, args);
  }
}
