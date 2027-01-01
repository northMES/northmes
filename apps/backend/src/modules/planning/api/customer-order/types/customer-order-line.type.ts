// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, Int, ObjectType } from '@nestjs/graphql';
import type { StockUnitCode } from '@northmes/contracts';
import { StockUnit } from '../../../../core/public-api.ts';

@ObjectType({
  description: 'One customer order line with its total allocated across all supplying orders.',
})
export class CustomerOrderLine {
  @Field(() => ID, { description: 'Customer order line ID.' }) id!: string;
  @Field(() => Int, { description: 'Version including allocation changes.' }) version!: number;
  @Field(() => ID, { description: 'Company order header ID.' }) customerOrderId!: string;
  @Field(() => Int, { description: 'Line number within the customer order.' }) lineNumber!: number;
  @Field(() => ID, { description: 'Requested article ID.' }) articleId!: string;
  @Field(() => StockUnit, { description: 'Stock unit recorded when the article was selected.' })
  stockUnit!: StockUnitCode;
  @Field(() => String, { description: 'Ordered quantity in stock units, as decimal text.' })
  quantity!: string;
  @Field(() => String, {
    description: 'Quantity already supplied by active links, as decimal text.',
  })
  allocatedQuantity!: string;
  @Field(() => String, { description: 'Expected delivery date (YYYY-MM-DD).' })
  expectedDeliveryDate!: string;
  @Field(() => ID, { nullable: true, description: 'Delivering plant, or null for a company line.' })
  deliveringPlantId!: string | null;
}
