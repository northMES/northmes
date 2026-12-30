// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { TimelineBoardRowsDocument as TimelineBoardRows } from './timeline-board-rows.graphql.gen.ts';

// Board batches and searches need no parent lookup. Leave room for a reconnect in the rate window.
if (false) {
  gql`
    query TimelineBoardRows($first:Int,$after:String,$last:Int,$before:String,$search:String,$showArticle:Boolean!,$withJobsOnly:Boolean!,$orderIds:[ID!]) {
      planningGanttRows(first:$first,after:$after,last:$last,before:$before,search:$search,withJobsOnly:$withJobsOnly,orderIds:$orderIds){
        totalCount
        pageInfo { startCursor endCursor hasNextPage hasPreviousPage }
        edges { node {
          id
          firstSetupStartAt lastEndAt
          order { id number quantity deadlineDate deadlineTime priority status routingSnapshotStatus article @include(if:$showArticle) { code name nameTranslation(locale:"en") { text locale } } }
        } }
      }
    }
  `;
}
