// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { CoreCreateCalendarVersionDocument as CoreCreateCalendarVersion } from './create-calendar-version.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreCreateCalendarVersion($input: CoreCreateCalendarVersionInput!) {
      coreCreateCalendarVersion(input:$input){ id calendarId }
    }
  `;
}
