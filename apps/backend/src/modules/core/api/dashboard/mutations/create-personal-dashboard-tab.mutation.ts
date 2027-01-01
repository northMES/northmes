// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Mutation, Resolver } from '@nestjs/graphql';
import { createPersonalDashboardTab } from '@northmes/core-contracts';
import { DashboardService } from '../../../core/dashboard.service.ts';
import { DashboardTab, toDashboardTab } from '../types/dashboard-tab.type.ts';

@Resolver(() => DashboardTab)
export class CreatePersonalDashboardTabMutation {
  constructor(@Inject(DashboardService) private readonly dashboard: DashboardService) {}

  @Mutation(() => DashboardTab, { description: createPersonalDashboardTab.description })
  async coreCreatePersonalDashboardTab(): Promise<DashboardTab> {
    return toDashboardTab(await this.dashboard.createPersonalTab());
  }
}
