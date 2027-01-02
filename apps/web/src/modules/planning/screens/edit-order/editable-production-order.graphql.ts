// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { EditableProductionOrderDocument as EditableProductionOrder } from './editable-production-order.graphql.gen.ts';

if (false) {
  gql`
    query EditableProductionOrder($id: ID!) {
      coreViewer { userId plantPermissions companyPermissions plants { plantId permissions } }
      planningDeadlineRule { value source }
      planningProductionOrder(id: $id) {
        id number version manualStockOrder priority deadlineDate deadlineTime
      }
    }
  `;
}
