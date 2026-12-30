// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Float, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'Effective rules needed to display the plan at the request plant.' })
export class TimelineSettings {
  @Field(() => [String], { description: 'Ordered field ids on each job order block.' })
  boardBlockFields!: string[];
  @Field(() => [String], { description: 'Ordered field ids on hover and focus.' })
  boardHoverFields!: string[];
  @Field(() => String, { description: 'Time rule for date-only deadlines.' }) deadlineRule!: string;
  @Field(() => Float, { nullable: true, description: 'Frozen hours, or null when unset.' })
  frozenHours!: number | null;
  @Field(() => String, { description: 'Elapsed or working lead time.' }) leadTimeBasis!: string;
  @Field(() => Boolean, { description: 'Whether setup may overlap lead time.' })
  retoolOverlapsLeadTime!: boolean;
  @Field(() => String, { description: 'Run time divisor source.' }) planningFactorSource!: string;
  @Field(() => Float, {
    nullable: true,
    description: 'Effective divisor when the plant uses one factor.',
  })
  planningFactor!: number | null;
}
