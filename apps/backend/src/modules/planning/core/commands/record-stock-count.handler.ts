// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus, NotFoundException } from '@nestjs/common';
import type { recordStockCount } from '@northmes/planning-contracts';
import { DomainError } from '@northmes/sdk/errors';
import type { Transaction } from 'kysely';
import type { z } from 'zod';
import { lockStockArticle, lockWarehouseForPlanning } from '../../../core/public-api.ts';
import type { PlanningDatabase } from '../../infrastructure/database.ts';
import { countColumns, stockScope } from '../stock-scope.ts';

function conflict() {
  return new DomainError({
    code: 'core.version_conflict',
    status: HttpStatus.CONFLICT,
    message: 'The count or article unit changed. Reload the stock item.',
  });
}

export const recordStockCountHandler = {
  async handle(
    input: z.output<typeof recordStockCount.input>,
    { tx }: { tx: Transaction<PlanningDatabase> },
  ) {
    const { plantId, principal } = stockScope();
    const { warehouseId, articleId, expectedVersion, quantity, reason } = input;
    const unit = await lockStockArticle(tx, articleId);
    if (!(await lockWarehouseForPlanning(tx, plantId, warehouseId)))
      throw new NotFoundException('Warehouse not found.');
    if (unit !== input.stockUnit) throw conflict();
    const latest = await tx
      .selectFrom('planning.stock_count')
      .select('version')
      .where('scope_id', '=', plantId)
      .where('warehouse_id', '=', warehouseId)
      .where('article_id', '=', articleId)
      .orderBy('version', 'desc')
      .limit(1)
      .executeTakeFirst();
    if ((latest?.version ?? 0) !== expectedVersion) throw conflict();
    // A competing transaction can commit after the read, including at version zero.
    const count = await tx
      .insertInto('planning.stock_count')
      .values({
        scope_id: plantId,
        warehouse_id: warehouseId,
        article_id: articleId,
        version: expectedVersion + 1,
        quantity,
        stock_unit: unit,
        reason,
        counted_by: principal.userId,
      })
      .onConflict((c) =>
        c.columns(['scope_id', 'warehouse_id', 'article_id', 'version']).doNothing(),
      )
      .returning(countColumns)
      .executeTakeFirst();
    if (!count) throw conflict();
    return { ...count, source: 'manual' };
  },
};
