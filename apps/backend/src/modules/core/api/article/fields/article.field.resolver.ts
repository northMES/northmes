// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Args, Context, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { dataLanguage, resolveLocalizedValue } from '@northmes/contracts';
import { loaderFor, type RequestContext, Translation } from '@northmes/sdk/graphql';
import { z } from 'zod';
import type { ArticleRecord } from '../../../core/article.service.ts';
import {
  type ArticleGroupRecord,
  ArticleGroupService,
} from '../../../core/article-group.service.ts';
import { invalidInput } from '../../../core/invalid-input.ts';
import { ArticleGroup } from '../../article-group/types/article-group.type.ts';
import { Article } from '../types/article.type.ts';

const requestedLanguage = z.string().max(255).pipe(dataLanguage);
const languages = new WeakMap<RequestContext, Map<string, string | null>>();

/** Report a bad argument once, even when the selection runs on every row of a list. */
function languageFor(context: RequestContext, locale: string) {
  let tags = languages.get(context);
  if (!tags) {
    tags = new Map();
    languages.set(context, tags);
  }
  const cached = tags.get(locale);
  if (cached !== undefined) return cached;
  const tag = requestedLanguage.safeParse(locale);
  tags.set(locale, tag.success ? tag.data : null);
  if (!tag.success)
    throw invalidInput('core.invalid_article_locale', 'Choose a language.', 'locale');
  return tag.data;
}

/** Additional fields of Article. */
@Resolver(() => Article)
export class ArticleFieldResolver {
  constructor(@Inject(ArticleGroupService) private readonly groups: ArticleGroupService) {}

  @ResolveField(() => Translation, {
    nullable: true,
    description: 'The exact or base-language translation of the name. Use name when this is null.',
  })
  nameTranslation(
    @Parent() article: ArticleRecord,
    @Context() context: RequestContext,
    @Args('locale', {
      type: () => String,
      description: 'Requested BCP 47 language tag, such as en-GB. Up to 255 characters.',
    })
    locale: string,
  ): Translation | null {
    const tag = languageFor(context, locale);
    if (!tag) return null;
    const { text, lang } = resolveLocalizedValue(article, tag, null);
    return lang ? { field: 'name', locale: lang, text } : null;
  }

  /** The request's core.articleGroup loader reads the groups of every article in a list with one query. */
  @ResolveField(() => ArticleGroup, {
    nullable: true,
    description: 'The article group the article picked, also an archived one, or null.',
  })
  async articleGroup(
    @Parent() article: ArticleRecord,
    @Context() context: RequestContext,
  ): Promise<ArticleGroupRecord | null> {
    if (article.articleGroup === null) return null;
    return loaderFor(context, 'core.articleGroup', (ids: readonly string[]) =>
      this.groups.byIds(ids),
    ).load(article.articleGroup.id);
  }
}
