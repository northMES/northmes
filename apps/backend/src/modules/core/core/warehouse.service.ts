// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus } from '@nestjs/common';
import { warehouses } from '@northmes/core-contracts';
import { DomainError } from '@northmes/sdk/errors';
import { masterDataService } from '@northmes/sdk/master-data';
import { sql, type Transaction } from 'kysely';
import { currentPrincipal } from '../../../principal.ts';
import { warehouseList } from '../api/warehouse/queries/warehouse.list.ts';
import type { CoreDatabase } from '../infrastructure/database.ts';
import { can } from './access/access.ts';
import { masterDataAccess } from './access/master-data-access.ts';
import { forbidden } from './access/request-scope.ts';

/** The caller checks warehouse read permission before validating references. */
export async function activeWarehouseIdsForPlanning<DB>(
  transaction: Transaction<DB>,
  plantId: string,
  ids: readonly string[],
): Promise<readonly string[]> {
  if (!ids.length) return [];
  const tx = transaction as unknown as Transaction<CoreDatabase>;
  const rows = await tx
    .selectFrom('core.warehouse')
    .select('id')
    .where('plant_id', '=', plantId)
    .where('archived_at', 'is', null)
    .where('id', 'in', ids)
    .execute();
  return rows.map(({ id }) => id);
}

/** Lock only visible references. Recheck in a fresh statement after any writer commits. */
export async function lockWarehouseForPlanning<DB>(
  tx: Transaction<DB>,
  plantId: string,
  id: string,
) {
  const [visible] = await activeWarehouseIdsForPlanning(tx, plantId, [id]);
  if (!visible) return false;
  await sql`select pg_advisory_xact_lock_shared(hashtextextended(${`core.warehouse:${visible}`}, 0))`.execute(
    tx,
  );
  return (await activeWarehouseIdsForPlanning(tx, plantId, [visible])).length === 1;
}

/** The bus checks company permission. A plant request may only name that plant. */
async function mapping(
  tx: Transaction<CoreDatabase>,
  companyId: string,
  plantId: string,
  permission: string,
) {
  const principal = currentPrincipal();
  const id = plantId.toLowerCase();
  if (
    !principal ||
    (principal.plantId && principal.plantId !== id) ||
    !can(principal, permission, id) ||
    !(await tx
      .selectFrom('core.plant')
      .select('id')
      .where('id', '=', id)
      .where('company_id', '=', companyId)
      .executeTakeFirst())
  ) {
    const message = 'Choose a plant of this company that you can manage in this request.';
    const code = 'core.crossScopeReference';
    throw new DomainError({
      code,
      message,
      status: HttpStatus.BAD_REQUEST,
      fieldErrors: [{ path: ['plantId'], code, message }],
    });
  }
  return { plant_id: id };
}

export const warehouseService = masterDataService(warehouses, {
  table: 'core.warehouse',
  list: warehouseList,
  access: masterDataAccess,
  columns: { plantId: 'plant_id' },
  write: {
    async create({ plantId }, { tx, companyId, scopeId }) {
      if (scopeId !== companyId) throw forbidden('Create warehouses at company scope.');
      return mapping(
        tx as Transaction<CoreDatabase>,
        companyId,
        plantId,
        warehouses.create.permission,
      );
    },
    async update({ plantId }, { tx, target }) {
      return mapping(
        tx as Transaction<CoreDatabase>,
        target.company_id,
        plantId,
        warehouses.update.permission,
      );
    },
  },
  filter(query, { plantId }) {
    return plantId === undefined ? query : query.where('plant_id', '=', plantId);
  },
});
