// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import {
  Args,
  Context,
  Extensions,
  ID,
  Int,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { loaderFor, type RequestContext } from '@northmes/sdk/graphql';
import {
  type ProductionOrderRecord,
  ProductionOrderService,
} from '../../../core/production-order.service.ts';
import { OrderLateDetails } from '../types/order-late-details.type.ts';
import { OperationMaterials, OrderMaterial } from '../types/order-material.type.ts';
import { ProductionOrder } from '../types/production-order.type.ts';
import {
  type OperationMaterialsArgs,
  type OrderMaterialArgs,
  operationMaterialsList,
  orderMaterialList,
} from './operation-materials.list.ts';
import { type OrderLinkArgs, orderLinkList } from './order-link.list.ts';
import { type ProductionOrderArgs, productionOrderList } from './production-order.list.ts';

/** planning's queries on ProductionOrder. */
@Resolver(() => ProductionOrder)
export class ProductionOrderQueryResolver {
  constructor(@Inject(ProductionOrderService) private readonly orders: ProductionOrderService) {}

  @Query(() => orderLinkList.Connection, {
    description:
      'Direct children or eligible parents at the plant. Needs planning.productionOrder:read.',
  })
  planningOrderLinks(
    @Args({ type: () => orderLinkList.Args }) args: OrderLinkArgs,
    @Args('orderId', { type: () => ID, description: 'Order whose links to inspect.' })
    orderId: string,
    @Args('parents', {
      type: () => Boolean,
      defaultValue: false,
      description: 'Search eligible new parents instead of listing direct children.',
    })
    parents: boolean,
  ) {
    return this.orders.links(orderId, parents, args);
  }

  // Allow at most two calendar analyses per operation, even under aliases.
  @Extensions({ additionalCost: 8000 })
  @Query(() => OrderLateDetails, {
    nullable: true,
    description:
      'Read one saved order and its operation waits at the request plant. Needs planning.productionOrder:read. Null if absent.',
  })
  planningOrderLateDetails(
    @Args('id', { type: () => ID, description: 'Production order ID.' }) id: string,
    @Context() context: RequestContext,
  ) {
    return loaderFor(context, 'planning.orderLateDetails', async (ids: readonly string[]) => {
      const results = await Promise.allSettled(ids.map((key) => this.orders.lateDetails(key)));
      // The loader rejects only the key whose entry is an Error.
      return results.map((result) => {
        if (result.status === 'fulfilled') return result.value;
        return result.reason instanceof Error
          ? result.reason
          : new Error('Late details unavailable.');
      });
    }).load(id.toLowerCase());
  }

  @Query(() => operationMaterialsList.Connection, {
    description:
      'Materials by released operation. Needs planning.productionOrder:read, core.article:read and core.warehouse:read.',
  })
  planningOrderMaterials(
    @Args('orderId', { type: () => ID, description: 'Production order ID.' }) orderId: string,
    @Args({ type: () => operationMaterialsList.Args }) args: OperationMaterialsArgs,
  ) {
    return this.orders.materials(orderId, args);
  }

  @Query(() => orderMaterialList.Connection, {
    description:
      'Active material lines on a released operation. Needs planning.productionOrder:read, core.article:read and core.warehouse:read.',
  })
  planningOrderMaterialLines(
    @Args('operationId', { type: () => ID, description: 'Released operation ID.' })
    operationId: string,
    @Args({ type: () => orderMaterialList.Args }) args: OrderMaterialArgs,
  ) {
    return this.orders.materialLinePage(operationId, args);
  }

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

  @Query(() => productionOrderList.Connection, {
    description:
      'Production orders at this plant, searchable by number. Needs planning.productionOrder:read.',
  })
  planningProductionOrderList(
    @Args({ type: () => productionOrderList.Args }) args: ProductionOrderArgs,
  ) {
    return this.orders.page(args);
  }

  @Query(() => [ProductionOrder], {
    description:
      "The production orders at the request's plant, by number. Needs planning.productionOrder:read.",
  })
  planningProductionOrders(): Promise<ProductionOrderRecord[]> {
    return this.orders.list();
  }
}

@Resolver(() => OperationMaterials)
export class MaterialLinesResolver {
  constructor(@Inject(ProductionOrderService) private readonly orders: ProductionOrderService) {}

  @ResolveField(() => [OrderMaterial], {
    nullable: true,
    description: 'Active lines in creation order.',
  })
  lines(
    @Parent() operation: OperationMaterials & { orderId: string },
    @Context() context: RequestContext,
    @Args('first', {
      type: () => Int,
      defaultValue: 100,
      description: 'Maximum lines per operation, 1 to 100. Refuses larger results.',
    })
    first: number,
    @Args('preview', {
      type: () => Boolean,
      defaultValue: false,
      description:
        'Return null instead of an error when the active lines exceed first. Page those operations with planningOrderMaterialLines.',
    })
    preview: boolean,
  ) {
    return loaderFor(
      context,
      `planning.materials:${operation.orderId}:${first}:${preview}`,
      (operations: readonly OperationMaterials[]) =>
        this.orders.materialLines(operations, first, preview),
    ).load(operation);
  }
}
