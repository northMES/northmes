// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { StockUnitCode, Translation } from '@northmes/contracts';
import type { MasterDataTable } from '@northmes/sdk/master-data';
import type { ColumnType, Generated, GeneratedAlways } from 'kysely';

/** core.article, as its migrations shape it: an article of a company (ADR 0073). */
export interface ArticleTable {
  id: Generated<string>;
  /** The company's node, where every article of the company sits. */
  scope_id: string;
  version: Generated<number>;
  code: string;
  name: string;
  /** lower(code), which the unique index of the code within the company holds. */
  code_key: GeneratedAlways<string>;
  /** The article's company, the same as scope_id. */
  company_id: string;
  /** The company's span, an int8range as Postgres writes it (ADR 0009). */
  scope_span: string;
  /** Assigned to every plant of the company, those created later included. */
  all_plants: Generated<boolean>;
  /** The one plant the article is assigned to, or the company otherwise: where it is changed. */
  edit_scope_id: string;
  /** When the article was archived, or null while it is active (ADR 0006). */
  archived_at: Date | null;
  /** When the article last changed, its creation included; an update trigger moves it on. */
  updated_at: Generated<Date>;
  /** A stock unit code of the unit catalog, PIECE unless one was chosen (ADR 0023). */
  stock_unit: Generated<StockUnitCode>;
  /** The article's note, or null. */
  note: string | null;
  /** The integration that created the article through core.upsertArticle, or null for NorthMES. */
  source: string | null;
  /** When the article was created. */
  created_at: Generated<Date>;
  /**
   * The translations of the article's name (ADR 0053). pg reads jsonb as the array and writes a
   * JSON string, since it would write a JavaScript array as a Postgres array.
   */
  translations: ColumnType<Translation[], string | undefined, string>;
  /** The article group the article picked, of its company, or null. */
  article_group_id: string | null;
}

/** core.article_group: an article group of a company, a register of the company. */
export interface ArticleGroupTable {
  id: Generated<string>;
  /** The company's node, the same as company_id. */
  scope_id: string;
  company_id: string;
  version: Generated<number>;
  code: string;
  /** lower(code), which the unique index of the code within the company holds. */
  code_key: GeneratedAlways<string>;
  name: string;
  /** The translations of the name (ADR 0053), written as a JSON string. */
  translations: ColumnType<Translation[], string | undefined, string>;
  archived_at: Date | null;
  created_at: Generated<Date>;
  /** When the group last changed, its creation included; an update trigger moves it on. */
  updated_at: Generated<Date>;
}

/** core.customer: a customer of a company, a register of the company with a number and a name. */
export interface CustomerTable {
  id: Generated<string>;
  /** The company's node, the same as company_id. */
  scope_id: string;
  company_id: string;
  version: Generated<number>;
  /** The customer number. */
  code: string;
  /** lower(code), which the unique index of the number within the company holds. */
  code_key: GeneratedAlways<string>;
  name: string;
  created_at: Generated<Date>;
  /** When the customer last changed, its creation included; an update trigger moves it on. */
  updated_at: Generated<Date>;
}

/** core.equipment_group: an equipment group, a register at the company or at a plant. */
export type EquipmentGroupTable = MasterDataTable<{
  /** A palette color, palette-1 to palette-20. */
  color: string;
  /** Where the color came from. */
  color_from: 'erp' | 'set' | 'palette';
}>;

/** core.equipment: a machine, a register at plant scope only. */
export type EquipmentTable = MasterDataTable<{
  calendar_id: string | null;
  /** The machine's group, of its plant or of the company. */
  equipment_group_id: string;
  is_plannable: Generated<boolean>;
  is_oee: Generated<boolean>;
  /** The machine's own palette color, or null for the group's. */
  color: string | null;
}>;

/** core.article_plant: a plant an article is assigned to (ADR 0073). */
export interface ArticlePlantTable {
  article_id: string;
  plant_id: string;
  /** The article's scope_id, the company. */
  scope_id: string;
  /** The article's edit_scope_id. */
  edit_scope_id: string;
}

