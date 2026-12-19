// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, Int, ObjectType } from '@nestjs/graphql';
import { CalendarVersion } from './calendar-version.type.ts';

@ObjectType({ description: 'A working-time calendar of the request plant.' })
export class Calendar {
  @Field(() => ID, { description: 'The calendar id.' }) id!: string;
  @Field(() => String, { description: 'The calendar name.' }) name!: string;
  @Field(() => Boolean, { description: 'Machines without an override use this calendar.' })
  isDefault!: boolean;
  @Field(() => String, { description: 'The plant IANA time zone.' }) timeZone!: string;
  @Field(() => String, { description: 'Local production day start, HH:mm.' })
  productionDayStart!: string;
  @Field(() => Int, { description: 'The plant revision after the last calendar change.' })
  revision!: number;
  @Field(() => [CalendarVersion], { description: 'Versions in effective date order.' })
  versions!: CalendarVersion[];
}
