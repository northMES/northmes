// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus, NotFoundException } from '@nestjs/common';
import { setDeliveringPlant } from '@northmes/planning-contracts';
import { DomainError } from '@northmes/sdk/errors';
import { sql } from 'kysely';
import type { z } from 'zod';
import { lockArticleForPlanning, requestScope } from '../../../core/public-api.ts';
import { lineColumns } from '../customer-order-record.ts';
import {
  incompatibleDemand,
  type LineContext,
  loadLine,
  type OrderContext,
  publishLine,
} from './customer-order-rules.ts';

export const setDeliveringPlantHandler = {
  target: {
    entity: 'Customer order line',
    async scopeOf(id: string, { tx }: Pick<OrderContext, 'tx'>) {
      const line = await tx
        .selectFrom('planning.customer_order_line')
        .select('company_id')
        .where('id', '=', id)
        .executeTakeFirst();
      if (!line) return undefined;
      requestScope('planning.customerOrder:read', line.company_id);
      return line.company_id;
    },
    load: loadLine,
  },
  async handle(
    input: z.output<typeof setDeliveringPlant.input>,
    { tx, target, require, publish, plantId }: LineContext,
  ) {
    const { companyId, principal } = requestScope(setDeliveringPlant.permission, input.companyId);
    if (target.company_id !== companyId) throw new NotFoundException('Line not found.');
    require(setDeliveringPlant.permission, companyId);
    require('planning.customerOrder:read', plantId ?? companyId);
    const next = input.deliveringPlantId?.toLowerCase();
    if (next) {
      if ((plantId && plantId !== next) || principal.scopes.get(next)?.parentId !== companyId) {
        const code = 'planning.invalid_delivering_plant';
        const message =
          'Choose a plant in this company. To move between plants use the company request.';
        throw new DomainError({
          code,
          message,
          status: HttpStatus.BAD_REQUEST,
          fieldErrors: [{ path: ['deliveringPlantId'], code, message }],
        });
      }
      require('core.article:read', next);
      // Only links at the destination can remain. A plant request sees its own
      // links and compares against the company-wide total, even under RLS.
      const { compatible } = await tx
        .selectFrom('planning.production_order_demand')
        .select(
          sql<boolean>`coalesce(sum(quantity),0) = ${target.allocated_quantity}::numeric`.as(
            'compatible',
          ),
        )
        .where('customer_order_line_id', '=', target.id)
        .where('scope_id', '=', next)
        .where('retired_at', 'is', null)
        .executeTakeFirstOrThrow();
      if (!compatible)
        throw incompatibleDemand(
          'Remove allocations at other plants before changing the delivering plant.',
        );
      await lockArticleForPlanning(tx, next, target.article_id);
    }
    const scopeId = next ?? companyId;
    // Field resolvers run after the transaction, outside its company settings.
    const context = plantId ? {} : { authorizedCompanyId: companyId };
    if (scopeId === target.scope_id) {
      const current = await tx
        .selectFrom('planning.customer_order_line')
        .select(lineColumns)
        .where('id', '=', target.id)
        .executeTakeFirstOrThrow();
      return { ...current, ...context };
    }
    const line = await tx
      .updateTable('planning.customer_order_line')
      .set({ scope_id: scopeId })
      .where('id', '=', target.id)
      .returning(lineColumns)
      .executeTakeFirstOrThrow();
    await publishLine(publish, scopeId, line);
    return { ...line, ...context };
  },
};
