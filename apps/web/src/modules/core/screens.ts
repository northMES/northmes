// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

// The core module's screens. The routes import this file lazily, so the build puts the screens in
// one chunk of their own, which the browser loads when it first opens a core route.
export { PreviewGuard } from './components/preview-guard/index.ts';
export { AddRoleScreen } from './screens/add-role/index.ts';
export { ArticleScreen } from './screens/article/index.ts';
export { ArticleGroupScreen } from './screens/article-group/index.ts';
export { ArticleGroupsScreen } from './screens/article-groups/index.ts';
export { ArticlesScreen } from './screens/articles/index.ts';
export { CalendarScreen } from './screens/calendar/index.ts';
export { CalendarsScreen } from './screens/calendars/index.ts';
export { CustomerScreen } from './screens/customer/index.ts';
export { CustomersScreen } from './screens/customers/index.ts';
export { DashboardScreen } from './screens/dashboard/index.ts';
export { EditArticleScreen } from './screens/edit-article/index.ts';
export { EditCustomerScreen } from './screens/edit-customer/index.ts';
export { EditEquipmentGroupScreen } from './screens/edit-equipment-group/index.ts';
export { EditMachineScreen } from './screens/edit-machine/index.ts';
export { EditRoleScreen } from './screens/edit-role/index.ts';
export { EditRoutingOperationScreen } from './screens/edit-routing-operation/index.ts';
export { EditToolScreen } from './screens/edit-tool/index.ts';
export { EquipmentGroupScreen } from './screens/equipment-group/index.ts';
export { EquipmentGroupsScreen } from './screens/equipment-groups/index.ts';
export { GeneralScreen } from './screens/general/index.ts';
export { MachineScreen } from './screens/machine/index.ts';
export { MachinesScreen } from './screens/machines/index.ts';
export { NewArticleScreen } from './screens/new-article/index.ts';
export { NewArticleGroupScreen } from './screens/new-article-group/index.ts';
export { NewCustomerScreen } from './screens/new-customer/index.ts';
export { NewEquipmentGroupScreen } from './screens/new-equipment-group/index.ts';
export { NewMachineScreen } from './screens/new-machine/index.ts';
export { NewRoleScreen } from './screens/new-role/index.ts';
export { NewToolScreen } from './screens/new-tool/index.ts';
export { NewUserScreen } from './screens/new-user/index.ts';
export { PlantScreen } from './screens/plant/index.ts';
export { CompanyPlantsScreen, PlantsScreen } from './screens/plants/index.ts';
export { PresentationScreen } from './screens/presentation/index.ts';
export { RoleScreen } from './screens/role/index.ts';
export { RolesScreen } from './screens/roles/index.ts';
export { RoutingScreen } from './screens/routing/index.ts';
export { RoutingsScreen } from './screens/routings/index.ts';
export { ToolScreen } from './screens/tool/index.ts';
export { ToolsScreen } from './screens/tools/index.ts';
export { UserScreen } from './screens/user/index.ts';
export { UsersScreen } from './screens/users/index.ts';
export { WarehousesScreen } from './screens/warehouses/index.ts';
