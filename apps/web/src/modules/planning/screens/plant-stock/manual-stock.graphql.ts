// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  PlanningManualStockDocument as PlanningManualStock,
  type PlanningManualStockQuery,
} from './manual-stock.graphql.gen.ts';

if (false) {
  gql`query PlanningManualStock($warehouseId:ID!, $search:String,$after:String,$before:String){
  planningManualStock(warehouseId:$warehouseId,search:$search,after:$after,before:$before){
    edges{node{articleId articleName articleCode stockUnit quantity countedAt version}}
    totalCount pageInfo{hasNextPage endCursor hasPreviousPage startCursor}
  }
}`;
}
