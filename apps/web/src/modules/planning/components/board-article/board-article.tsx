// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useDataLanguage } from '../../../../ui/lib/data-language.ts';
import type { GanttOrder } from '../../gantt-data.ts';

export function boardArticleText(order: GanttOrder): string {
  return order.articleName ? `${order.article} ${order.articleName.text}` : order.article;
}

export function BoardArticle({
  order,
  truncateName,
}: {
  readonly order: GanttOrder;
  readonly truncateName?: boolean;
}) {
  const language = useDataLanguage();
  const name = order.articleName;
  return (
    <>
      {order.article}
      {name && (
        <>
          {' '}
          <span
            lang={name.locale ?? language}
            className={truncateName ? 'min-w-0 truncate' : undefined}
          >
            {name.text}
          </span>
        </>
      )}
    </>
  );
}
