// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, ObjectType, PickType } from '@nestjs/graphql';
import { DraftChange } from './draft-change.type.ts';

@ObjectType({ description: 'A private proposal to split a planned job.' })
export class DraftSplit extends PickType(DraftChange, [
  'productionOrderId',
  'displayNumber',
  'status',
  'operationLocked',
  'holderName',
  'changedByName',
  'holderId',
  'heldByOther',
  'holderIsMe',
  'takenAt',
  'expiresAt',
  'baseVersion',
] as const) {
  @Field(() => ID, { description: 'Source job.' }) jobOrderId!: string;
  @Field(() => ID, { description: 'Client-generated ID of the new unplaced job.' })
  newJobOrderId!: string;
  @Field(() => String, { description: 'Quantity for the new job in decimal stock units.' })
  quantity!: string;
}
