// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'The version of a released operation after a material change.' })
export class MaterialRevision {
  @Field(() => ID, { description: 'Released operation ID.' }) id!: string;
  @Field(() => Int, { description: 'Operation version required for the next change.' })
  version!: number;
}
