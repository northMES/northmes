// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import { CombinedGraphQLErrors, type ErrorLike } from '@apollo/client';
import { useQuery } from '@apollo/client/react';
import { unitOf } from '@northmes/contracts';
import { coreLinks } from '@northmes/core-contracts';
import { usePresentation } from '@northmes/ui';
import { useShell } from '@northmes/web-sdk';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Archive, Plus } from 'lucide-react';
import { plantSource } from '../../../../plant-source.ts';
import { ColumnsMenu } from '../../../../ui/components/columns-menu/index.ts';
import { DataTable, type DataTableColumn } from '../../../../ui/components/data-table/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { SearchField } from '../../../../ui/components/search-field/index.ts';
import { StatusBadge } from '../../../../ui/components/status-badge/index.ts';
import { useDataLanguage } from '../../../../ui/lib/data-language.ts';
import { isForbidden } from '../../../../ui/lib/graphql-errors.ts';
import { shownListPage } from '../../../../ui/lib/shown-list-page.ts';
import { Button, buttonVariants } from '../../../../ui/primitives/button.tsx';
import { Checkbox } from '../../../../ui/primitives/checkbox.tsx';
import { Field, FieldLabel } from '../../../../ui/primitives/field.tsx';
import {
  type ArticleListSearch,
  articleFilterVariables,
  articleListSearch,
  articleListVariables,
  articlePageSize,
  firstPageOf,
  isFiltered,
  nextPage,
  previousPage,
  searchedFor,
  showingArchived,
  sortedBy,
  sortOf,
  unfiltered,
  urlSearchOf,
} from '../../article-list-search.ts';
import { plantsLabel } from '../../article-plants.ts';
import { readForbiddenState } from '../../no-access.tsx';
import { useArticleDateTime } from '../../use-article-date-time.ts';
import { usePlaces } from '../../use-places.ts';
import { CoreArticleFacets } from './article-facets.graphql.ts';
import { CoreArticles, type CoreArticlesQuery } from './articles.graphql.ts';
import { useHiddenColumns } from './articles-columns.ts';
import {
  ArticlesFilterChips,
  ArticlesFilterMenus,
  ArticlesGroupMenu,
} from './articles-filters.tsx';
import { ArticlesGrouped } from './articles-grouped.tsx';
import { articleCount } from './articles-values.ts';

/** One page of the list, as CoreArticles answers it. */
type ArticlesPage = CoreArticlesQuery['coreArticles'];

/** One row of the list. */
type ArticleRow = ArticlesPage['edges'][number]['node'];

/** The id of the Search articles input, where Clear filters moves focus. */
const searchFieldId = 'articles-search';

/** The id of the Show archived checkbox, which its label names. */
const showArchivedId = 'articles-show-archived';

/** The article number, the link to the article's page (IdentifierLink in the design). */
function ArticleLink({ article }: { readonly article: ArticleRow }) {
  const { plant } = useShell();
  return (
    <Link
      to={coreLinks.articles.article({ plant, articleId: article.id }).href}
      search={plantSource}
      className="inline-flex min-h-(--nm-target-min) min-w-(--nm-target-min) max-w-56 items-center rounded-sm font-mono text-sm font-medium wrap-anywhere text-link underline underline-offset-2 hover:no-underline"
    >
      {article.code}
    </Link>
  );
}

function ArticleName({ article }: { article: ArticleRow }) {
  const name = (
    <span
      lang={useDataLanguage()}
      className="block min-w-36 max-w-80 font-semibold wrap-anywhere text-foreground"
    >
      {article.name}
    </span>
  );
  if (article.archivedAt === null) return name;
  return (
    <span className="flex flex-wrap items-center gap-2">
      {name}
      <StatusBadge tone="neutral" icon={Archive}>
        Archived
      </StatusBadge>
    </span>
  );
}

function LastChanged({ value }: { readonly value: string }) {
  const formatDateTime = useArticleDateTime();
  return (
    <time dateTime={value} className="text-muted-foreground tabular-nums">
      {formatDateTime(value)}
    </time>
  );
}

