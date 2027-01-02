// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  buildSchema,
  type GraphQLSchema,
  isEnumType,
  isInputObjectType,
  isInterfaceType,
  isObjectType,
  isSpecifiedScalarType,
} from 'graphql';
import { describe, expect, it } from 'vitest';
import { schemaSdl } from '../../src/graphql/schema-sdl.ts';

/**
 * Every element of the schema without a description, as Type, Type.field, Type.field(argument) or
 * Enum.VALUE. GraphQL's own types and scalars are left out, because graphql-js describes them.
 */
function undescribed(schema: GraphQLSchema): string[] {
  const missing: string[] = [];
  for (const type of Object.values(schema.getTypeMap())) {
    if (type.name.startsWith('__') || isSpecifiedScalarType(type)) continue;
    if (!type.description) missing.push(type.name);
    if (isObjectType(type) || isInterfaceType(type) || isInputObjectType(type)) {
      for (const field of Object.values(type.getFields())) {
        if (!field.description) missing.push(`${type.name}.${field.name}`);
        for (const arg of 'args' in field ? field.args : []) {
          if (!arg.description) missing.push(`${type.name}.${field.name}(${arg.name})`);
        }
      }
    }
    if (isEnumType(type)) {
      for (const value of type.getValues()) {
        if (!value.description) missing.push(`${type.name}.${value.name}`);
      }
    }
  }
  return missing;
}

