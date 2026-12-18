// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { BadRequestException } from '@nestjs/common';
import type { updateRoutingOperation } from '@northmes/core-contracts';
import type { Selectable } from 'kysely';
import type { z } from 'zod';
import type { CoreDatabase } from '../../infrastructure/database.ts';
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
      throw new BadRequestException('Set or clear the OEE target, not both.');
    return tx
      .updateTable('core.routing_operation')
      .where('id', '=', target.id)
      .set({
        name: input.name ?? target.name,
        cycle_time_entry_value: input.cycleTimeEntryValue,
        cycle_time_entry_unit: input.cycleTimeEntryUnit,
        retool_time_s: Number(input.retoolTimeS ?? target.retool_time_s),
        fixed_time_s: Number(input.fixedTimeS ?? target.fixed_time_s),
        lead_time_s: Number(input.leadTimeS ?? target.lead_time_s),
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
