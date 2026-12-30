// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { BadRequestException, HttpStatus, NotFoundException } from '@nestjs/common';
import type { changeOrderMaterial } from '@northmes/planning-contracts';
import { DomainError } from '@northmes/sdk/errors';
import type { Selectable, Transaction } from 'kysely';
import type { z } from 'zod';
import {
  lockWarehouseForPlanning,
  requestScope,
  requireArticleAssigned,
} from '../../../core/public-api.ts';
import type { PlanningDatabase } from '../../infrastructure/database.ts';
import { materialLimit, materialScope } from '../production-order.service.ts';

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
      sourceWarehouseId,
      quantity,
      retire,
      note,
    }: z.output<typeof changeOrderMaterial.input>,
    { tx, target, plantId }: Context,
  ) {
    if (!plantId || plantId !== target.scope_id)
      throw new NotFoundException('Choose an operation at this plant.');
    const order = await tx
      .selectFrom('planning.production_order')
      .select('status')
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
    const now = new Date();
    if (materialId) {
      const line = await tx
        .updateTable('planning.production_order_material')
        .set({ retired_at: now, retired_by: actor })
        .where('id', '=', materialId)
        .where('scope_id', '=', plantId)
        .where('production_order_operation_id', '=', target.id)
        .where('retired_at', 'is', null)
        .returning('id')
        .executeTakeFirst();
      if (!line) throw new NotFoundException('Material not found.');
    }
    if (!retire) {
      if (!articleId || !sourceWarehouseId || !quantity)
        throw new BadRequestException('Complete the material fields.');
      await requireArticleAssigned(
        tx as unknown as Parameters<typeof requireArticleAssigned>[0],
        articleId,
        plantId,
      );
      if (!(await lockWarehouseForPlanning(tx, plantId, sourceWarehouseId)))
        throw new BadRequestException('Choose an active warehouse at this plant.');
      if (
        !materialId &&
        (await tx
          .selectFrom('planning.production_order_material')
          .select('id')
          .where('production_order_operation_id', '=', target.id)
          .where('retired_at', 'is', null)
          .offset(99)
          .limit(1)
          .executeTakeFirst())
      )
        throw materialLimit();
      const fields = {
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
