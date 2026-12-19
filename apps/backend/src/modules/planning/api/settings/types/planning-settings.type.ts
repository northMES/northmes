// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Int, ObjectType } from '@nestjs/graphql';
import { PlanningRule } from './planning-rule.type.ts';

@ObjectType({ description: 'Planning rules and the versions to send when saving them.' })
export class PlanningSettings {
  @Field(() => Int, { description: 'Company settings version.' }) companyVersion!: number;
  @Field(() => Int, { description: 'Plant settings version.' }) plantVersion!: number;
  @Field(() => [PlanningRule], { description: 'Effective rules and their sources.' })
  rules!: PlanningRule[];
}
