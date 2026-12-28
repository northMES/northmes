// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useApolloClient } from '@apollo/client/react';
import { useEffect, useRef, useState } from 'react';
import { PlanningBoardChanges } from './board-changes.graphql.ts';
import { watchBoard } from './board-refresh.ts';

export function useBoardRefresh(
  initialCursor: string,
  loaded: ReadonlySet<string> | undefined,
  refresh: () => void,
  expires?: Map<string, number>,
  isPartial?: () => boolean,
) {
  const client = useApolloClient();
  const [connected, setConnected] = useState(true);
  const current = useRef({ loaded, refresh, expires, isPartial });
  useEffect(() => {
    current.current = { loaded, refresh, expires, isPartial };
  }, [loaded, refresh, expires, isPartial]);
  const enabled = loaded !== undefined;
  useEffect(() => {
    if (!enabled) return;
    return watchBoard(
      async (after) => {
        const { data } = await client.query({
          query: PlanningBoardChanges,
          variables: { after: after ?? null },
          fetchPolicy: 'no-cache',
        });
        if (!data) throw new Error('Missing board changes.');
        return data.planningBoardChanges;
      },
      () => ({ ...current.current, partial: current.current.isPartial?.() ?? false }),
      initialCursor,
      setConnected,
    );
  }, [client, enabled, initialCursor]);
  return connected;
}
