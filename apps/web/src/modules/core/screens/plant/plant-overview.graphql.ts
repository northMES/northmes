// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { PlantOverviewDocument as PlantOverview } from './plant-overview.graphql.gen.ts';

if (false) {
  gql`
    query PlantOverview {
      coreCompanies {
        id name slug
        plants { id name slug version }
      }
      corePlantClock { timeZone productionDayStart }
      coreViewer { plantPermissions }
    }
  `;
}
