// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus } from '@nestjs/common';
import type { releaseProductionOrder } from '@northmes/planning-contracts';
import type { HandlerContext } from '@northmes/sdk/commands';
import { DomainError } from '@northmes/sdk/errors';
import { type Selectable, sql, type Transaction } from 'kysely';
import type { z } from 'zod';
import { requestScope, routingForRelease } from '../../../core/public-api.ts';
import type { PlanningDatabase, ProductionOrderTable } from '../../infrastructure/database.ts';
import { advancePlanRevision, lockPlan } from '../plan-revision.ts';
import { type ProductionOrderRecord, recordColumns } from '../production-order.service.ts';
import { releasePayload } from './release-payload.ts';

/**
 * What the command bus hands the command (ADR 0012): the transaction it opened for this run of the
 * command, here with planning's table types, and the order it loaded and locked.
 */
interface ReleaseContext {
  publish: HandlerContext['publish'];
  readonly tx: Transaction<PlanningDatabase>;
  readonly target: Selectable<ProductionOrderTable>;
}

/**
 * The handler of planning.releaseProductionOrder (ADR 0012), which the mutation
 * planningReleaseProductionOrder sends through the command bus. It returns the released order with
 * its new version.
 */
export const releaseProductionOrderHandler = {
  // The bus reads the order's scope and checks the permission there, then locks the row until the
  // command's transaction ends, so the version check, the validators and the handler see the same
  // order and a second release waits for the first. An order outside the principal's read scopes
  // is not found, like one that does not exist.
  target: {
    entity: 'Production order',
    scopeOf: async (id: string, { tx }: Pick<ReleaseContext, 'tx'>) =>
      (
        await tx
          .selectFrom('planning.production_order')
          .select('scope_id')
          .where('id', '=', id)
          .executeTakeFirst()
      )?.scope_id,
    load: async (
      id: string,
      { tx, plantId }: Pick<ReleaseContext, 'tx'> & { plantId: string | undefined },
    ) => {
      if (!plantId) return undefined;
      // Release, deadline and link commands return the order. Check read access at the
      // plant used below before the bus checks the version or builds a validator payload.
      requestScope('planning.productionOrder:read');
      await lockPlan(tx, plantId);
      return tx
        .selectFrom('planning.production_order')
        .selectAll()
        .where('scope_id', '=', plantId)
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
    },
  },
  async buildPayload(_input: unknown, { target }: ReleaseContext) {
    return releasePayload(target);
  },
  async handle(
    { id, verifiedStockUnit }: z.output<typeof releaseProductionOrder.input>,
    { tx, target: order, publish }: ReleaseContext,
  ): Promise<ProductionOrderRecord> {
    if (order.status !== 'planned') {
      throw new DomainError({
        code: 'planning.production_order.not_planned',
        status: HttpStatus.PRECONDITION_FAILED,
        message: `Production order ${order.number} is ${order.status}, and only a planned order can be released`,
      });
    }
    const plant = order.scope_id;
    await advancePlanRevision(tx, plant, publish);
    const routing = await routingForRelease(tx, plant, order.article_id);
    if (!routing.length)
      throw new DomainError({
        code: 'planning.production_order.routing_required',
        status: HttpStatus.PRECONDITION_FAILED,
        message:
          'Ask a routing administrator to assign the active article to this plant and add a routing operation before release.',
      });
    const needsUnit = order.creation_deadline_date !== null && order.stock_unit === null;
    if (needsUnit && !verifiedStockUnit)
      throw new DomainError({
        code: 'planning.production_order.stock_unit_unknown',
        status: HttpStatus.PRECONDITION_FAILED,
        message: 'Check the original stock order and select its recorded unit before release.',
      });
    if (
      (order.stock_unit !== null && order.stock_unit !== routing[0]?.stockUnit) ||
      (verifiedStockUnit && (!needsUnit || verifiedStockUnit !== routing[0]?.stockUnit))
    )
      throw new DomainError({
        code: 'planning.production_order.stock_unit_changed',
        status: HttpStatus.PRECONDITION_FAILED,
        message:
          'The article stock unit changed after order creation. Check the original quantity and unit before release.',
      });
    const operations = await tx
      .insertInto('planning.production_order_operation')
      .values(
        routing.map((step) => ({
          scope_id: plant,
          production_order_id: order.id,
          sequence: step.operationNumber,
          display_number: `${order.number}.${step.operationNumber}`,
          name: step.name,
          source_operation_id: step.id,
          source_operation_version: step.version,
          quantity: order.quantity,
          cycle_time_s: step.cycleTimeS,
          cycle_time_entry_value: step.cycleTimeEntryValue,
          cycle_time_entry_unit: step.cycleTimeEntryUnit,
          retool_time_entry_value: step.retoolTimeEntryValue,
          retool_time_entry_unit: step.retoolTimeEntryUnit,
          fixed_time_entry_value: step.fixedTimeEntryValue,
          fixed_time_entry_unit: step.fixedTimeEntryUnit,
          lead_time_entry_value: step.leadTimeEntryValue,
          lead_time_entry_unit: step.leadTimeEntryUnit,
          retool_time_s: step.retoolTimeS,
          fixed_time_s: step.fixedTimeS,
          lead_time_s: step.leadTimeS,
          oee_target_ratio: step.oeeTargetRatio,
          pieces_per_cycle: step.piecesPerCycle,
          cycles_per_piece: step.cyclesPerPiece,
          send_ahead_quantity: step.sendAheadQuantity,
        })),
      )
      .returning('id')
      .execute();
    await tx
      .insertInto('planning.job_order')
      .values(
        operations.map((operation) => ({
          scope_id: plant,
          production_order_operation_id: operation.id,
          quantity: order.quantity,
        })),
      )
      .execute();
    // The version trigger of planning.production_order bumps version with the update.
    return tx
      .updateTable('planning.production_order')
      .set({
        status: 'released',
        ...(needsUnit && verifiedStockUnit
          ? {
              stock_unit: verifiedStockUnit,
              stock_unit_verified_by: requestScope('planning.productionOrder:release').principal
                .userId,
              stock_unit_verified_at: sql<Date>`clock_timestamp()`,
            }
          : {}),
      })
      .where('id', '=', id)
      .returning(recordColumns)
      .executeTakeFirstOrThrow();
  },
};
