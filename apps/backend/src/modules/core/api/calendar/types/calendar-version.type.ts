// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'A shift pattern in effect from a local date until the next version.' })
export class CalendarVersion {
  @Field(() => ID, { description: 'The version id.' }) id!: string;
  @Field(() => ID, { description: 'The calendar this version belongs to.' }) calendarId!: string;
  @Field(() => Int, { description: 'Send this as expectedVersion when editing.' }) version!: number;
  @Field(() => String, { description: 'First shift start date, YYYY-MM-DD.' })
  effectiveFrom!: string;
  @Field(() => String, { description: 'Monday of the first week, YYYY-MM-DD.' })
  cycleAnchor!: string;
  @Field(() => String, { description: 'anchored or isoParity.' }) weekRule!: string;
  @Field(() => String, {
    description: 'JSON weeks of shifts and breaks, in the same format as the create input.',
  })
  weeksJson!: string;
  @Field(() => Boolean, { description: 'True once the local effective date has arrived.' })
  frozen!: boolean;
}
