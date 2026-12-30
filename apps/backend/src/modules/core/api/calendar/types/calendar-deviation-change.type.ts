// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'The result of adding or removing a calendar deviation.' })
export class CalendarDeviationChange {
  @Field(() => ID, { description: 'Deviation id.' }) id!: string;
}
