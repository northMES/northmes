// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Float, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'One operation of a company routing.' })
export class RoutingOperation {
  @Field(() => ID, { description: 'Stable operation id.' }) id!: string;
  @Field(() => Int, { description: 'Version for edits and release snapshots.' }) version!: number;
  @Field(() => Int, { description: 'Position in the routing.' }) operationNumber!: number;
  @Field(() => String, { description: 'Operation name.' }) name!: string;
  cycleTimeEntryValue!: number;
  cycleTimeEntryUnit!: string;
  cycleTimeS!: number;
  retoolTimeS!: number;
  fixedTimeS!: number;
  leadTimeS!: number;
  retoolTimeEntryValue!: number | null;
  retoolTimeEntryUnit!: string | null;
  fixedTimeEntryValue!: number | null;
  fixedTimeEntryUnit!: string | null;
  leadTimeEntryValue!: number | null;
  leadTimeEntryUnit!: string | null;
  @Field(() => Float, {
    nullable: true,
    description: 'OEE target as a fraction, or null to inherit.',
  })
  oeeTargetRatio!: number | null;
  @Field(() => String, { description: 'Pieces per cycle as decimal text.' })
  piecesPerCycle!: string;
  @Field(() => String, { description: 'Cycles per piece as decimal text.' })
  cyclesPerPiece!: string;
  @Field(() => String, { description: 'Send-ahead quantity as decimal text.' })
  sendAheadQuantity!: string;
}
