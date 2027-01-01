// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

/** Only the explicit choice of plant data travels between pages. */
export function plantSource(search: Record<string, unknown>): Record<string, string> {
  return search.source === 'plant' ? { source: 'plant' } : {};
}

/** Replace a view without restoring cleared filters. An explicit source in the new view wins. */
export function keepPlantSource<T extends object>(next: T) {
  return (previous: Record<string, unknown>) => ({ ...plantSource(previous), ...next });
}
