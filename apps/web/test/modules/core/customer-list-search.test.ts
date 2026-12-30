// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { expect, it } from 'vitest';
import { customerListSearch } from '../../../src/modules/core/customer-list-search.ts';

it('#69 a customer link needs a later page and exactly one cursor to leave page one', () => {
  const filters = { q: 'Valve', archived: 1, sort: '-code' };
  for (const paging of [
    { page: '2' },
    { after: 'last' },
    { page: '1', before: 'first' },
    { page: 'bad', after: 'last' },
    { page: '2', after: 'last', before: 'first' },
    { page: '2', after: ' ' },
  ]) {
    expect(customerListSearch({ ...filters, ...paging })).toStrictEqual(filters);
  }
  for (const cursor of [{ after: 'last' }, { before: 'first' }]) {
    expect(customerListSearch({ ...filters, page: '2', ...cursor })).toStrictEqual({
      ...filters,
      page: 2,
      ...cursor,
    });
  }
});
