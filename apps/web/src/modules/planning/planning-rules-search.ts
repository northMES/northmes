// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { z } from 'zod';

/**
 * Explicit previews use G1 and never read or write plant settings.
 */
export type PlanningRulesPreview = 'g1' | 'loading' | 'error' | 'forbidden';

/** The URL keys of the planning rules page: only the preview; an unknown value falls back to none. */
export interface PlanningRulesSearch {
  readonly preview?: PlanningRulesPreview;
}

const preview = z.enum(['g1', 'loading', 'error', 'forbidden']).optional().catch(undefined);

export function planningRulesSearch(raw: Record<string, unknown>): PlanningRulesSearch {
  const parsed = preview.parse(raw.preview);
  return parsed === undefined ? {} : { preview: parsed };
}
