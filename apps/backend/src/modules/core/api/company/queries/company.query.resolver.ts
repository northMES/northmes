// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Args, ID, Query, Resolver } from '@nestjs/graphql';
import { PlantFree } from '@northmes/sdk/graphql';
import { type CompanyRecord, CompanyService } from '../../../core/company.service.ts';
import { DataLanguageService } from '../../../core/data-language.service.ts';
import { Company } from '../types/company.type.ts';
import { DataLanguageSettings } from '../types/data-language-settings.type.ts';

/** core's queries on Company. */
@Resolver(() => Company)
export class CompanyQueryResolver {
  constructor(
    @Inject(CompanyService) private readonly companies: CompanyService,
    @Inject(DataLanguageService) private readonly language: DataLanguageService,
  ) {}

  @Query(() => DataLanguageSettings, {
    description:
      'The company data language and version. Needs core.settings:manage at the company.',
  })
  @PlantFree()
  coreDataLanguageSettings(
    @Args('companyId', { type: () => ID, description: 'The company that owns the master data.' })
    companyId: string,
  ) {
    return this.language.read(companyId);
  }

  @Query(() => [Company], {
    description:
      'The companies where the signed-in user holds a role, sorted by name, each with the plants the user may open. The answer is the same with or without x-northmes-plant.',
  })
  @PlantFree()
  coreCompanies(): Promise<CompanyRecord[]> {
    return this.companies.companies();
  }
}
