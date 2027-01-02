// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

export function canReadTimeline(permissions: readonly string[] = []) {
  return [
    'planning.productionOrder:read',
    'core.calendar:read',
    'core.equipment:read',
    'core.equipmentGroup:read',
  ].every((key) => permissions.includes(key));
}
