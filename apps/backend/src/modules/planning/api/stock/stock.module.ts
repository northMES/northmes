// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { StockServiceModule } from '../../core/stock-service.module.ts';
import { RecordStockCount } from './mutations/record-stock-count.mutation.ts';
import { countList, requirementList, stockList } from './queries/stock.list.ts';
import { StockQueryResolver } from './queries/stock.query.resolver.ts';

@Module({
  imports: [StockServiceModule],
  providers: [
    RecordStockCount,
    StockQueryResolver,
    stockList.ConnectionResolver,
    countList.ConnectionResolver,
    requirementList.ConnectionResolver,
  ],
})
export class StockModule {}
