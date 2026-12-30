// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, GraphQLISODateTime, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'One uninterrupted interval of working time.' })
export class AvailabilityWindow {
  @Field(() => GraphQLISODateTime, { description: 'Inclusive start instant.' }) from!: Date;
  @Field(() => GraphQLISODateTime, { description: 'Exclusive end instant.' }) to!: Date;
}
