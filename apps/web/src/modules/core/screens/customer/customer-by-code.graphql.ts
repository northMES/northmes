// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreCustomerByCodeDocument as CoreCustomerByCode,
  type CoreCustomerByCodeQuery,
  type CoreCustomerByCodeQueryVariables,
} from './customer-by-code.graphql.gen.ts';

if (false) {
  gql`
    query CoreCustomerByCode($code: String!) {
      coreCustomerByCode(code: $code) { id code name version archivedAt }
    }
  `;
}
