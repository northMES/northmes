// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Query, Resolver } from '@nestjs/graphql';
import { CalendarService } from '../../../core/calendar.service.ts';
import { Calendar } from '../types/calendar.type.ts';
import { CalendarDeviation } from '../types/calendar-deviation.type.ts';

@Resolver(() => Calendar)
export class CalendarQueryResolver {
  constructor(@Inject(CalendarService) private readonly calendars: CalendarService) {}

  @Query(() => [CalendarDeviation], {
    description:
      'Up to 500 deviations of the current plant in local start order. Needs core.calendar:read.',
  })
  coreCalendarDeviations() {
    return this.calendars.deviations();
  }

  @Query(() => [Calendar], {
    description:
      'Calendars of the current plant, default first, then by name. Needs core.calendar:read.',
  })
  coreCalendars() {
    return this.calendars.list();
  }
}
