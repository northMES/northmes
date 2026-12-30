// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreAddOperationToolDocument as CoreAddOperationTool,
  type CoreAddOperationToolMutation,
  type CoreAddOperationToolMutationVariables,
} from './add-operation-tool.graphql.gen.ts';

if (false) {
  gql`
    mutation CoreAddOperationTool($input: CoreAddOperationToolInput!) {
      coreAddOperationTool(input: $input) { id version }
    }
  `;
}
