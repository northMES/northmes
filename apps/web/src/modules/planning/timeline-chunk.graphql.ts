// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  TimelineChunkDocument as TimelineChunk,
  type TimelineChunkQuery,
} from './timeline-chunk.graphql.gen.ts';

if (false) {
  gql`
    query TimelineChunk($from:DateTime!,$to:DateTime!,$jobLimit:Int! = 250) {
      planningBoard(from:$from,to:$to,first:$jobLimit) {
        id version productionOrderId productionOrderOperationId displayNumber quantity status equipmentId toolId
        plannedRunS plannedSetupS
        softLock { mine holderId holderName takenAt reservationId expiresAt }
        frozenRates { cycleTimeEntryValue cycleTimeEntryUnit cycleSeconds piecesPerCycle cyclesPerPiece planningFactor retoolSeconds fixedSeconds }
        setupStartAt runStartAt endAt
      }
    }
  `;
}
