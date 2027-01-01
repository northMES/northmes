// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType({
  description:
    'Active supply from one production order to one customer order line at the request plant.',
})
export class ProductionOrderDemand {
  @Field(() => ID, { description: 'Demand ID.' }) id!: string;
  @Field(() => Int, { description: 'Link version.' }) version!: number;
  @Field(() => ID, { description: 'Supplying production order ID.' }) productionOrderId!: string;
  @Field(() => String, { description: 'Supplying order number.' }) productionOrderNumber!: string;
  @Field(() => Int, { description: 'Current supplying order version.' })
  productionOrderVersion!: number;
  @Field(() => ID, { description: 'Customer order line ID.' }) customerOrderLineId!: string;
  @Field(() => Int, { description: 'Current version of the line.' }) lineVersion!: number;
  @Field(() => Int, { description: 'Customer order line number.' }) lineNumber!: number;
  @Field(() => ID, { description: 'Customer order ID.' }) customerOrderId!: string;
  @Field(() => String, { description: 'Customer order number.' }) customerOrderNumber!: string;
  @Field(() => ID, { description: 'Customer ID.' }) customerId!: string;
  @Field(() => ID, { description: 'Article ID.' }) articleId!: string;
  @Field(() => String, { description: 'Quantity allocated in stock units, as decimal text.' })
  quantity!: string;
}
