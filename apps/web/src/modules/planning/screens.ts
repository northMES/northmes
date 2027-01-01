// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// The planning module's screens. The routes import this file lazily, so the build puts the screens
// in one chunk of their own, which the browser loads when it first opens a planning route.

export { BoardFieldsScreen } from './screens/board-fields/index.ts';
export { CustomerOrderScreen, PlantCustomerOrder } from './screens/customer-order/index.ts';
export { CustomerOrdersScreen, PlantCustomerOrders } from './screens/customer-orders/index.ts';
export { EditOrderScreen } from './screens/edit-order/index.ts';
export { JobOrdersScreen } from './screens/job-orders/index.ts';
export {
  NewCustomerOrderScreen,
  PlantNewCustomerOrder,
} from './screens/new-customer-order/index.ts';
export { NewOrderScreen } from './screens/new-order/index.ts';
export { OrderScreen } from './screens/order/index.ts';
export { PlanningRulesScreen } from './screens/planning-rules/index.ts';
export { PlantStockScreen } from './screens/plant-stock/index.ts';
export {
  BoardRouteScreen as BoardScreen,
  GanttRouteScreen as GanttScreen,
} from './screens/plant-timeline/index.ts';
export {
  PlantProductionOrdersScreen,
  ProductionOrdersScreen,
} from './screens/production-orders/index.ts';
export { ReleaseOrdersScreen } from './screens/release-orders/index.ts';
export { StockScreen } from './screens/stock/index.ts';
export { StockArticleScreen } from './screens/stock-article/index.ts';
