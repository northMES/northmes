// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { DashboardServiceModule } from '../../core/dashboard-service.module.ts';
import { CreatePersonalDashboardTabMutation } from './mutations/create-personal-dashboard-tab.mutation.ts';
import { SaveDashboardTabMutation } from './mutations/save-dashboard-tab.mutation.ts';
import { DashboardQueryResolver } from './queries/dashboard.query.resolver.ts';

/** The dashboard query, personal tab creation and layout changes (ADR 0078). */
@Module({
  imports: [DashboardServiceModule],
  providers: [DashboardQueryResolver, SaveDashboardTabMutation, CreatePersonalDashboardTabMutation],
})
export class DashboardModule {}
