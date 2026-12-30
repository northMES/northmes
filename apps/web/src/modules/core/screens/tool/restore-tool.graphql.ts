// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreRestoreToolDocument as CoreRestoreTool,
  type CoreRestoreToolMutation,
  type CoreRestoreToolMutationVariables,
} from './restore-tool.graphql.gen.ts';

// core.restoreTool on the tool's page. pnpm gen writes its typed document to
// restore-tool.graphql.gen.ts; this block never runs.
if (false) {
  gql`
    mutation CoreRestoreTool($input: CoreRestoreToolInput!) {
      coreRestoreTool(input: $input) {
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
