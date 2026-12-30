// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import { useEveryPage } from './master-data/use-every-page.ts';
import { CoreTools } from './tools.graphql.ts';

export function useTools(includeArchived: boolean, search?: string) {
  return useEveryPage(
    CoreTools,
    'coreTools',
    { includeArchived, ...(search && { search }) },
    'cache-and-network',
  );
}
