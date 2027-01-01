// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { ExamplePlant } from '../../example-plant.ts';
import type {
  PlantSettingsPreview,
  PlantSettingsSnapshot,
  PlantSettingsSource,
} from './plant-settings-data.ts';
import { g1PlantSettingsSource } from './plant-settings-data-g1.ts';

const PlantSettingsSourceContext = createContext<PlantSettingsSource>(g1PlantSettingsSource);

/**
 * Hands the plant settings pages another data source than the fixture G1, as a test does with a
 * changed snapshot; the app renders none and the pages read the fixture.
 */
export const PlantSettingsSourceProvider = PlantSettingsSourceContext.Provider;

function usePlantSettingsSource() {
  const source = useContext(PlantSettingsSourceContext);
  return useContext(ExamplePlant) ? source : undefined;
}

/** What a plant settings page has of its data. */
export interface PlantSettingsState {
  readonly loading: boolean;
  readonly snapshot: PlantSettingsSnapshot | undefined;
  /** The error of a failed load, while no snapshot is shown. */
  readonly error: unknown;
  /** Loads again; the page's Try again, which stays busy until the load has settled. */
  readonly retry: () => Promise<void>;
}

/**
 * The snapshot a plant settings page reads: one load through the seam, with the page state the
 * URL's preview asks the mock source for. A change of the preview loads again.
 */
export function usePlantSettings(preview: PlantSettingsPreview | undefined): PlantSettingsState {
  const source = usePlantSettingsSource();
  const [snapshot, setSnapshot] = useState<PlantSettingsSnapshot | undefined>(undefined);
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
        if (!cancelled) setError(failure ?? new Error('The plant settings could not be loaded'));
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
    loading: !!source && snapshot === undefined && error === undefined,
    snapshot: source && snapshot,
    error: source && error,
    retry: () =>
      new Promise<void>((resolve) => {
        retryDone.current = resolve;
        setAttempt((count) => count + 1);
      }),
  };
}
