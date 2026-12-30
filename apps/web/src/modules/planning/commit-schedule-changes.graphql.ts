// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  PlanningCommitScheduleChangesDocument as PlanningCommitScheduleChanges,
  type PlanningCommitScheduleChangesMutation,
  type PlanningCommitScheduleChangesMutationVariables,
} from './commit-schedule-changes.graphql.gen.ts';

if (false) {
  gql`
    mutation PlanningCommitScheduleChanges($input: PlanningCommitScheduleChangesInput!) {
      planningCommitScheduleChanges(input: $input) {
        version
        revision
        placements { jobOrderId equipmentId toolId setupStartAt runStartAt endAt }
      }
    }
  `;
}
