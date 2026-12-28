// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Float, ObjectType } from '@nestjs/graphql';
import { CycleTimeEntry } from '../../../../core/public-api.ts';

@ObjectType({
  description: 'Rates used to calculate the committed placement, including machine overrides.',
})
export class FrozenRates {
  @Field(() => CycleTimeEntry, {
    description: 'Original cycle entry used at placement, including the machine override.',
  })
  cycleTimeEntry!: CycleTimeEntry;
  @Field(() => Float, { description: 'Seconds per cycle before applying the planning factor.' })
  cycleSeconds!: number;
  @Field(() => String, { description: 'Pieces per cycle as decimal text.' })
  piecesPerCycle!: string;
  @Field(() => String, { description: 'Cycles per piece as decimal text.' })
  cyclesPerPiece!: string;
  @Field(() => Float, { description: 'Retool time in working seconds.' }) retoolSeconds!: number;
  @Field(() => Float, { description: 'Fixed time in working seconds.' }) fixedSeconds!: number;
  @Field(() => Float, { description: 'Divisor used for run time.' }) planningFactor!: number;
  @Field(() => Float, { description: 'Ideal time per piece before applying the planning factor.' })
  idealSecondsPerPiece!: number;
}
