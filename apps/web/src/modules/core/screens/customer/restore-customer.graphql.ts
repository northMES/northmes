// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreRestoreCustomerDocument as CoreRestoreCustomer,
  type CoreRestoreCustomerMutation,
  type CoreRestoreCustomerMutationVariables,
} from './restore-customer.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreRestoreCustomer($input: CoreRestoreCustomerInput!) {
      coreRestoreCustomer(input: $input) { id code name version archivedAt }
    }
  `;
}
