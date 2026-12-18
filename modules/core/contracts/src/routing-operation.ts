// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineCommandContract } from '@northmes/contracts';
import { z } from 'zod';

const count = z.string().regex(/^\d{1,12}(?:\.\d{1,6})?$/);
const positiveCount = count.refine((value) => /[1-9]/.test(value), 'Enter a positive count.');
const seconds = z.string().regex(/^\d{1,12}(?:\.\d{1,9})?$/);

const operation = z.object({
  name: z.string().trim().min(1).max(200).describe('The operation name.'),
  cycleTimeEntryValue: z.number().min(1e-300).max(1e300).describe('The entered time or rate.'),
  cycleTimeEntryUnit: z
    .enum(['SECOND', 'MINUTE', 'PIECES_PER_HOUR', 'PIECES_PER_MINUTE'])
    .describe('The unit of the entered time or rate.'),
  retoolTimeS: seconds.describe('Retool seconds as decimal text.').optional(),
  fixedTimeS: seconds.describe('Fixed seconds per job as decimal text.').optional(),
  leadTimeS: seconds.describe('Waiting seconds before this operation as decimal text.').optional(),
  oeeTargetRatio: z
    .string()
    .regex(/^(?:0\.\d{1,9}|1(?:\.0{1,9})?)$/)
    .refine((value) => Number(value) > 0)
    .describe('OEE target as a decimal fraction above zero and at most one.')
    .optional(),
  piecesPerCycle: positiveCount.describe('Pieces per cycle as decimal text.').optional(),
  cyclesPerPiece: positiveCount.describe('Cycles per piece as decimal text.').optional(),
  sendAheadQuantity: count
    .describe('Quantity to complete before the next operation can start.')
    .optional(),
});

export const createRoutingOperation = defineCommandContract({
  name: 'core.createRoutingOperation',
  description:
    'Add an operation to the shared routing of an article assigned to this plant. Needs core.routing:manage at the company.',
  target: 'new',
  fields: operation.extend({
    articleId: z.uuid().describe('The article to make.'),
    operationNumber: z.int32().min(1).describe('The operation number within the routing.'),
  }),
  permission: 'core.routing:manage',
});

export const updateRoutingOperation = defineCommandContract({
  name: 'core.updateRoutingOperation',
  description:
    'Change a shared operation at its expected version. Send the time and unit together. Omitted overrides keep their values. Needs core.routing:manage at the company.',
  target: 'existing',
  fields: operation.extend({
    name: operation.shape.name.optional(),
    clearOeeTarget: z.boolean().describe('Clear the OEE target to inherit it again.').optional(),
  }),
  permission: 'core.routing:manage',
});
