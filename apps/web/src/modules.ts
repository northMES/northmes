// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks } from '@northmes/planning-contracts';
import type { SlotContribution, WebModule } from '@northmes/web-sdk';
import { coreModule } from './modules/core/index.ts';
import { planningModule } from './modules/planning/index.ts';
import type { NavIconName } from './ui/lib/nav-icon-names.ts';

/** One entry of a module's sidebar group, or of the plant settings navigation. */
export interface MenuLink {
  readonly additionalPermissions?: readonly string[];
  readonly exampleOnly?: boolean;
  readonly label: string;
  /** The entry's icon in the sidebar and the rail, by its lucide name (ADR 0067). */
  readonly icon: NavIconName;
  /** Builds the link for a plant, such as the entry planningLinks.board of a link manifest. */
  readonly link: (params: { readonly plant: string }) => { readonly href: string };
  /**
   * The permission the entry's page reads with: the shell shows the entry only to a user who holds
   * it at the plant.
   */
  readonly permission?: string;
  /**
   * settings puts the entry in the plant settings navigation instead of the main sidebar, and the
   * shell draws the settings layout around its page (ADR 0066).
   */
  readonly area?: 'settings';
}

/**
 * One of the company's settings pages, such as Users, which the plant settings navigation lists as
 * its last group and which opens under /<plant>/settings (ADR 0066, #876).
 */
export interface SettingsLink {
  readonly label: string;
  /** The entry's icon, by its lucide name (ADR 0067). */
  readonly icon: NavIconName;
  /** Builds the link under a plant of the company, such as the entry coreLinks.settings.users. */
  readonly link: (params: { readonly plant: string }) => { readonly href: string };
  /** The permission the page reads with: the entry shows only to a user who holds it at the company. */
  readonly permission?: string;
  /**
   * The page also reads at the plant (ADR 0092): the entry shows to a user who holds permission at
   * the plant too, and for a user who lacks it at the company the page reads at the plant, with
   * x-northmes-plant and no company, instead of at the company.
   */
  readonly readsAtPlant?: boolean;
}

/**
 * A nested group inside a module's sidebar group (D2 PL5), such as core's Master data: a button
 * with its icon and a chevron that opens its entries one level down, and in the rail an icon that
 * opens them in a flyout (KE28). It has no page of its own, and its entries are main sidebar
 * entries only: an entry of the plant settings navigation stays out of it.
 */
export interface MenuGroup {
  readonly label: string;
  /** The group's icon in the sidebar and the rail, by its lucide name (ADR 0067). */
  readonly icon: NavIconName;
  /** The group's entries, in order. */
  readonly links: readonly (MenuLink & { readonly area?: never })[];
}

/** An item of a module's links: an entry, or a nested group of entries. */
export type MenuItem = MenuLink | MenuGroup;

/** A module the web is built with, its group in the sidebar and its company settings entries. */
export interface ShellModule {
  readonly module: WebModule;
  /** The sidebar group's label; the backend module carries no manifest (ADR 0070). */
  readonly label: string;
  /** The sidebar group's position among the modules' groups. */
  readonly order: number;
  /**
   * The entries of the module's sidebar group and of the plant settings navigation, in order; an
   * item can be a nested group of sidebar entries.
   */
  readonly links?: readonly MenuItem[];
  /** The module's entries among the company's settings pages, in their order. */
  readonly settingsLinks?: readonly SettingsLink[];
  /** The module's contributions to slots, each shown only to a user who holds its permission. */
  readonly contributions?: readonly ShellContribution[];
}

/** A contribution to a slot (ADR 0068), with the permission the user needs to see it. */
export interface ShellContribution extends SlotContribution {
  readonly permission: string;
}

/**
 * The modules the web is built with. Each module's web part lives in src/modules/<id> and is
 * imported here from its public api, index.ts.
 */
