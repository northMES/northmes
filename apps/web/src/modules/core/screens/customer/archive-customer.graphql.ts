// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreArchiveCustomerDocument as CoreArchiveCustomer,
  type CoreArchiveCustomerMutation,
  type CoreArchiveCustomerMutationVariables,
} from './archive-customer.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreArchiveCustomer($input: CoreArchiveCustomerInput!) {
      coreArchiveCustomer(input: $input) { id code name version archivedAt }
    }
  `;
}
