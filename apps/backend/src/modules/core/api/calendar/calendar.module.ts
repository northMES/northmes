// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { CalendarServiceModule } from '../../core/calendar-service.module.ts';
import { CreateCalendarVersion } from './mutations/create-calendar-version.mutation.ts';
import { SetEquipmentCalendar } from './mutations/set-equipment-calendar.mutation.ts';
import { UpdateCalendarVersion } from './mutations/update-calendar-version.mutation.ts';
import { CalendarQueryResolver } from './queries/calendar.query.resolver.ts';

@Module({
  imports: [CalendarServiceModule],
  providers: [
    CalendarQueryResolver,
    CreateCalendarVersion,
    UpdateCalendarVersion,
    SetEquipmentCalendar,
  ],
})
export class CalendarModule {}
