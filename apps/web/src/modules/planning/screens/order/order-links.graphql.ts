// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  PlanningOrderLinksDocument as PlanningOrderLinks,
  type PlanningOrderLinksQuery,
} from './order-links.graphql.gen.ts';

if (false) {
  gql`
    query PlanningOrderLinks($orderId:ID!, $parents:Boolean!, $search:String, $after:String) {
      planningOrderLinks(orderId:$orderId, parents:$parents, search:$search, first:20, after:$after) {
        edges { node { id number } }
        pageInfo { endCursor hasNextPage }
      }
    }
  `;
}
