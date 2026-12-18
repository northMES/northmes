// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { PlanningSetProductionOrderDeadlineDocument as PlanningSetProductionOrderDeadline } from './set-deadline.graphql.gen.ts';

if (false) {
  gql`
    mutation PlanningSetProductionOrderDeadline($input: PlanningSetProductionOrderDeadlineInput!) {
      planningSetProductionOrderDeadline(input: $input) {
        id
        version
        deadlineDate
        deadlineTime
      }
    }
  `;
}
