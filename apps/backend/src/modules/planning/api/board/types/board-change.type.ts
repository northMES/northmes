// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, ObjectType } from '@nestjs/graphql';

@ObjectType('PlanningBoardChange', {
  description: 'Job orders changed in one batch of published plan revisions.',
})
export class BoardChange {
  @Field(() => ID, { description: 'Resume after this event at the same plant.' }) cursor!: string;
  @Field(() => [ID], {
    nullable: true,
    description: 'Changed job order ids, or null to reload the entire range.',
  })
  changedJobOrderIds!: string[] | null;
  @Field(() => [ID], {
    nullable: true,
    description:
      'Production order IDs when every changed job is placed outside [from, to), otherwise null.',
  })
  outsideProductionOrderIds?: string[];
}
