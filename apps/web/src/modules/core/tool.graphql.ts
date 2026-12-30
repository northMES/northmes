// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';
import type { CoreToolQuery } from './tool.graphql.gen.ts';

export {
  CoreToolDocument as CoreTool,
  type CoreToolQuery,
  type CoreToolQueryVariables,
} from './tool.graphql.gen.ts';

/** A tool with the fields its page and its form show and the version a change sends. */
export type Tool = NonNullable<CoreToolQuery['coreTool']>;

// The tool with this id among those the plant sees, or null. The tool's page and its
// edit form read it. pnpm gen writes its typed document to tool.graphql.gen.ts; this
// block never runs.
if (false) {
  gql`
    query CoreTool($id: ID!) {
      coreTool(id: $id) {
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
