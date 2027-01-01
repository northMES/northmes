// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus } from '@nestjs/common';
import { DomainError } from '@northmes/sdk/errors';
import { requestScope } from '../../core/public-api.ts';

export function stockScope() {
  const scope = requestScope('planning.stock:read');
  requestScope('core.article:read');
  requestScope('core.warehouse:read');
  if (!scope.plantId)
    throw new DomainError({
      status: HttpStatus.BAD_REQUEST,
      code: 'planning.plant_required',
      message: 'Choose a plant.',
    });
  return { ...scope, plantId: scope.plantId };
}

export const countColumns = [
  'id',
  'warehouse_id as warehouseId',
  'article_id as articleId',
  'version',
  'quantity',
  'stock_unit as stockUnit',
  'reason',
  'counted_at as countedAt',
] as const;
