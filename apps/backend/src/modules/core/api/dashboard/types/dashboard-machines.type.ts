// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Int, ObjectType } from '@nestjs/graphql';
import { DashboardMachine } from './dashboard-machine.type.ts';

@ObjectType({ description: 'The machine table and planning counts at one point in time.' })
export class DashboardMachines {
  @Field(() => Int, { description: 'All active machines at the plant.' }) totalCount!: number;
  @Field(() => Int, { description: 'Active machines that planners can schedule jobs on.' })
  plannableCount!: number;
  @Field(() => [DashboardMachine], { description: 'The first ten active machines by code.' })
  machines!: DashboardMachine[];
}
