// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'A consumed article on a released operation.' })
export class OrderMaterial {
  @Field(() => String, { nullable: true, description: 'Article code when visible.' }) articleCode!:
    | string
    | null;
  @Field(() => String, { nullable: true, description: 'Warehouse code while mapped to the plant.' })
  warehouseCode!: string | null;
  @Field(() => ID, { description: 'Material line ID.' }) id!: string;
  @Field(() => ID, { description: 'Consumed article ID.' }) articleId!: string;
  @Field(() => ID, { description: 'Source warehouse ID.' }) sourceWarehouseId!: string;
  @Field(() => String, { description: 'Total quantity for the order with six decimal places.' })
  quantity!: string;
  @Field(() => String, { nullable: true, description: 'Material instructions.' }) note!:
    | string
    | null;
}

@ObjectType({ description: 'The version of a released operation after a material change.' })
export class MaterialRevision {
  @Field(() => ID, { description: 'Released operation ID.' }) id!: string;
  @Field(() => Int, { description: 'Operation version required for the next change.' })
  version!: number;
}

@ObjectType({ description: 'The active materials on one released operation.' })
export class OperationMaterials extends MaterialRevision {
  @Field(() => Boolean, { description: 'Whether the operation has any active material lines.' })
  hasMaterials!: boolean;
  @Field(() => String, { description: 'Operation number on the order.' }) displayNumber!: string;
  @Field(() => Boolean, { description: 'Whether the operation and its jobs are still unstarted.' })
  editable!: boolean;
}
