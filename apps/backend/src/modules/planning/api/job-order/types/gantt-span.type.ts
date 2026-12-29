// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, GraphQLISODateTime, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'The span of the placed jobs for one production order.' })
export class GanttSpan {
  @Field(() => GraphQLISODateTime, { description: 'First setup start.' }) setupStartAt!: Date;
  @Field(() => GraphQLISODateTime, { description: 'Last exclusive end.' }) endAt!: Date;
}
