// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { ExamplePlant } from '../../example-plant.ts';
import type { CustomersPreview, CustomersSnapshot, CustomersSource } from './customers-data.ts';

const CustomersSourceContext = createContext<CustomersSource | null>(null);

/**
 * Only the design tests inject a snapshot. A URL cannot turn on fixture data.
 */
export const CustomersSourceProvider = CustomersSourceContext.Provider;

export function useCustomerPreview() {
  const examples = useContext(ExamplePlant);
  return useContext(CustomersSourceContext) !== null && examples;
}

/** What a customers page has of its data. */
export interface CustomersState {
  readonly snapshot: CustomersSnapshot | undefined;
  /** The error of a failed load, while no snapshot is shown. */
  readonly error: unknown;
  /** Loads again; the page's Try again, which stays busy until the load has settled. */
  readonly retry: () => Promise<void>;
}

/**
 * The snapshot a customers page reads: one load through the seam, with the page state the URL's
 * preview asks the mock source for. A change of the preview loads again.
 */
export function useCustomers(preview: CustomersPreview | undefined): CustomersState {
  const source = useContext(CustomersSourceContext);
  const [snapshot, setSnapshot] = useState<CustomersSnapshot | undefined>(undefined);
  const [error, setError] = useState<unknown>(undefined);
  const [attempt, setAttempt] = useState(0);
  /** Settles the promise of Try again once the load it started has settled. */
  const retryDone = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    setSnapshot(undefined);
    setError(undefined);
    source
      .load({ preview })
      .then((loaded) => {
        if (!cancelled) setSnapshot(loaded);
      })
      .catch((failure: unknown) => {
        if (!cancelled) setError(failure ?? new Error('The customers could not be loaded'));
      })
      .finally(() => {
        if (cancelled) return;
        retryDone.current?.();
        retryDone.current = undefined;
      });
    return () => {
      cancelled = true;
    };
  }, [source, preview, attempt]);
  return {
    snapshot,
    error,
    retry: () =>
      new Promise<void>((resolve) => {
        retryDone.current = resolve;
        setAttempt((count) => count + 1);
      }),
  };
}
