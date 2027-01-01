// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  PlanningCustomerOrderDocument as PlanningCustomerOrder,
  type PlanningCustomerOrderQuery,
} from './customer-order.graphql.gen.ts';

if (false) {
  gql`query PlanningCustomerOrder($id:ID!,$buyers:Boolean!){
    planningCustomerOrder(id:$id){id number version customerId customerOwnNumber customer @include(if:$buyers){id code name}}
  }`;
}
