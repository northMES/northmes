// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Float, ObjectType } from '@nestjs/graphql';
import { OperationTimes } from './operation-times.type.ts';

@ObjectType({ description: 'Saved run and wait in working seconds for one operation.' })
export class OperationTiming extends OperationTimes {
  @Field(() => Float, {
    nullable: true,
    description:
      'Working seconds from earliest allowed setup to saved setup, summed across jobs. Null when unknown.',
  })
  waitWorkingS!: number | null;
}
