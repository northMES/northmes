// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  PlantOrderDetailsDocument as PlantOrderDetails,
  type PlantOrderDetailsQuery,
} from './plant-order.graphql.gen.ts';

if (false) {
  gql`
    query PlantOrderDetails($id:ID!, $after:String, $before:String) {
      coreViewer { plantPermissions }
      planningProductionOrders { id number parentOrderId }
      planningProductionOrder(id:$id) {
        id number quantity stockUnit deadlineDate deadlineTime status routingSnapshotStatus version parentOrderId
        lateFacts { delayS }
        article { id code name }
      }
      planningDeadlineRule { value source }
      planningJobOrders(productionOrderId:$id, after:$after, before:$before) {
        edges { node { id displayNumber name quantity status operationStatus equipmentId cycleTimeEntry { value unit } } }
        pageInfo { startCursor endCursor hasNextPage hasPreviousPage }
      }
    }
  `;
}
