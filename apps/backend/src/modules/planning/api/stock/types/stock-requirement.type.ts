// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, GraphQLISODateTime, ID, ObjectType } from '@nestjs/graphql';
import type { StockUnitCode } from '@northmes/contracts';
import { StockUnit } from '../../../../core/public-api.ts';

@ObjectType({
  description:
    'A projected material requirement on an unstarted operation. No issue or reservation is implied.',
})
export class StockRequirement {
  @Field(() => ID, { description: 'Active material line ID.' }) id!: string;
  @Field(() => ID, { description: 'Released production order ID.' }) orderId!: string;
  @Field(() => String, { description: 'Production order number.' }) orderNumber!: string;
  @Field(() => ID, { description: 'Consuming operation ID.' }) operationId!: string;
  @Field(() => String, { description: 'Operation display number.' }) operationNumber!: string;
  @Field(() => String, {
    description: 'Total required quantity as decimal text with six fractional digits.',
  })
  quantity!: string;
  @Field(() => StockUnit, {
    nullable: true,
    description: 'Unit recorded on the material. Null for older lines without a confirmed unit.',
  })
  stockUnit!: StockUnitCode | null;
  @Field(() => GraphQLISODateTime, {
    nullable: true,
    description: 'Earliest committed setup start, or null until all jobs are placed.',
  })
  requiredAt!: Date | null;
}
