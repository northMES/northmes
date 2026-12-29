// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { createCalendarVersion } from '@northmes/core-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { createCalendarVersionHandler } from '../../../core/commands/create-calendar-version.handler.ts';
import { CalendarVersion } from '../types/calendar-version.type.ts';

export const CreateCalendarVersion = defineCommand(createCalendarVersion, {
  returns: () => CalendarVersion,
  ...createCalendarVersionHandler,
});
