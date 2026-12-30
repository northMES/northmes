// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineCommandContract, defineSettings, resolveSettings } from '@northmes/contracts';
import {
  DEFAULT_PRESENTATION,
  dateFormat,
  hourCycle,
  numberFormat,
} from '@northmes/contracts/format';
import { z } from 'zod';
import { settingsCompanyId } from './role.ts';

export const presentationSettings = defineSettings({
  dateFormat: dateFormat.optional().meta({
    label: 'Date format',
    description: 'Order and separators for numeric dates.',
  }),
  hourCycle: hourCycle.optional().meta({
    label: 'Clock',
    description: 'Show time on a 12-hour or 24-hour clock.',
  }),
  numberFormat: numberFormat.optional().meta({
    label: 'Number format',
    description: 'Grouping and decimal separators for quantities and measurements.',
  }),
});

type Settings = z.output<typeof presentationSettings>;
export function resolvePresentationSettings(company: Settings, plant: Settings) {
  return resolveSettings(presentationSettings, DEFAULT_PRESENTATION, company, plant);
}

export const savePresentationSettings = defineCommandContract({
  name: 'core.savePresentationSettings',
  description:
    'Change date, clock and number formats. Needs core.settings:manage at the selected scope.',
  target: 'none',
  permission: 'core.settings:manage',
  fields: z.object({
    companyId: settingsCompanyId,
    company: z.boolean().describe('Change the company defaults instead of the request plant.'),
    version: z.int32().nonnegative().describe('Current version at that scope, initially zero.'),
    changes: z
      .string()
      .max(1024)
      .describe('JSON object of changed formats. Null clears an override.'),
    reason: z.string().trim().min(1).max(500).describe('Why the formats changed.'),
  }),
});
