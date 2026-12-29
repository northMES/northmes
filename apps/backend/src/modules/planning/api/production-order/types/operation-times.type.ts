// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Float, Int, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'Working time saved for one released operation.' })
export class OperationTimes {
  @Field(() => Int, { description: 'Operation sequence at release.' }) sequence!: number;
  @Field(() => Float, {
    nullable: true,
    description: 'Total run seconds of the operation, null before every job is placed.',
  })
  plannedRunS!: number | null;
}
