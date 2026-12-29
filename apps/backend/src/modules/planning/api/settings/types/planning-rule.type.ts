// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'A planning rule at the request plant.' })
export class PlanningRule {
  @Field(() => String, { description: 'The rule name in the planning settings contract.' })
  key!: string;
  @Field(() => String, {
    nullable: true,
    description: 'Effective value as text, null when no value or default exists.',
  })
  value!: string | null;
  @Field(() => String, {
    nullable: true,
    description: 'Where the value comes from: plant, company or default.',
  })
  source!: string | null;
  @Field(() => String, {
    nullable: true,
    description: 'The company override, even when the plant overrides it.',
  })
  companyValue!: string | null;
}
