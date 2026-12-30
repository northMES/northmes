// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { CalendarMachinesDocument as CalendarMachines } from './calendar-machines.graphql.gen.ts';

if (false) {
  gql`
    query CalendarMachines($after:String) {
      coreEquipmentList(first:100,after:$after,includeArchived:false,orderBy:[{field:CODE,direction:ASC}]) {
        pageInfo { hasNextPage endCursor }
        edges { node { id code name version calendarId } }
      }
    }
  `;
}
