// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus, NotFoundException } from '@nestjs/common';
import { demandChanged, type setProductionOrderDemand } from '@northmes/planning-contracts';
import { DomainError } from '@northmes/sdk/errors';
import { type Selectable, sql } from 'kysely';
import type { z } from 'zod';
import { lockArticleForPlanning, requestScope } from '../../../core/public-api.ts';
import type { ProductionOrderTable } from '../../infrastructure/database.ts';
import { advancePlanRevision } from '../plan-revision.ts';
import { recordColumns } from '../production-order.service.ts';
import { incompatibleDemand, lockLine, type OrderContext } from './customer-order-rules.ts';
import { releaseProductionOrderHandler } from './release-production-order.handler.ts';

export const setProductionOrderDemandHandler = {
  target: {
    ...releaseProductionOrderHandler.target,
    async scopeOf(id: string, ctx: Pick<OrderContext, 'tx'>) {
      requestScope('planning.productionOrder:read');
      requestScope('planning.productionOrder:update');
      requestScope('planning.customerOrder:read');
      requestScope('core.article:read');
      return releaseProductionOrderHandler.target.scopeOf(id, ctx);
    },
  },
  async handle(
    input: z.output<typeof setProductionOrderDemand.input>,
    { tx, target, publish }: OrderContext<Selectable<ProductionOrderTable>>,
  ) {
    const { companyId } = requestScope('planning.customerOrder:read');
    const { scope_id: plant, id } = target;
    const lineId = input.customerOrderLineId;
    await lockLine(tx, lineId);
    const line = await tx
      .selectFrom('planning.customer_order_line')
      .selectAll()
      .where('id', '=', lineId)
      .where('company_id', '=', companyId)
      .where('scope_id', 'in', [companyId, plant])
      .executeTakeFirst();
    if (!line) throw new NotFoundException('Customer order line not found.');
    if (line.version !== input.expectedLineVersion)
      throw new DomainError({
        code: 'core.version_conflict',
        status: HttpStatus.CONFLICT,
        message: 'Reload the changed customer order line.',
      });
    if (line.article_id !== target.article_id)
      throw incompatibleDemand('Choose a production order for the same article.');
    const active = tx
      .selectFrom('planning.production_order_demand')
      .where('production_order_id', '=', id)
      .where('retired_at', 'is', null);
    const previous = await active
      .selectAll()
      .where('customer_order_line_id', '=', lineId)
      .executeTakeFirst();
    if (input.quantity) {
      if (line.stock_unit !== target.stock_unit)
        throw incompatibleDemand('Choose an order with the same recorded stock unit.');
      await lockArticleForPlanning(tx, plant, line.article_id);
      const { fits, unchanged } = await active
        .select([
          sql<boolean>`coalesce(sum(quantity),0) + ${input.quantity}::numeric - ${previous?.quantity ?? '0'}::numeric <= ${target.quantity}::numeric
          and ${line.allocated_quantity}::numeric + ${input.quantity}::numeric - ${previous?.quantity ?? '0'}::numeric <= ${line.quantity}::numeric`.as(
            'fits',
          ),
          sql<boolean>`${previous?.quantity ?? null}::numeric = ${input.quantity}::numeric`.as(
            'unchanged',
          ),
        ])
        .executeTakeFirstOrThrow();
      if (!fits)
        throw incompatibleDemand(
          'The quantity exceeds the available production or outstanding demand.',
        );
      if (unchanged)
        return tx
          .selectFrom('planning.production_order')
          .select(recordColumns)
          .where('id', '=', id)
          .executeTakeFirstOrThrow();
    }
    const fields = ['id', 'version', 'quantity'] as const;
    let demand: { id: string; version: number; quantity: string };
    if (previous)
      demand = await tx
        .updateTable('planning.production_order_demand')
        .where('id', '=', previous.id)
        .set(
          input.quantity
            ? { quantity: input.quantity }
            : { retired_at: sql<Date>`clock_timestamp()` },
        )
        .returning(fields)
        .executeTakeFirstOrThrow();
    else if (input.quantity)
      demand = await tx
        .insertInto('planning.production_order_demand')
        .values({
          scope_id: plant,
          company_id: companyId,
          customer_order_line_id: lineId,
          production_order_id: id,
          quantity: input.quantity,
        })
        .returning(fields)
        .executeTakeFirstOrThrow();
    else throw new NotFoundException('Allocation not found.');
    const order = await tx
      .updateTable('planning.production_order')
      .set({ version: target.version + 1 })
      .where('id', '=', id)
      .returning(recordColumns)
      .executeTakeFirstOrThrow();
    await publish(
      demandChanged,
      { id: demand.id, version: demand.version, scopeId: plant },
      {
        productionOrderId: id,
        customerOrderLineId: line.id,
        quantity: input.unlink ? null : demand.quantity,
      },
    );
    await advancePlanRevision(tx, plant, publish);
    return order;
  },
};
