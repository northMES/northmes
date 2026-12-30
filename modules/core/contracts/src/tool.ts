// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineEventContract, defineMasterData } from '@northmes/contracts';
import { z } from 'zod';

export const toolChanged = defineEventContract({
  name: 'core.tool.changed',
  entity: 'core.tool',
  version: 1,
  data: z.strictObject({}),
});

/** Tools and moulds shared across a company or kept at one plant. */
export const tools = defineMasterData({
  module: 'core',
  entity: 'Tool',
  resource: 'tools',
  label: 'tool',
  permission: 'core.tool',
  scopes: ['company', 'plant'],
  fields: z.object({}),
  output: {},
});
