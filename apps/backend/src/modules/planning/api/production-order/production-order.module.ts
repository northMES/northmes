// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { ArticleServiceModule } from '../../../core/public-api.ts';
import { ProductionOrderServiceModule } from '../../core/production-order-service.module.ts';
import { MaterialLinesResolver } from './fields/operation-materials.field.resolver.ts';
import { OrderLateFactsFieldResolver } from './fields/order-late-facts.field.resolver.ts';
import { ProductionOrderFieldResolver } from './fields/production-order.field.resolver.ts';
import { ChangeOrderMaterial } from './mutations/change-order-material.mutation.ts';
import { CreateProductionOrder } from './mutations/create-production-order.mutation.ts';
import { LinkChildProductionOrder } from './mutations/link-child-production-order.mutation.ts';
import { ReleaseProductionOrder } from './mutations/release-production-order.mutation.ts';
import { SetProductionOrderDeadline } from './mutations/set-production-order-deadline.mutation.ts';
import { SetProductionOrderDemand } from './mutations/set-production-order-demand.mutation.ts';
import { SetProductionOrderPriority } from './mutations/set-production-order-priority.mutation.ts';
import { operationMaterialsList, orderMaterialList } from './queries/operation-materials.list.ts';
import { orderLinkList } from './queries/order-link.list.ts';
import { productionOrderList } from './queries/production-order.list.ts';
import { ProductionOrderQueryResolver } from './queries/production-order.query.resolver.ts';

/**
 * planning's GraphQL surface for ProductionOrder: its query, its article field, which reads core's
 * ArticleService, and the mutation of its command.
 */
@Module({
  imports: [ProductionOrderServiceModule, ArticleServiceModule],
  providers: [
    ChangeOrderMaterial,
    ProductionOrderQueryResolver,
    productionOrderList.ConnectionResolver,
    orderLinkList.ConnectionResolver,
    MaterialLinesResolver,
    operationMaterialsList.ConnectionResolver,
    orderMaterialList.ConnectionResolver,
    ProductionOrderFieldResolver,
    OrderLateFactsFieldResolver,
    CreateProductionOrder,
    LinkChildProductionOrder,
    ReleaseProductionOrder,
    SetProductionOrderDeadline,
    SetProductionOrderDemand,
    SetProductionOrderPriority,
  ],
})
export class ProductionOrderModule {}
