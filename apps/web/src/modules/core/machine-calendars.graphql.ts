// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  MachineCalendarsDocument as MachineCalendars,
  type MachineCalendarsQuery,
  type MachineCalendarsQueryVariables,
} from './machine-calendars.graphql.gen.ts';

if (false) {
  gql`
    query MachineCalendars {
      corePlantClock { timeZone }
      coreCalendars { id name isDefault timeZone }
    }
  `;
}
