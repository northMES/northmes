// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'A dated change to working time at the plant.' })
export class CalendarDeviation {
  @Field(() => ID, { description: 'Deviation id.' }) id!: string;
  @Field(() => String, { description: 'overtime or nonWorking.' }) kind!: string;
  @Field(() => String, { description: 'Inclusive plant-local start, YYYY-MM-DDTHH:mm.' })
  startsLocal!: string;
  @Field(() => String, { description: 'Exclusive plant-local end, YYYY-MM-DDTHH:mm.' })
  endsLocal!: string;
  @Field(() => String, { description: 'Reason for the deviation.' }) reason!: string;
  @Field(() => [ID], { description: 'Affected machines. An empty list means the whole plant.' })
  equipmentIds!: string[];
}
