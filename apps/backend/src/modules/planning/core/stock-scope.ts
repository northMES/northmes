// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { BadRequestException } from '@nestjs/common';
import { requestScope } from '../../core/public-api.ts';

export function stockScope() {
  const scope = requestScope('planning.stock:read');
  requestScope('core.article:read');
  requestScope('core.warehouse:read');
  if (!scope.plantId) throw new BadRequestException('Choose a plant.');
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
