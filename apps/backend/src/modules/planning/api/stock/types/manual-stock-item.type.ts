// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, GraphQLISODateTime, ID, Int, ObjectType } from '@nestjs/graphql';
import type { StockUnitCode } from '@northmes/contracts';
import { StockUnit } from '../../../../core/public-api.ts';

@ObjectType({ description: 'An eligible article and its latest physical count at one warehouse.' })
export class ManualStockItem {
  @Field(() => ID, { description: 'Assigned article ID.' }) articleId!: string;
  @Field(() => String, { description: 'Current article code.' }) articleCode!: string;
  @Field(() => String, { description: 'Current article name.' }) articleName!: string;
  @Field(() => ID, { description: 'Active warehouse ID.' }) warehouseId!: string;
  @Field(() => StockUnit, { description: 'Current article stock unit.' }) stockUnit!: StockUnitCode;
  @Field(() => Int, { description: 'Latest count version or zero before the first count.' })
  version!: number;
  @Field(() => String, {
    nullable: true,
    description: 'Six-place decimal count. Null before a count in the current unit.',
  })
  quantity!: string | null;
  @Field(() => GraphQLISODateTime, {
    nullable: true,
    description: 'Server time of the usable count, if known.',
  })
  countedAt!: Date | null;
  @Field(() => String, {
    nullable: true,
    description: 'manual for a usable count, otherwise null.',
  })
  source!: string | null;
}
