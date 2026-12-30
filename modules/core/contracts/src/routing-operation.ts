// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineCommandContract, defineEventContract } from '@northmes/contracts';
import { z } from 'zod';

export const operationToolChanged = defineEventContract({
  name: 'core.operation_tool.changed',
  entity: 'core.operation_tool',
  version: 1,
  data: z.strictObject({}),
});

const count = z.string().regex(/^\d{1,12}(?:\.\d{1,6})?$/);
const positiveCount = count.refine((value) => /[1-9]/.test(value), 'Enter a positive count.');
const duration = z.object({
  value: z.number().nonnegative().max(1e300),
  unit: z.enum(['SECOND', 'MINUTE', 'HOUR']),
});

const cycleTime = z.object({
  value: z.number().min(1e-300).max(1e300),
  unit: z.enum(['SECOND', 'MINUTE', 'PIECES_PER_HOUR', 'PIECES_PER_MINUTE']),
});

export const addOperationEquipment = defineCommandContract({
  name: 'core.addOperationEquipment',
  description:
    'Allow a machine at this plant to run an operation. Needs core.routing:assignEquipment.',
  target: 'new',
  permission: 'core.routing:assignEquipment',
  fields: z.object({
    routingOperationId: z.uuid().describe('Operation of an assigned article.'),
    equipmentId: z.uuid().describe('Active machine at this plant.'),
    isDefault: z.boolean().describe('Choose this machine by default at this plant.').optional(),
    cycleTime: cycleTime.describe('Override the cycle time or production rate.').optional(),
    retoolTime: duration.describe('Override retool time.').optional(),
    piecesPerCycle: positiveCount.describe('Override pieces per cycle as decimal text.').optional(),
    cyclesPerPiece: positiveCount.describe('Override cycles per piece as decimal text.').optional(),
  }),
});

const toolOverride = positiveCount
  .describe('Pieces per cycle as decimal text. Omit to inherit.')
  .optional();
export const addOperationTool = defineCommandContract({
  name: 'core.addOperationTool',
  description:
    'Allow a tool for an operation at this plant. Needs core.routing:manage at the company and routing, article and tool read access.',
  target: 'new',
  permission: 'core.routing:manage',
  fields: z.object({
    routingOperationId: z.uuid().describe('Operation of an assigned article.'),
    toolId: z.uuid().describe('Active plant or company tool.'),
    piecesPerCycle: toolOverride,
  }),
});

export const updateOperationTool = defineCommandContract({
  name: 'core.updateOperationTool',
  description:
    'Replace the pieces per cycle override or omit it to inherit. Needs core.routing:manage at the company and routing, article and tool read access.',
  target: 'existing',
  permission: 'core.routing:manage',
  fields: z.object({ piecesPerCycle: toolOverride }),
});

export const removeOperationTool = defineCommandContract({
  name: 'core.removeOperationTool',
  description:
    'Remove a tool assignment at this plant, including an archived tool. Needs core.routing:manage at the company and routing, article and tool read access.',
  target: 'existing',
  permission: 'core.routing:manage',
  fields: z.object({}),
});

const operation = z.object({
  name: z.string().trim().min(1).max(200).describe('The operation name.'),
  cycleTime: cycleTime.describe('The entered time per cycle or production rate.'),
  retoolTime: duration.describe('Time to retool.').optional(),
  fixedTime: duration.describe('Fixed time per job.').optional(),
  leadTime: duration.describe('Time to wait before this operation.').optional(),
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
