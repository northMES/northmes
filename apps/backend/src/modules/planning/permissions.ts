// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

/**
 * The permissions of the planning module, resource to actions (ADR 0010). northmes migrate writes
 * each as `<resource>:<action>` into core.permission.
 */
export const planningPermissions = {
  'planning.jobOrder': ['breakLock', 'lock', 'schedule'],
  'planning.productionOrder': ['create', 'read', 'release', 'update'],
  'planning.settings': ['manage'],
  'planning.stock': ['count', 'read'],
} as const satisfies Readonly<Record<string, readonly string[]>>;

/**
 * The default roles of the planning module, role key to permission keys (ADR 0010). northmes
 * migrate gives every company each of them as a role of origin module. Both read the articles the
 * orders make.
 */
export const planningRoles = {
  planner: [
    'core.article:read',
    'core.calendar:read',
    'core.equipment:read',
    'core.equipmentGroup:read',
    'core.routing:read',
    'core.tool:read',
    'core.warehouse:read',
    'planning.jobOrder:lock',
    'planning.jobOrder:schedule',
    'planning.productionOrder:create',
    'planning.productionOrder:read',
    'planning.productionOrder:release',
    'planning.productionOrder:update',
  ],
  viewer: ['core.article:read', 'planning.productionOrder:read'],
} as const satisfies Readonly<Record<string, readonly string[]>>;
