// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'A tool assigned to an operation at the current plant.' })
export class OperationTool {
  @Field(() => ID, { description: 'Assignment id.' }) id!: string;
  @Field(() => Int, { description: 'Assignment version.' }) version!: number;
  @Field(() => ID, { description: 'Shared operation id.' }) routingOperationId!: string;
  @Field(() => ID, { description: 'Plant or company tool id.' }) toolId!: string;
  @Field(() => String, { description: 'Tool code.' }) code!: string;
  @Field(() => String, { description: 'Tool name.' }) name!: string;
  @Field(() => Boolean, { description: 'An archived tool cannot be used.' }) archived!: boolean;
  @Field(() => String, { description: 'Article code.' }) articleNumber!: string;
  @Field(() => Int, { description: 'Operation number in this routing.' }) operationNumber!: number;
  @Field(() => String, { nullable: true, description: 'Pieces per cycle override. Null inherits.' })
  piecesPerCycle!: string | null;
}
