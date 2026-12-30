// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineCommandContract, defineEventContract } from '@northmes/contracts';
import { z } from 'zod';

export const setOperationLocked = defineCommandContract({
  name: 'planning.setOperationLocked',
  target: 'none',
  permission: 'planning.jobOrder:lock',
  description:
    'Set the hard lock on a released operation. Needs planning.jobOrder:lock and planning.productionOrder:read.',
  fields: z.object({
    operationId: z.uuid().describe('Operation ID on the released order.'),
    locked: z.boolean().describe('True to prevent moves, false to unlock.'),
    expectedVersion: z.int32().min(1).describe('Last observed operation version.'),
  }),
});

export const jobLockChanged = defineEventContract({
  name: 'planning.job_order.lock_changed',
  entity: 'planning.job_order',
  version: 1,
  data: z.object({
    productionOrderId: z.uuid(),
    operationId: z.uuid(),
    operationVersion: z.int32().min(1),
    locked: z.boolean(),
  }),
});
