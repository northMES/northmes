// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Float, GraphQLISODateTime, ID, Int, ObjectType } from '@nestjs/graphql';
@ObjectType({ description: 'A move visible only to the planner who drafted it.' })
export class DraftChange {
  @Field(() => Float, { description: 'Setup work on the proposed machine, in seconds.' })
  plannedSetupS!: number;
  @Field(() => Int, { description: 'Run work on the proposed machine, in seconds.' })
  plannedRunS!: number;
  @Field(() => ID, { description: 'Job being moved.' }) jobOrderId!: string;
  @Field(() => String, {
    nullable: true,
    description: 'Order and operation number when the job still exists.',
  })
  displayNumber!: string | null;
  @Field(() => ID, { description: 'Order reserved by this change.' }) productionOrderId!: string;
  @Field(() => ID, { nullable: true, description: 'Selected tool, or null without a tool.' })
  toolId!: string | null;
  @Field(() => ID, { description: 'Target machine.' }) equipmentId!: string;
  @Field(() => Int, { description: 'Job version when drafted.' }) baseVersion!: number;
  @Field(() => String, { description: 'OK, LOCK_LOST, STALE, STARTED or ROW_GONE.' })
  status!: string;
  @Field(() => Boolean, { description: 'The operation has a hard lock.' })
  operationLocked!: boolean;
  @Field(() => String, {
    nullable: true,
    description: 'Visible current holder after a reservation transfer.',
  })
  holderName!: string | null;
  @Field(() => String, {
    nullable: true,
    description: 'Visible writer of the planning version that made the draft stale.',
  })
  changedByName!: string | null;
  @Field(() => Boolean, { description: 'Another planner currently reserves this order.' })
  heldByOther!: boolean;
  @Field(() => Boolean, {
    description: 'The recorded holder is the current planner, even after expiry.',
  })
  holderIsMe!: boolean;
  @Field(() => GraphQLISODateTime, { description: 'Setup start.' }) setupStartAt!: Date;
  @Field(() => GraphQLISODateTime, { description: 'Run start.' }) runStartAt!: Date;
  @Field(() => GraphQLISODateTime, { description: 'Exclusive end.' }) endAt!: Date;
  @Field(() => ID, { nullable: true, description: 'Lock holder.' }) holderId!: string | null;
  @Field(() => GraphQLISODateTime, { nullable: true, description: 'When the order was reserved.' })
  takenAt!: Date | null;
  @Field(() => GraphQLISODateTime, { nullable: true, description: 'Lock expiry.' })
  expiresAt!: Date | null;
}
