// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// What other modules may import from core. The module boundary check refuses any other file.
export { availabilityOf as availability } from '@northmes/planning-domain';
export { Article, StockUnit } from './api/article/types/article.type.ts';
export { Customer } from './api/customer/types/customer.type.ts';
export { CycleTimeEntry } from './api/routing/types/cycle-time-entry.type.ts';
export { DurationEntry } from './api/routing/types/duration-entry.type.ts';
export { OperationEquipment } from './api/routing/types/operation-equipment.type.ts';
export { can } from './core/access/access.ts';
export { readIn, requestScope } from './core/access/request-scope.ts';
export {
  type AddedCompanyAdmin,
  AdministrationNotFound,
  AdministrationRefused,
  AdministrationService,
  type CompanySummary,
  type CreatedCompany,
  type PasswordReset,
} from './core/administration.service.ts';
export {
  type ArticleRecord,
  ArticleService,
  requireArticleAssigned,
  searchablePlantArticles,
} from './core/article.service.ts';
export { ArticleServiceModule } from './core/article-service.module.ts';
export {
  type CalendarRecord,
  CalendarService,
  type CalendarVersionRecord,
  calendarForPlanning,
  deadlineClock,
  planningTimeZone,
  productionDayOf,
  workloadCalendars,
  workloadClock,
  workloadDeviations,
} from './core/calendar.service.ts';
export { CalendarServiceModule } from './core/calendar-service.module.ts';
export {
  type CustomerRecord,
  customerService,
  lockCustomerForOrder,
} from './core/customer.service.ts';
export { planningMachineCodes } from './core/equipment.service.ts';
export {
  lockArticleForPlanning,
  lockStockArticle,
  materialCodes,
  stockArticles,
} from './core/material-references.ts';
export {
  assignmentsForPlanning,
  routingForRelease,
  toolsForPlanning,
} from './core/routing-record.ts';
export {
  appendSettings,
  readSettings,
  type SettingsDatabase,
  staleSettings,
} from './core/settings.ts';
export { reservationHolderName } from './core/user.service.ts';
export {
  activeWarehouseIdsForPlanning,
  lockWarehouseForPlanning,
} from './core/warehouse.service.ts';
