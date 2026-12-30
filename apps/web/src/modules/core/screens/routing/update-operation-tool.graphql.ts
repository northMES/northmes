// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreUpdateOperationToolDocument as CoreUpdateOperationTool,
  type CoreUpdateOperationToolMutation,
  type CoreUpdateOperationToolMutationVariables,
} from './update-operation-tool.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreUpdateOperationTool($input: CoreUpdateOperationToolInput!) {
      coreUpdateOperationTool(input: $input) { id version }
    }
  `;
}
