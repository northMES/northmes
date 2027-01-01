// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Query, Resolver } from '@nestjs/graphql';
import { DashboardService } from '../../../core/dashboard.service.ts';
import { DashboardMachines } from '../types/dashboard-machines.type.ts';
import { DashboardTab, toDashboardTab } from '../types/dashboard-tab.type.ts';

/** core's queries on the dashboard (ADR 0078). */
@Resolver(() => DashboardTab)
export class DashboardQueryResolver {
  constructor(@Inject(DashboardService) private readonly dashboard: DashboardService) {}

  @Query(() => DashboardMachines, {
    description:
      'Active machines and planning counts at the request plant. Needs core.equipment:read.',
  })
  coreDashboardMachines(): Promise<DashboardMachines> {
    return this.dashboard.machines();
  }

  @Query(() => [DashboardTab], {
    description:
      "The dashboard's tabs at the request's plant: the company's, then the plant's, then the signed-in user's own, each in its order. Needs no permission beyond opening the plant.",
  })
  async coreDashboardTabs(): Promise<DashboardTab[]> {
    return (await this.dashboard.tabs()).map(toDashboardTab);
  }
}
