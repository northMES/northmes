// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, GraphQLISODateTime, ID, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'Current reservation of the whole production order.' })
export class OrderReservation {
  @Field(() => ID, { description: 'Identity of this reservation, stable across renewals.' })
  reservationId!: string;
  @Field(() => ID, { description: 'User holding the reservation.' }) holderId!: string;
  @Field(() => String, {
    nullable: true,
    description: 'Plant holder display name, when available. Needs planning.jobOrder:lock.',
  })
  holderName!: string | null;
  @Field(() => Boolean, { description: 'Whether this reservation belongs to the current user.' })
  mine!: boolean;
  @Field(() => GraphQLISODateTime, { description: 'When the current holder reserved the order.' })
  takenAt!: Date;
  @Field(() => GraphQLISODateTime, { description: 'When another planner can take the order.' })
  expiresAt!: Date;
}
