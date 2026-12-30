// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  PlanningBreakSoftLockDocument as PlanningBreakSoftLock,
  type PlanningBreakSoftLockMutationVariables,
} from './break-soft-lock.graphql.gen.ts';

if (false) {
  gql`
    mutation PlanningBreakSoftLock($input: PlanningBreakSoftLockInput!) {
      planningBreakSoftLock(input: $input) {
        version
        splits { jobOrderId newJobOrderId displayNumber productionOrderId baseVersion quantity status operationLocked changedByName holderName takenAt holderId heldByOther holderIsMe expiresAt }
        changes { jobOrderId displayNumber productionOrderId equipmentId toolId baseVersion status operationLocked changedByName holderName heldByOther holderIsMe setupStartAt runStartAt endAt plannedSetupS plannedRunS holderId takenAt expiresAt }
      }
    }
  `;
}
