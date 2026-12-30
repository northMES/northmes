// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'The clock shared by the plant calendars.' })
export class PlantClock {
  @Field(() => String, { description: 'The plant IANA time zone.' }) timeZone!: string;
  @Field(() => String, { description: 'Local production day start, HH:mm.' })
  productionDayStart!: string;
}
