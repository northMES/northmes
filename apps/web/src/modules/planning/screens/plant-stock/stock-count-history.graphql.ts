// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { PlanningStockCountHistoryDocument as PlanningStockCountHistory } from './stock-count-history.graphql.gen.ts';

if (false) {
  gql`query PlanningStockCountHistory($warehouseId:ID!, $articleId:ID!, $after:String,$before:String){
  planningStockCountHistory(warehouseId:$warehouseId,articleId:$articleId,after:$after,before:$before){
    edges{node{id version quantity stockUnit countedAt reason}}
    totalCount pageInfo{hasNextPage endCursor hasPreviousPage startCursor}
  }
}`;
}
