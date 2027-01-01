// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { BoardQueryResolver } from './api/board/queries/board.query.resolver.ts';
import { CustomerOrderModule } from './api/customer-order/customer-order.module.ts';
import { JobOrderModule } from './api/job-order/job-order.module.ts';
import { ProductionOrderModule } from './api/production-order/production-order.module.ts';
import { SettingsModule } from './api/settings/settings.module.ts';
import { StockModule } from './api/stock/stock.module.ts';
import { BoardChangesService } from './core/board-changes.service.ts';

/**
 * The planning module's Nest module, which AppModule imports after core's: one module per entity of
 * its GraphQL surface (ADR 0070).
 */
@Module({
  imports: [
    CustomerOrderModule,
    JobOrderModule,
    ProductionOrderModule,
    SettingsModule,
    StockModule,
  ],
  providers: [BoardChangesService, BoardQueryResolver],
})
export class PlanningModule {}
