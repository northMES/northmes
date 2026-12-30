// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineCommandContract } from '@northmes/contracts';
import { z } from 'zod';

export const linkChildProductionOrder = defineCommandContract({
  name: 'planning.linkChildProductionOrder',
  description:
    'Set or clear the parent of an order. Needs planning.productionOrder:read and planning.productionOrder:update at its plant.',
  target: 'existing',
  permission: 'planning.productionOrder:update',
  fields: z
    .object({
      parentOrderId: z.uuid().describe('Parent production order at the same plant.').optional(),
      clear: z.boolean().describe('Remove the link. Omit parentOrderId when true.').optional(),
    })
    .refine(
      ({ clear, parentOrderId }) =>
        clear ? parentOrderId === undefined : parentOrderId !== undefined,
      'Choose a parent or clear the link.',
    ),
});
