// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreCustomerDocument as CoreCustomer,
  type CoreCustomerQuery,
  type CoreCustomerQueryVariables,
} from './customer.graphql.gen.ts';

import type { CoreCustomerQuery } from './customer.graphql.gen.ts';
export type Customer = NonNullable<CoreCustomerQuery['coreCustomer']>;
if (false) {
  gql`
    query CoreCustomer($id: ID!) {
      coreCustomer(id: $id) { id code name version archivedAt }
    }
  `;
}
