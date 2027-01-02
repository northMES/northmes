// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, GraphQLISODateTime, ID, Int, ObjectType } from '@nestjs/graphql';
import type { StockUnitCode } from '@northmes/contracts';
import { StockUnit } from '../../../../core/public-api.ts';

@ObjectType({ description: 'An immutable manual observation of stock at one warehouse.' })
export class StockCount {
  @Field(() => ID, { description: 'Observation ID.' }) id!: string;
  @Field(() => ID, { description: 'Counted article ID.' }) articleId!: string;
  @Field(() => ID, { description: 'Warehouse ID.' }) warehouseId!: string;
  @Field(() => Int, { description: 'Revision for this article and warehouse at this plant.' })
  version!: number;
  @Field(() => String, {
    description: 'Physical count as decimal text with six fractional digits.',
  })
  quantity!: string;
  @Field(() => StockUnit, { description: 'Stock unit at count time.' }) stockUnit!: StockUnitCode;
  @Field(() => GraphQLISODateTime, { description: 'Server time of the count.' }) countedAt!: Date;
  @Field(() => String, { description: 'Reason supplied by the counter.' }) reason!: string;
  @Field(() => String, { description: 'Always manual.' }) source!: string;
}
