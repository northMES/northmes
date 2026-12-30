// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  TimelineMachinesDocument as TimelineMachines,
  type TimelineMachinesQuery,
} from './timeline-machines.graphql.gen.ts';

if (false) {
  gql`
    query TimelineMachines($after:String,$groups:Boolean! = true) {
      coreEquipmentList(first:100,after:$after,includeArchived:true){
        pageInfo { hasNextPage endCursor }
        edges { node { id code name archivedAt isPlannable calendarId group @include(if:$groups) { id code name color } } }
      }
    }
  `;
}
