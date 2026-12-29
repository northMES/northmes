// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Float, InputType, registerEnumType } from '@nestjs/graphql';

const timeUnits = { SECOND: 'SECOND', MINUTE: 'MINUTE' } as const;
const timeDescriptions = {
  SECOND: { description: 'Seconds.' },
  MINUTE: { description: 'Minutes.' },
};

/** Reuse this enum for the unit argument of a cycle time read (ADR 0023). */
export const CycleTimeUnit = {
  ...timeUnits,
  PIECES_PER_HOUR: 'PIECES_PER_HOUR',
  PIECES_PER_MINUTE: 'PIECES_PER_MINUTE',
} as const;
export type CycleTimeUnit = keyof typeof CycleTimeUnit;

registerEnumType(CycleTimeUnit, {
  name: 'CycleTimeUnit',
  description: 'A unit of cycle time or the corresponding production rate.',
  valuesMap: {
    ...timeDescriptions,
    PIECES_PER_HOUR: { description: 'Pieces per hour.' },
    PIECES_PER_MINUTE: { description: 'Pieces per minute.' },
  },
});

/** Reuse this enum for the unit argument of a duration read (ADR 0023). */
export const DurationUnit = { ...timeUnits, HOUR: 'HOUR' } as const;
export type DurationUnit = keyof typeof DurationUnit;

registerEnumType(DurationUnit, {
  name: 'DurationUnit',
  description: 'A unit of elapsed time.',
  valuesMap: { ...timeDescriptions, HOUR: { description: 'Hours.' } },
});

@InputType('CycleTimeInput', { description: 'A cycle time as entered, in time or rate units.' })
export class CycleTimeInput {
  @Field(() => Float, { description: 'The value in the given unit.' }) value!: number;
  @Field(() => CycleTimeUnit, { description: 'The unit of the cycle time or rate.' })
  unit!: CycleTimeUnit;
}

@InputType('DurationInput', { description: 'A duration as entered.' })
export class DurationInput {
  @Field(() => Float, { description: 'The value in the given unit.' }) value!: number;
  @Field(() => DurationUnit, { description: 'The unit of the duration.' }) unit!: DurationUnit;
}
