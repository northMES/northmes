// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  PlanningCustomerOrderLinesDocument as PlanningCustomerOrderLines,
  type PlanningCustomerOrderLinesQuery,
} from './customer-lines.graphql.gen.ts';

if (false) {
  gql`query PlanningCustomerOrderLines($id:ID,$customerId:ID,$search:String,$after:String,$before:String,$buyers:Boolean!,$articles:Boolean!,$outstanding:Boolean!){
    planningCustomerOrderLines(customerOrderId:$id,customerId:$customerId,search:$search,after:$after,before:$before,outstandingOnly:$outstanding){
      totalCount pageInfo{hasPreviousPage startCursor hasNextPage endCursor}
      edges{node{id version lineNumber customerOrderId articleId quantity stockUnit allocatedQuantity expectedDeliveryDate deliveringPlantId
        article @include(if:$articles){id code name}
        customerOrder{id number customerOwnNumber customer @include(if:$buyers){id code name}}
      }}
    }
  }`;
}
