// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreUpdateCustomerDocument as CoreUpdateCustomer,
  type CoreUpdateCustomerMutation,
  type CoreUpdateCustomerMutationVariables,
} from './update-customer.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreUpdateCustomer($input: CoreUpdateCustomerInput!) {
      coreUpdateCustomer(input: $input) { id code name version archivedAt }
    }
  `;
}
