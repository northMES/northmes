// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Float, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CycleTimeUnit } from '@northmes/sdk/graphql';
import { FrozenRates } from '../types/frozen-rates.type.ts';

@Resolver(() => FrozenRates)
export class FrozenRatesQueryResolver {
  @ResolveField(() => Float, { description: 'Cycle value used at placement.' })
  cycleTimeEntryValue(@Parent() rates: FrozenRates) {
    return rates.cycleTimeEntry.value;
  }

  @ResolveField(() => CycleTimeUnit, { description: 'Cycle unit used at placement.' })
  cycleTimeEntryUnit(@Parent() rates: FrozenRates) {
    return rates.cycleTimeEntry.unit;
  }
}
