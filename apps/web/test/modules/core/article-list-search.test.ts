// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { describe, expect, it } from 'vitest';
import {
  articleFilterVariables,
  articleListSearch,
  filteredBy,
  nextPage,
  unfiltered,
  urlSearchOf,
} from '../../../src/modules/core/article-list-search.ts';

describe("the articles list's URL search", () => {
  it('E06-S03 keeps live planning navigation separate from the article source filter', () => {
    const live = articleListSearch({ source: 'plant' });
    expect(articleFilterVariables(live)).toEqual({});
    const filtered = filteredBy(live, 'source', ['NorthMES', 'ERP']);
    const url = urlSearchOf(nextPage(filtered, 'cursor'));
    expect(url.source).toBe('plant');
    const restored = articleListSearch(url);
    expect(articleFilterVariables(restored)).toEqual({ sources: [null, 'ERP'] });
    expect(urlSearchOf(unfiltered(restored))).toEqual({ source: 'plant' });
  });

  it('E06-S03 can still select an integration named plant without switching the shell to live planning', () => {
    const url = urlSearchOf(filteredBy({}, 'source', ['plant']));
    expect(url.source).toBeUndefined();
    expect(articleFilterVariables(articleListSearch(url))).toEqual({ sources: ['plant'] });
  });

  // The API compares group ids as text, which Postgres prints in lowercase, and NorthMES stands
  // for articles without a source in any case, so a hand-edited link still filters.
  it('E06-S06 a link with an article group id in capitals or NorthMES in another case filters as its canonical value', () => {
    const view = articleListSearch({
      articleGroup: '019A0000-0000-7000-8000-0000000000A1,NONE',
      source: 'northmes,ERP',
    });

    expect(articleFilterVariables(view)).toEqual({
      articleGroupIds: ['019a0000-0000-7000-8000-0000000000a1', null],
      sources: [null, 'ERP'],
    });
  });
});
