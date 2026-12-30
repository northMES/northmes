// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Int, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'The language of untranslated master data and its settings version.' })
export class DataLanguageSettings {
  @Field(() => String, {
    nullable: true,
    description: 'The company data language, null when unset.',
  })
  dataLanguage!: string | null;
  @Field(() => Int, { description: 'Current settings version, initially zero.' })
  version!: number;
}
