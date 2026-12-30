// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Float, ObjectType, PickType } from '@nestjs/graphql';
import { JobOrder } from './job-order.type.ts';

@ObjectType({ description: 'A released job on an order row. Placement times load by time chunk.' })
export class GanttJob extends PickType(JobOrder, [
  'id',
  'version',
  'productionOrderId',
  'sourceOperationId',
  'sequence',
  'displayNumber',
  'name',
  'quantity',
  'status',
  'equipmentId',
  'toolId',
  'frozenRates',
  'plannedSetupS',
  'plannedRunS',
  'cycleTimeEntry',
  'retoolTimeEntry',
  'fixedTimeEntry',
  'leadTimeEntry',
] as const) {
  @Field(() => Float, { description: 'Base cycle time in seconds at release.' }) cycleTime!: number;
  productionOrderOperationId!: string;
}
