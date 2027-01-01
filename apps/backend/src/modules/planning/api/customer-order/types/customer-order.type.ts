// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'A customer order header shared by all plants of the company.' })
export class CustomerOrder {
  @Field(() => ID, { description: 'Customer order ID.' }) id!: string;
  @Field(() => Int, { description: 'Header version, independent of line versions.' })
  version!: number;
  @Field(() => String, { description: 'Order number unique in this company.' }) number!: string;
  @Field(() => ID, { description: 'Customer ID.' }) customerId!: string;
  @Field(() => String, { nullable: true, description: "Customer's reference." }) customerOwnNumber!:
    | string
    | null;
}
