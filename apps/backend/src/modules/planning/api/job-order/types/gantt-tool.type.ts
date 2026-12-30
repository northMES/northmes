// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'An active tool for a released operation at this plant.' })
export class GanttTool {
  @Field(() => ID, { description: 'Source operation.' }) routingOperationId!: string;
  @Field(() => ID, { description: 'Tool identifier.' }) toolId!: string;
  @Field(() => String, { description: 'Tool code.' }) code!: string;
  @Field(() => String, { description: 'Tool name.' }) name!: string;
  @Field(() => String, { nullable: true, description: 'Pieces per cycle, or null to inherit.' })
  piecesPerCycle!: string | null;
}
