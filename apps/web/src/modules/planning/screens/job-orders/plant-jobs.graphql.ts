// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  PlantJobPageDocument as PlantJobPage,
  type PlantJobPageQuery,
} from './plant-jobs.graphql.gen.ts';

if (false) {
  gql`
    query PlantJobPage($after:String,$before:String,$search:String,$late:Boolean,$statuses:[String!],$equipmentIds:[ID!],$articleIds:[ID!],$equipmentPacked:String,$articlePacked:String,$sort:[JobOrderOrderBy!],$article:Boolean!,$equipment:Boolean!,$calendar:Boolean!,$draft:Boolean!) {
      coreCalendars @include(if:$calendar) { isDefault timeZone }
      statusCounts: planningJobOrderFacets(field:"status",withMyDraft:$draft,search:$search,late:$late,equipmentIds:$equipmentIds,articleIds:$articleIds,equipmentPacked:$equipmentPacked,articlePacked:$articlePacked){value count}
      machineCounts: planningJobOrderFacets(field:"equipment",withMyDraft:$draft,search:$search,late:$late,statuses:$statuses,articleIds:$articleIds,articlePacked:$articlePacked) @include(if:$equipment){value count}
      articleCounts: planningJobOrderFacets(field:"article",withMyDraft:$draft,search:$search,late:$late,statuses:$statuses,equipmentIds:$equipmentIds,articleIds:$articleIds,equipmentPacked:$equipmentPacked,articlePacked:$articlePacked) @include(if:$article){value count code}
      planningJobOrders(withMyDraft:$draft,after:$after,before:$before,search:$search,late:$late,statuses:$statuses,equipmentIds:$equipmentIds,articleIds:$articleIds,equipmentPacked:$equipmentPacked,articlePacked:$articlePacked,orderBy:$sort){
        totalCount
        pageInfo { startCursor endCursor hasNextPage hasPreviousPage }
        edges { node {
          id displayNumber name sequence status quantity equipmentId setupStartAt endAt productionOrderId draftStatus draftSplitQuantity groupCount startDayTimeZone
          softLock { mine expiresAt }
          operation { isLocked }
          productionOrder {
            number stockUnit deadlineDate deadlineTime
            article @include(if:$article) { id code name }
            lateFacts { deadlineAt plannedEndAt delayS }
          }
        } }
      }
    }
  `;
}
