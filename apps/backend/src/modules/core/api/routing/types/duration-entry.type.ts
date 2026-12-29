// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Float, ObjectType } from '@nestjs/graphql';
import { DurationUnit } from '@northmes/sdk/graphql';

@ObjectType({ description: 'A duration as entered.' })
export class DurationEntry {
  @Field(() => Float, { description: 'Entered value.' }) value!: number;
  @Field(() => DurationUnit, { description: 'Entered duration unit.' }) unit!: string;
}
