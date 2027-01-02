// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus, Inject } from '@nestjs/common';
import { Args, ID, Query, Resolver } from '@nestjs/graphql';
import { customerRegister } from '@northmes/core-contracts';
import { DomainError } from '@northmes/sdk/errors';
import { PlantFree } from '@northmes/sdk/graphql';
import type { Connection } from '@northmes/sdk/lists';
import type { MasterDataService } from '@northmes/sdk/master-data';
import {
  CustomerLookup,
  type CustomerRecord,
  customerService,
} from '../../../core/customer.service.ts';
import { companyIdArg } from '../../company/inputs/company-id.arg.ts';
import { Customer } from '../types/customer.type.ts';
import { type CustomerListArgs, customerList } from './customer.list.ts';

const lookupInput = customerRegister.get.input.extend({
  companyId: customerRegister.get.input.shape.id.optional(),
});

/** Lookups use the request plant. Company settings can also list customers. */
@Resolver(() => Customer)
export class CustomerQueryResolver {
  constructor(
    @Inject(customerService.Service) private readonly customers: MasterDataService<CustomerRecord>,
    @Inject(CustomerLookup) private readonly lookup: CustomerLookup,
  ) {}
  @Query(() => Customer, {
    nullable: true,
    description: 'A customer by id, including archived customers. Needs core.customer:read.',
  })
  coreCustomer(
    @Args('id', { type: () => ID, description: 'The customer id.' }) id: string,
    @Args('companyId', {
      type: () => ID,
      nullable: true,
      description: "The request plant's company, if supplied.",
    })
    companyId?: string | null,
  ) {
    const parsed = lookupInput.safeParse({ id, companyId: companyId ?? undefined });
    if (!parsed.success) {
      throw new DomainError({
        status: HttpStatus.BAD_REQUEST,
        code: 'core.invalid_input',
        message: 'Invalid customer lookup.',
        fieldErrors: parsed.error.issues.map(({ path, code, message }) => ({
          path: path.map(String),
          code,
          message,
        })),
      });
    }
    return this.customers.byId(parsed.data.id, parsed.data.companyId);
  }
  @Query(() => Customer, {
    nullable: true,
    description: 'A customer by number, including archived customers. Needs core.customer:read.',
  })
  coreCustomerByCode(
    @Args('code', { type: () => String, description: 'The customer number.' }) code: string,
  ) {
    return this.lookup.byCode(code);
  }

  @Query(() => customerList.Connection, {
    description:
      "One page of the company's customers, with search, orderBy and paging. Needs core.customer:read.",
  })
  @PlantFree()
  coreCustomers(
    @Args({ type: () => customerList.Args }) args: CustomerListArgs,
    @Args('companyId', companyIdArg) companyId?: string | null,
  ): Promise<Connection<CustomerRecord>> {
    return this.customers.list(args, companyId ?? undefined);
  }
}
