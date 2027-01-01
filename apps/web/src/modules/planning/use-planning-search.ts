// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useSearch } from '@tanstack/react-router';
import { useContext, useMemo } from 'react';
import { ExamplePlant } from '../../example-plant.ts';

/** A shared link can select plant data at a demo plant, never examples at another plant. */
export function usePlanningSearch(): Record<string, unknown> {
  const search = useSearch({ strict: false });
  const examples = useContext(ExamplePlant);
  return useMemo(() => {
    if (examples) return search;
    const { preview: _, volume: _volume, ...view } = search;
    return { ...view, source: 'plant' };
  }, [examples, search]);
}
