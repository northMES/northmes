// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { PlanningCreateCustomerOrderDocument as PlanningCreateCustomerOrder } from './create-customer-order.graphql.gen.ts';

if (false) {
  gql`mutation PlanningCreateCustomerOrder($input:PlanningCreateCustomerOrderInput!){planningCreateCustomerOrder(input:$input){id number version}}`;
}
