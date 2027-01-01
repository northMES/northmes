// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { gql } from '@apollo/client';

export { StockOrderAccessDocument as StockOrderAccess } from './stock-order-access.graphql.gen.ts';

if (false) {
  gql`
    query StockOrderAccess {
      coreViewer { userId plants { plantId } plantPermissions }
    }
  `;
}
