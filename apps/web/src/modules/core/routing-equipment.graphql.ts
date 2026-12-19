// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreRoutingEquipmentDocument as CoreRoutingEquipment,
  type CoreRoutingEquipmentQuery,
  type CoreRoutingEquipmentQueryVariables,
} from './routing-equipment.graphql.gen.ts';

if (false) {
  gql`
    query CoreRoutingEquipment($articleId: ID!, $after: String) {
      coreRoutingEquipment(articleId: $articleId, first: 50, after: $after) {
        edges {
          node {
            id routingOperationId machineCode machineName isDefault cycleTime
            cycleTimeEntry { value unit }
            retoolTimeEntry { value unit }
            piecesPerCycle cyclesPerPiece
          }
        }
        pageInfo { hasNextPage endCursor }
      }
    }
  `;
}
