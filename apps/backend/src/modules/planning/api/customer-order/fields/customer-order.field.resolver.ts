// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Context, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { loaderFor, type RequestContext } from '@northmes/sdk/graphql';
import type { MasterDataService } from '@northmes/sdk/master-data';
import {
  Customer,
  type CustomerRecord,
  customerService,
  requestScope,
} from '../../../../core/public-api.ts';
import { CustomerOrder } from '../types/customer-order.type.ts';
import { ProductionOrderDemand } from '../types/production-order-demand.type.ts';

function buyer(customers: MasterDataService<CustomerRecord>, context: RequestContext, id: string) {
  requestScope('core.customer:read');
  return loaderFor(context, 'planning.customer', (ids: readonly string[]) =>
    customers.byIds(ids),
  ).load(id);
}

@Resolver(() => ProductionOrderDemand)
export class DemandCustomerFieldResolver {
  constructor(
    @Inject(customerService.Service) private readonly customers: MasterDataService<CustomerRecord>,
  ) {}
  @ResolveField(() => Customer, {
    nullable: true,
    description: 'The buyer waiting for this supply. Needs core.customer:read.',
  })
  customer(@Parent() demand: ProductionOrderDemand, @Context() context: RequestContext) {
    return buyer(this.customers, context, demand.customerId);
  }
}

@Resolver(() => CustomerOrder)
export class CustomerOrderFieldResolver {
  constructor(
    @Inject(customerService.Service) private readonly customers: MasterDataService<CustomerRecord>,
  ) {}
  @ResolveField(() => Customer, {
    nullable: true,
    description: 'The buyer, including archived customers. Needs core.customer:read.',
  })
  customer(
    @Parent() order: CustomerOrder & { authorizedCompanyId?: string },
    @Context() context: RequestContext,
  ) {
    if (order.authorizedCompanyId)
      return this.customers.byId(order.customerId, order.authorizedCompanyId);
    return buyer(this.customers, context, order.customerId);
  }
}
