// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineCommandContract, defineSettings, translation } from '@northmes/contracts';
import { z } from 'zod';

export const dataLanguageSettings = defineSettings({
  dataLanguage: translation.shape.locale.optional().meta({
    label: 'Data language',
    description: 'BCP 47 language tag for untranslated master data, such as sv or en-GB.',
  }),
});

export const saveDataLanguage = defineCommandContract({
  name: 'core.saveDataLanguage',
  description: 'Set or clear the data language. Needs core.settings:manage at the company.',
  target: 'none',
  permission: 'core.settings:manage',
  fields: z.object({
    companyId: z.uuid().describe('The company that owns the master data.'),
    dataLanguage: dataLanguageSettings.shape.dataLanguage.describe(
      'BCP 47 tag. Omit or send null to clear.',
    ),
    version: z.int32().nonnegative().describe('Current settings version, initially zero.'),
    reason: z.string().trim().min(1).max(500).describe('Why the data language changed.'),
  }),
});
