// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { StockService } from './stock.service.ts';

@Module({ providers: [StockService], exports: [StockService] })
export class StockServiceModule {}
