// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { WorkloadClockDocument as WorkloadClock } from './workload-clock.graphql.gen.ts';

if (false) {
  gql`
    query WorkloadClock {
      coreCalendars { isDefault timeZone productionDayStart }
    }
  `;
}
