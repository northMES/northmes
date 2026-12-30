// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { CoreUpdateCalendarVersionDocument as CoreUpdateCalendarVersion } from './update-calendar-version.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreUpdateCalendarVersion($input: CoreUpdateCalendarVersionInput!) {
      coreUpdateCalendarVersion(input:$input){ id version }
    }
  `;
}
