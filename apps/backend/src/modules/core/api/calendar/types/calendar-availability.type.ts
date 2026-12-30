// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, Int, ObjectType } from '@nestjs/graphql';
import { MachineAvailability } from './machine-availability.type.ts';

@ObjectType({ description: 'Machine availability at one plant calendar revision.' })
export class CalendarAvailability {
  @Field(() => Int, { description: 'Plant calendar revision used for these windows.' })
  revision!: number;
  @Field(() => [MachineAvailability], { description: 'Machines in request order.' })
  machines!: MachineAvailability[];
}
