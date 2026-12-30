// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { deleteCalendarDeviation } from '@northmes/core-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { deleteCalendarDeviationHandler } from '../../../core/commands/delete-calendar-deviation.handler.ts';
import { CalendarDeviationChange } from '../types/calendar-deviation-change.type.ts';

export const DeleteCalendarDeviation = defineCommand(deleteCalendarDeviation, {
  returns: () => CalendarDeviationChange,
  ...deleteCalendarDeviationHandler,
});
