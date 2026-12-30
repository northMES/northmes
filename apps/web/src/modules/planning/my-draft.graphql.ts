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
        splits { jobOrderId newJobOrderId displayNumber productionOrderId baseVersion quantity status operationLocked changedByName holderName takenAt holderId heldByOther holderIsMe expiresAt }
        changes { jobOrderId displayNumber productionOrderId equipmentId toolId baseVersion status operationLocked changedByName holderName heldByOther holderIsMe setupStartAt runStartAt endAt plannedSetupS plannedRunS holderId takenAt expiresAt }
      }
    }
  `;
}
