// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Float, GraphQLISODateTime, ID, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'Saved workload of one machine in a half-open interval.' })
export class WorkloadBucket {
  @Field(() => ID, { description: 'Machine ID.' }) equipmentId!: string;
  @Field(() => String, { description: 'Machine code.' }) equipment!: string;
  @Field(() => String, { description: 'Bucket in plant time.' }) label!: string;
  @Field(() => GraphQLISODateTime, { description: 'Inclusive start.' }) from!: Date;
  @Field(() => GraphQLISODateTime, { description: 'Exclusive end.' }) to!: Date;
  @Field(() => Float, { description: 'Working seconds.' }) availableS!: number;
  @Field(() => Float, { description: 'Setup and run seconds.' }) loadedS!: number;
  @Field(() => Float, { description: 'Setup seconds.' }) setupS!: number;
  @Field(() => Float, { description: 'Run seconds.' }) runS!: number;
  @Field(() => Float, { description: 'Unused working seconds.' }) freeS!: number;
  @Field(() => Float, {
    nullable: true,
    description: 'Load per thousand working seconds, null when closed.',
  })
  utilizationPermille!: number | null;
  @Field(() => Float, { description: 'Excess seconds including work in closed time.' })
  overloadS!: number;
}
