// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'A production order row independent of the visible time chunks.' })
export class GanttRow {
  @Field(() => ID, { description: 'Production order ID.' }) id!: string;
}
