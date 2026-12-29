// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { CalendarService } from './calendar.service.ts';

@Module({ providers: [CalendarService], exports: [CalendarService] })
export class CalendarServiceModule {}
