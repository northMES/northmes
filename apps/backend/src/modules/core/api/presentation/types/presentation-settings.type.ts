// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Int, ObjectType } from '@nestjs/graphql';
import { PresentationRule } from './presentation-rule.type.ts';

@ObjectType({ description: 'Presentation settings and versions for the next edit.' })
export class PresentationSettings {
  @Field(() => Int, { description: 'Company version.' }) companyVersion!: number;
  @Field(() => Int, { description: 'Plant version, zero without a plant.' }) plantVersion!: number;
  @Field(() => [PresentationRule], { description: 'Resolved formats and their sources.' })
  rules!: PresentationRule[];
}
