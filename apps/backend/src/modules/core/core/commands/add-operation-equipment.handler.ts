// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus, NotFoundException } from '@nestjs/common';
import type { addOperationEquipment } from '@northmes/core-contracts';
import { DomainError } from '@northmes/sdk/errors';
import type { z } from 'zod';
import { assignedOperations, equipmentColumns } from '../routing-record.ts';
import type { CoreContext } from './context.ts';

export const addOperationEquipmentHandler = {
  async handle(
    input: z.output<typeof addOperationEquipment.input>,
    { tx, plantId, require }: CoreContext,
  ) {
    if (!plantId) throw new NotFoundException('Choose a plant.');
    require('core.routing:read', plantId);
    require('core.equipment:read', plantId);
    const operation = await assignedOperations(tx, plantId)
      .select(['id', 'scope_id'])
      .where('id', '=', input.routingOperationId)
      .executeTakeFirst();
    if (!operation) throw new NotFoundException('Operation not found at this plant.');
    const machine = await tx
      .selectFrom('core.equipment')
      .select(['id', 'scope_span'])
      .where('id', '=', input.equipmentId)
      .where('scope_id', '=', plantId)
      .where('company_id', '=', operation.scope_id)
      .where('archived_at', 'is', null)
      .forShare()
      .executeTakeFirst();
    if (!machine)
      throw new DomainError({
        code: 'core.crossScopeReference',
        status: HttpStatus.BAD_REQUEST,
        message: 'Choose an active machine at this plant.',
      });
    // Keep an archived default for restore until a planner explicitly replaces it.
    // Lock the machine against restore and preserve the old assignment's overrides.
    if (input.isDefault) {
      const archived = await tx
        .selectFrom('core.operation_equipment as link')
        .innerJoin('core.equipment as old', 'old.id', 'link.equipment_id')
        .select('link.id')
        .where('link.scope_id', '=', plantId)
        .where('link.routing_operation_id', '=', operation.id)
        .where('link.is_default', '=', true)
        .where('old.archived_at', 'is not', null)
        .forUpdate()
        .executeTakeFirst();
      if (archived)
        await tx
          .updateTable('core.operation_equipment')
          .set({ is_default: false })
          .where('id', '=', archived.id)
          .where('scope_id', '=', plantId)
          .execute();
    }
    await tx
      .insertInto('core.operation_equipment')
      .values({
        id: input.id,
        company_id: operation.scope_id,
        scope_id: plantId,
        scope_span: machine.scope_span,
        ref_span: machine.scope_span,
        routing_operation_id: operation.id,
        equipment_id: machine.id,
        is_default: input.isDefault ?? false,
        cycle_time_entry_value: input.cycleTime?.value ?? null,
        cycle_time_entry_unit: input.cycleTime?.unit ?? null,
        retool_time_entry_value: input.retoolTime?.value ?? null,
        retool_time_entry_unit: input.retoolTime?.unit ?? null,
        pieces_per_cycle: input.piecesPerCycle ?? null,
        cycles_per_piece: input.cyclesPerPiece ?? null,
      })
      .onConflict((c) => c.doNothing())
      .execute();
    const link = await tx
      .selectFrom('core.operation_equipment')
      .select(equipmentColumns)
      .where('scope_id', '=', plantId)
      .where('id', '=', input.id)
      .where('equipment_id', '=', machine.id)
      .where('routing_operation_id', '=', operation.id)
      .executeTakeFirst();
    if (!link || link.isDefault !== (input.isDefault ?? false))
      throw new DomainError({
        code: 'core.operation_equipment_conflict',
        status: HttpStatus.CONFLICT,
        message: 'This assignment, id or default machine already exists.',
      });
    return link;
  },
};
