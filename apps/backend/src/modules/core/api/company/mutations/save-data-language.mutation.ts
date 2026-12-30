// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { saveDataLanguage } from '@northmes/core-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { saveDataLanguageHandler } from '../../../core/commands/save-data-language.handler.ts';
import { DataLanguageSettings } from '../types/data-language-settings.type.ts';

export const SaveDataLanguage = defineCommand(saveDataLanguage, {
  returns: () => DataLanguageSettings,
  plantFree: true,
  ...saveDataLanguageHandler,
});