describe('schemaSdl', () => {
  it('ADR0089 keeps placement timestamps off the job summaries in Gantt rows', async () => {
    const schema = buildSchema(await schemaSdl());
    const row = schema.getType('GanttRow');
    const summary = schema.getType('GanttJob');
    if (!isObjectType(row) || !isObjectType(summary))
      throw new Error('Missing Gantt row or job summary');
    expect(String(row.getFields().jobs?.type)).toBe('[GanttJob!]!');
    const fields = Object.keys(summary.getFields());
    expect(fields).toEqual(
      expect.arrayContaining([
        'id',
        'sequence',
        'displayNumber',
        'equipmentId',
        'quantity',
        'status',
      ]),
    );
    for (const field of ['setupStartAt', 'runStartAt', 'endAt'])
      expect(fields).not.toContain(field);
  });

  it('prints the one schema of the in-repo modules without a database or an environment', async () => {
    const sdl = await schemaSdl();
    const schema = buildSchema(sdl);

    expect(Object.keys(schema.getQueryType()?.getFields() ?? {})).toEqual([
      'coreArticle',
      'coreArticleFacets',
      'coreArticleGroup',
      'coreArticleGroups',
      'coreArticles',
      'coreAvailability',
      'coreCalendarDeviations',
      'coreCalendarTimeZones',
      'coreCalendars',
      'coreCompanies',
      'coreCustomer',
      'coreCustomerByCode',
      'coreCustomers',
      'coreDashboardMachines',
      'coreDashboardTabs',
      'coreDataLanguageSettings',
      'coreEquipment',
      'coreEquipmentGroup',
      'coreEquipmentGroups',
      'coreEquipmentList',
      'coreIntegrationTokens',
      'coreOperationEquipment',
      'coreOperationTools',
      'corePermissionCatalog',
      'corePlantClock',
      'corePlantRoleAssignments',
      'corePlantTimeZones',
      'corePresentationSettings',
      'coreRole',
      'coreRoles',
      'coreRoutingEquipment',
      'coreRoutingOperations',
      'coreRoutings',
      'coreTool',
      'coreTools',
      'coreUser',
      'coreUsers',
      'coreViewer',
      'coreWarehouse',
      'coreWarehouses',
      'planningBoard',
      'planningBoardChanges',
      'planningCustomerOrder',
      'planningCustomerOrderLine',
      'planningCustomerOrderLines',
      'planningCustomerOrders',
      'planningDeadlineRule',
      'planningGanttAssignments',
      'planningGanttJobs',
      'planningGanttRows',
      'planningGanttTools',
      'planningJobOrderFacets',
      'planningJobOrders',
      'planningManualStock',
      'planningManualStockItem',
      'planningMyDraft',
      'planningOrderLateDetails',
      'planningOrderLinks',
      'planningOrderMaterialLines',
      'planningOrderMaterials',
      'planningProductionOrder',
      'planningProductionOrderDemands',
      'planningProductionOrderList',
      'planningProductionOrders',
      'planningSettings',
      'planningStockCountHistory',
      'planningStockRequirements',
      'planningTimelineSettings',
      'planningUnplacedJobOrders',
      'planningWorkload',
      'planningWorkloadClock',
    ]);
    expect(Object.keys(schema.getMutationType()?.getFields() ?? {})).toEqual([
      'coreAddOperationEquipment',
      'coreAddOperationTool',
      'coreArchiveArticle',
      'coreArchiveArticleGroup',
      'coreArchiveCustomer',
      'coreArchiveEquipment',
      'coreArchiveEquipmentGroup',
      'coreArchiveTool',
      'coreArchiveWarehouse',
      'coreAssignRole',
      'coreBlockUser',
      'coreCreateArticle',
      'coreCreateArticleGroup',
      'coreCreateCalendarDeviation',
      'coreCreateCalendarVersion',
      'coreCreateCustomer',
      'coreCreateEquipment',
      'coreCreateEquipmentGroup',
      'coreCreateIntegrationToken',
      'coreCreatePersonalDashboardTab',
      'coreCreatePlant',
      'coreCreateRole',
      'coreCreateRoutingOperation',
      'coreCreateTool',
      'coreCreateUser',
      'coreCreateWarehouse',
      'coreDeleteCalendarDeviation',
      'coreDeleteRole',
      'coreRemoveOperationTool',
      'coreRemoveRoleAssignment',
      'coreRenamePlant',
      'coreResetPassword',
      'coreRestoreArticle',
      'coreRestoreArticleGroup',
      'coreRestoreCustomer',
      'coreRestoreEquipment',
      'coreRestoreEquipmentGroup',
      'coreRestoreTool',
      'coreRestoreWarehouse',
      'coreRevokeIntegrationToken',
      'coreSaveDashboardTab',
      'coreSaveDataLanguage',
      'coreSavePresentationSettings',
      'coreSetArticlePlants',
      'coreSetEquipmentCalendar',
      'coreUnblockUser',
      'coreUpdateArticle',
      'coreUpdateArticleGroup',
      'coreUpdateCalendarVersion',
      'coreUpdateCustomer',
      'coreUpdateEquipment',
      'coreUpdateEquipmentGroup',
      'coreUpdateOperationTool',
      'coreUpdateRole',
      'coreUpdateRoutingOperation',
      'coreUpdateTool',
      'coreUpdateWarehouse',
      'coreUpsertArticle',
      'planningBreakSoftLock',
      'planningChangeOrderMaterial',
      'planningCommitScheduleChanges',
      'planningCreateCustomerOrder',
      'planningCreateCustomerOrderLine',
      'planningCreateProductionOrder',
      'planningLinkChildProductionOrder',
      'planningRecordStockCount',
      'planningReleaseProductionOrder',
      'planningReplaceDraft',
      'planningSaveSettings',
      'planningSetDeliveringPlant',
      'planningSetOperationLocked',
      'planningSetProductionOrderDeadline',
      'planningSetProductionOrderDemand',
      'planningSetProductionOrderPriority',
      'planningUpdateCustomerOrder',
      'planningUpdateCustomerOrderLine',
    ]);
    expect(sdl.endsWith('}\n')).toBe(true);
  });

  it('prints the types in name order, so the snapshot changes only where the schema does', async () => {
    const names = [...(await schemaSdl()).matchAll(/^(?:type|input|enum|scalar) (\w+)/gm)].map(
      ([, name]) => name,
    );

    expect(names).toEqual([...names].sort());
  });

  it('describes every type, field, argument and enum value, so the schema is the API reference', async () => {
    const schema = buildSchema(await schemaSdl());

    expect(undescribed(schema)).toEqual([]);
  });
});
