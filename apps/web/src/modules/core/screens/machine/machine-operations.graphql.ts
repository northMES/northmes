// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreMachineOperationsDocument as CoreMachineOperations,
  type CoreMachineOperationsQuery,
  type CoreMachineOperationsQueryVariables,
} from './machine-operations.graphql.gen.ts';

if (false) {
  gql`
    query CoreMachineOperations($equipmentId:ID!, $after:String) {
      coreMachineOperations(equipmentId:$equipmentId, first:100, after:$after) {
        edges { node { id articleNumber operationNumber name isDefault } }
        pageInfo { hasNextPage endCursor }
      }
    }
  `;
}
