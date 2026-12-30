// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineCommandContract, defineEventContract } from '@northmes/contracts';
import { z } from 'zod';
import { createProductionOrder } from './create-production-order.ts';

const version = z
  .int32()
  .nonnegative()
  .describe('Last draft version seen by this tab, zero initially.');
export const draftMoves = z
  .array(
    z.strictObject({
      jobOrderId: z.uuid(),
      equipmentId: z.uuid(),
      toolId: z.uuid().nullish(),
      baseVersion: z.int32().positive(),
      setupStartAt: z.iso.datetime(),
    }),
  )
  .max(5000)
  .refine((rows) => new Set(rows.map((row) => row.jobOrderId.toLowerCase())).size === rows.length);
export const draftSplits = z
  .array(
    z.strictObject({
      jobOrderId: z.uuid(),
      baseVersion: z.int32().positive(),
      newJobOrderId: z.uuid(),
      quantity: createProductionOrder.fields.shape.quantity,
    }),
  )
  .max(5000);
export const breakSoftLock = defineCommandContract({
  name: 'planning.breakSoftLock',
  target: 'none',
  permission: 'planning.jobOrder:breakLock',
  description:
    'Transfer an active order reservation to your draft. Needs planning.jobOrder:breakLock and planning.jobOrder:lock.',
  fields: z.object({
    version,
    productionOrderId: z.uuid().describe('Reserved order.'),
    expectedHolderId: z.uuid().describe('Current holder, as shown on the board.'),
    expectedReservationId: z
      .uuid()
      .describe('Reservation observed before requesting the transfer.'),
    reason: z.string().trim().min(3).max(500).describe('Why the reservation must be transferred.'),
  }),
});
export const replaceDraft = defineCommandContract({
  name: 'planning.replaceDraft',
  target: 'none',
  permission: 'planning.jobOrder:lock',
  description:
    'Replace your own draft at this plant and reserve its orders. Needs planning.jobOrder:lock.',
  fields: z.object({
    version,
    splits: z
      .string()
      .max(1000000)
      .describe(
        'JSON array of jobOrderId, baseVersion, newJobOrderId and decimal quantity. Omit to keep splits or send [] to clear them.',
      )
      .optional(),
    moves: z
      .string()
      .max(1000000)
      .describe(
        'JSON array of jobOrderId, equipmentId, baseVersion, setupStartAt and optional toolId. Omit to keep the tool or pass null to clear it. An empty array discards all moves.',
      ),
  }),
});
export const draftChanged = defineEventContract({
  name: 'planning.draft.changed',
  entity: 'planning.draft',
  version: 1,
  data: z.object({ plantId: z.uuid() }),
});
export const jobSplit = defineEventContract({
  name: 'planning.job_order.split',
  entity: 'planning.job_order',
  version: 1,
  data: z.object({
    productionOrderId: z.uuid(),
    newJobOrderId: z.uuid(),
    quantity: createProductionOrder.fields.shape.quantity,
    remainingQuantity: createProductionOrder.fields.shape.quantity,
  }),
});
export const jobScheduled = defineEventContract({
  name: 'planning.job_order.scheduled',
  entity: 'planning.job_order',
  version: 1,
  data: z.object({
    productionOrderId: z.uuid(),
    equipmentId: z.uuid(),
    setupStartAt: z.iso.datetime(),
    runStartAt: z.iso.datetime(),
    endAt: z.iso.datetime(),
  }),
});
export const lockChanged = defineEventContract({
  name: 'planning.production_order.soft_lock_changed',
  entity: 'planning.production_order',
  version: 1,
  data: z.object({ held: z.boolean() }),
});
export const lockRenewed = defineEventContract({
  name: 'planning.production_order.soft_lock_renewed',
  entity: 'planning.production_order',
  version: 1,
  data: z.object({}),
});
export const commitScheduleChanges = defineCommandContract({
  name: 'planning.commitScheduleChanges',
  target: 'none',
  permission: 'planning.jobOrder:schedule',
  description:
    'Commit all moves and splits together. Needs planning.jobOrder:schedule, planning.jobOrder:lock and planning.productionOrder:read.',
  fields: z.object({
    version,
    expectedSplitCount: z
      .int32()
      .nonnegative()
      .max(5000)
      .describe('Number of splits reviewed at this draft version. Omit only for zero splits.')
      .optional(),
    review: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .describe('Review identifier returned with the conflicts being accepted.')
      .optional(),
    reason: z
      .string()
      .trim()
      .min(3)
      .max(500)
      .describe('Reason for accepting schedule conflicts.')
      .optional(),
  }),
  validatable: true,
  payload: z.object({
    plantId: z.uuid(),
    source: z.literal('draft'),
    splits: draftSplits,
    moves: z
      .array(
        draftMoves.element.extend({
          runStartAt: z.iso.datetime(),
          endAt: z.iso.datetime(),
        }),
      )
      .max(5000),
  }),
});
