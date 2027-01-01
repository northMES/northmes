// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  DashboardArticlesDocument as DashboardArticles,
  type DashboardArticlesQuery,
  type DashboardArticlesQueryVariables,
} from './dashboard-articles.graphql.gen.ts';

if (false) {
  gql`
    query DashboardArticles {
      coreArticles(first: 1) { totalCount }
    }
  `;
}
