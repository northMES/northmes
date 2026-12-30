// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  PlanningSetOperationLockedDocument as PlanningSetOperationLocked,
  type PlanningSetOperationLockedMutationVariables,
} from './set-operation-locked.graphql.gen.ts';

if (false) {
  gql`
    mutation PlanningSetOperationLocked($input: PlanningSetOperationLockedInput!) {
      planningSetOperationLocked(input: $input) { id version isLocked }
    }
  `;
}
