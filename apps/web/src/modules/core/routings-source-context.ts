// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import { useApolloClient } from '@apollo/client/react';
import { useShell } from '@northmes/web-sdk';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ExamplePlant } from '../../example-plant.ts';
import { localPlantSlug } from '../../ui/lib/plant-address.ts';
import { routingsApi } from './routings-api.ts';
import type {
  PlantRoutings,
  RoutingsPreview,
  RoutingsSnapshot,
  RoutingsSource,
} from './routings-data.ts';
import { g1RoutingsSource } from './routings-data-g1.ts';

const RoutingsSourceContext = createContext<RoutingsSource | null>(null);

/** Tests can supply a source without replacing the plant's Apollo client. */
export const RoutingsSourceProvider = RoutingsSourceContext.Provider;

/** What a routing page has of its data. */
export interface RoutingsState {
  readonly snapshot: RoutingsSnapshot | PlantRoutings | undefined;
  /** The error of a failed load, while no snapshot is shown. */
  readonly error: unknown;
  /** Loads again; the page's Try again, which stays busy until the load has settled. */
  readonly retry: () => Promise<void>;
}

/**
 * The snapshot a routing page reads: one load through the seam, with the page state the URL's
 * preview asks the mock source for. A change of the preview loads again. The fixture holds one
 * plant's routings, so another plant than the snapshot's reads none of them.
 */
export function useRoutings(
  preview: RoutingsPreview | undefined,
  {
    articleNumber,
    detail,
    after,
  }: { articleNumber?: string; detail?: boolean | 'operations'; after?: string } = {},
): RoutingsState {
  const supplied = useContext(RoutingsSourceContext);
  const { plant } = useShell();
  const client = useApolloClient();
  const api = useMemo(() => routingsApi(client, plant), [client, plant]);
  const examples = useContext(ExamplePlant);
  const source = examples ? (supplied ?? (preview ? g1RoutingsSource : api)) : api;
  const [attempt, setAttempt] = useState(0);
  const request = useMemo(
    () => () => source.load({ preview, articleNumber, detail, after }),
    [source, preview, articleNumber, detail, after],
  );
  const [result, setResult] = useState<{
    request: typeof request;
    snapshot?: RoutingsState['snapshot'];
    error?: unknown;
  }>();
  const snapshot = result?.request === request ? result.snapshot : undefined;
  /** Settles the promise of Try again once the load it started has settled. */
  const retryDone = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    // Keep the current routing mounted while a save refreshes its assignments. The dialog
    // returns focus to its trigger. A changed request still hides the previous snapshot.
    setResult((previous) =>
      previous?.request === request && previous.snapshot ? previous : undefined,
    );
    request()
      .then((loaded) => {
        if (!cancelled) setResult({ request, snapshot: loaded });
      })
      .catch((failure: unknown) => {
        if (!cancelled)
          setResult({ request, error: failure ?? new Error('The routings could not be loaded') });
      })
      .finally(() => {
        if (cancelled) return;
        retryDone.current?.();
        retryDone.current = undefined;
      });
    return () => {
      cancelled = true;
    };
  }, [request, attempt]);
  const ofPlant = useMemo(
    () =>
      snapshot === undefined ||
      snapshot.plant.slug === (source === api ? plant : localPlantSlug(plant))
        ? snapshot
        : { ...snapshot, routings: [] },
    [snapshot, plant, source, api],
  );
  return {
    snapshot: ofPlant,
    error: result?.request === request ? result.error : undefined,
    retry: () =>
      new Promise<void>((resolve) => {
        retryDone.current = resolve;
        setAttempt((count) => count + 1);
      }),
  };
}
