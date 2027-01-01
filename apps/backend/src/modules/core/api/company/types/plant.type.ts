// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, Int, ObjectType } from '@nestjs/graphql';

/** A site of a company where production happens (GLOSSARY.md), at a plant node (ADR 0007). */
@ObjectType('Plant', { description: 'One production site of a company.' })
export class Plant {
  @Field(() => ID, { description: "The plant's id, the id of its node in the scope tree." })
  id!: string;
  @Field(() => Int, { description: 'Plant name version for coreRenamePlant.' }) version!: number;
  @Field(() => String, {
    description:
      "The plant's URL segment, unique within its company. Use companySlug/plantSlug in x-northmes-plant.",
  })
  slug!: string;
  @Field(() => String, { description: "The plant's name." }) name!: string;
}
