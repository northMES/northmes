// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { PlanningSetProductionOrderPriorityDocument as PlanningSetProductionOrderPriority } from './set-priority.graphql.gen.ts';

if (false) {
  gql`
    mutation PlanningSetProductionOrderPriority($input: PlanningSetProductionOrderPriorityInput!) {
      planningSetProductionOrderPriority(input: $input) { id version priority }
    }
  `;
}
