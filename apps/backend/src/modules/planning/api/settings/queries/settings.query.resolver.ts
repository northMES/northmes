// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Query, Resolver } from '@nestjs/graphql';
import { SettingsService } from '../../../core/settings.service.ts';
import { PlanningDeadlineRule } from '../types/planning-deadline-rule.type.ts';
import { PlanningSettings } from '../types/planning-settings.type.ts';
import { TimelineSettings } from '../types/timeline-settings.type.ts';

@Resolver(() => PlanningSettings)
export class SettingsQueryResolver {
  constructor(@Inject(SettingsService) private readonly settings: SettingsService) {}

  @Query(() => TimelineSettings, {
    description: 'Effective timeline rules. Needs planning.productionOrder:read.',
  })
  planningTimelineSettings() {
    return this.settings.timeline();
  }

  @Query(() => PlanningDeadlineRule, {
    description: 'Deadline rule at the request plant. Needs planning.productionOrder:read.',
  })
  planningDeadlineRule() {
    return this.settings.deadlineRule();
  }

  @Query(() => PlanningSettings, {
    description: 'Rules at the request plant. Needs planning.settings:manage.',
  })
  planningSettings() {
    return this.settings.read();
  }
}
