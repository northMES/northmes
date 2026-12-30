// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { PendingStockOrderDocument as PendingStockOrder } from './pending-stock-order.graphql.gen.ts';

if (false) {
  gql`
    query PendingStockOrder($id: ID!) {
      planningProductionOrder(id: $id) { id number }
    }
  `;
}
