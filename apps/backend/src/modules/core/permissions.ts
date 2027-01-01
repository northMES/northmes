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
  'core.customer': ['read', 'create', 'update', 'archive'],
  'core.dashboardTab': ['manage'],
  'core.equipment': ['read', 'create', 'update', 'archive'],
  'core.equipmentGroup': ['read', 'create', 'update', 'archive'],
  'core.integration': ['manage'],
  'core.plant': ['create', 'update'],
  'core.role': ['read', 'manage'],
  'core.roleAssignment': ['manage'],
  'core.routing': ['read', 'manage', 'assignEquipment'],
  'core.settings': ['manage'],
  'core.tool': ['read', 'create', 'update', 'archive'],
  'core.user': ['read', 'create', 'block', 'resetPassword'],
  'core.warehouse': ['read', 'create', 'update', 'archive'],
} as const satisfies Readonly<Record<string, readonly string[]>>;

/**
 * Permissions reserved for Company admin in the default roles. A custom role can grant
 * core.settings:manage at a plant for presentation overrides. Data language still requires
 * that permission at the company.
 */
export const companyPermissions: readonly string[] = [
  'core.article:assign',
  'core.articleGroup:archive',
  'core.articleGroup:create',
  'core.articleGroup:update',
  'core.customer:archive',
  'core.customer:create',
  'core.customer:update',
  'core.integration:manage',
  'core.plant:create',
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
 * permission except those in companyPermissions. It can assign only roles whose permissions it holds.
 */
export function coreRoles(
  installed: readonly string[],
): Readonly<Record<string, readonly string[]>> {
  return {
    'company-admin': [...installed],
    'plant-admin': installed.filter((key) => !companyPermissions.includes(key)),
  };
}
