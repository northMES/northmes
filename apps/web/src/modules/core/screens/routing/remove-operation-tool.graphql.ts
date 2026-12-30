// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreRemoveOperationToolDocument as CoreRemoveOperationTool,
  type CoreRemoveOperationToolMutation,
  type CoreRemoveOperationToolMutationVariables,
} from './remove-operation-tool.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreRemoveOperationTool($input: CoreRemoveOperationToolInput!) {
      coreRemoveOperationTool(input: $input) { id version }
    }
  `;
}
