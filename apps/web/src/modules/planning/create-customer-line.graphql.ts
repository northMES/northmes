// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { PlanningCreateCustomerOrderLineDocument as PlanningCreateCustomerOrderLine } from './create-customer-line.graphql.gen.ts';

if (false) {
  gql`mutation PlanningCreateCustomerOrderLine($input:PlanningCreateCustomerOrderLineInput!){planningCreateCustomerOrderLine(input:$input){id version}}`;
}
