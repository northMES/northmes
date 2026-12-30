// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { CombinedGraphQLErrors } from '@apollo/client';

export function onlyArticleDenied(error: unknown) {
  return (
    CombinedGraphQLErrors.is(error) &&
    error.errors.length > 0 &&
    error.errors.every(
      ({ path, extensions }) =>
        extensions?.errorCode === 'core.forbidden' &&
        path?.at(-1) === 'article' &&
        (path[0] === 'planningProductionOrder' || path[0] === 'planningProductionOrderList'),
    )
  );
}
