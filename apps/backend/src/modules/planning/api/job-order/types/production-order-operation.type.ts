// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Float, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType({
  description: 'Operation quantities and target copied at release, shared by its jobs.',
})
export class ProductionOrderOperation {
  @Field(() => ID, { description: 'Operation ID on the released order.' }) id!: string;
  @Field(() => Int, { description: 'Operation version for planningSetOperationLocked.' })
  version!: number;
  @Field(() => Boolean, {
    description: 'A hard lock prevents moves of all jobs of this operation.',
  })
  isLocked!: boolean;
  @Field(() => String, { description: 'Total operation quantity before splitting into jobs.' })
  quantity!: string;
  @Field(() => String, { description: 'Pieces per cycle as decimal text.' })
  piecesPerCycle!: string;
  @Field(() => String, { description: 'Cycles per piece as decimal text.' })
  cyclesPerPiece!: string;
  @Field(() => String, {
    description: 'Quantity before the next operation may start, as decimal text.',
  })
  sendAheadQuantity!: string;
  @Field(() => Float, { description: 'Base retool time in seconds at release.' })
  retoolTimeS!: number;
  @Field(() => Float, { description: 'Fixed time in seconds at release.' })
  fixedTimeS!: number;
  @Field(() => Float, { description: 'Lead time in seconds at release.' })
  leadTimeS!: number;
  @Field(() => Float, { nullable: true, description: 'OEE target at release, or null when unset.' })
  oeeTargetRatio!: number | null;
}
