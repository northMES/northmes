// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { TimelinePlacementsDocument as TimelinePlacements } from './timeline-placements.graphql.gen.ts';

// Read the affected order independently of its old and new placement ranges.
if (false) {
  gql`
    query TimelinePlacements($orderId: ID!, $after: String) {
      planningJobOrders(productionOrderId: $orderId, first: 25, after: $after) {
        pageInfo { hasNextPage endCursor }
        edges { node {
          id version productionOrderId productionOrderOperationId displayNumber quantity status equipmentId toolId
          plannedRunS plannedSetupS
          softLock { mine holderId holderName takenAt reservationId expiresAt }
          frozenRates { cycleTimeEntryValue cycleTimeEntryUnit cycleSeconds piecesPerCycle cyclesPerPiece planningFactor retoolSeconds fixedSeconds }
          setupStartAt runStartAt endAt
        } }
      }
    }
  `;
}
