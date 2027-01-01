// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineCommandContract } from '@northmes/contracts';
import { z } from 'zod';

export const setProductionOrderDeadline = defineCommandContract({
  name: 'planning.setProductionOrderDeadline',
  description:
    'Replace or clear a plant-local deadline. Needs planning.productionOrder:read and planning.productionOrder:update at its plant.',
  target: 'existing',
  permission: 'planning.productionOrder:update',
  fields: z
    .object({
      deadlineDate: z
        .string()
        .refine(
          (value) => !value.startsWith('0000') && z.iso.date().safeParse(value).success,
          'Enter a valid date.',
        )
        .describe('Plant date as YYYY-MM-DD.')
        .optional(),
      deadlineTime: z
        .string()
        .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
        .describe('Plant time as HH:MM. Omit to use the plant deadline rule.')
        .optional(),
      clear: z
        .boolean()
        .describe('Remove the deadline. Omit both date and time when true.')
        .optional(),
    })
    .refine(
      ({ clear, deadlineDate, deadlineTime }) =>
        clear
          ? deadlineDate === undefined && deadlineTime === undefined
          : deadlineDate !== undefined,
      'Supply a date or clear the deadline.',
    ),
});
