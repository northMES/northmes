// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, ObjectType } from '@nestjs/graphql';
import type { StockUnitCode } from '@northmes/contracts';
import { StockUnit } from '../../../../core/public-api.ts';

@ObjectType({ description: 'A consumed article on a released operation.' })
export class OrderMaterial {
  @Field(() => String, { nullable: true, description: 'Article code when visible.' }) articleCode!:
    | string
    | null;
  @Field(() => String, { nullable: true, description: 'Warehouse code while mapped to the plant.' })
  warehouseCode!: string | null;
  @Field(() => ID, { description: 'Material line ID.' }) id!: string;
  @Field(() => ID, { description: 'Consumed article ID.' }) articleId!: string;
  @Field(() => ID, { description: 'Source warehouse ID.' }) sourceWarehouseId!: string;
  @Field(() => String, { description: 'Total quantity for the order with six decimal places.' })
  quantity!: string;
  @Field(() => StockUnit, {
    nullable: true,
    description:
      'Unit captured for this material quantity. Null for older lines without a recorded unit.',
  })
  stockUnit!: StockUnitCode | null;
  @Field(() => String, { nullable: true, description: 'Material instructions.' }) note!:
    | string
    | null;
}
