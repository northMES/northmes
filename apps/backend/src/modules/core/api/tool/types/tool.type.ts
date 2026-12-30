// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, GraphQLISODateTime, ID, Int, ObjectType } from '@nestjs/graphql';
import { Translation } from '@northmes/sdk/graphql';

@ObjectType('Tool', { description: 'A tool or mould at the company or at one plant.' })
export class Tool {
  @Field(() => ID, { description: "The tool's id." }) id!: string;
  @Field(() => String, {
    description: 'The code, unique among the tools of the company and the plant that see it.',
  })
  code!: string;
  @Field(() => String, { description: "The tool's name." }) name!: string;
  @Field(() => [Translation], {
    description: 'The translations of the name, in the order they were saved.',
  })
  translations!: Translation[];
  @Field(() => String, {
    description:
      'Where the tool sits: company, which every plant of the company sees, or plant, the plant it was created at.',
  })
  scope!: 'company' | 'plant';
  @Field(() => Int, {
    description:
      'Grows by one with every change to the tool; an update sends it as expectedVersion.',
  })
  version!: number;
  @Field(() => GraphQLISODateTime, {
    nullable: true,
    description:
      'When the tool was archived, or null while it is active. An archived tool is hidden from coreTools unless includeArchived is true, and keeps its code.',
  })
  archivedAt!: Date | null;
  @Field(() => GraphQLISODateTime, {
    description: 'When the tool last changed, its creation included.',
  })
  updatedAt!: Date;
}
