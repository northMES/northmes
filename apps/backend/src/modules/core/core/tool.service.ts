// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { toolChanged, tools } from '@northmes/core-contracts';
import { type MasterDataRecord, masterDataService } from '@northmes/sdk/master-data';
import { toolList } from '../api/tool/queries/tool.list.ts';
import { masterDataAccess } from './access/master-data-access.ts';

export type ToolRecord = MasterDataRecord<typeof tools>;

export const toolService = masterDataService(tools, {
  table: 'core.tool',
  changeEvent: toolChanged,
  list: toolList,
  access: masterDataAccess,
  columns: {},
  write: { create: () => ({}), update: () => ({}) },
});
