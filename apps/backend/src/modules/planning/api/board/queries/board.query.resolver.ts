// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject } from '@nestjs/common';
import { Args, ID, Query, Resolver } from '@nestjs/graphql';
import { BoardChangesService } from '../../../core/board-changes.service.ts';
import { BoardChange } from '../types/board-change.type.ts';

@Resolver()
export class BoardQueryResolver {
  constructor(@Inject(BoardChangesService) private readonly changes: BoardChangesService) {}

  @Query(() => BoardChange, {
    description: 'Published board changes at this plant. Needs planning.productionOrder:read.',
  })
  planningBoardChanges(
    @Args('after', {
      type: () => ID,
      nullable: true,
      description: 'Last cursor seen. Omit to get the current cursor.',
    })
    after?: string | null,
  ) {
    return this.changes.read(after);
  }
}
