// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { AssignCalendarDocument as AssignCalendar } from './assign-calendar.graphql.gen.ts';

if (false) {
  gql`
    mutation AssignCalendar($input: CoreSetEquipmentCalendarInput!) {
      coreSetEquipmentCalendar(input:$input){ id calendarId version }
    }
  `;
}
