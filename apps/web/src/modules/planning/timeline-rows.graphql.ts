// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  TimelineRowsDocument as TimelineRows,
  type TimelineRowsQuery,
} from './timeline-rows.graphql.gen.ts';

if (false) {
  gql`
    query TimelineRows($first:Int,$after:String,$last:Int,$before:String,$search:String,$showArticle:Boolean!,$withJobsOnly:Boolean!,$orderIds:[ID!],$orderBy:[GanttRowOrderBy!]) {
      planningGanttRows(first:$first,after:$after,last:$last,before:$before,search:$search,withJobsOnly:$withJobsOnly,orderIds:$orderIds,orderBy:$orderBy){
        totalCount
        pageInfo { startCursor endCursor hasNextPage hasPreviousPage }
        edges { node {
          id
          firstSetupStartAt lastEndAt
          order { id number parentOrder { id number } quantity deadlineDate deadlineTime priority status routingSnapshotStatus article @include(if:$showArticle) { code name nameTranslation(locale:"en") { text locale } } }
        } }
      }
    }
  `;
}
