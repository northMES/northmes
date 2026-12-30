// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { DEFAULT_PRESENTATION, type Presentation } from '@northmes/contracts/format';
import { PresentationProvider } from '@northmes/ui';
import { createContext, type ReactNode, useContext, useMemo } from 'react';

/** State the shell owns and every module reads. */
export interface ShellState {
  /** The plant slug or company/plant key from the URL, passed to a module's links as `plant`. */
  readonly plant: string;
  /** The plant owns its time zone independently of the resolved presentation settings. */
  readonly timeZone?: string;
  readonly presentation?: Presentation;
  /**
   * The plant's first page the user may open, the first entry of the sidebar they see: the way
   * out of a page they may not open. Undefined when no entry shows.
   */
  readonly home?: { readonly label: string; readonly href: string };
  /**
   * The id of the plant's company on a page of the company's settings, such as Users under
   * /<plant>/settings/users, whose requests carry no plant and name the company instead (ADR 0066,
   * #876). Undefined on every other page.
   */
  readonly companyId?: string;
}

const ShellContext = createContext<ShellState | null>(null);

/** Rendered only by the shell: once per $plant route, and around a page of the company's settings. */
export function ShellProvider({ value, children }: { value: ShellState; children: ReactNode }) {
  const { timeZone, presentation } = value;
  const formats = useMemo(
    () =>
      timeZone === undefined && presentation === undefined
        ? undefined
        : { ...(presentation ?? DEFAULT_PRESENTATION), timeZone: timeZone ?? 'UTC' },
    [timeZone, presentation],
  );
  return (
    <ShellContext.Provider value={value}>
      {formats ? <PresentationProvider value={formats}>{children}</PresentationProvider> : children}
    </ShellContext.Provider>
  );
}

/**
 * Reads the shell's state. Outside a ShellProvider there is no state to read, so the hook throws
 * instead of returning nothing.
 */
export function useShell(): ShellState {
  const value = useContext(ShellContext);
  if (value === null) {
    throw new Error('useShell() found no ShellProvider: render it inside the $plant route');
  }
  return value;
}
