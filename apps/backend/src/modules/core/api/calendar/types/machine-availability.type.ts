// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, ObjectType } from '@nestjs/graphql';
import { AvailabilityWindow } from './availability-window.type.ts';

@ObjectType({ description: 'Working time of one machine in the requested range.' })
export class MachineAvailability {
  @Field(() => ID, { description: 'The machine id.' }) equipmentId!: string;
  @Field(() => [AvailabilityWindow], { description: 'Disjoint windows in start order.' })
  windows!: AvailabilityWindow[];
}
