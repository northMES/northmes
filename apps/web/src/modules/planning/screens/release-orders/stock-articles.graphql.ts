// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { StockArticlesDocument as StockArticles } from './stock-articles.graphql.gen.ts';

if (false) {
  gql`
    query StockArticles($search: String!) {
      coreRoutings(first: 50, search: $search, withOperations: true) {
        edges { node { id articleId articleNumber articleName } }
        pageInfo { hasNextPage }
      }
    }
  `;
}
