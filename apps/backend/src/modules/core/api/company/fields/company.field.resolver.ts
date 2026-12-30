// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Context, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { loaderFor, type RequestContext } from '@northmes/sdk/graphql';
import type { CompanyRecord } from '../../../core/company.service.ts';
import { DataLanguageService } from '../../../core/data-language.service.ts';
import { Company } from '../types/company.type.ts';

@Resolver(() => Company)
export class CompanyFieldResolver {
  constructor(@Inject(DataLanguageService) private readonly language: DataLanguageService) {}

  @ResolveField(() => String, {
    nullable: true,
    description: 'BCP 47 language tag for untranslated master data, null when unset.',
  })
  dataLanguage(@Parent() company: CompanyRecord, @Context() context: RequestContext) {
    return loaderFor(context, 'core.dataLanguage', (ids: readonly string[]) =>
      this.language.forCompanies(ids),
    ).load(company.id);
  }
}
