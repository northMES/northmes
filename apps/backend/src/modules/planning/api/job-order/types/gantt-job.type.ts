// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'A released job on an order row. Placement times load by time chunk.' })
export class GanttJob {
  @Field(() => ID, { description: 'Stable job order ID.' }) id!: string;
  @Field(() => Int, { description: 'Current job version.' }) version!: number;
  @Field(() => ID, { description: 'Production order ID.' }) productionOrderId!: string;
  @Field(() => Int, { description: 'Operation sequence at release.' }) sequence!: number;
  @Field(() => String, { description: 'Order and operation number.' }) displayNumber!: string;
  @Field(() => String, { description: 'Operation name at release.' }) name!: string;
  @Field(() => String, { description: 'Quantity in stock units as decimal text.' })
  quantity!: string;
  @Field(() => String, { description: 'Production status.' }) status!: string;
  @Field(() => ID, { nullable: true, description: 'Assigned machine, or null before placement.' })
  equipmentId!: string | null;
}
