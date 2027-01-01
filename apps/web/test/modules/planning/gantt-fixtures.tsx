// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { Presentation } from '@northmes/contracts/format';
import { planningLinks } from '@northmes/planning-contracts';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, expect, vi } from 'vitest';
import {
  type BoardFieldsStore,
  BoardFieldsStoreProvider,
  createG1BoardFieldsStore,
} from '../../../src/modules/planning/board-fields-store.ts';
import {
  createEnteredOrdersStore,
  type EnteredOrdersStore,
  EnteredOrdersStoreProvider,
} from '../../../src/modules/planning/entered-orders-store.ts';
import type { GanttDataSource, GanttSnapshot } from '../../../src/modules/planning/gantt-data.ts';
import { g1DataSource, snapshotSource } from '../../../src/modules/planning/gantt-data.ts';
import { GanttSourceProvider } from '../../../src/modules/planning/gantt-source-context.ts';
import {
  createG1PlanningRulesStore,
  type PlanningRulesStore,
  PlanningRulesStoreProvider,
} from '../../../src/modules/planning/planning-rules-store.ts';
import { shellModules } from '../../../src/modules.ts';
import { createShellRouter } from '../../../src/shell/index.ts';
import { fakeSession } from '../../auth/fake-session.ts';
import { demoCompanies, fakeApi, mockLegacyDirectory, viewer } from '../../settings-fixtures.tsx';

export function renderWithBoardFormats(
  href: string,
  store?: BoardFieldsStore,
  source?: GanttDataSource,
) {
  return renderPlanningAt(href, source, store, undefined, undefined, undefined, {
    dateFormat: 'dmyDot',
    hourCycle: 'h12',
    numberFormat: 'commaPoint',
  });
}

/** The seed plant the specs work in. */
export const plant = 'plant-a';

// The test DOM does not lay out the Gantt. Give the virtualizer a viewport and the grid
// the resulting scroll height, so page loads still depend on the distance to the end.
beforeEach(() => {
  const height = vi
    .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
    .mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'treegrid' ? 600 : 0;
    });
  const content = vi
    .spyOn(HTMLElement.prototype, 'scrollHeight', 'get')
    .mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('role') !== 'treegrid') return 0;
      return Number.parseFloat(
        this.querySelector<HTMLElement>('[data-overlay]')?.style.height ?? '0',
      );
    });
  return () => {
    height.mockRestore();
    content.mockRestore();
  };
});

/** The planning pages a test renders the shell at. */
export type PlanningPage = 'board' | 'gantt' | 'jobOrders' | 'orders' | 'customerOrders';

/** A planning href of the plant with a search, such as the Gantt page with "?zoom=week". */
export function planningHref(page: PlanningPage, search: Record<string, string | number>): string {
  const query = new URLSearchParams(
    Object.entries(search).map(([key, value]) => [key, String(value)]),
  ).toString();
  return `${planningLinks[page]({ plant }).href}${query === '' ? '' : `?${query}`}`;
}

/**
 * Renders the shell at a planning URL for a signed-in planner, the Gantt page unless another is
 * named, with a fake API that answers the shell's queries, and returns the router, whose location
 * the tests read for the view state. The planning pages read the fixture G1 unless a source is
 * given.
 */
export function renderGanttRoute(
  search: Record<string, string | number>,
  source?: GanttDataSource,
  page: PlanningPage = 'gantt',
  store?: BoardFieldsStore,
  rules?: PlanningRulesStore,
  entered?: EnteredOrdersStore,
  language?: string,
) {
  return renderPlanningAt(planningHref(page, search), source, store, rules, entered, language);
}

/**
 * Renders the shell at any planning href for a signed-in planner, such as an order's page, with
 * the fake API of renderGanttRoute; the planning pages read the fixture G1 unless a source is given,
 * a fresh store of G1's board fields unless a store is given (#762), and a fresh store of G1's
 * planning rules unless one is given (#766), and an empty store of orders entered by hand unless
 * one is given (#768).
 */
