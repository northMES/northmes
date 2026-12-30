// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { createCalendarDeviation } from '@northmes/core-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { createCalendarDeviationHandler } from '../../../core/commands/create-calendar-deviation.handler.ts';
import { CalendarDeviationChange } from '../types/calendar-deviation-change.type.ts';

export const CreateCalendarDeviation = defineCommand(createCalendarDeviation, {
  returns: () => CalendarDeviationChange,
  ...createCalendarDeviationHandler,
});
