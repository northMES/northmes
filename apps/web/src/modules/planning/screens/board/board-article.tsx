// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useDataLanguage } from '../../../../ui/lib/data-language.ts';
import type { GanttOrder } from '../../gantt-data.ts';

export function BoardArticle({ order }: { readonly order: GanttOrder }) {
  const language = useDataLanguage();
  const name = order.articleName;
  return (
    <>
      {order.article}
      {name && (
        <>
          {' '}
          <span lang={name.locale ?? language}>{name.text}</span>
        </>
      )}
    </>
  );
}
