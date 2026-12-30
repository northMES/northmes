// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  defineCommandContract,
  defineListDeclaration,
  defineMasterData,
  outsideText,
  timestamp,
  version,
} from '@northmes/contracts';
import { z } from 'zod';

/**
 * A customer of the company as core answers it: its customer number and its name, and no
 * organisation number, address or phone number (story E06-S07). Both are outside text, since an
 * ERP names them.
 */
export const customer = z.object({
  id: z.uuid(),
  code: outsideText(),
  name: outsideText(),
  archivedAt: timestamp.nullable().optional(),
  version,
  updatedAt: timestamp,
});

/**
 * The list of the company's customers (ADR 0016): by customer number unless orderBy says
 * otherwise, with search over number and name.
 */
export const customerList = defineListDeclaration({
  name: 'Customer',
  node: customer,
  sortFields: {
    code: { column: 'code', type: 'text' },
    name: { column: 'name', type: 'text' },
    updatedAt: { column: 'updated_at', type: 'timestamptz' },
  },
  defaultOrderBy: ['code'],
  archivable: true,
  search: ['code', 'name'],
});

/** The company owns each customer. The customer API accepts no name translations. */
export const customerRegister = defineMasterData({
  module: 'core',
  entity: 'Customer',
  resource: 'customers',
  label: 'customer',
  permission: 'core.customer',
  scopes: ['company'],
  fields: z.object({}),
  output: {},
});
export const customerFields = customerRegister.fields.pick({ code: true, name: true });
export const createCustomer = defineCommandContract({
  name: customerRegister.create.name,
  target: 'new',
  permission: customerRegister.create.permission,
  fields: customerRegister.create.fields.pick({ code: true, name: true, companyId: true }),
  description:
    'Creates a customer for every plant of the company. Needs core.customer:create at the company.',
});
export const updateCustomer = defineCommandContract({
  name: customerRegister.update.name,
  target: 'existing',
  permission: customerRegister.update.permission,
  fields: customerFields,
  description: 'Changes a customer number and name. Needs core.customer:update at the company.',
});
