// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { BadRequestException, Inject } from '@nestjs/common';
import { Args, Context, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { dataLanguage, resolveLocalizedValue } from '@northmes/contracts';
import { loaderFor, type RequestContext, Translation } from '@northmes/sdk/graphql';
import type { ArticleRecord } from '../../../core/article.service.ts';
import {
  type ArticleGroupRecord,
  ArticleGroupService,
} from '../../../core/article-group.service.ts';
import { ArticleGroup } from '../../article-group/types/article-group.type.ts';
import { Article } from '../types/article.type.ts';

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
    @Args('locale', {
      type: () => String,
      description: 'Requested BCP 47 language tag, such as en-GB.',
    })
    locale: string,
  ): Translation | null {
    const tag = dataLanguage.safeParse(locale);
    if (!tag.success) throw new BadRequestException('Choose a language.');
    const { text, lang } = resolveLocalizedValue(article, tag.data, null);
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
