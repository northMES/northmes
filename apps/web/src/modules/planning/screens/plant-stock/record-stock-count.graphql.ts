// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { PlanningRecordStockCountDocument as PlanningRecordStockCount } from './record-stock-count.graphql.gen.ts';

if (false) {
  gql`mutation PlanningRecordStockCount($input:PlanningRecordStockCountInput!){
  planningRecordStockCount(input:$input){id version quantity stockUnit countedAt}
}`;
}
