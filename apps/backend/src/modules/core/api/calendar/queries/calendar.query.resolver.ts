// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Args, ID, Int, Query, Resolver } from '@nestjs/graphql';
import { PlantFree } from '@northmes/sdk/graphql';
import { CalendarService } from '../../../core/calendar.service.ts';
import { Calendar } from '../types/calendar.type.ts';
import { CalendarAvailability } from '../types/calendar-availability.type.ts';
import { CalendarDeviation } from '../types/calendar-deviation.type.ts';
import { PlantClock } from '../types/plant-clock.type.ts';

@Resolver(() => Calendar)
export class CalendarQueryResolver {
  constructor(@Inject(CalendarService) private readonly calendars: CalendarService) {}

  @Query(() => PlantClock, {
    nullable: true,
    description: 'The plant clock, if set before the first calendar. Needs core.calendar:read.',
  })
  corePlantClock() {
    return this.calendars.clock();
  }

  @Query(() => [String], {
    description:
      'Plant clock zones supported by PostgreSQL and Temporal. Needs core.calendar:read.',
  })
  coreCalendarTimeZones() {
    return this.calendars.timeZones();
  }

  @PlantFree()
  @Query(() => [String], {
    description: 'Zones for a new plant. Needs core.plant:create at the company.',
  })
  corePlantTimeZones(
    @Args('companyId', { type: () => ID, description: 'The company that will own the plant.' })
    companyId: string,
  ) {
    return this.calendars.plantTimeZones(companyId);
  }

  @Query(() => CalendarAvailability, {
    description:
      'Up to 93 days and 50,000 windows at the request plant. Needs core.calendar:read and core.equipment:read.',
  })
  coreAvailability(
    @Args('equipmentIds', {
      type: () => [ID],
      description: '1 to 100 distinct board machines.',
    })
    equipmentIds: string[],
    @Args('from', { type: () => String, description: 'Inclusive ISO instant with offset.' })
    from: string,
    @Args('to', { type: () => String, description: 'Exclusive ISO instant with offset.' })
    to: string,
  ) {
    return this.calendars.availability({ equipmentIds, from, to });
  }

  @Query(() => [CalendarDeviation], {
    description:
      'Up to 500 deviations of the current plant in local start order. Needs core.calendar:read.',
  })
  coreCalendarDeviations(
    @Args('first', {
      type: () => Int,
      nullable: true,
      description: 'Read the first 1 to 500 deviations.',
    })
    first?: number | null,
  ) {
    return this.calendars.deviations(first);
  }

  @Query(() => [Calendar], {
    description:
      'Calendars of the current plant, default first, then by name. Needs core.calendar:read.',
  })
  coreCalendars() {
    return this.calendars.list();
  }
}
