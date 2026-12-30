// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { NotFoundException } from '@nestjs/common';
import type { createCalendarDeviation } from '@northmes/core-contracts';
import type { z } from 'zod';
import { deviationLimit } from '../calendar-deviations.ts';
import { deviationCalendar, publishDeviation } from './calendar-deviation.ts';
import { refuse } from './calendar-version.ts';
import type { CoreContext } from './context.ts';

export const createCalendarDeviationHandler = {
  async handle(input: z.output<typeof createCalendarDeviation.input>, context: CoreContext) {
    const { tx } = context;
    const { plantId, calendarId } = await deviationCalendar(context);
    const { kind, startsLocal, endsLocal, reason, equipmentIds } = input;
    const full = await tx
      .selectFrom('core.calendar_deviation')
      .select('id')
      .where('scope_id', '=', plantId)
      .offset(deviationLimit - 1)
      .limit(1)
      .executeTakeFirst();
    if (full)
      refuse('core.calendar_deviation_limit', 'Remove an old deviation before adding another.');
    if (equipmentIds.length) {
      const machines = await tx
        .selectFrom('core.equipment')
        .select('id')
        .where('scope_id', '=', plantId)
        .where('id', 'in', equipmentIds)
        .where('archived_at', 'is', null)
        .execute();
      if (machines.length !== equipmentIds.length)
        throw new NotFoundException('Machine not found.');
    }
    const result = await tx
      .insertInto('core.calendar_deviation')
      .values({
        scope_id: plantId,
        kind: kind === 'overtime' ? 'overtime' : 'nonWorking',
        reason,
        starts_local: startsLocal,
        ends_local: endsLocal,
        applies_to_all: equipmentIds.length === 0,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    if (equipmentIds.length) {
      await tx
        .insertInto('core.calendar_deviation_equipment')
        .values(
          equipmentIds.map((equipment_id) => ({
            scope_id: plantId,
            deviation_id: result.id,
            equipment_id,
          })),
        )
        .execute();
    }
    await publishDeviation(context, plantId, calendarId, input);
    return result;
  },
};
