// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreWarehousesDocument as CoreWarehouses,
  type CoreWarehousesQuery,
  type CoreWarehousesQueryVariables,
} from './warehouses.graphql.gen.ts';

if (false) {
  gql`
    query CoreWarehouses($companyId: ID!, $plantId: ID, $search: String, $includeArchived: Boolean!, $after: String, $before: String) {
      coreWarehouses(companyId: $companyId, plantId: $plantId, search: $search, includeArchived: $includeArchived, after: $after, before: $before) {
        totalCount
        pageInfo { hasNextPage hasPreviousPage startCursor endCursor }
        edges { node { id code name plantId version archivedAt } }
      }
    }
  `;
}