/** core.scope: one node of a company's scope tree (ADR 0007). */
export interface ScopeTable {
  id: Generated<string>;
  company_id: string;
  parent_id: string | null;
  kind: 'company' | 'plant';
  /** An int8range, as Postgres writes it, such as [4294967296,8589934592). */
  span: string;
}

/** core.company: a company, the Better Auth organization at a company node (ADR 0007). */
export interface CompanyTable {
  /** The id of the company's node in core.scope. */
  id: string;
  organization_id: string;
  slug: Generated<string>;
  name: string;
  kind: Generated<'company'>;
}

/** core.plant: a plant at a plant node, with the slug that names it in URLs (ADR 0007). */
export interface PlantTable {
  time_zone: string | null;
  production_day_start: string | null;
  calendar_revision: Generated<number>;
  /** The id of the plant's node in core.scope. */
  id: string;
  company_id: string;
  slug: string;
  name: string;
  kind: Generated<'plant'>;
}

/** core.permission: the permission catalog that northmes migrate writes (ADR 0010). */
export interface PermissionTable {
  key: string;
  module_id: string;
  installed: Generated<boolean>;
}

/** core.role: a company's role and the permission keys it holds (ADR 0010). */
export interface RoleTable {
  id: Generated<string>;
  company_id: string;
  key: string;
  name: string;
  permissions: Generated<string[]>;
  origin: 'module' | 'custom';
  module_id: string | null;
  /** Grows by one with every change to the role. */
  version: Generated<number>;
}

/** core.default_role: a module's default role, which northmes migrate writes (ADR 0010). */
export interface DefaultRoleTable {
  key: string;
  module_id: string;
  name: string;
  permissions: string[];
  installed: Generated<boolean>;
}

/** core.user_directory: the columns of auth.user that nm_app reads (ADR 0010). */
export interface UserDirectoryView {
  id: string;
  name: string;
  /** '' for a user without a username. */
  username: string;
  banned: boolean;
  /** True while the user signs in with a temporary password and must set a new one. */
  must_change_password: boolean;
}

/** core.company_user: the users of a company, its organization's members and its role holders. */
export interface CompanyUserView {
  company_id: string;
  user_id: string;
}

/** core.role_assignment: a user's role at a scope node (ADR 0010). */
export interface RoleAssignmentTable {
  id: Generated<string>;
  user_id: string;
  /** The company of both the scope node and the role. */
  company_id: string;
  scope_id: string;
  role_id: string;
}

/**
 * core.credential: the credential of a principal that is not a person, in release 1 an integration
 * token (ADR 0073). Better Auth holds its key as a hash; this row holds what NorthMES knows of it.
 */
export interface CredentialTable {
  id: string;
  /** The company's node: a credential belongs to its company. */
  scope_id: string;
  version: Generated<number>;
  kind: 'integration';
  name: string;
  /** The company node or one plant node, where the credential holds its roles. */
  binding_scope_id: string;
  /** The roles of the company that the credential holds at its binding. */
  role_ids: string[];
  /** The id of the key in auth.apikey, which a revoke deletes. */
  key_id: string;
  created_by: string;
  created_at: Generated<Date>;
  expires_at: Date;
  revoked_at: Date | null;
  revoked_by: string | null;
  last_used_at: Date | null;
}

/**
 * The Kysely table types of the core module, by schema-qualified name. They are written by hand
 * until generated types arrive (ADR 0006), so they change with every core migration.
 */
/**
 * core.dashboard_tab: a tab of the dashboard (ADR 0078). A shared tab has no owner and sits at the
 * company or a plant; an own tab has its owner and sits at the owner's company.
 */
