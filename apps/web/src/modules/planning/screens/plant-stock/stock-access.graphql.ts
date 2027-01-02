// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export {
  StockAccessDocument as StockAccess,
  type StockAccessQuery,
} from './stock-access.graphql.gen.ts';

if (false) {
  gql`query StockAccess { coreViewer { plantPermissions companyPermissions } }`;
}
