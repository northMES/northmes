// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';
import type { PlantProductionOrdersQuery } from './plant-production-orders.graphql.gen.ts';

export {
  PlantProductionOrdersDocument as PlantProductionOrders,
  type PlantProductionOrdersQuery,
  type PlantProductionOrdersQueryVariables,
} from './plant-production-orders.graphql.gen.ts';

export type PlantOrder =
  PlantProductionOrdersQuery['planningProductionOrderList']['edges'][number]['node'];

if (false) {
  gql`
    query PlantProductionOrders($after: String) {
      coreViewer { plantPermissions }
      planningProductionOrderList(first: 100, after: $after) {
        totalCount
        pageInfo { endCursor hasNextPage }
        edges { node {
          id number quantity stockUnit deadlineDate deadlineTime priority status
          article { id code name }
          lateFacts { asOf deadlineAt plannedEndAt late delayS }
        } }
      }
    }
  `;
}
