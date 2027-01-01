// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { PlanningUpdateCustomerOrderDocument as PlanningUpdateCustomerOrder } from './update-customer-order.graphql.gen.ts';

if (false) {
  gql`mutation PlanningUpdateCustomerOrder($input:PlanningUpdateCustomerOrderInput!){planningUpdateCustomerOrder(input:$input){id version}}`;
}
