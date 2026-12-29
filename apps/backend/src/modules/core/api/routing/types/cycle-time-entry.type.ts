// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Float, ObjectType } from '@nestjs/graphql';
import { CycleTimeUnit } from '@northmes/sdk/graphql';

@ObjectType({ description: 'Cycle time or rate as entered.' })
export class CycleTimeEntry {
  @Field(() => Float, { description: 'Entered value.' }) value!: number;
  @Field(() => CycleTimeUnit, { description: 'Entered time or rate unit.' }) unit!: string;
}
