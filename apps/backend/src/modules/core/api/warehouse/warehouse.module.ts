// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { masterDataApi } from '@northmes/sdk/master-data';
import { warehouseService } from '../../core/warehouse.service.ts';
import { WarehouseListArgs, warehouseList } from './queries/warehouse.list.ts';
import { Warehouse } from './types/warehouse.type.ts';

/**
 * core's surfaces for Warehouse, which the master-data kit builds: its GraphQL queries and
 * mutations and its operations, which the operation runner serves (ADR 0073).
 */
@Module({
  imports: [warehouseService.ServiceModule],
  providers: masterDataApi(warehouseService, {
    type: () => Warehouse,
    list: warehouseList,
    args: () => WarehouseListArgs,
  }).providers,
})
export class WarehouseModule {}
