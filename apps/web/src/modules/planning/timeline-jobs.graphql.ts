// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  TimelineJobsDocument as TimelineJobs,
  type TimelineJobsQuery,
} from './timeline-jobs.graphql.gen.ts';

if (false) {
  gql`
    query TimelineJobs($orderIds:[ID!]!,$showAssignments:Boolean!,$jobLimit:Int! = 100,$assignmentLimit:Int! = 200) {
      planningGanttAssignments(orderIds:$orderIds,first:$assignmentLimit) @include(if:$showAssignments) {
        routingOperationId equipmentId cycleTime cycleTimeEntry { value unit } retoolTime piecesPerCycle cyclesPerPiece
      }
      planningGanttJobs(orderIds:$orderIds,first:$jobLimit) {
        id version productionOrderId displayNumber name sequence quantity status equipmentId cycleTime
        plannedRunS plannedSetupS
        softLock { mine holderId holderName takenAt reservationId expiresAt }
        frozenRates { cycleTimeEntry { value unit } cycleSeconds piecesPerCycle cyclesPerPiece planningFactor retoolSeconds fixedSeconds }
        sourceOperationId
        cycleTimeEntry { value unit }
        retoolTimeEntry { value unit } fixedTimeEntry { value unit } leadTimeEntry { value unit }
        operation { id quantity piecesPerCycle cyclesPerPiece oeeTargetRatio sendAheadQuantity }
      }
    }
  `;
}
