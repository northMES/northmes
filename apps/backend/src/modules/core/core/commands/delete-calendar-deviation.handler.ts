// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { NotFoundException } from '@nestjs/common';
import { deviationsAt } from '../calendar-deviations.ts';
import { deviationCalendar, publishDeviation } from './calendar-deviation.ts';
import type { CoreContext } from './context.ts';

export const deleteCalendarDeviationHandler = {
  async handle({ id }: { id: string }, context: CoreContext) {
    const { tx } = context;
    const { plantId, calendarId } = await deviationCalendar(context);
    const row = await deviationsAt(tx, plantId).where('d.id', '=', id).executeTakeFirst();
    if (!row || (!row.all && !row.equipmentIds.length))
      throw new NotFoundException('Deviation not found.');
    const result = await tx
      .deleteFrom('core.calendar_deviation')
      .where('id', '=', id)
      .where('scope_id', '=', plantId)
      .returning('id')
      .executeTakeFirstOrThrow();
    await publishDeviation(context, plantId, calendarId, row);
    return result;
  },
};
