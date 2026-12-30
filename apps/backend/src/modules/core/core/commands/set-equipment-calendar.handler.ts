// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { NotFoundException } from '@nestjs/common';
import type { setEquipmentCalendar } from '@northmes/core-contracts';
import type { z } from 'zod';
import { lockCalendarPlant, publishChange, refuse } from './calendar-version.ts';
import type { CoreContext } from './context.ts';

async function load(id: string, { tx }: Pick<CoreContext, 'tx'>) {
  return tx
    .selectFrom('core.equipment')
    .select(['scope_id', 'version', 'archived_at'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
}

export const setEquipmentCalendarHandler = {
  target: {
    entity: 'Equipment',
    scopeOf: async (id: string, { tx }: Pick<CoreContext, 'tx'>) =>
      (
        await tx
          .selectFrom('core.equipment')
          .select('scope_id')
          .where('id', '=', id)
          .executeTakeFirst()
      )?.scope_id,
    load,
  },
  async handle(
    { id, calendarId }: z.output<typeof setEquipmentCalendar.input>,
    context: CoreContext<NonNullable<Awaited<ReturnType<typeof load>>>>,
  ) {
    const { tx, target } = context;
    if (target.archived_at)
      refuse('core.archived', 'Restore the machine before changing its calendar.');
    await lockCalendarPlant(tx, target.scope_id);
    const calendars = tx
      .selectFrom('core.calendar')
      .select('id')
      .where('scope_id', '=', target.scope_id);
    const calendar = await (calendarId
      ? calendars.where('id', '=', calendarId)
      : calendars.where('is_default', '=', true)
    ).executeTakeFirst();
    if (!calendar) throw new NotFoundException('Calendar not found.');
    const machine = await tx
      .updateTable('core.equipment')
      .set({ calendar_id: calendarId ?? null })
      .where('id', '=', id)
      .returning(['id', 'version', 'calendar_id as calendarId'])
      .executeTakeFirstOrThrow();
    await publishChange(context, target.scope_id, calendar.id, {
      all: false,
      equipmentIds: [id],
      fromLocal: null,
    });
    return machine;
  },
};
