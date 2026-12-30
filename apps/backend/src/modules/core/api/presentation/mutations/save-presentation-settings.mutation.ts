// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { savePresentationSettings } from '@northmes/core-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { savePresentationSettingsHandler } from '../../../core/commands/save-presentation-settings.handler.ts';
import { PresentationSettings } from '../types/presentation-settings.type.ts';

export const SavePresentationSettings = defineCommand(savePresentationSettings, {
  returns: () => PresentationSettings,
  plantFree: true,
  ...savePresentationSettingsHandler,
});
