// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Query, Resolver } from '@nestjs/graphql';
import { DraftService } from '../../../core/draft.service.ts';
import { ScheduleDraft } from '../types/schedule-draft.type.ts';
@Resolver(() => ScheduleDraft)
export class DraftQueryResolver {
  constructor(@Inject(DraftService) private readonly drafts: DraftService) {}
  @Query(() => ScheduleDraft, {
    description:
      'Current planner draft at the request plant. Needs planning.jobOrder:lock and planning.productionOrder:read.',
  })
  planningMyDraft() {
    return this.drafts.mine();
  }
}
