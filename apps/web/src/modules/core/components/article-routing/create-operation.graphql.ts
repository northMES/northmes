// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { CoreCreateRoutingOperationDocument as CoreCreateRoutingOperation } from './create-operation.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreCreateRoutingOperation($input: CoreCreateRoutingOperationInput!) {
      coreCreateRoutingOperation(input: $input) { id version }
    }
  `;
}
