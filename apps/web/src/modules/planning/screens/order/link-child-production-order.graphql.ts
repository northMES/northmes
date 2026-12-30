// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { PlanningLinkChildProductionOrderDocument as PlanningLinkChildProductionOrder } from './link-child-production-order.graphql.gen.ts';

if (false) {
  gql`
    mutation PlanningLinkChildProductionOrder($input: PlanningLinkChildProductionOrderInput!) {
      planningLinkChildProductionOrder(input:$input) { id version parentOrderId }
    }
  `;
}
