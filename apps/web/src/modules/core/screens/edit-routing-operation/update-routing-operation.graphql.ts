// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreUpdateRoutingOperationDocument as CoreUpdateRoutingOperation,
  type CoreUpdateRoutingOperationMutation,
  type CoreUpdateRoutingOperationMutationVariables,
} from './update-routing-operation.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreUpdateRoutingOperation($input: CoreUpdateRoutingOperationInput!) {
      coreUpdateRoutingOperation(input: $input) { id version }
    }
  `;
}
