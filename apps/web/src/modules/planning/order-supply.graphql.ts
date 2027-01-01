// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CustomerLineSupplyDocument as CustomerLineSupply,
  type CustomerLineSupplyQuery,
} from './order-supply.graphql.gen.ts';

if (false) {
  gql`query CustomerLineSupply($line:ID,$order:ID,$after:String,$before:String){
    planningProductionOrderDemands(customerOrderLineId:$line,productionOrderId:$order,after:$after,before:$before){
      pageInfo{hasPreviousPage startCursor hasNextPage endCursor}
      edges{node{id productionOrderId productionOrderNumber productionOrderVersion customerOrderLineId quantity lineVersion}}
    }
  }`;
}
