// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { updateCalendarVersion } from '@northmes/core-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { updateCalendarVersionHandler } from '../../../core/commands/update-calendar-version.handler.ts';
import { CalendarVersion } from '../types/calendar-version.type.ts';

export const UpdateCalendarVersion = defineCommand(updateCalendarVersion, {
  returns: () => CalendarVersion,
  ...updateCalendarVersionHandler,
});
