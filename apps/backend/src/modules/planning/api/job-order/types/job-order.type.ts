// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Float, GraphQLISODateTime, ID, Int, ObjectType } from '@nestjs/graphql';
import { CycleTimeEntry, DurationEntry } from '../../../../core/public-api.ts';
import { FrozenRates } from './frozen-rates.type.ts';

@ObjectType({ description: 'A quantity of one released production order operation.' })
export class JobOrder {
  @Field(() => String, {
    nullable: true,
    description:
      'Plant time zone used by a START_DAY sort. Needs core.calendar:read. Null for other sorts.',
  })
  startDayTimeZone?: string | null;
  @Field(() => Int, {
    nullable: true,
    description:
      'Matching jobs before paging when ordered first by EQUIPMENT (needs core.equipment:read) or START_DAY (needs core.calendar:read).',
  })
  groupCount?: number | null;
  @Field(() => String, {
    nullable: true,
    description:
      'OK, STALE, LOCK_LOST, STARTED or ROW_GONE for a private move or split. Null for saved jobs.',
  })
  draftStatus?: string | null;
  @Field(() => String, {
    nullable: true,
    description: 'Quantity the signed-in planner proposes for a new job, or null.',
  })
  draftSplitQuantity?: string | null;
  @Field(() => FrozenRates, {
    nullable: true,
    description: 'Rates saved on the job, or null before placement.',
  })
  frozenRates!: FrozenRates | null;
  @Field(() => Float, {
    nullable: true,
    description: 'Saved setup in working seconds, excluding closures.',
  })
  plannedSetupS!: number | null;
  @Field(() => Int, {
    nullable: true,
    description: 'Saved run time in working seconds, excluding closures.',
  })
  plannedRunS!: number | null;
  @Field(() => Int, { description: 'Operation sequence at release.' }) sequence!: number;
  @Field(() => GraphQLISODateTime, {
    nullable: true,
    description: 'Setup start, or null before placement.',
  })
  setupStartAt!: Date | null;
  @Field(() => GraphQLISODateTime, {
    nullable: true,
    description: 'Run start, or null before placement.',
  })
  runStartAt!: Date | null;
  @Field(() => GraphQLISODateTime, {
    nullable: true,
    description: 'Exclusive end, or null before placement.',
  })
  endAt!: Date | null;
  @Field(() => ID, { description: 'Stable job order id.' }) id!: string;
  @Field(() => Int, { description: 'Current job version.' }) version!: number;
  @Field(() => ID, { description: 'Production order id.' }) productionOrderId!: string;
  @Field(() => ID, { description: 'Operation copy made at release.' })
  productionOrderOperationId!: string;
  @Field(() => ID, { description: 'Original routing operation id.' }) sourceOperationId!: string;
  @Field(() => Int, { description: 'Original routing operation version at release.' })
  sourceOperationVersion!: number;
  @Field(() => String, { description: 'Order and operation number.' }) displayNumber!: string;
  @Field(() => String, { description: 'Operation name at release.' }) name!: string;
  @Field(() => String, { description: 'Quantity in stock units as decimal text.' })
  quantity!: string;
  @Field(() => String, { description: 'Production status, independent of placement.' })
  status!: string;
  @Field(() => String, {
    description: 'Operation status. An unplaced operation starts registered.',
  })
  operationStatus!: string;
  @Field(() => CycleTimeEntry, { description: 'Cycle rate as entered at release.' })
  cycleTimeEntry!: CycleTimeEntry;
  @Field(() => DurationEntry, { nullable: true, description: 'Retool time as entered at release.' })
  retoolTimeEntry!: DurationEntry | null;
  @Field(() => DurationEntry, { nullable: true, description: 'Fixed time as entered at release.' })
  fixedTimeEntry!: DurationEntry | null;
  @Field(() => DurationEntry, { nullable: true, description: 'Lead time as entered at release.' })
  leadTimeEntry!: DurationEntry | null;
  @Field(() => ID, { nullable: true, description: 'Selected tool, or null without a tool.' })
  toolId!: string | null;
  @Field(() => ID, { nullable: true, description: 'Assigned machine, or null before placement.' })
  equipmentId!: string | null;
  cycleTimeS!: number;
}
