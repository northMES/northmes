// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { ArgsType, Field, ID } from '@nestjs/graphql';
import { warehouses } from '@northmes/core-contracts';
import { defineList } from '@northmes/sdk/lists';
import { Warehouse } from '../types/warehouse.type.ts';

/**
 * The list of warehouses that core's contracts declare: coreWarehouses, by code unless
 * orderBy says otherwise, without the archived ones unless includeArchived asks for them (ADR 0016).
 * core.findWarehouses reads the same declaration.
 */
export const warehouseList = defineList(warehouses.list, { node: () => Warehouse });

@ArgsType()
export class WarehouseListArgs extends warehouseList.Args {
  @Field(() => ID, { nullable: true, description: 'Only warehouses mapped to this plant.' })
  plantId?: string | null;
}
