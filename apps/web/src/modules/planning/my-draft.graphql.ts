// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  PlanningMyDraftDocument as PlanningMyDraft,
  type PlanningMyDraftQuery,
  type PlanningMyDraftQueryVariables,
} from './my-draft.graphql.gen.ts';

if (false) {
  gql`
    query PlanningMyDraft {
      planningMyDraft {
        version
        changes { jobOrderId displayNumber productionOrderId equipmentId toolId baseVersion status heldByOther holderIsMe setupStartAt runStartAt endAt plannedSetupS plannedRunS holderId takenAt expiresAt }
      }
    }
  `;
}
