// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Search, X } from 'lucide-react';
import { type KeyboardEvent, type Ref, useCallback, useEffect, useRef, useState } from 'react';
import { InputGroup, InputGroupAddon, InputGroupInput } from '../../primitives/input-group.tsx';
import { IconButton } from '../icon-button/index.ts';

/** The pause in typing after which the field searches. */
const searchDelay = 300;

/** The longest search text the server accepts (plan 06, Lists). */
const maxSearchLength = 100;

export interface SearchFieldProps {
  /** The id of the input, so a page can move focus to it, as Clear filters does. */
  readonly id?: string;
  /** The accessible name, which the field also shows as its placeholder, such as "Search articles". */
  readonly label: string;
  /** The search in effect, such as the q key of the URL; the field follows it when it changes. */
  readonly value: string;
  /** Called with the trimmed text after a pause in typing, and with "" at once on Escape or Clear search. */
  readonly onSearch: (value: string) => void;
  readonly className?: string;
  /** The pause in typing after which the field searches, 300 ms unless a screen says otherwise. */
  readonly delayMs?: number;
  /** Local searches can accept longer values than the server's search parameter. */
  readonly maxLength?: number;
  /** The name of the button that empties the field. */
  readonly clearLabel?: string;
  /** The input, so a page can move focus to it. */
  readonly inputRef?: Ref<HTMLInputElement>;
}

/**
 * The search input of a list toolbar (design ui-222, keyboard model) on the InputGroup primitive:
 * typing searches after a pause, Escape or Clear search empties it at once, and focus stays in the
 * field throughout.
 */
export function SearchField({
  id,
  label,
  value,
  onSearch,
  className,
  delayMs = searchDelay,
  maxLength = maxSearchLength,
  clearLabel = 'Clear search',
  inputRef,
}: SearchFieldProps) {
  const [text, setText] = useState(value);
  const [shown, setShown] = useState(value);
  // The last search this field sent, so its echo through value keeps the text typed since.
  const [sent, setSent] = useState(value);
  // Counts searches from outside; each one cancels a search that still waits for the pause.
  const [outsideSearches, setOutsideSearches] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // The field's own ref and the page's, kept as one callback so React does not call it anew on each key.
  const setInput = useCallback(
    (node: HTMLInputElement | null) => {
      input.current = node;
      if (typeof inputRef === 'function') inputRef(node);
      else if (inputRef !== undefined && inputRef !== null) inputRef.current = node;
    },
    [inputRef],
  );

  // A new search from outside, such as Clear filters, replaces the typed text.
  if (value !== shown) {
    setShown(value);
    if (value !== sent) {
      setSent(value);
      setText(value);
      setOutsideSearches((count) => count + 1);
    }
  }

  useEffect(() => {
    if (outsideSearches > 0) clearTimeout(timer.current);
  }, [outsideSearches]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const search = (next: string) => {
    clearTimeout(timer.current);
    if (next === value) return;
    setSent(next);
    onSearch(next);
  };

  const clear = () => {
    setText('');
    search('');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Escape' || text === '') return;
    event.preventDefault();
    clear();
  };

  return (
    <InputGroup className={className}>
      <InputGroupAddon>
        <Search aria-hidden />
      </InputGroupAddon>
      <InputGroupInput
        ref={setInput}
        id={id}
        type="search"
        aria-label={label}
        placeholder={label}
        maxLength={maxLength}
        value={text}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => search(next.trim()), delayMs);
        }}
        onKeyDown={onKeyDown}
        className="[&::-webkit-search-cancel-button]:appearance-none"
      />
      {text !== '' && (
        <InputGroupAddon align="inline-end">
          <IconButton
            label={clearLabel}
            variant="ghost"
            size="icon-sm"
            onClick={() => {
              clear();
              input.current?.focus();
            }}
          >
            <X />
          </IconButton>
        </InputGroupAddon>
      )}
    </InputGroup>
  );
}
