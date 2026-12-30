// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Args, Mutation, Resolver } from '@nestjs/graphql';
import { createCustomer } from '@northmes/core-contracts';
import { commandInputArg } from '@northmes/sdk/commands';
import { PlantFree } from '@northmes/sdk/graphql';
import type { MasterDataService } from '@northmes/sdk/master-data';
import { type CustomerRecord, customerService } from '../../../core/customer.service.ts';
import { Customer } from '../types/customer.type.ts';

/** The kit checks company grants for writes from a plant or company settings. */
@Resolver(() => Customer)
export class CreateCustomerMutation {
  constructor(
    @Inject(customerService.Service) private readonly customers: MasterDataService<CustomerRecord>,
  ) {}

  @Mutation(() => Customer, { description: createCustomer.description })
  @PlantFree()
  coreCreateCustomer(@Args('input', commandInputArg(createCustomer)) input: unknown) {
    return this.customers.create(input);
  }
}
