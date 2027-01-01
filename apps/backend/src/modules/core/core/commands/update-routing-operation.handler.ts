// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import type { updateRoutingOperation } from '@northmes/core-contracts';
import type { Selectable } from 'kysely';
import type { z } from 'zod';
import type { CoreDatabase } from '../../infrastructure/database.ts';
import { invalidInput } from '../invalid-input.ts';
import { assignedOperations, operationColumns } from '../routing-record.ts';
import type { CoreContext } from './context.ts';

type Lookup = Pick<CoreContext, 'tx' | 'plantId'>;
type Operation = Selectable<CoreDatabase['core.routing_operation']>;

export const updateRoutingOperationHandler = {
  target: {
    entity: 'Routing operation',
    async scopeOf(id: string, { tx, plantId }: Lookup) {
      if (!plantId) return undefined;
      return (
        await assignedOperations(tx, plantId)
          .select('scope_id')
          .where('id', '=', id)
          .executeTakeFirst()
      )?.scope_id;
    },
    async load(id: string, { tx, plantId }: Lookup) {
      if (!plantId) return undefined;
      return assignedOperations(tx, plantId)
        .selectAll()
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
    },
  },
  async handle(
    input: z.output<typeof updateRoutingOperation.input>,
    { tx, target }: CoreContext<Operation>,
  ) {
    if (input.clearOeeTarget && input.oeeTargetRatio !== undefined)
      throw invalidInput(
        'core.oee_target_conflict',
        'Set or clear the OEE target, not both.',
        'oeeTargetRatio',
        'clearOeeTarget',
      );
    if (input.sendAheadQuantity !== undefined) {
      await tx
        .selectFrom('core.article')
        .select('id')
        .where(
          'id',
          '=',
          tx.selectFrom('core.routing').select('article_id').where('id', '=', target.routing_id),
        )
        .forShare()
        .executeTakeFirstOrThrow();
    }
    return tx
      .updateTable('core.routing_operation')
      .where('id', '=', target.id)
      .set({
        name: input.name ?? target.name,
        cycle_time_entry_value: input.cycleTime.value,
        cycle_time_entry_unit: input.cycleTime.unit,
        retool_time_entry_value: input.retoolTime?.value ?? target.retool_time_entry_value,
        retool_time_entry_unit: input.retoolTime?.unit ?? target.retool_time_entry_unit,
        fixed_time_entry_value: input.fixedTime?.value ?? target.fixed_time_entry_value,
        fixed_time_entry_unit: input.fixedTime?.unit ?? target.fixed_time_entry_unit,
        lead_time_entry_value: input.leadTime?.value ?? target.lead_time_entry_value,
        lead_time_entry_unit: input.leadTime?.unit ?? target.lead_time_entry_unit,
        oee_target_ratio: input.clearOeeTarget
          ? null
          : input.oeeTargetRatio === undefined
            ? target.oee_target_ratio
            : Number(input.oeeTargetRatio),
        pieces_per_cycle: input.piecesPerCycle ?? target.pieces_per_cycle,
        cycles_per_piece: input.cyclesPerPiece ?? target.cycles_per_piece,
        send_ahead_quantity: input.sendAheadQuantity ?? target.send_ahead_quantity,
      })
      .returning(operationColumns)
      .executeTakeFirstOrThrow();
  },
};
