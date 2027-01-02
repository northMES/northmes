// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreRoutingOperationsDocument as CoreRoutingOperations,
  type CoreRoutingOperationsQuery,
  type CoreRoutingOperationsQueryVariables,
} from './routing-operations.graphql.gen.ts';

if (false) {
  gql`
    query CoreRoutingOperations($articleId: ID!, $after: String) {
      coreRoutingOperations(articleId: $articleId, first: 50, after: $after) {
        edges {
          node {
            id version operationNumber name cycleTime
            cycleTimeEntry { value unit }
            retoolTimeEntry { value unit }
            fixedTimeEntry { value unit }
            leadTimeEntry { value unit }
            piecesPerCycle cyclesPerPiece oeeTargetRatio sendAheadQuantity
          }
        }
        pageInfo { hasNextPage endCursor }
      }
    }
  `;
}
