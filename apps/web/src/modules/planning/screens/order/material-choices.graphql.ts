// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { MaterialChoicesDocument as MaterialChoices } from './material-choices.graphql.gen.ts';

if (false) {
  gql`
    query MaterialChoices($article: String!, $warehouse: String!, $articleAfter: String, $warehouseAfter: String) {
      coreArticles(first: 100, search: $article, after: $articleAfter) {
        edges { node { id code name stockUnit } }
        pageInfo { hasNextPage endCursor }
      }
      coreWarehouses(first: 100, search: $warehouse, after: $warehouseAfter) {
        edges { node { id code name } }
        pageInfo { hasNextPage endCursor }
      }
    }
  `;
}
