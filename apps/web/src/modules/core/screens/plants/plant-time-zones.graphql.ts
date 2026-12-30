// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { CorePlantTimeZonesDocument as CorePlantTimeZones } from './plant-time-zones.graphql.gen.ts';

if (false) {
  gql`query CorePlantTimeZones($companyId: ID!) {
    corePlantTimeZones(companyId:$companyId)
  }`;
}
