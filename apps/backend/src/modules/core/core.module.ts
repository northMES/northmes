// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { AccessApiModule } from './api/access/access-api.module.ts';
import { ArticleModule } from './api/article/article.module.ts';
import { ArticleGroupModule } from './api/article-group/article-group.module.ts';
import { CalendarModule } from './api/calendar/calendar.module.ts';
import { CompanyModule } from './api/company/company.module.ts';
import { CustomerModule } from './api/customer/customer.module.ts';
import { DashboardModule } from './api/dashboard/dashboard.module.ts';
import { EquipmentModule } from './api/equipment/equipment.module.ts';
import { EquipmentGroupModule } from './api/equipment-group/equipment-group.module.ts';
import { IntegrationTokenModule } from './api/integration-token/integration-token.module.ts';
import { PresentationModule } from './api/presentation/presentation.module.ts';
import { WebModulesController } from './api/presentation/web-modules.controller.ts';
import { RoleModule } from './api/role/role.module.ts';
import { RoleAssignmentModule } from './api/role-assignment/role-assignment.module.ts';
import { RoutingModule } from './api/routing/routing.module.ts';
import { ToolModule } from './api/tool/tool.module.ts';
import { UserModule } from './api/user/user.module.ts';
import { ViewerModule } from './api/viewer/viewer.module.ts';
import { WarehouseModule } from './api/warehouse/warehouse.module.ts';
import { AdministrationServiceModule } from './core/administration-service.module.ts';
import { PresentationServiceModule } from './core/presentation-service.module.ts';

/**
 * The core module's Nest module, which AppModule imports: sign-in and the principal guard, one
 * module per entity of its GraphQL surface (ADR 0070), and the service of the CLI's company and
 * admin commands.
 */
@Module({
  // Register the GET before the host's shell fallback, ahead of nested modules.
  controllers: [WebModulesController],
  imports: [
    AccessApiModule,
    AdministrationServiceModule,
    ArticleModule,
    ArticleGroupModule,
    CalendarModule,
    CompanyModule,
    CustomerModule,
    DashboardModule,
    EquipmentModule,
    EquipmentGroupModule,
    ToolModule,
    WarehouseModule,
    IntegrationTokenModule,
    PresentationModule,
    PresentationServiceModule,
    RoleModule,
    RoleAssignmentModule,
    RoutingModule,
    UserModule,
    ViewerModule,
  ],
})
export class CoreModule {}
