// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Float, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType({
  description: 'A machine allowed to run an operation. Null overrides inherit the operation rates.',
})
export class OperationEquipment {
  @Field(() => ID, { description: 'Assignment id.' }) id!: string;
  @Field(() => Int, { description: 'Assignment version.' }) version!: number;
  @Field(() => ID, { description: 'Shared operation id.' }) routingOperationId!: string;
  @Field(() => ID, { description: 'Local machine id.' }) equipmentId!: string;
  @Field(() => Boolean, { description: 'Default machine at this plant.' }) isDefault!: boolean;
  @Field(() => Float, { nullable: true, description: 'Cycle seconds override.' }) cycleTimeS!:
    | number
    | null;
  @Field(() => Float, { nullable: true, description: 'Retool seconds override.' }) retoolTimeS!:
    | number
    | null;
  @Field(() => String, { nullable: true, description: 'Pieces per cycle override.' })
  piecesPerCycle!: string | null;
  @Field(() => String, { nullable: true, description: 'Cycles per piece override.' })
  cyclesPerPiece!: string | null;
}
