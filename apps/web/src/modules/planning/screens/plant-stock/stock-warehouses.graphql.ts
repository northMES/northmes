// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  StockWarehousesDocument as StockWarehouses,
  type StockWarehousesQuery,
} from './stock-warehouses.graphql.gen.ts';

if (false) {
  gql`query StockWarehouses($after:String, $id:ID!, $lookup:Boolean!){
  coreWarehouses(first:100,after:$after){edges{node{id code name}} pageInfo{hasNextPage endCursor}}
  coreWarehouse(id:$id) @include(if:$lookup){id code name archivedAt}
}`;
}
