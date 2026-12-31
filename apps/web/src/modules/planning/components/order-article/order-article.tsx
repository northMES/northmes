// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { EyeOff } from 'lucide-react';
import { useDataLanguage } from '../../../../ui/lib/data-language.ts';

/** Keep the full code with the name so similar variants can be distinguished. */
export function OrderArticle({
  article,
  detail = false,
}: {
  readonly article: { readonly name: string; readonly code: string } | null;
  readonly detail?: boolean;
}) {
  const language = useDataLanguage();
  if (!article) {
    return (
      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
        <EyeOff aria-hidden="true" className="size-4 shrink-0" />
        <span className="italic">Article not available to you</span>
      </span>
    );
  }
  return (
    <span className="wrap-anywhere whitespace-normal">
      <strong
        lang={language}
        className={detail ? 'text-2xl font-semibold tracking-tight' : 'font-semibold'}
      >
        {article.name}
      </strong>{' '}
      <span
        className={
          detail ? 'block font-mono text-muted-foreground' : 'font-mono text-muted-foreground'
        }
      >
        {article.code}
      </span>
    </span>
  );
}
