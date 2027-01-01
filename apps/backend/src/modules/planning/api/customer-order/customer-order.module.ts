// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { ArticleServiceModule, customerService } from '../../../core/public-api.ts';
import { CustomerOrderService } from '../../core/customer-order.service.ts';
import {
  CustomerOrderFieldResolver,
  DemandCustomerFieldResolver,
} from './fields/customer-order.field.resolver.ts';
import { CustomerOrderLineFieldResolver } from './fields/customer-order-line.field.resolver.ts';
import { CreateCustomerOrder } from './mutations/create-customer-order.mutation.ts';
import { CreateCustomerOrderLine } from './mutations/create-customer-order-line.mutation.ts';
import { SetDeliveringPlant } from './mutations/set-delivering-plant.mutation.ts';
import { UpdateCustomerOrder } from './mutations/update-customer-order.mutation.ts';
import { UpdateCustomerOrderLine } from './mutations/update-customer-order-line.mutation.ts';
import { demandList, headerList, lineList } from './queries/customer-order.list.ts';
import { CustomerOrderQueryResolver } from './queries/customer-order.query.resolver.ts';

@Module({
  imports: [customerService.ServiceModule, ArticleServiceModule],
  providers: [
    CreateCustomerOrderLine,
    UpdateCustomerOrderLine,
    CustomerOrderLineFieldResolver,
    lineList.ConnectionResolver,
    CreateCustomerOrder,
    UpdateCustomerOrder,
    CustomerOrderFieldResolver,
    DemandCustomerFieldResolver,
    headerList.ConnectionResolver,
    SetDeliveringPlant,
    CustomerOrderService,
    CustomerOrderQueryResolver,
    demandList.ConnectionResolver,
  ],
})
export class CustomerOrderModule {}
