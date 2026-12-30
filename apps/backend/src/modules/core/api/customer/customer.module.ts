// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { CustomerLookup, customerService } from '../../core/customer.service.ts';
import { ArchiveCustomerMutation } from './mutations/archive-customer.mutation.ts';
import { CreateCustomerMutation } from './mutations/create-customer.mutation.ts';
import { RestoreCustomerMutation } from './mutations/restore-customer.mutation.ts';
import { UpdateCustomerMutation } from './mutations/update-customer.mutation.ts';
import { customerList } from './queries/customer.list.ts';
import { CustomerQueryResolver } from './queries/customer.query.resolver.ts';

/** core's GraphQL surface for Customer. */
@Module({
  imports: [customerService.ServiceModule],
  providers: [
    CustomerLookup,
    CreateCustomerMutation,
    UpdateCustomerMutation,
    ArchiveCustomerMutation,
    RestoreCustomerMutation,
    CustomerQueryResolver,
    customerList.ConnectionResolver,
  ],
})
export class CustomerModule {}
