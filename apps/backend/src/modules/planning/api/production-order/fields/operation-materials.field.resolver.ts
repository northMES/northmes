// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Args, Context, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { loaderFor, type RequestContext } from '@northmes/sdk/graphql';
import { ProductionOrderService } from '../../../core/production-order.service.ts';
import { OperationMaterials } from '../types/operation-materials.type.ts';
import { OrderMaterial } from '../types/order-material.type.ts';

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
