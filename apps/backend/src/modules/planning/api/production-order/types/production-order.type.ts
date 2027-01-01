// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Field, ID, Int, ObjectType } from '@nestjs/graphql';
import type { StockUnitCode } from '@northmes/contracts';
import { StockUnit } from '../../../../core/public-api.ts';

/** An order to make a quantity of one article at one plant (GLOSSARY.md). */
@ObjectType('ProductionOrder', {
  description: 'An order to make a quantity of one article at one plant.',
})
export class ProductionOrder {
  @Field(() => ID, { description: "The order's id." }) id!: string;
  @Field(() => String, { description: 'The order number.' }) number!: string;
  /** Decimal text until a decimal scalar is chosen (open item M-34). */
  @Field(() => String, {
    description: "The quantity to make in the article's unit, as decimal text with six decimals.",
  })
  quantity!: string;
  @Field(() => StockUnit, {
    nullable: true,
    description: 'Unit of the quantity at creation, or null if not recorded.',
  })
  stockUnit!: StockUnitCode | null;
  @Field(() => String, {
    nullable: true,
    description: 'Plant date (YYYY-MM-DD), or null when no deadline was recorded.',
  })
  deadlineDate!: string | null;
  @Field(() => String, {
    nullable: true,
    description:
      'Explicit plant time (HH:mm). A date without a time follows the plant deadline rule.',
  })
  deadlineTime!: string | null;

  @Field(() => Int, {
    nullable: true,
    description: 'For equal deadlines, lower numbers come first and null comes last.',
  })
  priority!: number | null;
  @Field(() => Boolean, { description: 'Whether NorthMES recorded manual stock order creation.' })
  manualStockOrder!: boolean;
  @Field(() => String, { description: 'Where the order stands: planned or released.' })
  status!: string;
  @Field(() => String, {
    description:
      'pending before release, recorded with copied operations, missing for a release without historical operations.',
  })
  routingSnapshotStatus!: string;
  @Field(() => Int, {
    description:
      'Grows by one with every change to the order; planningReleaseProductionOrder sends it as expectedVersion.',
  })
  version!: number;
}
