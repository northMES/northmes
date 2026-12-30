// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  TimelineJobsDocument as TimelineJobs,
  type TimelineJobsQuery,
} from './timeline-jobs.graphql.gen.ts';

if (false) {
  gql`
    query TimelineJobs($orderIds:[ID!]!,$showAssignments:Boolean!,$jobLimit:Int! = 100,$assignmentLimit:Int! = 200,$showTools:Boolean!,$toolLimit:Int!) {
      planningGanttTools(orderIds:$orderIds,first:$toolLimit) @include(if:$showTools) {
        routingOperationId toolId code name piecesPerCycle
      }
      planningGanttAssignments(orderIds:$orderIds,first:$assignmentLimit) @include(if:$showAssignments) {
        routingOperationId equipmentId cycleTime cycleTimeEntryValue cycleTimeEntryUnit retoolTime piecesPerCycle cyclesPerPiece
      }
      planningGanttJobs(orderIds:$orderIds,first:$jobLimit) {
        id version productionOrderId displayNumber name sequence quantity status equipmentId toolId cycleTime
        plannedRunS plannedSetupS
        softLock { mine holderId holderName takenAt reservationId expiresAt }
        frozenRates { cycleTimeEntryValue cycleTimeEntryUnit cycleSeconds piecesPerCycle cyclesPerPiece planningFactor retoolSeconds fixedSeconds }
        sourceOperationId
        cycleTimeEntryValue cycleTimeEntryUnit
        operation { id version isLocked quantity piecesPerCycle cyclesPerPiece oeeTargetRatio sendAheadQuantity retoolTimeS fixedTimeS leadTimeS }
      }
    }
  `;
}
