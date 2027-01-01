// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { GraphQLSchemaHost } from '@nestjs/graphql';
import { withInRepoApp } from '../../src/boot/in-repo-app.ts';

// Resolve Nest and the validation rules from the backend's own dependencies.
export { maxAliasesRule } from '@escape.tech/graphql-armor-max-aliases';
export { maxDepthRule } from '@escape.tech/graphql-armor-max-depth';

export function inRepoSchema() {
  return withInRepoApp(async (app) => app.get(GraphQLSchemaHost).schema);
}
