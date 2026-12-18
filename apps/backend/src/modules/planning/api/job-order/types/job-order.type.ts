// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'A quantity of one released production order operation.' })
export class JobOrder {
  @Field(() => ID, { description: 'Stable job order id.' }) id!: string;
  @Field(() => Int, { description: 'Current job version.' }) version!: number;
  @Field(() => ID, { description: 'Production order id.' }) productionOrderId!: string;
  @Field(() => ID, { description: 'Operation copy made at release.' })
  productionOrderOperationId!: string;
  @Field(() => ID, { description: 'Original routing operation id.' }) sourceOperationId!: string;
  @Field(() => Int, { description: 'Original routing operation version at release.' })
  sourceOperationVersion!: number;
  @Field(() => String, { description: 'Order and operation number.' }) displayNumber!: string;
  @Field(() => String, { description: 'Operation name at release.' }) name!: string;
  @Field(() => String, { description: 'Quantity in stock units as decimal text.' })
  quantity!: string;
  @Field(() => String, { description: 'Production status, independent of placement.' })
  status!: string;
  @Field(() => ID, { nullable: true, description: 'Assigned machine, or null before placement.' })
  equipmentId!: string | null;
  cycleTimeS!: number;
}