const columns: readonly DataTableColumn<ArticleRow>[] = [
  {
    id: 'name',
    header: 'Name',
    sortable: true,
    // An archived article, listed with Show archived, carries the Archived badge (LI31).
    cell: (article) => <ArticleName article={article} />,
  },
  {
    id: 'code',
    header: 'Article number',
    sortable: true,
    cell: (article) => <ArticleLink article={article} />,
  },
  {
    id: 'stockUnit',
    header: 'Stock unit',
    cell: (article) => <span className="font-medium">{unitOf(article.stockUnit).symbol}</span>,
  },
  {
    // Where the article is used (ADR 0073); no design frame draws this column yet.
    id: 'plants',
    header: 'Plants',
    cell: (article) => plantsLabel(article),
  },
  {
    id: 'articleGroup',
    header: 'Article group',
    cell: (article) => article.articleGroup?.name ?? '',
  },
  {
    // An article created in NorthMES has no source (LI1).
    id: 'source',
    header: 'Source',
    cell: (article) => article.source ?? 'NorthMES',
  },
  {
    id: 'changed',
    header: 'Last changed',
    sortable: true,
    cell: (article) => <LastChanged value={article.updatedAt} />,
  },
];

/** New article, the page's main action, as a link to the new article page. */
function NewArticleLink() {
  const { plant } = useShell();
  return (
    <Link to={coreLinks.articles.new({ plant }).href} className={buttonVariants()}>
      <Plus aria-hidden />
      New article
    </Link>
  );
}

/** Whether the API refused the cursor of the URL's page, because the rows changed (ST21). */
function isStaleCursor(error: ErrorLike | undefined): boolean {
  return (
    CombinedGraphQLErrors.is(error) &&
    error.errors.some(({ extensions }) => extensions?.errorCode === 'core.list.invalid_cursor')
  );
}

interface StateOptions {
  /** The API refused the list, because the user holds no role that reads articles there. */
  readonly forbidden: boolean;
  /** The company's name, where the forbidden state says the permission is missing. */
  readonly companyName: string;
  readonly view: ArticleListSearch;
  /** The page the list shows: the one loaded, or the one before while the next loads. */
  readonly page: ArticlesPage | undefined;
  readonly error: ErrorLike | undefined;
  readonly retry: () => Promise<unknown>;
  readonly show: (view: ArticleListSearch) => void;
}

/**
 * The state of the list's data region (design ui-222, row 2): loading while the list has no rows
 * to show yet (ST2), the first-run empty state (ST3), the filtered empty state (ST17), the
 * forbidden state (ST19), a page whose cursor no longer applies (ST21) or a failed load (ST4).
 */
function listState({
  forbidden,
  companyName,
  view,
  page,
  error,
  retry,
  show,
}: StateOptions): PageState {
  if (forbidden) return readForbiddenState('articles', companyName);
  if (page === undefined && isStaleCursor(error)) {
    return {
      status: 'empty',
      title: 'This page of results is out of date',
      description:
        'The rows changed since this link was made, so this page can no longer be found.',
      action: <Button onClick={() => show(firstPageOf(view))}>Go to the first page</Button>,
    };
  }
  if (page === undefined && error !== undefined) {
    return {
      status: 'error',
      title: 'Could not load articles',
      error,
      onRetry: retry,
    };
  }
  if (page === undefined) return { status: 'loading' };
  if (page.totalCount > 0) return { status: 'ready' };
  if (view.q !== undefined || isFiltered(view)) {
    return {
      status: 'empty',
      title: 'No articles match these filters',
      description: 'Change or clear the filters to see articles again.',
      action: (
        <Button
          variant="link"
          onClick={() => {
            show(unfiltered(searchedFor(view, '')));
            document.getElementById(searchFieldId)?.focus();
          }}
        >
          Clear filters
        </Button>
      ),
    };
  }
  return {
    status: 'empty',
    title: 'No articles yet',
    description:
      'Articles come from an import or are created here. Create the first one, or wait for the next import.',
    action: <NewArticleLink />,
  };
}

/**
 * The articles assigned to the plant or to All plants (design ui-222, LI1, and ADR 0073): Search
 * articles, Show archived, and one page of the DataTable with sortable Article number, Name and
 * Last changed headers, the Plants column, Previous, Next and the row range, newest change first
 * by default (A5). Archived articles show only with Show archived, each with the Archived badge
 * (LI31). A user who may not read articles gets the forbidden state with no toolbar and no page
 * actions (ST19, A18). Search, sort, Show archived and page live in the URL (plan 06, View state
 * in the URL), so a reload, Back or a copied link opens the same rows; each change replaces the
 * history entry and leaves focus where it is.
 */
