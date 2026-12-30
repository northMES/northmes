// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
/** This settings page must also work before the company has a plant. */
export const plantsPath = '/settings/$companyId/core/plants';
export function plantsHref(companyId: string) {
  return plantsPath.replace('$companyId', encodeURIComponent(companyId));
}
