// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { PlantJobAccessDocument as PlantJobAccess } from './plant-job-access.graphql.gen.ts';

if (false) {
  gql`
    query PlantJobAccess {
      coreViewer { plantPermissions }
      planningBoardChanges { cursor }
    }
  `;
}
