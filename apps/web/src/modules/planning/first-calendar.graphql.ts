// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { FirstCalendarDocument as FirstCalendar } from './first-calendar.graphql.gen.ts';

if (false) {
  gql`
    mutation FirstCalendar($input: CoreCreateCalendarVersionInput!) {
      coreCreateCalendarVersion(input:$input){ id calendarId }
    }
  `;
}
