// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { CreatePersonalDashboardTabCommand } from './commands/create-personal-dashboard-tab.handler.ts';
import { SaveDashboardTabCommand } from './commands/save-dashboard-tab.handler.ts';
import { DashboardService } from './dashboard.service.ts';

/**
 * Registers both dashboard commands so boot checks their permission (ADR 0012).
 */
@Module({
  providers: [DashboardService, SaveDashboardTabCommand, CreatePersonalDashboardTabCommand],
  exports: [DashboardService],
})
export class DashboardServiceModule {}
