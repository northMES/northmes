// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CustomerOrderHistoryDocument as CustomerOrderHistory,
  type CustomerOrderHistoryQuery,
  type CustomerOrderHistoryQueryVariables,
} from './customer-order-history.graphql.gen.ts';

if (false) {
  gql`
    query CustomerOrderHistory($customerId: ID!, $after: String) {
      planningCustomerOrders(customerId: $customerId, first: 25, after: $after) {
        edges { node { id customerId number customerOwnNumber } }
        pageInfo { hasNextPage endCursor }
      }
    }
  `;
}
