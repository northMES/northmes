// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'The rule for production order deadlines without an explicit time.' })
export class PlanningDeadlineRule {
  @Field(() => String, { description: 'Effective rule: startOfDay or endOfShift.' })
  value!: string;

  @Field(() => String, { description: 'Where the rule comes from: plant, company or default.' })
  source!: string;
}
