// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Args, Query, Resolver } from '@nestjs/graphql';
import { PlantFree } from '@northmes/sdk/graphql';
import { PresentationService } from '../../../core/presentation.service.ts';
import { companyIdArg } from '../../company/inputs/company-id.arg.ts';
import { PresentationSettings } from '../types/presentation-settings.type.ts';

@Resolver(() => PresentationSettings)
export class PresentationQueryResolver {
  constructor(@Inject(PresentationService) private readonly presentation: PresentationService) {}

  @Query(() => PresentationSettings, {
    description: 'Formats at the request plant or company. Needs core.settings:manage.',
  })
  @PlantFree()
  corePresentationSettings(@Args('companyId', companyIdArg) companyId?: string | null) {
    return this.presentation.read(companyId ?? undefined);
  }
}
