// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'The active routing of an article assigned to this plant.' })
export class Routing {
  @Field(() => ID, { description: 'Register key, the article id.' }) id!: string;
  @Field(() => ID, { description: 'Article to make.' }) articleId!: string;
  @Field(() => String, { description: 'Article code.' }) articleNumber!: string;
  @Field(() => String, { description: 'Article name.' }) articleName!: string;
  @Field(() => Int, { description: 'Number of operations in this routing.' })
  operationCount!: number;
}
