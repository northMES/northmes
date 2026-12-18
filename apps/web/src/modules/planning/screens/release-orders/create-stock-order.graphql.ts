// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { PlanningCreateProductionOrderDocument as PlanningCreateProductionOrder } from './create-stock-order.graphql.gen.ts';

if (false) {
  gql`
    mutation PlanningCreateProductionOrder($input: PlanningCreateProductionOrderInput!) {
      planningCreateProductionOrder(input: $input) { id number version }
    }
  `;
}
