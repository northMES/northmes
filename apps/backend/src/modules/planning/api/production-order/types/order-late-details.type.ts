// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Float, ObjectType } from '@nestjs/graphql';
import { OperationTimes } from './operation-times.type.ts';
import { OrderLateFacts } from './order-late-facts.type.ts';

@ObjectType({ description: 'Saved run and wait in working seconds for one operation.' })
class OperationTiming extends OperationTimes {
  @Field(() => Float, {
    nullable: true,
    description:
      'Working seconds from earliest allowed setup to saved setup, summed across jobs. Null when unknown.',
  })
  waitWorkingS!: number | null;
}

@ObjectType({ description: 'One consistent snapshot of a saved order and its operation timings.' })
export class OrderLateDetails {
  @Field(() => OrderLateFacts, {
    description:
      'Deadline comparison, fixed jobs, reservation and confirmed conflicts at the time of this read.',
  })
  facts!: OrderLateFacts;

  @Field(() => [OperationTiming], { description: 'Wait and run totals by operation sequence.' })
  operations!: OperationTiming[];
}