export function renderPlanningAt(
  href: string,
  source?: GanttDataSource,
  store?: BoardFieldsStore,
  rules?: PlanningRulesStore,
  entered?: EnteredOrdersStore,
  language?: string,
  presentation?: Presentation,
) {
  const { fetch } = fakeApi(
    {
      CoreCompanies: () => ({
        coreCompanies: demoCompanies().coreCompanies.map((company) => ({
          ...company,
          dataLanguage: language ?? null,
        })),
      }),
      CoreViewer: () => viewer(['planning.productionOrder:read'], []),
    },
    demoCompanies,
  );
  mockLegacyDirectory();
  const router = createShellRouter(shellModules, {
    companyScoped: false,
    session: fakeSession(),
    fetch: async (url, init) => {
      const response = await fetch(url, init);
      if (!presentation || !String(url).includes('/web/modules?')) return response;
      const data = await response.json();
      data.plant.presentation = presentation;
      return Response.json(data);
    },
    history: createMemoryHistory({ initialEntries: [href] }),
  });
  render(
    <EnteredOrdersStoreProvider value={entered ?? createEnteredOrdersStore()}>
      <PlanningRulesStoreProvider value={rules ?? createG1PlanningRulesStore()}>
        <BoardFieldsStoreProvider value={store ?? createG1BoardFieldsStore()}>
          <GanttSourceProvider value={source ?? g1DataSource}>
            <RouterProvider router={router} />
          </GanttSourceProvider>
        </BoardFieldsStoreProvider>
      </PlanningRulesStoreProvider>
    </EnteredOrdersStoreProvider>,
  );
  return router;
}

/**
 * The treegrid of the order Gantt, once it has rendered; also while the Details drawer, a modal
 * sheet, keeps the page behind it inert.
 */
export async function findGantt(): Promise<HTMLElement> {
  const gantt = await screen.findByRole('treegrid', { name: /order Gantt/, hidden: true });
  // The rows draw before the time chunks bring their blocks (ADR 0089); a test that holds a chunk
  // loading on purpose finds the grid by its role instead.
  await waitFor(() => expect(document.querySelector('[data-chunk-band="loading"]')).toBeNull(), {
    timeout: 3000,
  });
  return gantt;
}

/**
 * Makes every grid measure a width, as a ResizeObserver reports it, since the test browser lays
 * nothing out; the time area's buffer takes its width from it (ADR 0089). Undo it with
 * vi.unstubAllGlobals.
 */
export function measureGridsAt(widthPx: number) {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly report: ResizeObserverCallback) {}
      observe(target: Element) {
        this.report([{ target, contentRect: { width: widthPx } } as ResizeObserverEntry], this);
      }
      disconnect() {}
      unobserve() {}
    },
  );
}

/** A data source that answers every load with one snapshot, for a test with changed data. */
export function sourceOf(snapshot: GanttSnapshot): GanttDataSource {
  return snapshotSource(async () => snapshot);
}

/** The accessible text of the markers of a kind inside an element, as the layer records it. */
export function markerTexts(element: HTMLElement, kind: string): string[] {
  return Array.from(element.querySelectorAll(`[data-marker="${kind}"]`)).map(
    (marker) => marker.getAttribute('data-accessible-text') ?? '',
  );
}

/** The Details drawer, once it has opened; it is named after the row it shows. */
export async function findDetails(): Promise<HTMLElement> {
  return waitFor(() => {
    const drawer = document.querySelector<HTMLElement>('[role="dialog"][data-details-drawer]');
    if (drawer === null) throw new Error('The Details drawer is not open');
    return drawer;
  });
}

/** Whether the Details drawer is open. */
export function detailsOpen(): boolean {
  return document.querySelector('[role="dialog"][data-details-drawer]') !== null;
}

/**
 * Picks an action from the actions menu in the Details drawer's heading (#917); the menu is named
 * "Actions for" the row.
 */
export async function chooseDetailsAction(panel: HTMLElement, action: string): Promise<void> {
  await userEvent.click(within(panel).getByRole('button', { name: /^Actions for / }));
  const menu = await screen.findByRole('menu', { name: /^Actions for / });
  await userEvent.click(within(menu).getByRole('menuitem', { name: action }));
}

/** Opens a closed section of the Details drawer by its title and returns its toggle (#917). */
export async function openDetailsSection(panel: HTMLElement, title: string): Promise<HTMLElement> {
  const toggle = within(panel).getByRole('button', { name: new RegExp(`^${title}, `) });
  if (toggle.getAttribute('aria-expanded') !== 'true') await userEvent.click(toggle);
  return toggle;
}
