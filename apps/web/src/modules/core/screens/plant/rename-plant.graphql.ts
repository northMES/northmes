// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2027 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { CoreRenamePlantDocument as CoreRenamePlant } from './rename-plant.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreRenamePlant($input: CoreRenamePlantInput!) {
      coreRenamePlant(input: $input) { id name slug version }
    }
  `;
}
