// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'A presentation setting and where its value comes from.' })
export class PresentationRule {
  @Field(() => String, { description: 'Date format, hour cycle or number format key.' })
  key!: string;
  @Field(() => String, { description: 'Effective format.' }) value!: string;
  @Field(() => String, { description: 'Source: default, company or plant.' }) source!: string;
  @Field(() => String, { nullable: true, description: 'Company override, if set.' }) companyValue!:
    | string
    | null;
}
