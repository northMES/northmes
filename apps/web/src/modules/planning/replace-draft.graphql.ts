// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  PlanningReplaceDraftDocument as PlanningReplaceDraft,
  type PlanningReplaceDraftMutation,
  type PlanningReplaceDraftMutationVariables,
} from './replace-draft.graphql.gen.ts';

if (false) {
  gql`
    mutation PlanningReplaceDraft($input: PlanningReplaceDraftInput!) {
      planningReplaceDraft(input: $input) {
        version
        splits { jobOrderId newJobOrderId displayNumber productionOrderId baseVersion quantity status operationLocked changedByName holderName takenAt holderId heldByOther holderIsMe expiresAt }
        changes { jobOrderId displayNumber productionOrderId equipmentId toolId baseVersion status operationLocked changedByName holderName heldByOther holderIsMe setupStartAt runStartAt endAt plannedSetupS plannedRunS holderId takenAt expiresAt }
      }
    }
  `;
}
