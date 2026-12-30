// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreCustomersDocument as CoreCustomers,
  type CoreCustomersQuery,
  type CoreCustomersQueryVariables,
} from './customers.graphql.gen.ts';

if (false) {
  gql`
    query CoreCustomers(
      $first: Int
      $after: String
      $last: Int
      $before: String
      $orderBy: [CustomerOrderBy!]
      $search: String
      $includeArchived: Boolean
    ) {
      coreCustomers(
        first: $first
        after: $after
        last: $last
        before: $before
        orderBy: $orderBy
        search: $search
        includeArchived: $includeArchived
      ) {
        totalCount
        pageInfo { hasNextPage hasPreviousPage startCursor endCursor }
        edges { node { id code name version archivedAt } }
      }
    }
  `;
}
