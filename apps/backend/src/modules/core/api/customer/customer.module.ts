// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { CustomerLookup, customerService } from '../../core/customer.service.ts';
import { CustomerMutationResolver } from './mutations/customer.mutation.ts';
import { customerList } from './queries/customer.list.ts';
import { CustomerQueryResolver } from './queries/customer.query.resolver.ts';

/** core's GraphQL surface for Customer. */
@Module({
  imports: [customerService.ServiceModule],
  providers: [
    CustomerLookup,
    CustomerMutationResolver,
    CustomerQueryResolver,
    customerList.ConnectionResolver,
  ],
})
export class CustomerModule {}