export interface DashboardTabTable {
  id: Generated<string>;
  scope_id: string;
  company_id: string;
  version: Generated<number>;
  owner_id: string | null;
  name: string;
  /** The tab's place among the tabs of its kind. */
  position: number;
  /** The layout's widgets. pg reads jsonb as the array and writes it as a JSON string. */
  widgets: ColumnType<unknown[], string | undefined, string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

interface CalendarRow {
  id: Generated<string>;
  scope_id: string;
  version: Generated<number>;
}

interface CalendarSpan extends CalendarRow {
  version_id: string;
  position: number;
  start_time: string;
  end_time: string;
}

export interface CoreDatabase {
  'core.calendar': CalendarRow & { name: string; is_default: boolean };
  'core.calendar_deviation': CalendarRow & {
    kind: 'overtime' | 'nonWorking';
    starts_local: string;
    ends_local: string;
    reason: string;
    applies_to_all: boolean;
  };
  'core.calendar_deviation_equipment': CalendarRow & {
    deviation_id: string;
    equipment_id: string;
    applies_to_all: Generated<boolean>;
  };
  'core.calendar_version': CalendarRow & {
    calendar_id: string;
    effective_from: string;
    cycle_anchor: GeneratedAlways<string>;
    cycle_weeks: number;
    week_rule: 'anchored' | 'isoParity';
  };
  'core.calendar_shift': CalendarSpan & {
    iso_weekday: number;
    week_index: number;
    label: string | null;
  };
  'core.calendar_break': CalendarSpan & { shift_id: string };
  'core.routing': {
    id: Generated<string>;
    version: Generated<number>;
    scope_id: string;
    article_id: string;
    article_edit_scope_id: string;
  };
  'core.active_operation_equipment': CoreDatabase['core.operation_equipment'] & {
    code: string;
    name: string;
  };
  'core.operation_tool': {
    id: string;
    version: Generated<number>;
    created_by: Generated<string>;
    updated_by: Generated<string>;
    archived_at: Date | null;
    company_id: string;
    scope_id: string;
    scope_span: string;
    ref_span: string;
    routing_operation_id: string;
    tool_id: string;
    pieces_per_cycle: string | null;
  };
  'core.operation_tool_detail': CoreDatabase['core.operation_tool'] & {
    code: string;
    name: string;
    archived: boolean;
    article_number: string;
    operation_number: number;
  };
  'core.operation_equipment': {
    id: string;
    version: Generated<number>;
    company_id: string;
    scope_id: string;
    scope_span: string;
    ref_span: string;
    routing_operation_id: string;
    equipment_id: string;
    is_default: boolean;
    cycle_time_entry_value: number | null;
    cycle_time_entry_unit: string | null;
    retool_time_entry_value: number | null;
    retool_time_entry_unit: string | null;
    cycle_time_s: GeneratedAlways<number | null>;
    retool_time_s: GeneratedAlways<number | null>;
    pieces_per_cycle: string | null;
    cycles_per_piece: string | null;
    do_not_update: Generated<boolean>;
  };
  'core.routing_operation': {
    id: string;
    version: Generated<number>;
    scope_id: string;
    routing_id: string;
    operation_number: number;
    name: string;
    cycle_time_entry_value: number;
    cycle_time_entry_unit: string;
    cycle_time_s: GeneratedAlways<number>;
    retool_time_s: GeneratedAlways<number>;
    fixed_time_s: GeneratedAlways<number>;
    lead_time_s: GeneratedAlways<number>;
    retool_time_entry_value: number | null;
    retool_time_entry_unit: string | null;
    fixed_time_entry_value: number | null;
    fixed_time_entry_unit: string | null;
    lead_time_entry_value: number | null;
    lead_time_entry_unit: string | null;
    oee_target_ratio: number | null;
    pieces_per_cycle: Generated<string>;
    cycles_per_piece: Generated<string>;
    send_ahead_quantity: Generated<string>;
    do_not_update: Generated<boolean>;
  };
  'core.article': ArticleTable;
  'core.article_plant': ArticlePlantTable;
  'core.article_group': ArticleGroupTable;
  'core.customer': CustomerTable;
  'core.equipment': EquipmentTable;
  'core.equipment_group': EquipmentGroupTable;
  'core.tool': MasterDataTable;
  'core.scope': ScopeTable;
  'core.company': CompanyTable;
  'core.plant': PlantTable;
  'core.warehouse': MasterDataTable<{ plant_id: string }>;
  'core.permission': PermissionTable;
  'core.role': RoleTable;
  'core.role_assignment': RoleAssignmentTable;
  'core.default_role': DefaultRoleTable;
  'core.user_directory': UserDirectoryView;
  'core.company_user': CompanyUserView;
  'core.dashboard_tab': DashboardTabTable;
  'core.credential': CredentialTable;
}
