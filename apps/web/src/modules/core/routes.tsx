// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { linkEntry } from '@northmes/contracts';
import { coreLinks } from '@northmes/core-contracts';
import { coreModuleId, type PlantRoute, type SettingsRoute } from '@northmes/web-sdk';
import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import { dashboardSearch, newRoleSearch, rolePageSearch, userPageSearch } from './access-search.ts';
import { articleListSearch, urlSearchOf } from './article-list-search.ts';
import {
  customerListSearch,
  customerPageSearch,
  urlSearchOf as urlSearchOfCustomerList,
} from './customer-list-search.ts';
import {
  calendarPageSearch,
  equipmentGroupListSearch,
  machineListSearch,
  plantPageSearch,
  urlSearchOf as urlSearchOfPlantSettingsList,
} from './plant-settings-search.ts';
import { roleListSearch } from './role-list-search.ts';
import { routingPageSearch } from './routing-search.ts';
import { toolListSearch, urlSearchOf as urlSearchOfToolList } from './tool-list-search.ts';
import { userListSearch } from './user-list-search.ts';
import { warehouseListSearch } from './warehouse-list-search.ts';

/** A screen of screens.ts as a route component, which loads the screens' chunk on first use. */
function lazyScreen(name: keyof typeof import('./screens.ts')) {
  return lazyRouteComponent(() => import('./screens.ts'), name);
}

/**
 * The core module's routes under the shell's $plant route: the dashboard, the plant's landing page
 * (ADR 0078), the articles, the article groups, the customers, the routings and the tools. The top
 * route is pathless, so core's pages sit at the plant root, as /plant-a/articles (ADR 0074). Each
 * route takes its path from its entry in coreLinks, so a path is written once, in the link
 * manifest (ADR 0062); a list and a record's page are the index routes of their entries. Each
 * search definition sits on its route, never in the lazy screens.ts, from which the screens load.
 */
