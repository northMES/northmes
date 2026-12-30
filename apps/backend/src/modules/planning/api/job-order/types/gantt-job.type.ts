// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Float, ID, ObjectType, PickType } from '@nestjs/graphql';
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

@ObjectType({ description: 'An active tool for a released operation at this plant.' })
export class GanttTool {
  @Field(() => ID, { description: 'Source operation.' }) routingOperationId!: string;
  @Field(() => ID, { description: 'Tool identifier.' }) toolId!: string;
  @Field(() => String, { description: 'Tool code.' }) code!: string;
  @Field(() => String, { description: 'Tool name.' }) name!: string;
  @Field(() => String, { nullable: true, description: 'Pieces per cycle, or null to inherit.' })
  piecesPerCycle!: string | null;
}
