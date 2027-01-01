// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2027 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { CorePlantClockDocument as CorePlantClock } from './plant-clock.graphql.gen.ts';

if (false) {
  gql`
    query CorePlantClock {
      corePlantClock { timeZone productionDayStart }
    }
  `;
}
