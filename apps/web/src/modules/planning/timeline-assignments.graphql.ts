// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { TimelineAssignmentsDocument as TimelineAssignments } from './timeline-assignments.graphql.gen.ts';

if (false) {
  gql`
    query TimelineAssignments($orderIds:[ID!]!,$assignmentLimit:Int!) {
      planningGanttAssignments(orderIds:$orderIds,first:$assignmentLimit) {
        routingOperationId equipmentId cycleTime cycleTimeEntryValue cycleTimeEntryUnit retoolTime piecesPerCycle cyclesPerPiece
      }
    }
  `;
}
