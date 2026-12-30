// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  CoreArchiveToolDocument as CoreArchiveTool,
  type CoreArchiveToolMutation,
  type CoreArchiveToolMutationVariables,
} from './archive-tool.graphql.gen.ts';

// core.archiveTool on the tool's page. pnpm gen writes its typed document to
// archive-tool.graphql.gen.ts; this block never runs.
if (false) {
  gql`
    mutation CoreArchiveTool($input: CoreArchiveToolInput!) {
      coreArchiveTool(input: $input) {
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
