// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { PlanningStockRequirementsDocument as PlanningStockRequirements } from './stock-requirements.graphql.gen.ts';

if (false) {
  gql`query PlanningStockRequirements($warehouseId:ID!, $articleId:ID!, $after:String,$before:String){
  planningStockRequirements(warehouseId:$warehouseId,articleId:$articleId,after:$after,before:$before){
    edges{node{id orderId orderNumber operationNumber stockUnit quantity requiredAt}}
    totalCount pageInfo{hasNextPage endCursor hasPreviousPage startCursor}
  }
}`;
}
