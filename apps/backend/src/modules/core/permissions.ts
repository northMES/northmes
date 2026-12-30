// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

/**
 * The permissions of the core module, resource to actions (ADR 0010). northmes migrate writes each
 * as `<resource>:<action>` into core.permission.
 */
export const corePermissions = {
  'core.article': ['read', 'create', 'update', 'archive', 'assign'],
  'core.articleGroup': ['read', 'create', 'update', 'archive'],
  'core.calendar': ['read', 'manage'],
  'core.customer': ['read'],
  'core.dashboardTab': ['manage'],
  'core.equipment': ['read', 'create', 'update', 'archive'],
  'core.equipmentGroup': ['read', 'create', 'update', 'archive'],
  'core.integration': ['manage'],
  'core.role': ['read', 'manage'],
  'core.roleAssignment': ['manage'],
  'core.routing': ['read', 'manage', 'assignEquipment'],
  'core.settings': ['manage'],
  'core.tool': ['read', 'create', 'update', 'archive'],
  'core.user': ['read', 'create', 'block', 'resetPassword'],
  'core.warehouse': ['read', 'create', 'update', 'archive'],
} as const satisfies Readonly<Record<string, readonly string[]>>;

/**
 * The permissions that the API checks only at the company: assigning articles to plants (ADR 0073),
 * changing article groups and warehouses, creating and revoking integration
 * tokens (ADR 0073), editing roles, creating users, blocking them and resetting their passwords.
 * Plant admin holds every installed permission but these.
 */
export const companyPermissions: readonly string[] = [
  'core.article:assign',
  'core.articleGroup:archive',
  'core.articleGroup:create',
  'core.articleGroup:update',
  'core.integration:manage',
  'core.role:manage',
  'core.routing:manage',
  'core.settings:manage',
  'core.user:block',
  'core.user:create',
  'core.user:resetPassword',
  'core.warehouse:archive',
  'core.warehouse:create',
  'core.warehouse:update',
];

/** The key of core's Company admin role in core.role, `<module>-<role>`. */
export const companyAdminRoleKey = 'core-company-admin';

/**
 * The default roles of the core module, role key to permission keys, from the permissions of every
 * installed module (ADR 0010). northmes migrate gives every company each of them as a role of
 * origin module, and a new company gets them when it is created, so a permission of a module or a
 * plugin installed later reaches them at the next migrate. Company admin holds every installed
 * permission, so its holder can assign any role (ADR 0066, M-61). Plant admin holds every installed
 * permission except the company-level ones, so at its plant it can assign any role but Company
 * admin.
 */
export function coreRoles(
  installed: readonly string[],
): Readonly<Record<string, readonly string[]>> {
  return {
    'company-admin': [...installed],
    'plant-admin': installed.filter((key) => !companyPermissions.includes(key)),
  };
}
