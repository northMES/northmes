// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';
import type { CoreToolsQuery } from './tools.graphql.gen.ts';

export {
  CoreToolsDocument as CoreTools,
  type CoreToolsQuery,
  type CoreToolsQueryVariables,
} from './tools.graphql.gen.ts';

export type ToolRow = CoreToolsQuery['coreTools']['edges'][number]['node'];

// One page of the tools the plant sees, its own and the company's, by code, the active
// ones and with includeArchived the archived ones too, after the cursor `after`.
if (false) {
  gql`
    query CoreTools($includeArchived: Boolean, $after: String, $search: String) {
      coreTools(
        first: 100
        after: $after
        search: $search
        includeArchived: $includeArchived
        orderBy: [{ field: CODE, direction: ASC }]
      ) {
        totalCount
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          node {
            id
            code
            name
            scope
            version
            archivedAt
            updatedAt
          }
        }
      }
    }
  `;
}
