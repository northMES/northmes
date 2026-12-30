// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Args, Mutation, Resolver } from '@nestjs/graphql';
import { updateCustomer } from '@northmes/core-contracts';
import { commandInputArg } from '@northmes/sdk/commands';
import { PlantFree } from '@northmes/sdk/graphql';
import type { MasterDataService } from '@northmes/sdk/master-data';
import { type CustomerRecord, customerService } from '../../../core/customer.service.ts';
import { Customer } from '../types/customer.type.ts';

@Resolver(() => Customer)
export class UpdateCustomerMutation {
  constructor(
    @Inject(customerService.Service) private readonly customers: MasterDataService<CustomerRecord>,
  ) {}

  @Mutation(() => Customer, { description: updateCustomer.description })
  @PlantFree()
  coreUpdateCustomer(@Args('input', commandInputArg(updateCustomer)) input: unknown) {
    return this.customers.update(input);
  }
}
