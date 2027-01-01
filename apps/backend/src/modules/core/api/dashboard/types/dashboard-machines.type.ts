// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'An active machine on the dashboard.' })
class DashboardMachine {
  @Field(() => ID, { description: "The machine's id." }) id!: string;
  @Field(() => String, { description: "The machine's code at the plant." }) code!: string;
  @Field(() => String, { description: "The machine's name." }) name!: string;
  @Field(() => Boolean, { description: 'Whether planners can schedule jobs on this machine.' })
  isPlannable!: boolean;
}

@ObjectType({ description: 'The machine table and planning counts at one point in time.' })
export class DashboardMachines {
  @Field(() => Int, { description: 'All active machines at the plant.' }) totalCount!: number;
  @Field(() => Int, { description: 'Active machines that planners can schedule jobs on.' })
  plannableCount!: number;
  @Field(() => [DashboardMachine], { description: 'The first ten active machines by code.' })
  machines!: DashboardMachine[];
}
