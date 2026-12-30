// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Float, ID, Int, ObjectType } from '@nestjs/graphql';
import { CycleTimeUnit } from '@northmes/sdk/graphql';

@ObjectType({
  description: 'A machine allowed to run an operation. Null overrides inherit the operation rates.',
})
export class OperationEquipment {
  @Field(() => ID, { description: 'Assignment id.' }) id!: string;
  @Field(() => Int, { description: 'Assignment version.' }) version!: number;
  @Field(() => ID, { description: 'Shared operation id.' }) routingOperationId!: string;
  @Field(() => ID, { description: 'Local machine id.' }) equipmentId!: string;
  @Field(() => String, {
    nullable: true,
    description: 'Machine code on reads of active assignments.',
  })
  machineCode?: string;
  @Field(() => String, {
    nullable: true,
    description: 'Machine name on reads of active assignments.',
  })
  machineName?: string;
  @Field(() => Boolean, { description: 'Default machine at this plant.' }) isDefault!: boolean;
  @Field(() => Float, { nullable: true, description: 'Cycle override value as entered.' })
  cycleTimeEntryValue!: number | null;
  @Field(() => CycleTimeUnit, { nullable: true, description: 'Cycle override unit as entered.' })
  cycleTimeEntryUnit!: string | null;
  retoolTimeEntryValue!: number | null;
  retoolTimeEntryUnit!: string | null;
  cycleTimeS!: number | null;
  retoolTimeS!: number | null;
  @Field(() => String, { nullable: true, description: 'Pieces per cycle override.' })
  piecesPerCycle!: string | null;
  @Field(() => String, { nullable: true, description: 'Cycles per piece override.' })
  cyclesPerPiece!: string | null;
}
