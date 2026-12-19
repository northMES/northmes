// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { saveSettings } from '@northmes/planning-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { saveSettingsHandler } from '../../../core/commands/save-settings.handler.ts';
import { PlanningSettings } from '../types/planning-settings.type.ts';

export const SaveSettings = defineCommand(saveSettings, {
  returns: () => PlanningSettings,
  ...saveSettingsHandler,
});
