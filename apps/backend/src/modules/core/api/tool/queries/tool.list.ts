// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { tools } from '@northmes/core-contracts';
import { defineList } from '@northmes/sdk/lists';
import { Tool } from '../types/tool.type.ts';

/**
 * The list of tools that core's contracts declare: coreTools, by code unless
 * orderBy says otherwise, without the archived ones unless includeArchived asks for them (ADR 0016).
 * core.findTools reads the same declaration.
 */
export const toolList = defineList(tools.list, { node: () => Tool });
