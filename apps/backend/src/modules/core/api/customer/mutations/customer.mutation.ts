// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Args, Mutation, Resolver } from '@nestjs/graphql';
import { createCustomer, customerRegister, updateCustomer } from '@northmes/core-contracts';
import { commandInputArg } from '@northmes/sdk/commands';
import { PlantFree } from '@northmes/sdk/graphql';
import type { MasterDataService } from '@northmes/sdk/master-data';
import { type CustomerRecord, customerService } from '../../../core/customer.service.ts';
import { Customer } from '../types/customer.type.ts';

/** The kit checks company grants for writes from a plant or company settings. */
@Resolver(() => Customer)
export class CustomerMutationResolver {
  constructor(
    @Inject(customerService.Service) private readonly customers: MasterDataService<CustomerRecord>,
  ) {}

  @Mutation(() => Customer, { description: createCustomer.description })
  @PlantFree()
  coreCreateCustomer(@Args('input', commandInputArg(createCustomer)) input: unknown) {
    return this.customers.create(input);
  }

  @Mutation(() => Customer, { description: updateCustomer.description })
  @PlantFree()
  coreUpdateCustomer(@Args('input', commandInputArg(updateCustomer)) input: unknown) {
    return this.customers.update(input);
  }

  @Mutation(() => Customer, { description: customerRegister.archive.description })
  @PlantFree()
  coreArchiveCustomer(@Args('input', commandInputArg(customerRegister.archive)) input: unknown) {
    return this.customers.archive(input);
  }

  @Mutation(() => Customer, { description: customerRegister.restore.description })
  @PlantFree()
  coreRestoreCustomer(@Args('input', commandInputArg(customerRegister.restore)) input: unknown) {
    return this.customers.restore(input);
  }
}
