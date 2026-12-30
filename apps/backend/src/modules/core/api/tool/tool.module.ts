// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Module } from '@nestjs/common';
import { masterDataApi } from '@northmes/sdk/master-data';
import { toolService } from '../../core/tool.service.ts';
import { toolList } from './queries/tool.list.ts';
import { Tool } from './types/tool.type.ts';

/**
 * core's surfaces for Tool, which the master-data kit builds: its GraphQL queries and
 * mutations and its operations, which the operation runner serves (ADR 0073).
 */
@Module({
  imports: [toolService.ServiceModule],
  providers: masterDataApi(toolService, {
    type: () => Tool,
    list: toolList,
  }).providers,
})
export class ToolModule {}
