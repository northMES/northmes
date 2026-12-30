// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Float, GraphQLISODateTime, ID, ObjectType } from '@nestjs/graphql';
import { OperationTimes } from './operation-times.type.ts';

@ObjectType({
  description:
    'Deadline comparison for the complete committed order, independent of the visible dates.',
})
export class OrderLateFacts {
  productionOrderId!: string;
  @Field(() => Boolean, { description: 'Whether a live planner lock covers this order.' })
  softLocked!: boolean;
  @Field(() => [ID], { description: 'Started, paused and finished jobs that cannot move.' })
  fixedJobOrderIds!: string[];
  @Field(() => [ID], { description: 'Non-cancelled jobs on hard-locked operations.' })
  hardLockedJobOrderIds!: string[];
  @Field(() => [OperationTimes], { description: 'Saved run times in operation sequence.' })
  operationTimes!: OperationTimes[];
  @Field(() => GraphQLISODateTime, { description: 'Time at which the server read the plan.' })
  asOf!: Date;
  @Field(() => String, {
    description: 'Explicit order time (explicit) or the plant rule (startOfDay or endOfShift).',
  })
  deadlineRule!: string;
  @Field(() => GraphQLISODateTime, {
    nullable: true,
    description: 'Deadline in the plant time zone, or null if unresolved.',
  })
  deadlineAt!: Date | null;
  @Field(() => GraphQLISODateTime, {
    nullable: true,
    description: 'Latest committed end, or null until all jobs are placed.',
  })
  plannedEndAt!: Date | null;
  @Field(() => Boolean, {
    nullable: true,
    description: 'Whether the planned end exceeds the deadline, if both are known.',
  })
  late!: boolean | null;
  @Field(() => Float, {
    nullable: true,
    description: 'Elapsed seconds late, zero if on time, null without a comparison.',
  })
  delayS!: number | null;
  @Field(() => Float, {
    nullable: true,
    description: 'Elapsed seconds from planned end to deadline. Negative when late.',
  })
  slackS!: number | null;
  @Field(() => Boolean, {
    nullable: true,
    description: 'Whether planning fell back to forward scheduling. Null without a complete plan.',
  })
  forwardFallback!: boolean | null;
}
