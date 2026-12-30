// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Int, ObjectType } from '@nestjs/graphql';
import { DraftChange } from './draft-change.type.ts';
import { DraftSplit } from './draft-split.type.ts';
@ObjectType({ description: 'Your current draft at this plant.' })
export class ScheduleDraft {
  @Field(() => Int, { description: 'Version for the next edit, zero before the first change.' })
  version!: number;
  @Field(() => [DraftChange], { description: 'Uncommitted moves.' }) changes!: DraftChange[];
  @Field(() => [DraftSplit], { description: 'Uncommitted splits.' }) splits!: DraftSplit[];
}
