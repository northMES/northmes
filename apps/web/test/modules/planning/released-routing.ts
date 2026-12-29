// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';

/** The routing a planner would see on the new order form. */
export function releasedRouting(article: string) {
  const routing = g1Snapshot().routings?.find((each) => each.article === article);
  if (!routing) throw new Error(`Missing routing for ${article}`);
  return routing;
}
