// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Int, ObjectType } from '@nestjs/graphql';

@ObjectType('JobOrderFacet', { description: 'One job filter choice counted across all pages.' })
export class JobOrderFacet {
  @Field(() => String, { description: 'Machine ID, none for unplaced, status or article ID.' })
  value!: string;
  @Field(() => Int, { description: 'Jobs matching the other filters.' })
  count!: number;
  @Field(() => String, { nullable: true, description: 'Article code when visible.' })
  code!: string | null;
}
