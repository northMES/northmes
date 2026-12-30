// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreCreateCustomerDocument as CoreCreateCustomer,
  type CoreCreateCustomerMutation,
  type CoreCreateCustomerMutationVariables,
} from './create-customer.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreCreateCustomer($input: CoreCreateCustomerInput!) {
      coreCreateCustomer(input: $input) { id code name version archivedAt }
    }
  `;
}
