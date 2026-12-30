// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Args, Mutation, Resolver } from '@nestjs/graphql';
import { customerRegister } from '@northmes/core-contracts';
import { commandInputArg } from '@northmes/sdk/commands';
import { PlantFree } from '@northmes/sdk/graphql';
import type { MasterDataService } from '@northmes/sdk/master-data';
import { type CustomerRecord, customerService } from '../../../core/customer.service.ts';
import { Customer } from '../types/customer.type.ts';

@Resolver(() => Customer)
export class ArchiveCustomerMutation {
  constructor(
    @Inject(customerService.Service) private readonly customers: MasterDataService<CustomerRecord>,
  ) {}

  @Mutation(() => Customer, { description: customerRegister.archive.description })
  @PlantFree()
  coreArchiveCustomer(@Args('input', commandInputArg(customerRegister.archive)) input: unknown) {
    return this.customers.archive(input);
  }
}