export function coreRoutes(plantRoute: PlantRoute) {
  const coreRoute = createRoute({ getParentRoute: () => plantRoute, id: coreModuleId });
  // The dashboard is the plant's landing page, at the plant root, with its open tab in the URL
  // (ADR 0078, design shell-454).
  const dashboardRoute = createRoute({
    getParentRoute: () => coreRoute,
    path: '/',
    validateSearch: dashboardSearch,
    component: lazyScreen('DashboardScreen'),
  });
  const articlesRoute = createRoute({
    getParentRoute: () => coreRoute,
    path: linkEntry(coreLinks.articles).path,
  });
  const articleListRoute = createRoute({
    getParentRoute: () => articlesRoute,
    path: '/',
    staticData: { plantScopedPaging: true },
    // Search, sort and page live in the URL; a key that does not apply falls back on its own.
    // The route keeps the filters as the URL's comma lists, so the router writes them back as
    // such; the screen reads the view from them.
    validateSearch: (raw: Record<string, unknown>) => urlSearchOf(articleListSearch(raw)),
    component: lazyScreen('ArticlesScreen'),
  });
  const newArticleRoute = createRoute({
    getParentRoute: () => articlesRoute,
    path: linkEntry(coreLinks.articles.new).path,
    component: lazyScreen('NewArticleScreen'),
  });
  const articleRoute = createRoute({
    getParentRoute: () => articlesRoute,
    path: linkEntry(coreLinks.articles.article).path,
  });
  const articleDetailRoute = createRoute({
    getParentRoute: () => articleRoute,
    path: '/',
    component: lazyScreen('ArticleScreen'),
  });
  const editArticleRoute = createRoute({
    getParentRoute: () => articleRoute,
    path: linkEntry(coreLinks.articles.article.edit).path,
    component: lazyScreen('EditArticleScreen'),
  });
  const articleGroupsRoute = createRoute({
    getParentRoute: () => coreRoute,
    path: linkEntry(coreLinks.articleGroups).path,
  });
  const articleGroupListRoute = createRoute({
    getParentRoute: () => articleGroupsRoute,
    path: '/',
    component: lazyScreen('ArticleGroupsScreen'),
  });
  const newArticleGroupRoute = createRoute({
    getParentRoute: () => articleGroupsRoute,
    path: linkEntry(coreLinks.articleGroups.new).path,
    component: lazyScreen('NewArticleGroupScreen'),
  });
  const articleGroupRoute = createRoute({
    getParentRoute: () => articleGroupsRoute,
    path: linkEntry(coreLinks.articleGroups.articleGroup).path,
    component: lazyScreen('ArticleGroupScreen'),
  });
  // Company customers under Master data.
  const customersRoute = createRoute({
    getParentRoute: () => coreRoute,
    path: linkEntry(coreLinks.customers).path,
    component: lazyScreen('PreviewGuard'),
  });
  const customerListRoute = createRoute({
    getParentRoute: () => customersRoute,
    path: '/',
    validateSearch: (raw: Record<string, unknown>) =>
      urlSearchOfCustomerList(customerListSearch(raw), raw),
    component: lazyScreen('CustomersScreen'),
  });
  const newCustomerRoute = createRoute({
    getParentRoute: () => customersRoute,
    path: linkEntry(coreLinks.customers.new).path,
    component: lazyScreen('NewCustomerScreen'),
  });
  const customerRoute = createRoute({
    getParentRoute: () => customersRoute,
    path: linkEntry(coreLinks.customers.customer).path,
  });
  const customerDetailRoute = createRoute({
    getParentRoute: () => customerRoute,
    path: '/',
    validateSearch: customerPageSearch,
    component: lazyScreen('CustomerScreen'),
  });
  const editCustomerRoute = createRoute({
    getParentRoute: () => customerRoute,
    path: linkEntry(coreLinks.customers.customer.edit).path,
    component: lazyScreen('EditCustomerScreen'),
  });
  // The routings register under Master data (design #729).
  const routingsRoute = createRoute({
    getParentRoute: () => coreRoute,
    path: linkEntry(coreLinks.routings).path,
    component: lazyScreen('PreviewGuard'),
  });
  const routingListRoute = createRoute({
    getParentRoute: () => routingsRoute,
    path: '/',
    validateSearch: routingPageSearch,
    component: lazyScreen('RoutingsScreen'),
  });
  const routingRoute = createRoute({
    getParentRoute: () => routingsRoute,
    path: linkEntry(coreLinks.routings.routing).path,
  });
  const routingDetailRoute = createRoute({
    getParentRoute: () => routingRoute,
    path: '/',
    validateSearch: routingPageSearch,
    component: lazyScreen('RoutingScreen'),
  });
  const editRoutingOperationRoute = createRoute({
    getParentRoute: () => routingRoute,
    path: linkEntry(coreLinks.routings.routing.editOperation).path,
    validateSearch: routingPageSearch,
    component: lazyScreen('EditRoutingOperationScreen'),
  });
  const toolsRoute = createRoute({
    getParentRoute: () => coreRoute,
    path: linkEntry(coreLinks.tools).path,
  });
  const toolListRoute = createRoute({
    getParentRoute: () => toolsRoute,
    path: '/',
    validateSearch: (raw: Record<string, unknown>) => urlSearchOfToolList(toolListSearch(raw)),
    component: lazyScreen('ToolsScreen'),
  });
  const newToolRoute = createRoute({
    getParentRoute: () => toolsRoute,
    path: linkEntry(coreLinks.tools.new).path,
    component: lazyScreen('NewToolScreen'),
  });
  const toolRoute = createRoute({
    getParentRoute: () => toolsRoute,
    path: linkEntry(coreLinks.tools.tool).path,
  });
  const toolDetailRoute = createRoute({
    getParentRoute: () => toolRoute,
    path: '/',
    component: lazyScreen('ToolScreen'),
  });
  const editToolRoute = createRoute({
    getParentRoute: () => toolRoute,
    path: linkEntry(coreLinks.tools.tool.edit).path,
    component: lazyScreen('EditToolScreen'),
  });
  return coreRoute.addChildren([
    dashboardRoute,
    articlesRoute.addChildren([
      articleListRoute,
      newArticleRoute,
      articleRoute.addChildren([articleDetailRoute, editArticleRoute]),
    ]),
    articleGroupsRoute.addChildren([
      articleGroupListRoute,
      newArticleGroupRoute,
      articleGroupRoute,
    ]),
    customersRoute.addChildren([
      customerListRoute,
      newCustomerRoute,
      customerRoute.addChildren([customerDetailRoute, editCustomerRoute]),
    ]),
    toolsRoute.addChildren([
      toolListRoute,
      newToolRoute,
      toolRoute.addChildren([toolDetailRoute, editToolRoute]),
    ]),
    routingsRoute.addChildren([
      routingListRoute,
      routingRoute.addChildren([routingDetailRoute, editRoutingOperationRoute]),
    ]),
  ]);
}

