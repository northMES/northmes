// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreCalendarDeviationsDocument as CoreCalendarDeviations,
  type CoreCalendarDeviationsQuery,
  type CoreCalendarDeviationsQueryVariables,
} from './calendar-deviations.graphql.gen.ts';

if (false) {
  gql`
    query CoreCalendarDeviations {
      coreViewer { plantPermissions }
      coreCalendars { isDefault timeZone }
      coreCalendarDeviations { id kind startsLocal endsLocal reason equipmentIds }
    }
  `;
}
