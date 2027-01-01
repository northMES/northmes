// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CoreArticle } from '../../../src/modules/core/article.graphql.ts';
import { companiesQuery, forbiddenError, viewerQuery } from './access-fixtures.ts';
import {
  article,
  articleQuery,
  articlesPage,
  articlesQuery,
  firstPage,
  plant,
  renderCoreAt,
} from './core-app.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const axle = article('AX-500', 'Axle 20 mm');

/** The article's page href. */
function articleHref(articleId: string): string {
  return coreLinks.articles.article({ plant, articleId }).href;
}

/** The terms and details of a definition list, as pairs. */
function definitions(list: HTMLElement): (string | null)[][] {
  const terms = within(list).getAllByRole('term');
  return terms.map((term) => [term.textContent, term.nextElementSibling?.textContent ?? null]);
}

describe('article page', () => {
  it("E06-S06 an article's page shows its number and name, with Edit", async () => {
    renderCoreAt(articleHref(axle.id), [
      articleQuery(axle),
      viewerQuery(['core.article:read', 'core.article:update']),
    ]);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Axle 20 mm Article AX-500' }),
    ).toBeDefined();
    expect(document.title).toBe('Article AX-500 · NorthMES');
    const identity = screen.getByRole('region', { name: 'Identity' });
    expect(definitions(identity)).toEqual([
      ['Name', 'Axle 20 mm'],
      ['Article number', 'AX-500'],
    ]);
    expect((await screen.findByRole('link', { name: 'Edit' })).getAttribute('href')).toBe(
      coreLinks.articles.article.edit({ plant, articleId: axle.id }).href,
    );
  });

  it('ADR0024 Origin distinguishes the two local occurrences of the repeated hour', async () => {
    vi.spyOn(Temporal.Now, 'timeZoneId').mockReturnValue('Europe/Stockholm');
    const changed = {
      ...axle,
      createdAt: '2026-10-25T00:30:00Z',
      updatedAt: '2026-10-25T01:30:00Z',
    };
    renderCoreAt(articleHref(axle.id), [articleQuery(changed)], { timeZone: 'Europe/Stockholm' });
    await screen.findByText('2026-10-25 02:30 CEST');
    expect(screen.getByText('2026-10-25 02:30 CET')).toBeDefined();
  });

  it('E06-S06 the summary leads with name and stock unit, and Origin labels remote plant time', async () => {
    vi.spyOn(Temporal.Now, 'timeZoneId').mockReturnValue('UTC');
    const flange = {
      ...article('AX-20410', 'Fläns DN50 rostfri'),
      stockUnit: 'METRE',
      note: 'Ritning rev C gäller från vecka 2026-W41.',
    } as const;
    renderCoreAt(articleHref(flange.id), [articleQuery(flange)], {
      timeZone: 'Europe/Stockholm',
      presentation: { dateFormat: 'dmyDot', hourCycle: 'h12', numberFormat: 'pointComma' },
    });

    await screen.findByRole('heading', { level: 1, name: 'Fläns DN50 rostfri Article AX-20410' });
    expect(definitions(screen.getByRole('region', { name: 'Identity' }))[0]).toEqual([
      'Name',
      'Fläns DN50 rostfri',
    ]);
    expect(definitions(screen.getByRole('region', { name: 'Classification' }))).toEqual([
      ['Stock unit', 'Metres (m)'],
      ['Article group', 'No article group'],
    ]);
    expect(
      within(screen.getByRole('region', { name: 'Note' })).getByText(
        'Ritning rev C gäller från vecka 2026-W41.',
      ),
    ).toBeDefined();
    expect(definitions(screen.getByRole('region', { name: 'Origin' }))).toEqual([
      ['Plants', 'Plant A'],
      ['Source', 'NorthMES'],
      ['Created', '12.09.2026 9:15 am CEST'],
      ['Last changed', '05.10.2026 4:07 pm CEST'],
    ]);
  });

  it("E06-S06 an article's page lists the name's translations under the name, each in its language", async () => {
    const flange = {
      ...article('AX-20410', 'Fläns DN50 rostfri'),
      translations: [
        { __typename: 'Translation', field: 'name', locale: 'en', text: 'Flange DN50 stainless' },
        { __typename: 'Translation', field: 'name', locale: 'de', text: 'Flansch DN50 Edelstahl' },
      ],
    } as const;
    renderCoreAt(articleHref(flange.id), [articleQuery(flange)], { dataLanguage: 'sv' });

    const heading = await screen.findByRole('heading', {
      level: 1,
      name: 'Fläns DN50 rostfri Article AX-20410',
    });
    expect(within(heading).getByText('Fläns DN50 rostfri').lang).toBe('sv');
    const identity = screen.getByRole('region', { name: 'Identity' });
    expect(within(identity).getByText('Fläns DN50 rostfri').getAttribute('lang')).toBe('sv');
    expect(definitions(identity)).toEqual([
      ['Name', 'Fläns DN50 rostfriEnglish: Flange DN50 stainlessGerman: Flansch DN50 Edelstahl'],
      ['Article number', 'AX-20410'],
    ]);
    expect(within(identity).getByText('Flange DN50 stainless').getAttribute('lang')).toBe('en');
    expect(within(identity).getByText('Flansch DN50 Edelstahl').getAttribute('lang')).toBe('de');
  });

  it('E06-S06 an article without a note says so, and an imported one names its source', async () => {
    const hose = { ...article('AX-31007', 'Hydraulslang 12 mm'), source: 'Pyramid' };
    renderCoreAt(articleHref(hose.id), [articleQuery(hose)]);

    await screen.findByRole('heading', { level: 1, name: 'Hydraulslang 12 mm Article AX-31007' });
    const note = screen.getByRole('region', { name: 'Note' });
    expect(note.textContent).toBe('NoteNo note.');
    const origin = screen.getByRole('region', { name: 'Origin' });
    expect(definitions(origin)).toContainEqual(['Source', 'Pyramid']);
  });

  it("E06-S06 the article number in the list opens the article's page", async () => {
    const user = userEvent.setup();
    const router = renderCoreAt(coreLinks.articles({ plant }).href, [
      articlesQuery(firstPage, articlesPage([axle], { totalCount: 1 })),
      articleQuery(axle),
    ]);

    await user.click(await screen.findByRole('link', { name: 'AX-500' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Axle 20 mm Article AX-500' }),
    ).toBeDefined();
    expect(router.state.location.href).toBe(articleHref(axle.id));
  });

  it('E06-S06 while the article loads, the h1 reads Article and the page offers no Edit', async () => {
    renderCoreAt(articleHref(axle.id), [{ ...articleQuery(axle), delay: 50 }]);

    expect(await screen.findByRole('heading', { level: 1, name: 'Article' })).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Edit' })).toBeNull();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Axle 20 mm Article AX-500' }),
    ).toBeDefined();
  });

  it('E06-S06 an article that does not exist shows the not-found state with Back to Articles', async () => {
    renderCoreAt(articleHref(axle.id), [
      {
        request: { query: CoreArticle, variables: { id: axle.id } },
        result: { data: { coreArticle: null } },
      },
    ]);

    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: 'This article does not exist or you cannot see it',
      }),
    ).toBeDefined();
    expect(
      screen.getByText(
        'The link may be out of date, or the article belongs to a plant you have no role in.',
      ),
    ).toBeDefined();
    expect(screen.getByRole('link', { name: 'Back to Articles' }).getAttribute('href')).toBe(
      coreLinks.articles({ plant }).href,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Article' })).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Edit' })).toBeNull();
  });

  it('E06-S06 a failed load shows Could not load the article, and Try again loads it', async () => {
    const user = userEvent.setup();
    renderCoreAt(articleHref(axle.id), [
      {
        request: { query: CoreArticle, variables: { id: axle.id } },
        error: new Error('Failed to fetch'),
      },
      articleQuery(axle),
    ]);

    const alert = await screen.findByRole('alert');
    expect(
      within(alert).getByRole('heading', { name: 'Could not load the article' }),
    ).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() =>
      expect(
        screen.getByRole('heading', { level: 1, name: 'Axle 20 mm Article AX-500' }),
      ).toBeDefined(),
    );
  });

  it('E06-S06 a link to an article opened without core.article:read shows the forbidden state under the h1 Article, with no data', async () => {
    renderCoreAt(articleHref(axle.id), [
      {
        request: { query: CoreArticle, variables: { id: axle.id } },
        result: { data: { coreArticle: null }, errors: [forbiddenError(['coreArticle'])] },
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
    expect(screen.getByRole('heading', { level: 1, name: 'Article' })).toBeDefined();
    expect(screen.queryByRole('region', { name: 'Identity' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
