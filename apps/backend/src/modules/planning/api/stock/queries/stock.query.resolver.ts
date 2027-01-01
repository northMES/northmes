// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Args, ID, Query, Resolver } from '@nestjs/graphql';
import { StockService } from '../../../core/stock.service.ts';
import { ManualStockItem } from '../types/manual-stock-item.type.ts';
import {
  type CountArgs,
  countList,
  type RequirementArgs,
  requirementList,
  type StockArgs,
  stockList,
} from './stock.list.ts';

const warehouse = { type: () => ID, description: 'Active warehouse mapped to the request plant.' };
const article = { type: () => ID, description: 'Active article assigned to the plant.' };
const access = 'Needs planning.stock:read, core.article:read and core.warehouse:read.';

@Resolver(() => ManualStockItem)
export class StockQueryResolver {
  constructor(@Inject(StockService) private readonly stock: StockService) {}

  @Query(() => stockList.Connection, {
    description: `Eligible articles including uncounted stock. ${access}`,
  })
  planningManualStock(
    @Args('warehouseId', warehouse) warehouseId: string,
    @Args({ type: () => stockList.Args }) args: StockArgs,
  ) {
    return this.stock.page(warehouseId, args);
  }
  @Query(() => ManualStockItem, {
    nullable: true,
    description: `Latest count for an eligible warehouse and article pair. ${access}`,
  })
  planningManualStockItem(
    @Args('warehouseId', warehouse) warehouseId: string,
    @Args('articleId', article) articleId: string,
  ) {
    return this.stock.item(warehouseId, articleId);
  }
  @Query(() => countList.Connection, {
    description: `Manual observations, newest version first. ${access}`,
  })
  planningStockCountHistory(
    @Args('warehouseId', warehouse) warehouseId: string,
    @Args('articleId', article) articleId: string,
    @Args({ type: () => countList.Args }) args: CountArgs,
  ) {
    return this.stock.history(warehouseId, articleId, args);
  }

  @Query(() => requirementList.Connection, {
    description: `Projected requirements for an article at a warehouse. ${access} Also needs planning.productionOrder:read.`,
  })
  planningStockRequirements(
    @Args('warehouseId', warehouse) warehouseId: string,
    @Args('articleId', article) articleId: string,
    @Args({ type: () => requirementList.Args }) args: RequirementArgs,
  ) {
    return this.stock.requirements(warehouseId, articleId, args);
  }
}
