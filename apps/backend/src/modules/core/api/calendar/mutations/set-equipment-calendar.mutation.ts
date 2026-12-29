// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { setEquipmentCalendar } from '@northmes/core-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { setEquipmentCalendarHandler } from '../../../core/commands/set-equipment-calendar.handler.ts';
import { EquipmentCalendar } from '../types/equipment-calendar.type.ts';

export const SetEquipmentCalendar = defineCommand(setEquipmentCalendar, {
  returns: () => EquipmentCalendar,
  ...setEquipmentCalendarHandler,
});
