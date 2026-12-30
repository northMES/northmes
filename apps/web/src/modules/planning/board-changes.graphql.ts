// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { PlanningBoardChangesDocument as PlanningBoardChanges } from './board-changes.graphql.gen.ts';

if (false) {
  gql`
    query PlanningBoardChanges($after: ID, $from: DateTime, $to: DateTime) {
      planningBoardChanges(after: $after, from: $from, to: $to) {
        cursor changedJobOrderIds outsideProductionOrderIds
      }
    }
  `;
}
