// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'The calendar choice of a machine.' })
export class EquipmentCalendar {
  @Field(() => ID, { description: 'Machine id.' }) id!: string;
  @Field(() => ID, {
    nullable: true,
    description: 'Calendar override, or null for the plant default.',
  })
  calendarId!: string | null;
  @Field(() => Int, { description: 'Machine version after the change.' }) version!: number;
}
