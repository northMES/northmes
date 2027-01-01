// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { SuppliedLinesDocument as SuppliedLines } from './supplied-lines.graphql.gen.ts';

if (false) {
  gql`
    query SuppliedLines($productionOrderId: ID!, $after: String, $showCustomer: Boolean!) {
      planningProductionOrderDemands(productionOrderId: $productionOrderId, first: 25, after: $after) {
        edges { node { id customerOrderId customerOrderNumber lineNumber quantity customer @include(if: $showCustomer) { id code name } } }
        pageInfo { endCursor hasNextPage }
      }
    }
  `;
}
