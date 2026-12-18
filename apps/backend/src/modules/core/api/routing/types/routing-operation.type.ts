// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Float, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'One operation of a company routing.' })
export class RoutingOperation {
  @Field(() => ID, { description: 'Stable operation id.' }) id!: string;
  @Field(() => Int, { description: 'Version for edits and release snapshots.' }) version!: number;
  @Field(() => Int, { description: 'Position in the routing.' }) operationNumber!: number;
  @Field(() => String, { description: 'Operation name.' }) name!: string;
  @Field(() => Float, { description: 'Time or rate as entered.' }) cycleTimeEntryValue!: number;
  @Field(() => String, { description: 'Unit of the entered time or rate.' })
  cycleTimeEntryUnit!: string;
  @Field(() => Float, { description: 'Seconds per cycle.' }) cycleTimeS!: number;
  @Field(() => Float, { description: 'Retool seconds.' }) retoolTimeS!: number;
  @Field(() => Float, { description: 'Fixed seconds per job.' }) fixedTimeS!: number;
  @Field(() => Float, { description: 'Seconds to wait before starting.' }) leadTimeS!: number;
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
