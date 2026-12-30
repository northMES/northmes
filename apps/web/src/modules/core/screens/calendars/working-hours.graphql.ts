// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  WorkingHoursDocument as WorkingHours,
  type WorkingHoursQuery,
} from './working-hours.graphql.gen.ts';

if (false) {
  gql`
    query WorkingHours {
      coreViewer { plantPermissions }
      corePlantClock { timeZone productionDayStart }
      coreCalendars {
        id name isDefault timeZone productionDayStart
        versions { id version effectiveFrom frozen weeksJson weekRule }
      }
    }
  `;
}
