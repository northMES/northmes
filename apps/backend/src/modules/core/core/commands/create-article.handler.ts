// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { NotFoundException } from '@nestjs/common';
import { DEFAULT_STOCK_UNIT } from '@northmes/contracts';
import { articleCreated, createArticle } from '@northmes/core-contracts';
import { registerCommand } from '@northmes/sdk/commands';
import { noteCreated } from '@northmes/sdk/operations';
import type { z } from 'zod';
import { type ArticleRecord, selectArticles } from '../article-record.ts';
import { requireActiveGroup } from './article-group-target.ts';
import { type PlantsPlan, planPlants, writePlants } from './article-plants.ts';
import { requestCompany } from './company-scope.ts';
import type { CoreContext } from './context.ts';

/**
 * The input of core.createArticle, or of core.upsertArticle for a new article, which also names
 * the integration it came from in source.
 */
type CreateArticleInput = z.output<typeof createArticle.input> & { readonly source?: string };

/** True when the input names plants or All plants, rather than leaving them to the default. */
function namesPlants({ allPlants, plants }: CreateArticleInput): boolean {
  return allPlants !== undefined || plants !== undefined;
}

/**
 * Where a new article is used: the plants or All plants that the input names, or else the
 * request's plant, or no plant in company settings, a request without a plant (ADR 0073).
 * undefined when the request names no company, or one other than its plant's.
 */
async function planOf(
  input: CreateArticleInput,
  context: Pick<CoreContext, 'tx' | 'plantId'>,
): Promise<PlantsPlan | undefined> {
  const companyId = await requestCompany(input, context);
  if (!companyId) return undefined;
  if (namesPlants(input)) return planPlants(context.tx, companyId, input);
  const plantIds = context.plantId ? [context.plantId] : [];
  return { companyId, allPlants: false, plantIds, editScopeId: plantIds[0] ?? companyId };
}

/**
 * True when the plan is the default, the request's plant alone or no plant in company settings,
 * which needs no core.article:assign.
 */
function isDefault(plan: PlantsPlan, plantId: string | undefined): boolean {
  if (plan.allPlants) return false;
  if (!plantId) return plan.plantIds.length === 0;
  return plan.plantIds.length === 1 && plan.plantIds[0] === plantId;
}

/**
 * The handler of core.createArticle (ADR 0012). Its scope hook returns the edit scope the new
 * article will have, where the bus checks core.article:create: the request's plant by default, or
 * the company for an article of several plants, of All plants or, from company settings, of none
 * (ADR 0073). Plants other than that default also need core.article:assign at the company. It
 * writes the article at its company's node under the client's id with its plants, in pieces
 * unless the input names a stock unit and from NorthMES unless an upsert names its source, notes
 * that it created a row, writes core.article.created, and returns it with version 1, or returns
 * the article a first run with that id created.
 */
export const createArticleHandler = {
  async scope(input: CreateArticleInput, context: Pick<CoreContext, 'tx' | 'plantId'>) {
    return (await planOf(input, context))?.editScopeId;
  },

  async handle(input: CreateArticleInput, context: CoreContext): Promise<ArticleRecord> {
    const { tx, plantId } = context;
    const plan = await planOf(input, context);
    // The scope hook found no plan, so the bus refused the command before the handler runs.
    if (!plan) throw new NotFoundException(`Article ${input.id} was not found`);
    if (!isDefault(plan, plantId)) context.require('core.article:assign', plan.companyId);
    // A retry of a create that already ran keeps the group its first run checked, though it may
    // have been archived since (ADR 0012).
    const retried = await tx
      .selectFrom('core.article')
      .select('id')
      .where('id', '=', input.id)
      .executeTakeFirst();
    if (input.articleGroupId && !retried)
      await requireActiveGroup(context, input.articleGroupId, plan.companyId);
    const created = await tx
      .insertInto('core.article')
      .values({
        id: input.id,
        scope_id: plan.companyId,
        company_id: plan.companyId,
        scope_span: tx.selectFrom('core.scope').select('span').where('id', '=', plan.companyId),
        edit_scope_id: plan.editScopeId,
        all_plants: plan.allPlants,
        code: input.code,
        name: input.name,
        translations: JSON.stringify(input.translations ?? []),
        article_group_id: input.articleGroupId ?? null,
        stock_unit: input.stockUnit ?? DEFAULT_STOCK_UNIT,
        note: input.note ?? null,
        source: input.source ?? null,
      })
      .onConflict((conflict) => conflict.column('id').doNothing())
      .returning('id')
      .executeTakeFirst();
    if (created) await writePlants(tx, input.id, plan);
    // Read the current edit scope and the article in the same statement.
    const row = await selectArticles(tx)
      .select('edit_scope_id')
      .where('id', '=', input.id)
      .where('company_id', '=', plan.companyId)
      .executeTakeFirst();
    if (!row) throw new NotFoundException(`Article ${input.id} was not found`);
    const { edit_scope_id: editScopeId, ...article } = row;
    if (!created) {
      context.require('core.article:read', plantId ?? plan.companyId);
      context.require('core.article:create', editScopeId);
      return article;
    }
    noteCreated();
    await context.publish(
      articleCreated,
      { id: article.id, version: article.version, scopeId: plan.editScopeId },
      { code: article.code, name: article.name },
    );
    return article;
  },
};

/** core.createArticle as the bus runs it, which ArticleService.create sends. */
export const CreateArticleCommand = registerCommand(createArticle, createArticleHandler);
