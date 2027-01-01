// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { unitOf } from '@northmes/contracts';
import { coreLinks } from '@northmes/core-contracts';
import { useShell } from '@northmes/web-sdk';
import { Archive } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { PageFrame } from '../../../../ui/components/page-frame/index.ts';
import { PageSection } from '../../../../ui/components/page-section/index.ts';
import { StatusBadge } from '../../../../ui/components/status-badge/index.ts';
import { useDataLanguage } from '../../../../ui/lib/data-language.ts';
import { languageName } from '../../../../ui/lib/languages.ts';
import type { Article } from '../../article.graphql.ts';
import { plantsLabel } from '../../article-plants.ts';
import { ArticleRouting } from '../../components/article-routing/index.ts';
import { useArticle } from '../../use-article.tsx';
import { useArticleDateTime } from '../../use-article-date-time.ts';
import { useViewer } from '../../use-viewer.ts';
import { ArticleActions } from './article-actions.tsx';

/** A value of a definition list, or its skeleton while the article loads. */
function Value({
  text,
  className,
}: {
  readonly text: string | undefined;
  readonly className?: string;
}) {
  if (text === undefined) {
    return (
      <span
        aria-hidden
        className="block h-3 w-32 max-w-full animate-pulse rounded-sm bg-accent motion-reduce:animate-none"
      />
    );
  }
  return <span className={className}>{text}</span>;
}

/**
 * The article's name, and under it each translation of the name with its language, the
 * translation carrying its own lang (design ui-222, DE1).
 */
function ArticleName({ article }: { readonly article: Article | undefined }) {
  const language = useDataLanguage();
  if (article === undefined) return <Value text={undefined} />;
  return (
    <>
      <span className="block text-xl font-semibold text-foreground" lang={language}>
        {article.name}
      </span>
      {article.translations.map(({ locale, text }) => (
        <span key={locale} className="mt-1 block text-sm text-muted-foreground">
          {languageName(locale)}: <span lang={locale}>{text}</span>
        </span>
      ))}
    </>
  );
}

/** A section's terms and their values, each a pair of a term and a value. */
function Definitions({
  rows,
  summary = false,
}: {
  readonly rows: readonly (readonly [term: string, value: ReactNode])[];
  readonly summary?: boolean;
}) {
  return (
    <dl
      className={
        summary
          ? 'grid gap-1 text-sm [&>dt:not(:first-child)]:mt-2'
          : 'grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm'
      }
    >
      {rows.map(([term, value]) => (
        <Fragment key={term}>
          <dt className="text-muted-foreground">{term}</dt>
          <dd className="min-w-0 wrap-anywhere">{value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

/**
 * The article's sections (design ui-222, DE1): Identity with its number and name, Classification
 * with its article group and stock unit, its Note, and Origin with its plants (ADR 0073), where it
 * came from, and when it was created and last changed. The "By" lines of Created and Last changed
 * come with the audit trail (#443).
 */
function ArticleSections({ article }: { readonly article: Article | undefined }) {
  const formatDateTime = useArticleDateTime();
  const loaded = <T,>(read: (loaded: Article) => T) =>
    article === undefined ? undefined : read(article);
  return (
    <div className="@container grid max-w-285 gap-4 wrap-anywhere">
      <div className="grid rounded-xl border border-border border-t-4 border-t-link bg-card @2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <PageSection
          id="article-identity"
          title="Identity"
          className="min-w-0 gap-2 rounded-none border-0 bg-transparent p-5 [&_h2]:sr-only"
        >
          <Definitions
            summary
            rows={[
              ['Name', <ArticleName key="name" article={article} />],
              [
                'Article number',
                <Value key="code" text={article?.code} className="font-mono font-semibold" />,
              ],
            ]}
          />
        </PageSection>
        <PageSection
          id="article-classification"
          title="Classification"
          className="min-w-0 gap-2 rounded-none border-0 border-t bg-transparent p-5 @2xl:border-s @2xl:border-t-0 [&_h2]:sr-only"
        >
          <Definitions
            summary
            rows={[
              [
                'Stock unit',
                <Value
                  key="unit"
                  text={loaded(({ stockUnit }) => unitOf(stockUnit).label)}
                  className="text-xl font-semibold"
                />,
              ],
              [
                'Article group',
                <Value
                  key="group"
                  text={loaded(({ articleGroup }) => articleGroup?.name ?? 'No article group')}
                />,
              ],
            ]}
          />
        </PageSection>
        <PageSection
          id="article-note"
          title="Note"
          className="col-span-full min-w-0 gap-1 rounded-t-none border-0 border-t bg-muted px-5 py-3"
        >
          {article === undefined ? (
            <p>
              <Value text={undefined} />
            </p>
          ) : (
            <p className="text-sm whitespace-pre-line">
              {article.note ?? <span className="text-muted-foreground">No note.</span>}
            </p>
          )}
        </PageSection>
      </div>
      <PageSection id="article-origin" title="Origin" className="min-w-0 gap-3 px-5 py-4">
        <Definitions
          rows={[
            ['Plants', <Value key="plants" text={loaded(plantsLabel)} />],
            ['Source', <Value key="source" text={loaded(({ source }) => source ?? 'NorthMES')} />],
            [
              'Created',
              <Value
                key="created"
                text={loaded(({ createdAt }) => formatDateTime(createdAt))}
                className="tabular-nums"
              />,
            ],
            [
              'Last changed',
              <Value
                key="changed"
                text={loaded(({ updatedAt }) => formatDateTime(updatedAt))}
                className="tabular-nums"
              />,
            ],
          ]}
        />
      </PageSection>
    </div>
  );
}

/**
 * An article's page (design ui-222, DE1): its name and number in the h1, and its
 * sections and its routing (design #729), with Archive and Edit in the page actions; an archived article carries the Archived
 * badge and offers Restore. Its plants show in Origin, and Edit changes them (ADR 0073). While
 * it loads the h1 reads Article (A12); an
 * article that does not exist, or that the plant cannot see, shows the not-found state (ST7), and
 * a failed load an error with Try again (ST8).
 */
export function ArticleScreen() {
  const language = useDataLanguage();
  const { plant } = useShell();
  const { article, state, reload } = useArticle();
  const viewer = useViewer();
  return (
    <div className="wrap-anywhere">
      <PageFrame
        title={article === undefined ? 'Article' : `Article ${article.code}`}
        headingContent={
          article === undefined ? undefined : (
            <>
              <span lang={language}>{article.name}</span>{' '}
              <span className="block text-base font-medium text-muted-foreground">
                Article <span className="font-mono">{article.code}</span>
              </span>
            </>
          )
        }
        crumbs={[{ label: 'Articles', href: coreLinks.articles({ plant }).href }]}
        actions={
          article === undefined ? undefined : (
            <ArticleActions article={article} reload={reload} viewer={viewer} />
          )
        }
        meta={
          article?.archivedAt == null ? undefined : (
            <StatusBadge tone="neutral" icon={Archive}>
              Archived
            </StatusBadge>
          )
        }
        state={state}
      >
        <ArticleSections article={article} />
        {article !== undefined && (
          <ArticleRouting
            key={article.id}
            articleId={article.id}
            code={article.code}
            name={article.name}
            canManage={article.archivedAt === null && viewer.canAtCompany('core.routing:manage')}
          />
        )}
      </PageFrame>
    </div>
  );
}
