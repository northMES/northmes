// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Query, Resolver } from '@nestjs/graphql';
import { SettingsService } from '../../../core/settings.service.ts';
import { PlanningSettings } from '../types/planning-settings.type.ts';

@Resolver(() => PlanningSettings)
export class SettingsQueryResolver {
  constructor(@Inject(SettingsService) private readonly settings: SettingsService) {}
  @Query(() => PlanningSettings, {
    description: 'Rules at the request plant. Needs planning.settings:manage.',
  })
  planningSettings() {
    return this.settings.read();
  }
}
