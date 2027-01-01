// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'An active machine on the dashboard.' })
export class DashboardMachine {
  @Field(() => ID, { description: "The machine's id." }) id!: string;
  @Field(() => String, { description: "The machine's code at the plant." }) code!: string;
  @Field(() => String, { description: "The machine's name." }) name!: string;
  @Field(() => Boolean, { description: 'Whether planners can schedule jobs on this machine.' })
  isPlannable!: boolean;
}
