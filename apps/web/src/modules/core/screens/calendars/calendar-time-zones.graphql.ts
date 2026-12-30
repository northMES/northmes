// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { CalendarTimeZonesDocument as CalendarTimeZones } from './calendar-time-zones.graphql.gen.ts';

if (false) {
  gql`
    query CalendarTimeZones {
      coreCalendarTimeZones
    }
  `;
}
