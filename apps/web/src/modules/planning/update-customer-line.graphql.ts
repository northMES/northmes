// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { PlanningUpdateCustomerOrderLineDocument as PlanningUpdateCustomerOrderLine } from './update-customer-line.graphql.gen.ts';

if (false) {
  gql`mutation PlanningUpdateCustomerOrderLine($input:PlanningUpdateCustomerOrderLineInput!){planningUpdateCustomerOrderLine(input:$input){id version}}`;
}
