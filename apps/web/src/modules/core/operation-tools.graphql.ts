// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';
import type { CoreOperationToolsQuery } from './operation-tools.graphql.gen.ts';

export {
  CoreOperationToolsDocument as CoreOperationTools,
  type CoreOperationToolsQuery,
  type CoreOperationToolsQueryVariables,
} from './operation-tools.graphql.gen.ts';
export type ToolAssignment = CoreOperationToolsQuery['coreOperationTools']['edges'][number]['node'];
if (false) {
  gql`
    query CoreOperationTools($articleId: ID, $toolId: ID, $after: String) {
      coreOperationTools(articleId: $articleId, toolId: $toolId, first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        edges {
          node {
            id
            version
            routingOperationId
            toolId
            articleNumber
            operationNumber
            code
            name
            archived
            piecesPerCycle
          }
        }
      }
    }
  `;
}
