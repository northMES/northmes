// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useApolloClient } from '@apollo/client/react';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { PlanningBoardChanges } from './board-changes.graphql.ts';
import { type boardRefresh, watchBoard } from './board-refresh.ts';

const BoardChangeContext = createContext<ReturnType<typeof boardRefresh>['publish'] | undefined>(
  undefined,
);
export const BoardChangeProvider = BoardChangeContext.Provider;

export async function readChanges(client: ReturnType<typeof useApolloClient>, after?: string) {
  const { data } = await client.query({
    query: PlanningBoardChanges,
    variables: { after: after ?? null },
    fetchPolicy: 'no-cache',
  });
  if (!data) throw new Error('Missing board changes.');
  return data.planningBoardChanges;
}

export function useBoardRefresh(
  initialCursor: string,
  loaded: ReadonlySet<string> | undefined,
  refresh: () => void,
  expires?: Map<string, number>,
  isPartial?: () => boolean,
) {
  const client = useApolloClient();
  const publish = useContext(BoardChangeContext);
  const [connected, setConnected] = useState(true);
  const current = useRef({ loaded, refresh, expires, isPartial });
  useEffect(() => {
    current.current = { loaded, refresh, expires, isPartial };
  }, [loaded, refresh, expires, isPartial]);
  const enabled = loaded !== undefined;
  useEffect(() => {
    if (!enabled) return;
    return watchBoard(
      (after) => readChanges(client, after),
      () => ({
        ...current.current,
        partial: current.current.isPartial?.() ?? false,
        refresh(ids, cursor) {
          publish?.(ids, cursor);
          current.current.refresh();
        },
      }),
      initialCursor,
      setConnected,
    );
  }, [client, enabled, initialCursor, publish]);
  return connected;
}
