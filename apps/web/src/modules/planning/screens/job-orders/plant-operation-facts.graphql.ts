// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  PlantOperationFactsDocument as PlantOperationFacts,
  type PlantOperationFactsQuery,
} from './plant-operation-facts.graphql.gen.ts';

if (false) {
  gql`
    query PlantOperationFacts($id: ID!) {
      planningOrderLateDetails(id: $id) {
        facts {
          asOf deadlineAt deadlineRule plannedEndAt delayS forwardFallback
          fixedJobOrderIds hardLockedJobOrderIds softLocked confirmedConflictKinds
        }
        operations { sequence waitWorkingS plannedRunS }
      }
    }
  `;
}
