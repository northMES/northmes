// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineCoreLinks } from '@northmes/contracts';

/**
 * The core module's link manifest (ADR 0062): at a plant, the dashboard at the plant root, the
 * plant's landing page with its open tab in `tab` (ADR 0078); the articles list, its new article
 * page, and each article's page with its edit page; the article groups, the new group page and each
 * group's page, which is its form; the customers and each customer's page; the routings, each
 * article's routing and the edit form of an operation; and the tools and each tool's page. Its
 * settings section holds core's settings pages under the plant's settings (ADR 0066, #876): the
 * plant's own page, the machines with the new machine page, the equipment groups with the new
 * group page and the calendars; and the company's pages: General, the users, read at the company or at the
 * plant (ADR 0092), the new user page, each user's page (its tab in `tab`) with Add role; the
 * roles, the new role page (Start from in `from`), and each role's page (its tab in `tab`) with its
 * edit page (design core-304); and the warehouses (design #729). Core's pages sit at the plant
 * root and at the settings root, without the module id, so the articles list is /plant-a/articles
 * and the users /plant-a/settings/users (ADR 0074). The web's routes take their paths from it, and
 * other modules, server code and end-to-end specs build core's URLs with it.
 */
export const coreLinks = defineCoreLinks(
  {
    dashboard: { path: '' },
    articles: {
      path: 'articles',
      children: {
        new: { path: 'new' },
        article: { path: '$articleId', children: { edit: { path: 'edit' } } },
      },
    },
    articleGroups: {
      path: 'article-groups',
      children: {
        new: { path: 'new' },
        articleGroup: { path: '$articleGroupId' },
      },
    },
    /** The customers register under Master data (design #728): the list and each customer's page, by customer number. */
    customers: {
      path: 'customers',
      children: {
        // Keep every single segment available to existing links by customer number.
        new: { path: 'add/new' },
        customer: { path: '$customerId', children: { edit: { path: 'edit' } } },
      },
    },
    /** The tools register under Master data (design #729): the list and each tool's page by id. */
    tools: {
      path: 'tools',
      children: {
        new: { path: 'new' },
        tool: { path: '$toolId', children: { edit: { path: 'edit' } } },
      },
    },
    /**
     * The routings register under Master data (design #729): the list, each article's routing by
     * the article number, and the edit form of one of its operations.
     */
    routings: {
      path: 'routings',
      children: {
        routing: {
          path: '$articleNumber',
          children: { editOperation: { path: 'operations/$sequence/edit' } },
        },
      },
    },
  },
  {
    settings: {
      /** The plant's own page in plant settings (design #767): name, slug, zone and production day start. */
      plant: { path: 'plant' },
      plantFormats: { path: 'plant-formats' },
      companyFormats: { path: 'company-formats' },
      /**
       * The machines of the plant in plant settings (design #688): the list, the new machine page,
       * each machine's page by its id and its edit page.
       */
      machines: {
        path: 'machines',
        children: {
          new: { path: 'new' },
          machine: { path: '$equipmentId', children: { edit: { path: 'edit' } } },
        },
      },
      /**
       * The equipment groups in plant settings (design #729): the list, the new group page, each
       * group's page by its id and its edit form.
       */
      equipmentGroups: {
        path: 'equipment-groups',
        children: {
          new: { path: 'new' },
          group: { path: '$groupId', children: { edit: { path: 'edit' } } },
        },
      },
      /** The plant's working-time calendars in plant settings (ADR 0025; design #688): the list and each calendar's page. */
      calendars: {
        path: 'calendars',
        children: { calendar: { path: '$calendarId' } },
      },
      plants: { path: 'plants' },
      general: { path: 'general' },
      users: {
        path: 'users',
        children: {
          new: { path: 'new' },
          user: { path: '$userId', children: { addRole: { path: 'roles/new' } } },
        },
      },
      roles: {
        path: 'roles',
        children: {
          new: { path: 'new' },
          role: { path: '$roleId', children: { edit: { path: 'edit' } } },
        },
      },
      /** The company's warehouses and the plant each maps to (ADR 0032; design #729). */
      warehouses: { path: 'warehouses' },
    },
  },
);
