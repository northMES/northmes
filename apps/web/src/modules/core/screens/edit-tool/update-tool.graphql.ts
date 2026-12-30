// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreUpdateToolDocument as CoreUpdateTool,
  type CoreUpdateToolMutation,
  type CoreUpdateToolMutationVariables,
} from './update-tool.graphql.gen.ts';

// core.updateTool on the tool's edit form. pnpm gen writes its typed document to
// update-tool.graphql.gen.ts; this block never runs.
if (false) {
  gql`
    mutation CoreUpdateTool($input: CoreUpdateToolInput!) {
      coreUpdateTool(input: $input) {
        id
        code
        name
        scope
        version
        archivedAt
        updatedAt
      }
    }
  `;
}
