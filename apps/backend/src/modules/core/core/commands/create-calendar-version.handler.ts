// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { NotFoundException } from '@nestjs/common';
import { readCalendars } from '../calendar.service.ts';
import { invalidInput } from '../invalid-input.ts';
import {
  lockCalendarPlant,
  refuse,
  setClock,
  type VersionInput,
  writeVersion,
} from './calendar-version.ts';
import type { CoreContext } from './context.ts';

export const createCalendarVersionHandler = {
  async handle(input: VersionInput, context: CoreContext) {
    const { tx, plantId } = context;
    if (!plantId) throw new NotFoundException();
    // Serialize first setup and competing starts on the same local date.
    const plant = await lockCalendarPlant(tx, plantId);
    const existing = (await readCalendars(tx, input.id))[0]?.versions[0];
    if (existing) {
      context.require('core.calendar:read', plantId);
      return existing;
    }
    if (!plant.time_zone) await setClock(tx, plantId, input);
    else if (
      (input.timeZone && input.timeZone !== plant.time_zone) ||
      (input.productionDayStart &&
        input.productionDayStart !== plant.production_day_start?.slice(0, 5))
    ) {
      refuse('core.plant_clock_frozen', 'The plant clock cannot change after calendar setup.');
    }
    const calendars = await tx
      .selectFrom('core.calendar')
      .selectAll()
      .where('scope_id', '=', plantId)
      .execute();
    const { calendarId, calendarName } = input;
    if (calendarId && calendarName)
      throw invalidInput(
        'core.calendar_selection_conflict',
        'Choose an existing calendar or name a new one.',
        'calendarId',
        'calendarName',
      );
    let calendar = calendars.find((c) => (calendarId ? c.id === calendarId : c.is_default));
    if (calendarId && !calendar) throw new NotFoundException('Calendar not found.');
    if (!calendar || calendarName) {
      if (calendars.some((c) => c.name === calendarName))
        refuse('core.calendar_name_taken', 'Choose another calendar name.');
      calendar = await tx
        .insertInto('core.calendar')
        .values({
          scope_id: plantId,
          name: calendarName ?? plant.name,
          is_default: calendars.length === 0,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    }
    return writeVersion(context, input, plantId, calendar.id);
  },
};
