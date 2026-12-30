// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

/** Use only within a company already selected by the full address. */
export function localPlantSlug(address: string): string {
  return address.slice(address.indexOf('/') + 1);
}

/** The shell uses the whole address for links, requests and caches. */
export function plantAddress(company: string | undefined, plant: string): string {
  return company === undefined ? plant : `${company}/${plant}`;
}
