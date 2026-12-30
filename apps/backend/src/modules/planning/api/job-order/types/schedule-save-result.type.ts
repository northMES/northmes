// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, ObjectType, PickType } from '@nestjs/graphql';
import { DraftChange } from './draft-change.type.ts';
import { ScheduleDraft } from './schedule-draft.type.ts';

@ObjectType({ description: 'Final machine and times for one job in this save.' })
class SavedPlacement extends PickType(DraftChange, [
  'jobOrderId',
  'equipmentId',
  'toolId',
  'setupStartAt',
  'runStartAt',
  'endAt',
] as const) {}

@ObjectType({ description: 'Draft state and the placements accepted by this save.' })
export class ScheduleSaveResult extends ScheduleDraft {
  @Field(() => ID, {
    nullable: true,
    description: 'Plant revision committed by this save, or null for an empty draft.',
  })
  revision!: string | null;
  @Field(() => [SavedPlacement], { description: 'Final job intervals at the committed revision.' })
  placements!: SavedPlacement[];
}