export const shellModules: readonly ShellModule[] = [
  {
    module: coreModule,
    label: 'Core',
    order: 10,
    links: [
      // The dashboard, the plant's landing page (ADR 0078, design shell-454).
      { label: 'Dashboard', icon: 'LayoutDashboard', link: coreLinks.dashboard },
      // Master data holds the registers as they are built (D2 PL5). Customers
      // read the fixture G1 until they have their API (designs #728 and #729).
      {
        label: 'Master data',
        icon: 'Database',
        links: [
          { label: 'Articles', icon: 'Package', link: coreLinks.articles },
          { label: 'Article groups', icon: 'Tags', link: coreLinks.articleGroups },
          { label: 'Routings', icon: 'Route', link: coreLinks.routings },
          { label: 'Tools', icon: 'Hammer', link: coreLinks.tools, permission: 'core.tool:read' },
          {
            label: 'Customers',
            icon: 'Building2',
            link: coreLinks.customers,
            permission: 'core.customer:read',
          },
        ],
      },
      // The plant's own page (design #767) reads the fixture G1 until the plant API (#419) gives it
      // core.plant:update; until then it shows to a user who administers the plant's roles, as
      // the calendars do. It comes first, as the design draws it, so the Settings button of a Plant
      // admin opens it while it reads the fixture.
      {
        label: 'Plant',
        icon: 'Factory',
        link: coreLinks.settings.plant,
        permission: 'core.roleAssignment:manage',
        area: 'settings',
      },
      // Plant settings (ADR 0066; design shell-313, #688 and #729): the machines and the
      // equipment groups read the API; Machines shows to a holder of core.equipment:read, Equipment
      // groups to a holder of core.equipmentGroup:read. Calendars includes the plant's saved exceptions.
      {
        label: 'Machines',
        icon: 'Drill',
        link: coreLinks.settings.machines,
        permission: 'core.equipment:read',
        area: 'settings',
      },
      {
        label: 'Equipment groups',
        icon: 'Layers',
        link: coreLinks.settings.equipmentGroups,
        permission: 'core.equipmentGroup:read',
        area: 'settings',
      },
      {
        label: 'Calendars',
        icon: 'CalendarDays',
        link: coreLinks.settings.calendars,
        permission: 'core.calendar:read',
        area: 'settings',
      },
      {
        label: 'Plant formats',
        icon: 'SlidersHorizontal',
        link: coreLinks.settings.plantFormats,
        permission: 'core.settings:manage',
        area: 'settings',
      },
    ],
    settingsLinks: [
      {
        label: 'Plants',
        icon: 'Factory',
        link: coreLinks.settings.plants,
        permission: 'core.plant:create',
      },
      {
        label: 'General',
        icon: 'Building2',
        link: coreLinks.settings.general,
        permission: 'core.settings:manage',
      },
      {
        label: 'Users',
        icon: 'Users',
        link: coreLinks.settings.users,
        permission: 'core.user:read',
        // A Plant admin reads the users of the company at its plant (ADR 0092).
        readsAtPlant: true,
      },
      {
        label: 'Roles',
        icon: 'Shield',
        link: coreLinks.settings.roles,
        permission: 'core.role:read',
      },
      {
        label: 'Warehouses',
        icon: 'Warehouse',
        link: coreLinks.settings.warehouses,
        permission: 'core.warehouse:read',
      },
      {
        label: 'Company formats',
        icon: 'SlidersHorizontal',
        link: coreLinks.settings.companyFormats,
        permission: 'core.settings:manage',
      },
    ],
  },
  {
    module: planningModule,
    label: 'Planning',
    order: 20,
    links: [
      { label: 'Planning board', icon: 'ChartGantt', link: planningLinks.board },
      { label: 'Order Gantt', icon: 'ChartNoAxesGantt', link: planningLinks.gantt },
      { label: 'Job orders', icon: 'Table', link: planningLinks.jobOrders },
      // The order lists follow the timeline pages (design #687, F0 assumption 1).
      { label: 'Production orders', icon: 'ClipboardList', link: planningLinks.orders },
      {
        label: 'Customer orders',
        icon: 'Handshake',
        link: planningLinks.customerOrders,
        exampleOnly: true,
      },
      // Stock follows the order lists: planning owns the stock snapshot (design #729, assumption 1).
      {
        label: 'Stock',
        icon: 'Warehouse',
        link: planningLinks.stock,
        permission: 'planning.stock:read',
        additionalPermissions: ['core.warehouse:read', 'core.article:read'],
      },
      // The walking-skeleton list with Release until the board's backend stories wire the board.
      { label: 'Release orders', icon: 'ListChecks', link: planningLinks.release },
      // Planning rules use the same plant permission as the settings command.
      {
        label: 'Planning rules',
        icon: 'SlidersHorizontal',
        link: planningLinks.settings.rules,
        permission: 'planning.settings:manage',
        area: 'settings',
      },
      {
        label: 'Board fields',
        icon: 'ListChecks',
        link: planningLinks.settings.boardFields,
        permission: 'planning.settings:manage',
        area: 'settings',
      },
    ],
  },
];
