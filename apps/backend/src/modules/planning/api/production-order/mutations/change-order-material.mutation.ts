// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { changeOrderMaterial } from '@northmes/planning-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { changeOrderMaterialHandler } from '../../../core/commands/change-order-material.handler.ts';
import { MaterialRevision } from '../types/material-revision.type.ts';

export const ChangeOrderMaterial = defineCommand(changeOrderMaterial, {
  returns: () => MaterialRevision,
  ...changeOrderMaterialHandler,
});
