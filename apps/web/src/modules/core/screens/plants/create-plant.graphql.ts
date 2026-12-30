// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { CoreCreatePlantDocument as CoreCreatePlant } from './create-plant.graphql.gen.ts';

if (false) {
  gql`mutation CoreCreatePlant($input: CoreCreatePlantInput!) {
    coreCreatePlant(input:$input){ id slug name }
  }`;
}
