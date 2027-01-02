// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  PlanningManualStockItemDocument as PlanningManualStockItem,
  type PlanningManualStockItemQuery,
} from './manual-stock-item.graphql.gen.ts';

if (false) {
  gql`query PlanningManualStockItem($warehouseId:ID!, $articleId:ID!){
  planningManualStockItem(warehouseId:$warehouseId,articleId:$articleId){
    warehouseId articleId articleName articleCode stockUnit quantity countedAt version
  }
}`;
}
