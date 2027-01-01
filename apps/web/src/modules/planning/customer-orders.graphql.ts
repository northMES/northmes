// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  PlanningCustomerOrdersDocument as PlanningCustomerOrders,
  type PlanningCustomerOrdersQuery,
} from './customer-orders.graphql.gen.ts';

if (false) {
  gql`query PlanningCustomerOrders($search:String,$after:String,$before:String,$customerId:ID,$buyers:Boolean!){
    planningCustomerOrders(search:$search,after:$after,before:$before,customerId:$customerId){
      totalCount pageInfo{hasPreviousPage startCursor hasNextPage endCursor}
      edges{node{id number version customerId customerOwnNumber customer @include(if:$buyers){id code name}}}
    }
  }`;
}
