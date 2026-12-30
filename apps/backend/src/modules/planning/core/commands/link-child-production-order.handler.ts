// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus } from '@nestjs/common';
import type { linkChildProductionOrder } from '@northmes/planning-contracts';
import type { HandlerContext } from '@northmes/sdk/commands';
import { DomainError } from '@northmes/sdk/errors';
import { type Selectable, sql, type Transaction } from 'kysely';
import type { z } from 'zod';
import type { PlanningDatabase, ProductionOrderTable } from '../../infrastructure/database.ts';
import { advancePlanRevision } from '../plan-revision.ts';
import { recordColumns } from '../production-order.service.ts';
import { releaseProductionOrderHandler } from './release-production-order.handler.ts';

export const linkChildProductionOrderHandler = {
  target: releaseProductionOrderHandler.target,
  async handle(
    input: z.output<typeof linkChildProductionOrder.input>,
    {
      tx,
      target,
      publish,
      require,
    }: Pick<HandlerContext, 'require' | 'publish'> & {
      tx: Transaction<PlanningDatabase>;
      target: Selectable<ProductionOrderTable>;
    },
  ) {
    const { scope_id: plant, id } = target;
    require('planning.productionOrder:read', plant);
    const parent = input.parentOrderId?.toLowerCase() ?? null;
    if (parent === target.parent_order_id)
      return tx
        .selectFrom('planning.production_order')
        .select(recordColumns)
        .where('id', '=', id)
        .executeTakeFirstOrThrow();
    if (parent) {
      // Start a new statement after target.load acquired the plant lock. At READ COMMITTED
      // this sees the preceding planner's committed links, including an opposite link.
      const {
        rows: [chain],
      } = await sql<{ cycle: boolean | null }>`
        with recursive ancestors as (
          select id,parent_order_id from planning.production_order
          where id=${parent} and scope_id=${plant}
          union
          select p.id,p.parent_order_id from planning.production_order p
          join ancestors a on a.parent_order_id=p.id where p.scope_id=${plant}
        )
        select bool_or(id=${id}) as cycle from ancestors`.execute(tx);
      if (chain?.cycle == null)
        throw new DomainError({
          code: 'core.crossScopeReference',
          status: HttpStatus.BAD_REQUEST,
          message: 'Choose a parent order at this plant.',
        });
      if (chain.cycle)
        throw new DomainError({
          code: 'planning.production_order.link_cycle',
          status: HttpStatus.PRECONDITION_FAILED,
          message: 'An order cannot be its own parent or have a descendant as its parent.',
        });
    }
    const order = await tx
      .updateTable('planning.production_order')
      .set({ parent_order_id: parent })
      .where('id', '=', id)
      .returning(recordColumns)
      .executeTakeFirstOrThrow();
    await advancePlanRevision(tx, plant, publish);
    return order;
  },
};
