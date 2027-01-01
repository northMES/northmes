// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { recordStockCount } from '@northmes/planning-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { recordStockCountHandler } from '../../../core/commands/record-stock-count.handler.ts';
import { StockCount } from '../types/stock-count.type.ts';

export const RecordStockCount = defineCommand(recordStockCount, {
  returns: () => StockCount,
  ...recordStockCountHandler,
});
