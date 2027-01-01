// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineCommandContract } from '@northmes/contracts';
import { z } from 'zod';

/**
 * The words reserved for both segments of a plant address (`/$company/$plant`),
 * and these are the server's paths (ADR 0064), the shared files of plugin screens (ADR 0075), the
 * station mount, the word of the settings area, the former admin mount (ADR 0066) and the web's
 * sign-in page.
 */
export const reservedPlantSlugs: ReadonlySet<string> = new Set([
  'api',
  'graphql',
  'mcp',
  'health',
  'modules',
  'assets',
  'shared',
  'station',
  'settings',
  'admin',
  'sign-in',
]);

/**
 * A plant's slug, the plant's name in the URL and in the x-northmes-plant header (ADR 0007): lower
 * case letters and digits in words joined by single hyphens, at most 40 characters, unique per
 * company (ADR 0066), and none of the reserved words.
 */
export const plantSlug = z
  .string()
  .max(40, 'A plant slug can be 1 to 40 characters.')
  .regex(
    /^[a-z0-9]+(-[a-z0-9]+)*$/,
    'Use lower-case letters and digits, with single hyphens between words.',
  )
  .refine((slug) => !reservedPlantSlugs.has(slug), {
    error: (issue) => `${String(issue.input)} is reserved for the web's own pages.`,
  });

const plantName = z.string().trim().min(1, 'Enter a plant name.').max(80).describe('Plant name.');

export const renamePlant = defineCommandContract({
  name: 'core.renamePlant',
  description: 'Rename the selected plant. Needs core.plant:update at that plant.',
  target: 'existing',
  permission: 'core.plant:update',
  fields: z.object({ name: plantName }),
});

export const createPlant = defineCommandContract({
  name: 'core.createPlant',
  description: 'Create a plant without a plant header. Needs core.plant:create at the company.',
  target: 'new',
  permission: 'core.plant:create',
  fields: z.object({
    companyId: z.uuid().describe('Company that owns the new plant.'),
    name: plantName,
    slug: plantSlug.describe('Plant URL segment, unique within the company.'),
    timeZone: z.string().min(1).max(100).describe('IANA zone from corePlantTimeZones.'),
    productionDayStart: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .describe('Local production day start, HH:mm.'),
  }),
});
