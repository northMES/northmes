// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import type { Locator } from '@playwright/test';
import { expect, plant, test } from '../fixtures.ts';
import { openUnplacedOrder } from './unplaced-order.ts';

// The time scroller of the order Gantt: a sideways overscroll at an edge never navigates the
// browser history (#685), and the axis is endless (ADR 0089, #891): the time area is a buffer of
// three viewport widths that moves by one width near an edge, with the scroll position corrected
// so the view stays, and the toolbar's range text and `from` in the URL follow the view (#883).

/** The Gantt page of the seed plant with its search. */
function ganttHref(search: Record<string, string>): string {
  return `${planningLinks.gantt({ plant }).href}?${new URLSearchParams(search).toString()}`;
}

/** Scrolls the grid to its right edge a number of times, each time waiting for the buffer to move. */
async function toRightEdge(grid: Locator, times: number): Promise<void> {
  for (let step = 0; step < times; step += 1) {
    await grid.evaluate(async (element) => {
      element.scrollLeft = element.scrollWidth;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
  }
}

test('#897 a time cell keeps keyboard focus when its block enters the buffer', async ({
  page,
  signIn,
  checkA11y,
}) => {
  await signIn(ganttHref({ zoom: '240', from: '2026-11-02T08:00' }));
  const grid = page.getByRole('treegrid', { name: /order Gantt/ });
  const row = grid.locator('[data-row-id="jo-1001-10"]');
  await row.focus();
  await page.keyboard.press('ArrowRight');
  await expect(row.locator('[role="gridcell"][data-cell-focus]')).toBeFocused();
  const block = row.locator('[data-block]');
  for (let i = 0; i < 15 && (await block.count()) === 0; i++) await toRightEdge(grid, 1);
  await expect(block).toBeAttached();
  await expect(row.locator(':focus')).toHaveCount(1);
  await checkA11y('Gantt time cell after its block returns');
});

/**
 * Scrolls the grid by a fifth of its width a number of times in one direction. Before each step it
 * takes the header cell at three quarters of the view, and after the step finds that cell again by
 * its name: it must have moved by the step, also when the buffer moved under it. Returns how many
 * steps moved the buffer and the worst miss in pixels.
 */
async function scrollSteps(
  grid: Locator,
  steps: number,
  direction: 1 | -1,
): Promise<{ moves: number; worst: number }> {
  return grid.evaluate(
    async (element, { steps, direction }) => {
      const frames = () =>
        new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const cells = () => [...element.querySelectorAll<HTMLElement>('[data-tier="bottom"]')];
      const nameOf = (cell: HTMLElement) => cell.querySelector('.sr-only')?.textContent ?? '';
      // The time header moves with the time column, on the board and on the Gantt.
      const overlayStart = () =>
        (
          element.querySelector('[role="columnheader"][aria-label="Time"]') as HTMLElement
        ).getBoundingClientRect().left;
      const box = element.getBoundingClientRect();
      const x = box.left + box.width * 0.75;
      // A fifth of the visible time area, less than the quarter-width margin, so no step reaches past
      // the buffer's edge before it moves.
      const sticky = Number.parseFloat(getComputedStyle(element).scrollPaddingInlineStart) || 0;
      const step = Math.round((element.clientWidth - sticky) / 5) * direction;
      let moves = 0;
      let worst = 0;
      for (let index = 0; index < steps; index += 1) {
        // The cell nearest the point: with closed time hidden the point may lie in a gap.
        const cell = cells()
          .map((each) => {
            const rect = each.getBoundingClientRect();
            return { each, distance: Math.abs((rect.left + rect.right) / 2 - x) };
          })
          .sort((a, b) => a.distance - b.distance)[0]?.each;
        if (cell === undefined) throw new Error('No header cell');
        const name = nameOf(cell);
        const left = cell.getBoundingClientRect().left;
        const start = overlayStart();
        element.scrollLeft += step;
        await frames();
        const again = cells().find((each) => nameOf(each) === name);
        if (again === undefined) throw new Error(`The header cell ${name} is gone`);
        worst = Math.max(worst, Math.abs(left - step - again.getBoundingClientRect().left));
        // The time column moves by the step unless the buffer moved under it.
        if (Math.abs(start - step - overlayStart()) > 1) moves += 1;
      }
      return { moves, worst };
    },
    { steps, direction },
  );
}

test.describe('the time scroller of the order Gantt', () => {
  // The browser turns a sideways overscroll at an edge into a history navigation only when the
  // scroller lets it through, and headless Chromium never does, so the computed style is the guard.
  test('#685 the grid contains its overscroll, so a wheel past an edge never navigates the history', async ({
    page,
    signIn,
  }) => {
    await signIn(ganttHref({ zoom: 'day', from: '2026-11-04' }));
    const gantt = page.getByRole('treegrid', { name: /order Gantt/ });
    await expect(gantt).toBeVisible();
    // The blocks come with their time chunks (ADR 0089); the grid is busy until they are in.
    await expect(gantt).not.toHaveAttribute('aria-busy', 'true');

    const overscroll = await gantt.evaluate((grid) => {
      const style = getComputedStyle(grid);
      return { x: style.overscrollBehaviorX, y: style.overscrollBehaviorY };
    });
    expect(overscroll).toEqual({ x: 'contain', y: 'contain' });
  });

  test('#891 scrolls far into the future and back with the date under a point kept at every step, and the range text follows the view', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await signIn(ganttHref({ zoom: 'week', from: '2026-11-02' }));
    const gantt = page.getByRole('treegrid', { name: /order Gantt/ });
    await expect(gantt).toBeVisible();
    // The blocks come with their time chunks (ADR 0089); the grid is busy until they are in.
    await expect(gantt).not.toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('[data-block="jo-1003-10"]')).toBeVisible();
    // The grid names the span in view once scrolling stops; the bar has no range text (ADR 0090).
    await expect(gantt).toHaveAttribute('aria-label', /order Gantt, W45, Mon 2 Nov to /);
    const first = await gantt.getAttribute('aria-label');

    // Forty steps of a fifth of the view each way: the buffer moves every few steps, and each
    // header cell in view moves by exactly the step, so no move shifts the view.
    const far = await scrollSteps(gantt, 40, 1);
    expect(far.moves).toBeGreaterThan(5);
    expect(far.worst).toBeLessThanOrEqual(1);
    await expect(gantt).not.toHaveAttribute('aria-label', /order Gantt, W4[56], /);
    await expect
      .poll(() => new URL(page.url()).searchParams.get('from'))
      .toMatch(/^2026-1[12]-\d\dT/);
    await checkA11y('the order Gantt scrolled far into the future');

    const back = await scrollSteps(gantt, 40, -1);
    expect(back.moves).toBeGreaterThan(5);
    expect(back.worst).toBeLessThanOrEqual(1);
    await expect(gantt).toHaveAttribute('aria-label', first ?? '');
    await expect(page.locator('[data-block="jo-1003-10"]')).toBeVisible();
  });

  for (const zoom of ['quarter-hours', 'hours', 'day', 'week', '4weeks', 'quarter', 'year']) {
    test(`ADR0089 at ${zoom}, after the view reaches both edges three times, the Name column stays at the grid's edge, no header labels overlap or start in a gap, and the grid's name names the start in the URL`, async ({
      page,
      signIn,
    }) => {
      await signIn(ganttHref({ zoom, from: '2026-11-04' }));
      const gantt = page.getByRole('treegrid', { name: /order Gantt/ });
      await expect(gantt).toBeVisible();
      // The blocks come with their time chunks (ADR 0089); the grid is busy until they are in.
      await expect(gantt).not.toHaveAttribute('aria-busy', 'true');

      const start = () => new URL(page.url()).searchParams.get('from') ?? '';
      const initial = start();
      const initialLabel = await gantt.getAttribute('aria-label');
      await toRightEdge(gantt, 3);
      // The first URL update can just normalize the initial date to a minute.
      await expect(gantt).not.toHaveAttribute('aria-label', initialLabel ?? '');
      await expect.poll(start).not.toBe(initial);
      const right = start();
      await gantt.evaluate(async (grid) => {
        for (let step = 0; step < 3; step += 1) {
          grid.scrollLeft = 0;
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          );
        }
      });
      // The visible range and the debounced URL can update on different frames.
      await expect
        .poll(async () => {
          const from = start();
          if (!from || from >= right) return false;
          const [year, month, day] = from.slice(0, 10).split('-').map(Number);
          const monthName = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, 1)).toLocaleString(
            'en-GB',
            {
              month: 'long',
              timeZone: 'UTC',
            },
          );
          const expected =
            zoom === 'quarter' || zoom === 'year'
              ? `${monthName} ${year}`
              : `${day} ${monthName.slice(0, 3)}`;
          const label = (await gantt.getAttribute('aria-label')) ?? '';
          return new RegExp(`order Gantt, (?:W\\d+, )?(?:[A-Z][a-z]{2} )?${expected}\\b`).test(
            label,
          );
        })
        .toBe(true);

      const layout = await gantt.evaluate((grid) => {
        const box = (each: Element) => {
          const rect = each.getBoundingClientRect();
          return { left: rect.left, right: rect.right };
        };
        const header = grid.querySelector(
          '[role="columnheader"][aria-label="Time"]',
        ) as HTMLElement;
        const shown = (each: Element) => each.querySelector('[data-tick-label]')?.textContent ?? '';
        return {
          grid: grid.getBoundingClientRect().left + grid.clientLeft,
          name: (
            grid.querySelector('[aria-rowindex="1"] [role="columnheader"]') as HTMLElement
          ).getBoundingClientRect().left,
          gaps: [...header.querySelectorAll('[data-header-gap]')].map(box),
          labels: [...header.querySelectorAll('[data-tier]')]
            .filter((each) => shown(each) !== '')
            .map((each) => ({
              ...box(each),
              tier: each.getAttribute('data-tier') ?? '',
              text: shown(each),
            })),
        };
      });
      expect(layout.name).toBeCloseTo(layout.grid, 0);
      for (const tier of ['top', 'bottom']) {
        const labels = layout.labels
          .filter((label) => label.tier === tier)
          .sort((a, b) => a.left - b.left);
        for (const [index, label] of labels.entries()) {
          const next = labels[index + 1];
          if (next === undefined) continue;
          expect(label.right, `${label.text} ends before ${next.text}`).toBeLessThanOrEqual(
            next.left + 0.5,
          );
        }
      }
      for (const label of layout.labels) {
        for (const gap of layout.gaps) {
          expect(
            label.left >= gap.left - 0.5 && label.left < gap.right - 0.5,
            `${label.text} starts inside a gap`,
          ).toBe(false);
        }
      }
    });
  }

  test('#883 the buffer stays three viewport widths however often the view reaches the right edge', async ({
    page,
    signIn,
  }) => {
    await signIn(ganttHref({ zoom: 'week', from: '2026-11-02' }));
    const gantt = page.getByRole('treegrid', { name: /order Gantt/ });
    await expect(gantt).toBeVisible();
    // The blocks come with their time chunks (ADR 0089); the grid is busy until they are in.
    await expect(gantt).not.toHaveAttribute('aria-busy', 'true');
    const widthOf = () =>
      gantt.evaluate(
        (grid) =>
          (grid.querySelector('[data-overlay]') as HTMLElement).getBoundingClientRect().width,
      );
    const width = await widthOf();

    for (let step = 0; step < 6; step += 1) {
      await gantt.evaluate(async (grid) => {
        grid.scrollLeft = grid.scrollWidth;
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      expect(Math.abs((await widthOf()) - width)).toBeLessThanOrEqual(7);
    }
  });

  // A sticky cell cannot leave its row, so a row only as wide as the grid let the tree columns
  // scroll away once the scroll position passed the row's width (#890). The tree pane sticks as one
  // block since #943.
  test('#890 the Name and Deadline columns stay in view after the buffer moves and the grid scrolls to the far right', async ({
    page,
    signIn,
  }) => {
    await signIn(ganttHref({ zoom: 'week', from: '2026-11-02' }));
    const gantt = page.getByRole('treegrid', { name: /order Gantt/ });
    await expect(gantt).toBeVisible();
    // The blocks come with their time chunks (ADR 0089); the grid is busy until they are in.
    await expect(gantt).not.toHaveAttribute('aria-busy', 'true');

    // Scroll to the right edge a few times, so the buffer moves, then to its far right, measured
    // before the browser reports that scroll.
    await toRightEdge(gantt, 3);

    const edges = await gantt.evaluate((grid) => {
      grid.scrollLeft = grid.scrollWidth;
      const rect = (selector: string) =>
        (grid.querySelector(selector) as HTMLElement).getBoundingClientRect();
      return {
        scrolled: grid.scrollLeft,
        client: grid.clientWidth,
        grid: grid.getBoundingClientRect().left + grid.clientLeft,
        header: rect('[aria-rowindex="1"] [role="columnheader"]').left,
        nameEnd: rect('[aria-rowindex="1"] [role="columnheader"]').right,
        deadline: rect('[aria-rowindex="1"] [data-tree-pane] [role="columnheader"]:nth-child(2)')
          .left,
        order: rect('[data-row-kind="order"] [role="rowheader"]').left,
        jobOrder: rect('[data-row-kind="jobOrder"] [role="rowheader"]').left,
        orderDeadline: rect('[data-row-kind="order"] [data-tree-pane] [role="gridcell"]').left,
      };
    });
    // The position passed a row as wide as the grid, where the bug showed.
    expect(edges.scrolled).toBeGreaterThan(edges.client);
    expect(edges.header).toBeCloseTo(edges.grid, 0);
    expect(edges.order).toBeCloseTo(edges.grid, 0);
    expect(edges.jobOrder).toBeCloseTo(edges.grid, 0);
    // The tree pane holds every shown column, so the Deadline column stays beside Name.
    expect(edges.deadline).toBeCloseTo(edges.nameEnd, 0);
    expect(edges.orderDeadline).toBeCloseTo(edges.nameEnd, 0);
  });

  // On a narrow grid the tree pane keeps its least width, as wide as the Name column, and its other
  // columns scroll inside it (#943), so the Not placed list starts beside the Name column and the
  // time area stays reachable (WCAG 1.4.10, #890).
  test('#890 on a narrow grid the Not placed list comes into view beside the Name column', async ({
    page,
    signIn,
  }) => {
    const gantt = await openUnplacedOrder(page, signIn);
    await page.setViewportSize({ width: 400, height: 800 });

    const hit = await gantt.evaluate((grid) => {
      const name = grid.querySelector('[aria-rowindex="1"] [role="columnheader"]') as HTMLElement;
      const list = grid.querySelector('[aria-rowindex="2"] > [role="gridcell"]') as HTMLElement;
      // Scroll until the list's start meets the Name column's end, from where the view opened.
      grid.scrollLeft += list.getBoundingClientRect().left - name.getBoundingClientRect().right;
      const box = list.getBoundingClientRect();
      const at = document.elementFromPoint(box.left + 4, box.top + box.height / 2);
      return {
        onList: at !== null && list.contains(at),
        listLeft: box.left,
        nameEnd: name.getBoundingClientRect().right,
      };
    });
    expect(hit.listLeft).toBeCloseTo(hit.nameEnd, 0);
    expect(hit.onList).toBe(true);
  });

  test('#914 workload and order rows follow each other across a left buffer shift', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await signIn(ganttHref({ zoom: 'week', from: '2026-11-02' }));
    const grid = page.getByRole('treegrid', { name: /order Gantt/ });
    await expect(grid).toBeVisible();
    await expect(grid).not.toHaveAttribute('aria-busy', 'true');
    await page.getByRole('button', { name: 'View' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Hide closed time' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Workload' }).click();
    await page.keyboard.press('Escape');
    const lanes = page.locator('[data-workload-lanes]');
    // The production day starts at 06:00, six hours after the date header.
    const tick = grid.locator('[data-tier="bottom"]').filter({ hasText: 'Tue 3 Nov 06:00' });
    const bucket = page.locator('[data-lane="CNC1"] [data-bucket="2026-11-03"]');
    const left = (cell: Locator) =>
      cell.evaluate((element) => element.getBoundingClientRect().left);
    // A normal bar is centred inside its bucket. Recover the bucket edge using
    // the distance between two consecutive production day starts.
    const tomorrow = grid.locator('[data-tier="bottom"]').filter({ hasText: 'Wed 4 Nov 06:00' });
    const bucketLeft = async () => {
      const width = (await left(tomorrow)) - (await left(tick));
      return bucket.evaluate((bar, span) => {
        const rect = bar.getBoundingClientRect();
        return rect.left - (span - rect.width) / 2;
      }, width);
    };
    const aligned = async () => {
      await expect
        .poll(async () => Math.abs((await left(tick)) - (await bucketLeft())))
        .toBeLessThan(1);
    };
    await aligned();
    const start = await left(tick);
    await grid.evaluate((element) => {
      element.scrollLeft += 80;
    });
    await expect.poll(bucketLeft).toBeCloseTo(start - 80, 0);
    await aligned();
    await lanes.evaluate((element) => {
      element.scrollLeft -= 80;
    });
    await expect.poll(() => left(tick)).toBeCloseTo(start, 0);
    await aligned();
    for (const direction of [1, -1] as const) {
      let shifted = false;
      for (let i = 0; i < 6 && !shifted; i++) {
        shifted = (await scrollSteps(grid, 1, direction)).moves > 0;
        await aligned();
      }
      expect(shifted).toBe(true);
    }
    await checkA11y('Workload aligned after scrolling to earlier orders');
  });

  // The workload lanes had the treegrid rows' defect: a lane as wide as its scroller took its
  // sticky label with it once the scroll passed the lane's width (#910).
  test('#910 the workload labels stay in view, as wide as the sticky tree columns, after the buffer moves and the panel scrolls to the far right', async ({
    page,
    signIn,
  }) => {
    await signIn(ganttHref({ zoom: 'week', from: '2026-11-02' }));
    const gantt = page.getByRole('treegrid', { name: /order Gantt/ });
    await expect(gantt).toBeVisible();
    // The blocks come with their time chunks (ADR 0089); the grid is busy until they are in.
    await expect(gantt).not.toHaveAttribute('aria-busy', 'true');
    await page.getByRole('button', { name: 'View' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Workload' }).click();
    await page.keyboard.press('Escape');
    const label = page.getByRole('button', { name: 'Workload on CNC 1' });
    await expect(label).toBeVisible();

    // Move the buffer as the #890 test does; the lanes are three views wide.
    await toRightEdge(gantt, 3);

    // The label sticks as wide as the tree pane at the grid's start edge (#943).
    const tree = await gantt.evaluate(
      (grid) =>
        (
          grid.querySelector('[aria-rowindex="1"] [data-tree-pane]') as HTMLElement
        ).getBoundingClientRect().width,
    );
    const edges = await label.evaluate((button) => {
      const cell = button.parentElement as HTMLElement;
      // The lanes' scroller is the lane's parent.
      const panel = (cell.parentElement as HTMLElement).parentElement as HTMLElement;
      panel.scrollLeft = panel.scrollWidth;
      return {
        scrolled: panel.scrollLeft,
        client: panel.clientWidth,
        panel: panel.getBoundingClientRect().left + panel.clientLeft,
        label: cell.getBoundingClientRect().left,
        width: cell.getBoundingClientRect().width,
      };
    });
    // The position passed a lane as wide as the panel, where the bug showed.
    expect(edges.scrolled).toBeGreaterThan(edges.client);
    expect(edges.label).toBeCloseTo(edges.panel, 0);
    expect(edges.width).toBeCloseTo(tree, 0);
  });

  // On a narrow grid the tree pane keeps its least width (WCAG 1.4.10, #943); the workload label is
  // as wide as the pane, so it never covers more of the lane than the pane does, and the lane's bars
  // still start under the time column (#910).
  test('#910 on a narrow grid the workload label sticks as wide as the tree pane, clips a long name and keeps the bars under the time column', async ({
    page,
    signIn,
    checkA11y,
  }) => {
    await page.setViewportSize({ width: 400, height: 800 });
    await signIn(ganttHref({ zoom: 'week', from: '2026-11-02' }));
    const gantt = page.getByRole('treegrid', { name: /order Gantt/ });
    await expect(gantt).toBeVisible();
    // The blocks come with their time chunks (ADR 0089); the grid is busy until they are in.
    await expect(gantt).not.toHaveAttribute('aria-busy', 'true');
    await page.getByRole('button', { name: 'View' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Workload' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    const label = page.getByRole('button', { name: 'Workload on CNC 1' });
    await expect(label).toBeVisible();

    const grid = await gantt.evaluate((element) => {
      const header = (selector: string) =>
        (element.querySelector(selector) as HTMLElement).getBoundingClientRect();
      return {
        name: header('[aria-rowindex="1"] [data-tree-pane]').width,
        time: header('[role="columnheader"][aria-label="Time"]').left,
      };
    });
    const lane = await page
      .locator('[data-lane="CNC1"]')
      .evaluate((track) => track.getBoundingClientRect().left);
    // The lanes keep the grid's scroll position, so the lane's track lines up with the time column.
    expect(lane).toBeCloseTo(grid.time, 0);

    const edges = await label.evaluate((button) => {
      const cell = button.parentElement as HTMLElement;
      const panel = (cell.parentElement as HTMLElement).parentElement as HTMLElement;
      panel.scrollLeft = panel.scrollWidth;
      // A machine name far wider than the tree pane stays inside the label.
      const text = button.querySelector('span') as HTMLElement;
      text.textContent = 'Workload on Horizontal machining center with pallet changer 2';
      return {
        scrolled: panel.scrollLeft,
        client: panel.clientWidth,
        panel: panel.getBoundingClientRect().left + panel.clientLeft,
        label: cell.getBoundingClientRect().left,
        width: cell.getBoundingClientRect().width,
        cellEnd: cell.getBoundingClientRect().right,
        buttonEnd: button.getBoundingClientRect().right,
      };
    });
    expect(edges.width).toBeCloseTo(grid.name, 0);
    expect(edges.scrolled).toBeGreaterThan(edges.client);
    expect(edges.label).toBeCloseTo(edges.panel, 0);
    expect(edges.buttonEnd).toBeLessThanOrEqual(edges.cellEnd);

    // Last: the full-page Argos snapshot leaves each sticky cell it stabilized at position
    // relative, so a sticky edge measured after it would scroll away (#926).
    await checkA11y('the workload panel on a narrow grid');
  });
});
