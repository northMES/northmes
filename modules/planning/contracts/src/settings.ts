// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineCommandContract } from '@northmes/contracts';
import { z } from 'zod';

// shared-candidate #70: move the metadata check and cascade to the settings kit.
function defineSettings<T extends z.ZodRawShape>(fields: T) {
  for (const [key, field] of Object.entries(fields)) {
    const metadata = (field as z.ZodType).meta();
    if (!metadata?.label || !metadata.description)
      throw new Error(`Missing settings copy for ${key}`);
  }
  return z.strictObject(fields);
}

export const maxBlockFields = 4;
const boardField = z.union([
  z.enum([
    'operation',
    'article',
    'quantity',
    'machine',
    'setupStart',
    'runStart',
    'end',
    'setupAndRun',
    'orderDeadline',
    'lateBy',
    'freeFloat',
    'status',
    'customer',
    'priority',
  ]),
  z
    .string()
    .max(132)
    .regex(/^erp:\S(?:.*\S)?$/u)
    .refine((id) => !/\p{Cc}|\p{Cs}/u.test(id)),
  z
    .string()
    .max(133)
    .regex(/^slot:[\w-]+(?:\.[\w-]+)+$/),
]);
const unique = (ids: string[]) => new Set(ids).size === ids.length;

export const planningSettings = defineSettings({
  boardBlockFields: z.array(boardField).max(maxBlockFields).refine(unique).optional().meta({
    label: 'Block fields',
    description: 'Ordered fields after the job number on a block.',
  }),
  boardHoverFields: z.array(boardField).refine(unique).optional().meta({
    label: 'Hover fields',
    description: 'Ordered fields in the hover card and Details.',
  }),
  frozenHours: z.number().min(0).max(720).optional().meta({
    label: 'Frozen window',
    description: 'Elapsed hours in which jobs keep their machine and sequence.',
  }),
  deadlineRule: z
    .enum(['startOfDay', 'endOfShift'])
    .optional()
    .meta({ label: 'Deadline time', description: 'Time to use when a deadline has only a date.' }),
  leadTimeBasis: z
    .enum(['elapsed', 'working'])
    .optional()
    .meta({ label: 'Lead time counts', description: 'Count elapsed hours or only working hours.' }),
  planningFactorSource: z.enum(['oeeTarget', 'factor', 'none']).optional().meta({
    label: 'What divides run time',
    description: 'Use the operation OEE target, one factor or no divisor.',
  }),
  planningFactor: z.number().gt(0).max(2).optional().meta({
    label: 'Planning factor',
    description: 'Divisor when one factor applies to all operations.',
  }),
  retoolOverlapsLeadTime: z.boolean().optional().meta({
    label: 'Setup during lead time',
    description: 'Allow setup before the lead time ends.',
  }),
  toolOverridesCycleTime: z.boolean().optional().meta({
    label: 'Tool cycle time',
    description:
      'Tools can currently override only pieces per cycle. They cannot change seconds per cycle, even when this rule is enabled. This rule awaits product owner confirmation.',
  }),
  softLockIdleExpiry: z.int32().positive().max(86400).optional().meta({
    label: 'Lock expiry',
    description: 'Idle seconds before a planner loses a draft lock.',
  }),
  countPurchaseRequisitions: z
    .boolean()
    .optional()
    .meta({ label: 'Purchase requisitions', description: 'Count requisitions as incoming stock.' }),
});

type Settings = z.output<typeof planningSettings>;
const defaults = {
  boardBlockFields: ['article', 'quantity', 'end'],
  boardHoverFields: [
    'operation',
    'article',
    'quantity',
    'setupStart',
    'end',
    'machine',
    'orderDeadline',
    'status',
    'customer',
  ],
  planningFactorSource: 'oeeTarget',
  leadTimeBasis: 'elapsed',
  retoolOverlapsLeadTime: true,
  deadlineRule: 'startOfDay',
  toolOverridesCycleTime: false,
} as const satisfies Settings;

export function resolvePlanningSettings(company: Settings, plant: Settings) {
  const values = { ...defaults, ...company, ...plant };
  const sources: Partial<Record<keyof Settings, 'company' | 'plant' | 'default'>> = {};
  for (const key of planningSettings.keyof().options) {
    if (values[key] !== undefined)
      sources[key] =
        plant[key] !== undefined ? 'plant' : company[key] !== undefined ? 'company' : 'default';
  }
  return { values, sources };
}

export const saveSettings = defineCommandContract({
  name: 'planning.saveSettings',
  description:
    'Patch planning rules at the current plant or its company. Needs planning.settings:manage at that scope.',
  target: 'none',
  permission: 'planning.settings:manage',
  fields: z.object({
    company: z.boolean().describe('Change the company instead of the request plant.'),
    version: z
      .int32()
      .nonnegative()
      .describe('Current version at that scope, zero before the first change.'),
    changes: z
      .string()
      .max(4096)
      .describe('JSON object of changed rules. Null clears an override.'),
    reason: z.string().trim().min(1).max(500).describe('Why the rules changed.'),
  }),
});
