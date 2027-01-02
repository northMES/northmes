// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  DashboardOrdersDocument as DashboardOrders,
  type DashboardOrdersQuery,
  type DashboardOrdersQueryVariables,
} from './dashboard-orders.graphql.gen.ts';

if (false) {
  gql`
    query DashboardOrders($showArticle: Boolean!) {
      planningProductionOrderList(first: 10) {
        totalCount
        edges { node { id number status article @include(if: $showArticle) { id code name } } }
      }
    }
  `;
}
