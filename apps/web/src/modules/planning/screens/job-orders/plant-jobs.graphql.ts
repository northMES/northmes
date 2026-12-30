// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  PlantJobPageDocument as PlantJobPage,
  type PlantJobPageQuery,
} from './plant-jobs.graphql.gen.ts';

if (false) {
  gql`
    query PlantJobPage($after:String,$before:String,$search:String,$late:Boolean,$status:String,$machine:ID,$articleId:ID,$sort:[JobOrderOrderBy!],$article:Boolean!,$calendar:Boolean!,$draft:Boolean!) {
      coreCalendars @include(if:$calendar) { isDefault timeZone }
      planningMyDraft @include(if:$draft) {
        splits { jobOrderId quantity status }
        changes { jobOrderId equipmentId setupStartAt endAt status }
      }
      planningJobOrders(after:$after,before:$before,search:$search,late:$late,status:$status,equipmentId:$machine,articleId:$articleId,orderBy:$sort){
        totalCount
        pageInfo { startCursor endCursor hasNextPage hasPreviousPage }
        edges { node {
          id displayNumber name sequence status quantity equipmentId setupStartAt endAt productionOrderId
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
