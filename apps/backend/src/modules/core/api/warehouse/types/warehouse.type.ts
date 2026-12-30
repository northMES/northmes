// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, GraphQLISODateTime, ID, Int, ObjectType } from '@nestjs/graphql';
import { Translation } from '@northmes/sdk/graphql';

@ObjectType('Warehouse', {
  description:
    'A company warehouse mapped to one plant. A plant request sees only warehouses mapped to that plant.',
})
export class Warehouse {
  @Field(() => ID, { description: "The warehouse's id." }) id!: string;
  @Field(() => String, {
    description: 'The code, unique in the company.',
  })
  code!: string;
  @Field(() => String, { description: "The warehouse's name." }) name!: string;
  @Field(() => [Translation], {
    description: 'The translations of the name, in the order they were saved.',
  })
  translations!: Translation[];
  @Field(() => ID, { description: 'The plant this warehouse serves.' }) plantId!: string;
  @Field(() => Int, {
    description:
      'Grows by one with every change to the warehouse; an update sends it as expectedVersion.',
  })
  version!: number;
  @Field(() => GraphQLISODateTime, {
    nullable: true,
    description:
      'When the warehouse was archived, or null while it is active. An archived warehouse is hidden from coreWarehouses unless includeArchived is true, and keeps its code.',
  })
  archivedAt!: Date | null;
  @Field(() => GraphQLISODateTime, {
    description: 'When the warehouse last changed, its creation included.',
  })
  updatedAt!: Date;
}
