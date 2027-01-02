// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CoreArticles } from '../../../src/modules/core/screens/articles/articles.graphql.ts';
import { companiesQuery, forbiddenError } from './access-fixtures.ts';
import {
  article,
  articleRange,
  articlesPage,
  articlesQuery,
  bodyRows,
  firstPage,
  plant,
  renderCoreAt,
} from './core-app.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('articles list', () => {
  it('keeps saved plant data but drops the list search when opening an article', async () => {
    const axle = article('AX-500', 'Axle');
    renderCoreAt(`${coreLinks.articles({ plant }).href}?source=plant&q=Axle`, [
      articlesQuery({ ...firstPage, search: 'Axle' }, articlesPage([axle], { totalCount: 1 })),
    ]);
    const link = await screen.findByRole('link', { name: axle.code });
    expect(link.getAttribute('href')).toBe(`/plant-a/articles/${axle.id}?source=plant`);
  });

  it('E06-S06 the articles list shows the first 25 articles, newest change first, with the row range, each number a link to its article', async () => {
    vi.spyOn(Temporal.Now, 'timeZoneId').mockReturnValue('UTC');
    const articles = articleRange(25);
    renderCoreAt(coreLinks.articles({ plant }).href, [
      articlesQuery(firstPage, articlesPage(articles, { totalCount: 60, hasNextPage: true })),
    ]);

    const table = await screen.findByRole('table', { name: 'Articles' });
    await waitFor(() => expect(bodyRows(table)).toHaveLength(25));
    expect(bodyRows(table)[0]).toEqual([
      'Axle 500 mm',
      'AX-500',
      'pcs',
      'Plant A',
      '',
      'NorthMES',
      '2026-10-05 14:07',
    ]);
    expect(bodyRows(table)[24]).toEqual([
      'Axle 524 mm',
      'AX-524',
      'pcs',
      'Plant A',
      '',
      'NorthMES',
      '2026-10-05 14:07',
    ]);
    expect(within(table).getByRole('link', { name: 'AX-500' }).getAttribute('href')).toBe(
      coreLinks.articles.article({ plant, articleId: articles[0]?.id ?? '' }).href,
    );
    const sortOf = (name: string) =>
      within(table).getByRole('columnheader', { name }).getAttribute('aria-sort');
    expect(sortOf('Last changed')).toBe('descending');
    expect(sortOf('Article number')).toBe('none');
    expect(screen.getByText('Rows 1 to 25 of 60')).toBeDefined();
    expect(screen.getByText('60 articles')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Previous' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Next' }).hasAttribute('disabled')).toBe(false);
    expect(screen.getByRole('heading', { level: 1, name: 'Articles' })).toBeDefined();
    expect(document.title).toBe('Articles · NorthMES');
    expect(screen.getByRole('link', { name: 'New article' }).getAttribute('href')).toBe(
      coreLinks.articles.new({ plant }).href,
    );
  });

  it('E06-S06 the list shows the full code, stock unit, source and plant-formatted change time', async () => {
    vi.spyOn(Temporal.Now, 'timeZoneId').mockReturnValue('Europe/Stockholm');
    const hose = {
      ...article('AX-31007-SS-316L-R02', 'Hydraulslang 12 mm'),
      stockUnit: 'METRE',
      source: 'Pyramid',
    } as const;
    renderCoreAt(
      coreLinks.articles({ plant }).href,
      [articlesQuery(firstPage, articlesPage([hose], { totalCount: 1 }))],
      { presentation: { dateFormat: 'dmyDot', hourCycle: 'h12', numberFormat: 'pointComma' } },
    );

    const table = await screen.findByRole('table', { name: 'Articles' });
    await waitFor(() => expect(bodyRows(table)).toHaveLength(1));
    expect(screen.getByText('1 article')).toBeDefined();
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent?.trim()),
    ).toEqual(expect.arrayContaining(['Article group', 'Stock unit', 'Source']));
    expect(bodyRows(table)[0]).toEqual([
      'Hydraulslang 12 mm',
      'AX-31007-SS-316L-R02',
      'm',
      'Plant A',
      '',
      'Pyramid',
      '05.10.2026 2:07 pm UTC',
    ]);
  });

  it('E06-S06 while the articles load, the table keeps its header and marks itself busy over skeleton rows', async () => {
    renderCoreAt(coreLinks.articles({ plant }).href, [
      articlesQuery(firstPage, articlesPage(articleRange(3), { totalCount: 3 }), 50),
    ]);

    const table = await screen.findByRole('table', { name: 'Articles' });
    expect(table.getAttribute('aria-busy')).toBe('true');
    expect(within(table).getByRole('button', { name: 'Article number' })).toBeDefined();
    await waitFor(() => expect(table.getAttribute('aria-busy')).toBeNull());
    expect(bodyRows(table).map(([, code]) => code)).toEqual(['AX-500', 'AX-501', 'AX-502']);
  });

  it('E06-S06 a plant without articles shows No articles yet with New article', async () => {
    renderCoreAt(coreLinks.articles({ plant }).href, [
      articlesQuery(firstPage, articlesPage([], { totalCount: 0 })),
    ]);

    expect(await screen.findByRole('heading', { level: 2, name: 'No articles yet' })).toBeDefined();
    expect(
      screen.getByText(
        'Articles come from an import or are created here. Create the first one, or wait for the next import.',
      ),
    ).toBeDefined();
    expect(screen.queryByRole('table')).toBeNull();
    const actions = screen
      .getAllByRole('link', { name: 'New article' })
      .map((link) => link.getAttribute('href'));
    expect(actions).toContain(coreLinks.articles.new({ plant }).href);
  });

  it('E06-S06 a failed load shows Could not load articles, and Try again loads the articles', async () => {
    const user = userEvent.setup();
    renderCoreAt(coreLinks.articles({ plant }).href, [
      {
        request: { query: CoreArticles, variables: firstPage },
        error: new Error('Failed to fetch'),
      },
      articlesQuery(firstPage, articlesPage(articleRange(2), { totalCount: 2 })),
    ]);

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByRole('heading', { name: 'Could not load articles' })).toBeDefined();
    expect(within(alert).getByText('Check the connection, then try again.')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    const table = await screen.findByRole('table', { name: 'Articles' });
    await waitFor(() => expect(bodyRows(table)).toHaveLength(2));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('E06-S06 a reader without core.article:read gets the forbidden state: the permission it needs in the company, and no toolbar, actions or data', async () => {
    renderCoreAt(coreLinks.articles({ plant }).href, [
      {
        request: { query: CoreArticles, variables: firstPage },
        result: { data: null, errors: [forbiddenError(['coreArticles'])] },
      },
      companiesQuery(),
    ]);

    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: 'You need the permission to read articles in Acme AB',
      }),
    ).toBeDefined();
    expect(
      screen.getByText('Ask your plant admin for a role that can read articles.'),
    ).toBeDefined();
    expect(screen.getByRole('heading', { level: 1, name: 'Articles' })).toBeDefined();
    expect(document.title).toBe('Articles · NorthMES');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('searchbox', { name: 'Search articles' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Show archived' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'New article' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
