// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreRoutingsDocument as CoreRoutings,
  type CoreRoutingsQuery,
  type CoreRoutingsQueryVariables,
} from './routings.graphql.gen.ts';

if (false) {
  gql`
    query CoreRoutings($articleNumber: String, $after: String) {
      coreRoutings(articleNumber: $articleNumber, first: 50, after: $after) {
        edges { node { articleId articleNumber articleName operationCount } }
        pageInfo { hasNextPage endCursor }
      }
    }
  `;
}
