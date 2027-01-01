// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { BadRequestException, HttpStatus, NotFoundException } from '@nestjs/common';
import type { changeOrderMaterial } from '@northmes/planning-contracts';
import { DomainError } from '@northmes/sdk/errors';
import { type Selectable, sql, type Transaction } from 'kysely';
import type { z } from 'zod';
import {
  lockArticleForPlanning,
  lockWarehouseForPlanning,
  requestScope,
} from '../../../core/public-api.ts';
import type { PlanningDatabase } from '../../infrastructure/database.ts';
import { materialScope } from '../production-order.service.ts';

type Tx = Transaction<PlanningDatabase>;
interface Context {
  tx: Tx;
  target: Selectable<PlanningDatabase['planning.production_order_operation']>;
  plantId: string | undefined;
}

export const changeOrderMaterialHandler = {
  target: {
    entity: 'Production order operation',
    async scopeOf(id: string, { tx }: Pick<Context, 'tx'>) {
      // Check read access before the command bus reports a conflicting version.
      const { plantId } = materialScope();
      if (!plantId) return undefined;
      return (
        await tx
          .selectFrom('planning.production_order_operation')
          .select('scope_id')
          .where('scope_id', '=', plantId)
          .where('id', '=', id)
          .executeTakeFirst()
      )?.scope_id;
    },
    async load(id: string, { tx, plantId }: Pick<Context, 'tx' | 'plantId'>) {
      if (!plantId) return undefined;
      // Placement locks the plant before jobs and operations. Keep that order
      // without advancing the schedule revision for a material change.
      await tx
        .selectFrom('planning.plant_plan_state')
        .select('revision')
        .where('scope_id', '=', plantId)
        .forShare()
        .executeTakeFirst();
      return tx
        .selectFrom('planning.production_order_operation')
        .selectAll()
        .where('scope_id', '=', plantId)
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
    },
  },
  async handle(
    {
      materialId,
      articleId,
      expectedStockUnit,
      sourceWarehouseId,
      quantity,
      retire,
      note,
    }: z.output<typeof changeOrderMaterial.input>,
    { tx, target, plantId }: Context,
  ) {
    if (!plantId || plantId !== target.scope_id)
      throw new NotFoundException('Choose an operation at this plant.');
    // Sample after the operation lock: a waiting transaction may predate the last edit.
    // Keep microseconds across the driver round trip by reading the instant as text.
    const order = await tx
      .selectFrom('planning.production_order')
      .select(['status', sql<string>`clock_timestamp()::text`.as('changed_at')])
      .where('id', '=', target.production_order_id)
      .where('scope_id', '=', plantId)
      .executeTakeFirstOrThrow();
    const jobs = await tx
      .selectFrom('planning.job_order')
      .select('status')
      .where('production_order_operation_id', '=', target.id)
      .orderBy('id')
      .forUpdate()
      .execute();
    if (
      order.status !== 'released' ||
      !['registered', 'planned'].includes(target.status) ||
      jobs.some((job) => job.status !== 'planned')
    ) {
      throw new DomainError({
        code: 'planning.material_started',
        status: HttpStatus.PRECONDITION_FAILED,
        message: 'Only unstarted released operations accept material changes.',
      });
    }
    const actor = requestScope('planning.productionOrder:update').principal.userId;
    const now = sql<Date>`${order.changed_at}::timestamptz`;
    let line:
      | (Pick<
          PlanningDatabase['planning.production_order_material'],
          'article_id' | 'stock_unit' | 'source_warehouse_id'
        > & { sameQuantity: boolean | null })
      | undefined;
    if (materialId) {
      line = await tx
        .updateTable('planning.production_order_material')
        .set({ retired_at: now, retired_by: actor })
        .where('id', '=', materialId)
        .where('scope_id', '=', plantId)
        .where('production_order_operation_id', '=', target.id)
        .where('retired_at', 'is', null)
        .returning([
          'article_id',
          'stock_unit',
          'source_warehouse_id',
          sql<boolean | null>`quantity = ${quantity ?? null}::numeric`.as('sameQuantity'),
        ])
        .executeTakeFirst();
      if (!line) throw new NotFoundException('Material not found.');
    }
    if (!retire) {
      if (!articleId || !sourceWarehouseId || !quantity)
        throw new BadRequestException('Complete the material fields.');
      if (
        line?.stock_unit === null &&
        (!line.sameQuantity ||
          line.article_id !== articleId.toLowerCase() ||
          line.source_warehouse_id !== sourceWarehouseId.toLowerCase())
      ) {
        throw new DomainError({
          code: 'planning.material_unit_unknown',
          status: HttpStatus.PRECONDITION_FAILED,
          message:
            'The stock unit is unknown. Edit only the note or retire the material and add it again.',
        });
      }
      const stockUnit = await lockArticleForPlanning(tx, plantId, articleId);
      const original = line?.article_id === articleId.toLowerCase() ? line : undefined;
      if (!original && expectedStockUnit !== stockUnit) {
        throw new DomainError({
          code: 'planning.material_unit_changed',
          status: HttpStatus.PRECONDITION_FAILED,
          message:
            'Reload the article and confirm the quantity in its current stock unit before saving.',
        });
      }
      if (!(await lockWarehouseForPlanning(tx, plantId, sourceWarehouseId)))
        throw new BadRequestException('Choose an active warehouse at this plant.');
      const fields = {
        // Even a missing legacy unit belongs to the original quantity.
        stock_unit: original ? original.stock_unit : stockUnit,
        article_id: articleId,
        source_warehouse_id: sourceWarehouseId,
        quantity,
        note: note || null,
      };
      await tx
        .insertInto('planning.production_order_material')
        .values({
          ...fields,
          scope_id: plantId,
          production_order_operation_id: target.id,
          created_by: actor,
          created_at: now,
          supersedes_id: materialId ?? null,
        })
        .execute();
    }
    return tx
      .updateTable('planning.production_order_operation')
      .set({ materials_changed_at: now })
      .where('id', '=', target.id)
      .returning(['id', 'version'])
      .executeTakeFirstOrThrow();
  },
};