/**
 * The core module's settings routes under the shell's /$plant/settings route (ADR 0066, #876):
 * the plant's own page, the machines, the equipment groups and the calendars of the plant; and the
 * company's pages: General, the users with a user's page and Add role, which a plant reader reads at the
 * plant (ADR 0092), the roles with a role's page and its editor, and the warehouses. Their paths
 * come from the settings section of coreLinks. The top route is pathless, so the users sit at
 * /plant-a/settings/users (ADR 0074).
 */
export function coreSettingsRoutes(settingsRoute: SettingsRoute) {
  const coreRoute = createRoute({ getParentRoute: () => settingsRoute, id: coreModuleId });
  const generalRoute = createRoute({
    getParentRoute: () => coreRoute,
    path: linkEntry(coreLinks.settings.general).path,
    component: lazyScreen('GeneralScreen'),
  });
  // The machines and the equipment groups, each with its new page, each row's page by id and its
  // edit page, and the calendars with each calendar's page (designs #688 and #729). The calendar
  // pages take the page state the mock source previews from the URL; a calendar's page keeps the
  // week its week view shows.
  const machinesRoute = createRoute({
    getParentRoute: () => coreRoute,
    path: linkEntry(coreLinks.settings.machines).path,
  });
  const machineListRoute = createRoute({
    getParentRoute: () => machinesRoute,
    path: '/',
    validateSearch: (raw: Record<string, unknown>) =>
      urlSearchOfPlantSettingsList(machineListSearch(raw)),
    component: lazyScreen('MachinesScreen'),
  });
  const newMachineRoute = createRoute({
    getParentRoute: () => machinesRoute,
    path: linkEntry(coreLinks.settings.machines.new).path,
    component: lazyScreen('NewMachineScreen'),
  });
  const machineRoute = createRoute({
    getParentRoute: () => machinesRoute,
    path: linkEntry(coreLinks.settings.machines.machine).path,
  });
  const machineDetailRoute = createRoute({
    getParentRoute: () => machineRoute,
    path: '/',
    component: lazyScreen('MachineScreen'),
  });
  const editMachineRoute = createRoute({
    getParentRoute: () => machineRoute,
    path: linkEntry(coreLinks.settings.machines.machine.edit).path,
    component: lazyScreen('EditMachineScreen'),
  });
  const equipmentGroupsRoute = createRoute({
    getParentRoute: () => coreRoute,
    path: linkEntry(coreLinks.settings.equipmentGroups).path,
  });
  const equipmentGroupListRoute = createRoute({
    getParentRoute: () => equipmentGroupsRoute,
    path: '/',
    validateSearch: (raw: Record<string, unknown>) =>
      urlSearchOfPlantSettingsList(equipmentGroupListSearch(raw)),
    component: lazyScreen('EquipmentGroupsScreen'),
  });
  const newEquipmentGroupRoute = createRoute({
    getParentRoute: () => equipmentGroupsRoute,
    path: linkEntry(coreLinks.settings.equipmentGroups.new).path,
    component: lazyScreen('NewEquipmentGroupScreen'),
  });
  const equipmentGroupRoute = createRoute({
    getParentRoute: () => equipmentGroupsRoute,
    path: linkEntry(coreLinks.settings.equipmentGroups.group).path,
  });
  const equipmentGroupDetailRoute = createRoute({
    getParentRoute: () => equipmentGroupRoute,
    path: '/',
    component: lazyScreen('EquipmentGroupScreen'),
  });
  const editEquipmentGroupRoute = createRoute({
    getParentRoute: () => equipmentGroupRoute,
    path: linkEntry(coreLinks.settings.equipmentGroups.group.edit).path,
    component: lazyScreen('EditEquipmentGroupScreen'),
  });
  // The plant's own page in plant settings (design #767).
  const plantPageRoute = createRoute({
    getParentRoute: () => coreRoute,
    path: linkEntry(coreLinks.settings.plant).path,
    validateSearch: plantPageSearch,
    component: lazyScreen('PlantScreen'),
  });
  const calendarsRoute = createRoute({
    getParentRoute: () => coreRoute,
    path: linkEntry(coreLinks.settings.calendars).path,
    component: lazyScreen('PreviewGuard'),
  });
  const calendarListRoute = createRoute({
    getParentRoute: () => calendarsRoute,
    path: '/',
    validateSearch: calendarPageSearch,
    component: lazyScreen('CalendarsScreen'),
  });
  const calendarRoute = createRoute({
    getParentRoute: () => calendarsRoute,
    path: linkEntry(coreLinks.settings.calendars.calendar).path,
    validateSearch: calendarPageSearch,
    component: lazyScreen('CalendarScreen'),
  });
  const usersRoute = createRoute({
    getParentRoute: () => coreRoute,
    path: linkEntry(coreLinks.settings.users).path,
  });
  const userListRoute = createRoute({
    getParentRoute: () => usersRoute,
    path: '/',
    validateSearch: userListSearch,
    component: lazyScreen('UsersScreen'),
  });
  const newUserRoute = createRoute({
    getParentRoute: () => usersRoute,
    path: linkEntry(coreLinks.settings.users.new).path,
    component: lazyScreen('NewUserScreen'),
  });
  const userRoute = createRoute({
    getParentRoute: () => usersRoute,
    path: linkEntry(coreLinks.settings.users.user).path,
  });
  const userDetailRoute = createRoute({
    getParentRoute: () => userRoute,
    path: '/',
    validateSearch: userPageSearch,
    component: lazyScreen('UserScreen'),
  });
  const addRoleRoute = createRoute({
    getParentRoute: () => userRoute,
    path: linkEntry(coreLinks.settings.users.user.addRole).path,
    component: lazyScreen('AddRoleScreen'),
  });
  const plantsRoute = createRoute({
    getParentRoute: () => coreRoute,
    path: linkEntry(coreLinks.settings.plants).path,
    component: lazyScreen('CompanyPlantsScreen'),
  });
  const rolesRoute = createRoute({
    getParentRoute: () => coreRoute,
    path: linkEntry(coreLinks.settings.roles).path,
  });
  const roleListRoute = createRoute({
    getParentRoute: () => rolesRoute,
    path: '/',
    // Search, Defined by and the sort live in the URL; a key that does not apply falls back.
    validateSearch: roleListSearch,
    component: lazyScreen('RolesScreen'),
  });
  const newRoleRoute = createRoute({
    getParentRoute: () => rolesRoute,
    path: linkEntry(coreLinks.settings.roles.new).path,
    validateSearch: newRoleSearch,
    component: lazyScreen('NewRoleScreen'),
  });
  const roleRoute = createRoute({
    getParentRoute: () => rolesRoute,
    path: linkEntry(coreLinks.settings.roles.role).path,
  });
  const roleDetailRoute = createRoute({
    getParentRoute: () => roleRoute,
    path: '/',
    validateSearch: rolePageSearch,
    component: lazyScreen('RoleScreen'),
  });
  const editRoleRoute = createRoute({
    getParentRoute: () => roleRoute,
    path: linkEntry(coreLinks.settings.roles.role.edit).path,
    component: lazyScreen('EditRoleScreen'),
  });
  const warehousesRoute = createRoute({
    getParentRoute: () => coreRoute,
    path: linkEntry(coreLinks.settings.warehouses).path,
    validateSearch: warehouseListSearch,
    component: lazyScreen('WarehousesScreen'),
  });
  return coreRoute.addChildren([
    plantPageRoute,
    plantsRoute,
    generalRoute,
    createRoute({
      getParentRoute: () => coreRoute,
      path: linkEntry(coreLinks.settings.plantFormats).path,
      component: lazyScreen('PresentationScreen'),
    }),
    createRoute({
      getParentRoute: () => coreRoute,
      path: linkEntry(coreLinks.settings.companyFormats).path,
      component: lazyScreen('PresentationScreen'),
    }),
    machinesRoute.addChildren([
      machineListRoute,
      newMachineRoute,
      machineRoute.addChildren([machineDetailRoute, editMachineRoute]),
    ]),
    equipmentGroupsRoute.addChildren([
      equipmentGroupListRoute,
      newEquipmentGroupRoute,
      equipmentGroupRoute.addChildren([equipmentGroupDetailRoute, editEquipmentGroupRoute]),
    ]),
    calendarsRoute.addChildren([calendarListRoute, calendarRoute]),
    warehousesRoute,
    usersRoute.addChildren([
      userListRoute,
      newUserRoute,
      userRoute.addChildren([userDetailRoute, addRoleRoute]),
    ]),
    rolesRoute.addChildren([
      roleListRoute,
      newRoleRoute,
      roleRoute.addChildren([roleDetailRoute, editRoleRoute]),
    ]),
  ]);
}
