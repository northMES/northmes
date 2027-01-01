// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { customerFields, customerRegister } from '@northmes/core-contracts';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import { type MasterDataRecord, masterDataService } from '@northmes/sdk/master-data';
import { sql, type Transaction } from 'kysely';
import { customerList } from '../api/customer/queries/customer.list.ts';
import type { CoreDatabase } from '../infrastructure/database.ts';
import { masterDataAccess } from './access/master-data-access.ts';
import { readIn, requestScope } from './access/request-scope.ts';

export type CustomerRecord = MasterDataRecord<typeof customerRegister>;

/** A new company order must reference an active customer through commit. */
export async function lockCustomerForOrder<DB>(
  transaction: Transaction<DB>,
  companyId: string,
  id: string,
) {
  const tx = transaction as unknown as Transaction<CoreDatabase>;
  const customer = await tx
    .selectFrom('core.customer')
    .select('id')
    .where('company_id', '=', companyId)
    .where('id', '=', id)
    .where('archived_at', 'is', null)
    .forShare()
    .executeTakeFirst();
  if (!customer) throw new NotFoundException('Choose an active customer in this company.');
}
export const customerService = masterDataService(customerRegister, {
  table: 'core.customer',
  list: customerList,
  access: masterDataAccess,
  columns: {},
  write: { create: () => ({}), update: () => ({}) },
});

/** The customer page accepts both current ids and numbers from older planning links. */
@Injectable()
export class CustomerLookup {
  constructor(@Inject(DATABASE) private readonly db: ScopedDatabase<CoreDatabase>) {}

  /** Match the unique index exactly, including archived rows. */
  async byCode(code: string) {
    const scope = requestScope('core.customer:read');
    const parsed = customerFields.shape.code.safeParse(code);
    if (!parsed.success) return null;
    return readIn(scope, () =>
      this.db.transaction((tx) =>
        tx
          .selectFrom('core.customer')
          .select([
            'id',
            'code',
            'name',
            'version',
            'archived_at as archivedAt',
            'updated_at as updatedAt',
          ])
          .where('company_id', '=', scope.companyId)
          .where('code_key', '=', sql<string>`lower(${parsed.data})`)
          .executeTakeFirst(),
      ),
    );
  }
}
