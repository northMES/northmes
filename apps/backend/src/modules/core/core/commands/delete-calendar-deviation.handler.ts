// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { NotFoundException } from '@nestjs/common';
import { deviationsAt } from '../calendar-deviations.ts';
import { deviationCalendar, publishDeviation } from './calendar-deviation.ts';
import type { CoreContext } from './context.ts';

export const deleteCalendarDeviationHandler = {
  async handle({ id }: { id: string }, context: CoreContext) {
    const { tx, plantId } = context;
    if (!plantId) throw new NotFoundException();
    const row = await deviationsAt(tx, plantId).where('d.id', '=', id).executeTakeFirst();
    if (!row || (!row.all && !row.equipmentIds.length))
      throw new NotFoundException('Deviation not found.');
    const { calendarId } = await deviationCalendar(context, row.equipmentIds, 'delete');
    const result = await tx
      .deleteFrom('core.calendar_deviation')
      .where('id', '=', id)
      .where('scope_id', '=', plantId)
      .returning('id')
      .executeTakeFirst();
    if (!result) throw new NotFoundException('Deviation not found.');
    await publishDeviation(context, plantId, calendarId, row);
    return result;
  },
};
