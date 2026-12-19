// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Args, Float, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CycleTimeUnit, DurationUnit } from '@northmes/sdk/graphql';
import { CycleTimeEntry } from '../types/cycle-time-entry.type.ts';
import { DurationEntry } from '../types/duration-entry.type.ts';
import { RoutingOperation } from '../types/routing-operation.type.ts';

const durationArg = {
  type: () => DurationUnit,
  defaultValue: 'SECOND',
  description: 'The duration unit to return.',
};
const secondsPerUnit = { SECOND: 1, MINUTE: 60, HOUR: 3600 };

function entry(value: number | null, unit: string | null) {
  return value === null || unit === null ? null : { value, unit };
}

@Resolver(() => RoutingOperation)
export class RoutingOperationFieldResolver {
  @ResolveField(() => CycleTimeEntry, { description: 'Original cycle time or rate.' })
  cycleTimeEntry(@Parent() row: RoutingOperation) {
    return { value: row.cycleTimeEntryValue, unit: row.cycleTimeEntryUnit };
  }

  @ResolveField(() => Float, { description: 'Time per cycle or equivalent rate.' })
  cycleTime(
    @Parent() row: RoutingOperation,
    @Args('unit', {
      type: () => CycleTimeUnit,
      defaultValue: 'SECOND',
      description: 'Time or rate unit to return.',
    })
    unit: keyof typeof CycleTimeUnit,
  ) {
    if (unit === row.cycleTimeEntryUnit) return row.cycleTimeEntryValue;
    switch (unit) {
      case 'SECOND':
        return row.cycleTimeS;
      case 'MINUTE':
        return row.cycleTimeS / 60;
      case 'PIECES_PER_MINUTE':
        return 60 / row.cycleTimeS;
      case 'PIECES_PER_HOUR':
        return 3600 / row.cycleTimeS;
    }
  }

  @ResolveField(() => DurationEntry, {
    nullable: true,
    description: 'Retool time as entered, if set.',
  })
  retoolTimeEntry(@Parent() row: RoutingOperation) {
    return entry(row.retoolTimeEntryValue, row.retoolTimeEntryUnit);
  }

  @ResolveField(() => DurationEntry, {
    nullable: true,
    description: 'Fixed time as entered, if set.',
  })
  fixedTimeEntry(@Parent() row: RoutingOperation) {
    return entry(row.fixedTimeEntryValue, row.fixedTimeEntryUnit);
  }

  @ResolveField(() => DurationEntry, {
    nullable: true,
    description: 'Lead time as entered, if set.',
  })
  leadTimeEntry(@Parent() row: RoutingOperation) {
    return entry(row.leadTimeEntryValue, row.leadTimeEntryUnit);
  }

  @ResolveField(() => Float, { description: 'Time to retool.' })
  retoolTime(
    @Parent() row: RoutingOperation,
    @Args('unit', durationArg) unit: keyof typeof secondsPerUnit,
  ) {
    return row.retoolTimeS / secondsPerUnit[unit];
  }

  @ResolveField(() => Float, { description: 'Fixed time per job.' })
  fixedTime(
    @Parent() row: RoutingOperation,
    @Args('unit', durationArg) unit: keyof typeof secondsPerUnit,
  ) {
    return row.fixedTimeS / secondsPerUnit[unit];
  }

  @ResolveField(() => Float, { description: 'Time to wait before starting.' })
  leadTime(
    @Parent() row: RoutingOperation,
    @Args('unit', durationArg) unit: keyof typeof secondsPerUnit,
  ) {
    return row.leadTimeS / secondsPerUnit[unit];
  }
}