export function ArticlesScreen() {
  const formats = usePresentation();
  const view = articleListSearch(useSearch({ strict: false }));
  const navigate = useNavigate();
  const { data, previousData, error, refetch } = useQuery(CoreArticles, {
    variables: articleListVariables(view),
    fetchPolicy: 'cache-and-network',
  });
  const page = data?.coreArticles;
  const forbidden = page === undefined && isForbidden(error);
  const places = usePlaces({ skip: !forbidden });
  // While a new search, sort, filter or page loads, the list keeps the rows or the no-match state
  // it shows, and their pager, so focus stays on the control used (design ui-222, LI7).
  const shownPage = shownListPage({
    page,
    previous: previousData?.coreArticles,
    failed: error !== undefined,
    searching: view.q !== undefined,
  });
  const stale = page === undefined && shownPage !== undefined;
  const show = (next: ArticleListSearch) => {
    navigate({ to: '.', search: urlSearchOf(next), replace: true });
  };
  // The counts of the filter menus, the chips and the groups, for the view's search and filters;
  // while new counts load, the menus keep the ones before.
  const facetsQuery = useQuery(CoreArticleFacets, {
    variables: articleFilterVariables(view),
    skip: forbidden,
    fetchPolicy: 'cache-and-network',
  });
  const facets = facetsQuery.data?.coreArticleFacets ?? facetsQuery.previousData?.coreArticleFacets;
  const [hiddenColumns, setHiddenColumns] = useHiddenColumns();
  const state = listState({
    forbidden,
    companyName: places.company?.name ?? 'the company',
    view,
    page: shownPage,
    error,
    retry: () => refetch(),
    show,
  });
  // Group by and Columns sit in the table's header row (#875), on both the flat and the grouped table.
  const headerMenu = (
    <>
      <ArticlesGroupMenu view={view} show={show} />
      <ColumnsMenu
        compact
        columns={columns.map(({ id, header }) => ({
          id,
          label: header,
          alwaysShown: id === 'code',
        }))}
        hidden={hiddenColumns}
        onChange={setHiddenColumns}
      />
    </>
  );
  return (
    <PageFrame
      title="Articles"
      meta={
        state.status === 'ready' && shownPage ? (
          <span className="font-medium tabular-nums">
            {articleCount(shownPage.totalCount, formats)}
          </span>
        ) : undefined
      }
      actions={forbidden ? undefined : <NewArticleLink />}
      toolbar={
        forbidden ? undefined : (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
              <div className="flex flex-wrap items-end gap-2">
                <SearchField
                  id={searchFieldId}
                  label="Search articles"
                  value={view.q ?? ''}
                  onSearch={(text) => show(searchedFor(view, text))}
                  className="w-full max-w-sm"
                />
                <ArticlesFilterMenus view={view} facets={facets} show={show} />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Field orientation="horizontal" className="w-auto">
                  <Checkbox
                    id={showArchivedId}
                    checked={view.archived !== undefined}
                    onCheckedChange={(shown) => show(showingArchived(view, shown))}
                  />
                  <FieldLabel htmlFor={showArchivedId}>Show archived</FieldLabel>
                </Field>
              </div>
            </div>
            <ArticlesFilterChips view={view} facets={facets} show={show} />
          </div>
        )
      }
      state={state}
      busy={stale}
    >
      {view.group === undefined ? (
        <DataTable
          label="Articles"
          scrollLabel="Articles, scrolls sideways"
          columns={columns}
          rows={shownPage?.edges.map(({ node }) => node) ?? []}
          hiddenColumns={hiddenColumns}
          headerMenu={headerMenu}
          getRowId={(article) => article.id}
          loading={shownPage === undefined}
          stale={stale}
          sort={sortOf(view)}
          onSortChange={(sort) => show(sortedBy(view, sort))}
          paging={{
            page: view.page ?? 1,
            pageSize: articlePageSize,
            totalCount: shownPage?.totalCount,
            hasPreviousPage: view.page !== undefined && (page?.pageInfo.hasPreviousPage ?? true),
            hasNextPage: shownPage?.pageInfo.hasNextPage ?? false,
            onPrevious: () => {
              const startCursor = page?.pageInfo.startCursor;
              if (startCursor) show(previousPage(view, startCursor));
            },
            onNext: () => {
              const endCursor = page?.pageInfo.endCursor;
              if (endCursor) show(nextPage(view, endCursor));
            },
          }}
        />
      ) : (
        <ArticlesGrouped
          key={JSON.stringify([view.group, articleFilterVariables(view), view.sort])}
          view={view}
          facets={facets}
          columns={columns}
          hiddenColumns={hiddenColumns}
          headerMenu={headerMenu}
          sort={sortOf(view)}
          onSortChange={(sort) => show(sortedBy(view, sort))}
        />
      )}
    </PageFrame>
  );
}
