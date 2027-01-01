// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks } from '@northmes/planning-contracts';
import { devUsers } from '../../scripts/stack/seed.mjs';
import { checkA11y as checkObserver } from '../a11y.ts';
import { confirm as confirmMachine } from '../equipment.ts';
import { expect, plant, test, uniqueCode } from '../fixtures.ts';
import { fillFirstCalendar } from './calendar-frame.ts';
import { addPressOperation, assignPress, createPressOrder } from './plant-order.ts';

// Start with a fresh seeded worker. This flow needs the first calendar and the
// full GraphQL budget of the admin who creates the orders and tests the transfer.
test.use({ volumeOrders: false });

test('DR1 place a released stock order, restore the plant draft and focus the committed block after Save', async ({
  page,
  browser,
  baseURL,
  signIn,
  newArticle,
  checkA11y,
}, testInfo) => {
  test.slow();
  const { code } = await newArticle();
  await addPressOperation(page);
  const { row, deadline } = await createPressOrder(page, code, 'LIVE-42', 37);
  await checkA11y('Stock order before the first calendar');
  await row.getByRole('button', { name: 'Release order LIVE-42' }).click();
  await expect(row).toContainText('Released');
  await checkA11y('Released order before the first calendar');
  await page.getByRole('link', { name: 'Plant job orders' }).click();
  const jobsUrl = planningLinks.jobOrders({ plant }, { source: 'plant' }).href;
  const listedJob = page.getByRole('row').filter({ hasText: 'LIVE-42.10' });
  await expect(listedJob).toContainText('Not placed');
  await expect(listedJob).toContainText('Unknown');
  await checkA11y('Plant jobs before calendar setup');
  const lateOnly = page.getByRole('checkbox', { name: 'Late only' });
  await lateOnly.click();
  await expect(page.getByText('No job orders match these filters')).toBeVisible();
  await checkA11y('No late plant jobs');
  const jobSearch = page.getByRole('searchbox', { name: 'Search job orders' });
  await jobSearch.fill('oUnTiNg');
  await expect(page).toHaveURL(/q=oUnTiNg/);
  await lateOnly.click();
  await expect(listedJob).toContainText('Mounting plate');
  await checkA11y('Plant jobs matching the article name');
  await jobSearch.fill('no-such-article');
  await expect(page.getByText('No job orders match these filters')).toBeVisible();
  await checkA11y('No plant jobs matching the article search');
  await jobSearch.fill(code.toLowerCase());
  await expect(listedJob).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`q=${code.toLowerCase()}`));
  await checkA11y('Plant jobs matching the article number');
  await page.goto(planningLinks.release({ plant }).href);
  // Put LIVE-42 beyond the first 20 orders. The board must still find its unplaced
  // job, and the Gantt must restore the private move before that page is loaded.
  for (let index = 0; index <= 20; index++) {
    await page.getByRole('button', { name: 'New stock order' }).click();
    const form = page.getByRole('dialog');
    await form
      .getByLabel('Article', { exact: true })
      .selectOption({ label: `${code}, Mounting plate` });
    await form.getByLabel('Quantity', { exact: true }).fill('1');
    await form.getByLabel('Deadline date', { exact: true }).fill(deadline);
    // This order would sort onto page two by number alone.
    await form.getByLabel(/^Priority/).fill(index === 20 ? '1' : '36');
    await form
      .getByLabel('Order number', { exact: false })
      .fill(index === 20 ? 'Z-FIRST' : `EARLY-${index}`);
    await form.getByRole('button', { name: 'Create order' }).click();
    await expect(form).toBeHidden();
  }
  await page.getByRole('link', { name: 'Plant order Gantt' }).click();
  await expect(page.getByRole('heading', { name: 'Confirm plant working hours' })).toBeVisible();
  await checkA11y('Confirm the first plant shift');
  await fillFirstCalendar(page);
  const monday = page.getByRole('checkbox', { name: 'Mon', exact: true });
  await expect(monday).toHaveAttribute('aria-checked', 'true');
  await monday.click();
  await expect(monday).toHaveAttribute('aria-checked', 'false');
  await monday.click();
  await page.getByRole('button', { name: 'Save plant calendar' }).click();
  const filter = page.getByRole('searchbox', { name: 'Filter orders' });
  await expect(page.getByRole('button', { name: 'Actions for order Z-FIRST' })).toBeVisible();
  await checkA11y('Priority order on the first Gantt page');
  await filter.fill('LIVE-42');
  await expect(page.getByText('LIVE-42', { exact: true }).first()).toBeVisible();
  await checkA11y('Persisted order on the Gantt');
  await page.goto(planningLinks.release({ plant }).href);
  await page.getByRole('link', { name: 'Plant planning board' }).click();
  const unplaced = page.getByRole('row', { name: /^Not placed/ });
  await expect(unplaced.getByRole('gridcell', { name: `LIVE-42.10 ${code}` })).toBeVisible();
  await checkA11y('Persisted job on the board');

  const { machine, machinePage } = await assignPress(page, code);
  const tool = uniqueCode('DIE');
  await page.goto(coreLinks.tools.new({ plant }).href);
  await page.getByLabel('Code').fill(tool);
  await page.getByLabel('Name', { exact: true }).fill('Mould');
  await page.getByRole('button', { name: 'Save tool' }).click();
  await expect(page.getByText('No operations use this tool at this plant.')).toBeVisible();
  await page.goto(coreLinks.routings.routing({ plant, articleNumber: code }).href);
  await page.getByRole('button', { name: 'Add tool to operation 10' }).click();
  const toolDialog = page.getByRole('dialog');
  await toolDialog.getByLabel('Tool', { exact: true }).selectOption({ label: `${tool}, Mould` });
  await toolDialog.getByLabel('Pieces per cycle', { exact: true }).fill('2');
  await toolDialog.getByRole('button', { name: 'Save assignment' }).click();
  await expect(page.getByRole('link', { name: `${tool} Mould` })).toBeVisible();
  await page.goto(jobsUrl);
  await listedJob.getByRole('link', { name: 'Move LIVE-42.10' }).click();
  const move = page.getByRole('dialog', { name: /Move LIVE-42/ });
  await move.getByRole('button', { name: /Start .* later/ }).click();
  await expect(move).toHaveCSS('opacity', '1');
  await checkA11y('Place an unscheduled job');
  const choice = move.getByRole('combobox', { name: 'Tool' });
  const ends = move.getByRole('cell', { name: /^Ends / });
  const original = await ends.innerText();
  await choice.selectOption({ label: `${tool}, Mould` });
  await expect(ends).not.toHaveText(original, { useInnerText: true });
  await checkA11y('Placement with a tool override');
  await move.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(move).toBeHidden();
  const scheduled = page.locator(`[data-machine="${machine}"] [data-job-order="LIVE-42.10"]`);
  await expect(scheduled).toBeFocused();
  const open = page.getByRole('button', { name: 'My draft, 1 change' });
  // The title row changes width when autosave finishes. Click after it settles.
  await expect(page.locator('main').getByText('Saving draft…', { exact: true })).toBeHidden();
  await open.click();
  const save = page.getByRole('button', { name: 'Save changes' });
  await expect(save).toBeEnabled();
  await page.goto(jobsUrl);
  await expect(listedJob).toContainText('My draft');
  await expect(
    listedJob.getByRole('cell', { name: `Bench (${machine})`, exact: true }),
  ).toBeVisible();
  await checkA11y('Private move in the plant job list');
  const filtered = page.waitForResponse(
    (response) =>
      response.url().endsWith('/graphql') &&
      response.request().method() === 'POST' &&
      response.request().postDataJSON().operationName === 'PlantJobPage' &&
      !!response.request().postDataJSON().variables.equipmentIds,
  );
  await page
    .getByRole('button', { name: 'Machine', exact: true })
    .and(page.locator('[aria-haspopup]'))
    .click();
  await page
    .getByRole('menuitemcheckbox')
    .filter({ hasText: `Bench (${machine})` })
    .click();
  await page.keyboard.press('Escape');
  expect((await (await filtered).json()).data.planningJobOrders.totalCount).toBe(1);
  await expect(page.getByText('1 matching job', { exact: true })).toBeVisible();
  await expect(listedJob).toContainText('My draft');
  await checkA11y('Private move under its proposed machine filter');
  await page.goto(planningLinks.board({ plant }).href);
  await expect(page.getByText('Showing fixture G1.')).toBeVisible();
  await expect(open).toHaveCount(0);
  await page.goto(planningLinks.gantt({ plant }, { source: 'plant' }).href);
  await open.click();
  const drawer = page.getByRole('dialog', { name: /My draft/ });
  await expect(drawer).toContainText('LIVE-42.10');
  await expect(drawer).toHaveCSS('opacity', '1');
  await checkA11y('Restored server draft');
  let disconnected = true;
  let holdChunks = false;
  const refresh = Promise.withResolvers<void>();
  const details = Promise.withResolvers<void>();
  let detailReads = 0;
  await page.route('**/graphql', async (route) => {
    if (holdChunks && route.request().postDataJSON().operationName === 'TimelineChunk')
      await refresh.promise;
    if (route.request().postDataJSON().operationName === 'PlantOperationFacts') {
      detailReads++;
      await details.promise;
    }
    if (disconnected && route.request().postDataJSON().operationName === 'PlanningBoardChanges')
      return route.abort();
    return route.fallback();
  });
  const paused = drawer.getByText(/Live updates paused/);
  await expect(paused).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(
    drawer.getByRole('button', { name: 'Discard move of LIVE-42.10', exact: true }),
  ).toBeDisabled();
  await checkA11y('Private draft while live updates are paused');
  const refreshedFrame = page.waitForResponse(
    (response) =>
      response.url().endsWith('/graphql') &&
      response.request().postDataJSON().operationName === 'TimelineFrame' &&
      response.ok(),
    { timeout: 10000 },
  );
  disconnected = false;
  await refreshedFrame;
  await expect(paused).toBeHidden();
  await expect(save).toBeEnabled();
  await expect(drawer).toContainText('LIVE-42.10');
  // Keep a different planner signed in through Save. They see only the committed placement.
  let savedEnd: number;
  const observer = await browser.newContext({
    baseURL,
    extraHTTPHeaders: {
      'x-forwarded-for': `10.201.${testInfo.repeatEachIndex % 256}.${testInfo.retry + 1}`,
    },
  });
  try {
    const other = await observer.newPage();
    await other.goto(planningLinks.board({ plant }, { source: 'plant' }).href);
    await other.getByLabel('Email').fill(devUsers.planner.email);
    await other.getByLabel('Password', { exact: true }).fill(devUsers.planner.password);
    await other.getByRole('button', { name: 'Sign in' }).click();
    const waiting = other
      .getByRole('row', { name: /^Not placed/ })
      .getByRole('gridcell', { name: `LIVE-42.10 ${code}` });
    const committed = other.locator(`[data-machine="${machine}"] [data-job-order="LIVE-42.10"]`);
    await expect(waiting).toBeVisible();
    await expect(waiting).toHaveAccessibleName(/Dev admin since .+ \d{2}:\d{2}/);
    await expect(committed).toHaveCount(0);
    await checkObserver(
      other,
      testInfo,
      'Another planner sees the unplaced job during a private move',
    );
    await waiting.press('Enter');
    await expect(other.getByRole('dialog')).toHaveCSS('opacity', '1');
    await expect(other.getByRole('region', { name: 'At a glance' })).toContainText(
      /Dev admin since .+ \d{2}:\d{2}/,
    );
    await checkObserver(other, testInfo, 'Private reservation in job details');
    await other.keyboard.press('Escape');
    await page.goto(planningLinks.board({ plant }, { source: 'plant' }).href);
    await open.click();
    const commit = page.waitForResponse(
      (response) =>
        response.url().endsWith('/graphql') &&
        response.request().postDataJSON().operationName === 'PlanningCommitScheduleChanges',
    );
    // Capture the announcement even if the following live refresh replaces it.
    const announcements = await page.locator('#announcer-polite').evaluateHandle((region) => {
      const messages: string[] = [];
      const observer = new MutationObserver(() => messages.push(region.textContent ?? ''));
      observer.observe(region, { childList: true });
      return { messages, observer };
    });
    const stockholm = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Stockholm',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    });
    const at = (instant: string) => {
      const { year, month, day, hour, minute, timeZoneName } = Object.fromEntries(
        stockholm.formatToParts(Date.parse(instant)).map(({ type, value }) => [type, value]),
      );
      return `${year}-${month}-${day} ${hour}:${minute} ${timeZoneName}`;
    };
    // Let the drawer close before the board can draw the committed placement.
    holdChunks = true;
    await save.click();
    const [placement] = (await (await commit).json()).data.planningCommitScheduleChanges.placements;
    savedEnd = Date.parse(placement.endAt);
    await expect(drawer).toBeHidden();
    await expect
      .poll(() =>
        announcements.evaluate(({ messages }) =>
          messages.find((text) => text.startsWith('1 change saved')),
        ),
      )
      .toBe(
        `1 change saved. Setup ${at(placement.setupStartAt)}, run ${at(placement.runStartAt)}, end ${at(placement.endAt)} (Europe/Stockholm).`,
      );
    await announcements.evaluate(({ observer }) => observer.disconnect());
    await announcements.dispose();
    refresh.resolve();
    await expect(scheduled).toBeFocused();
    await page.getByText(/Saved times for revision/).click();
    await expect(page.getByText(/LIVE-42\.10: setup .*run .*end /)).toBeVisible();
    await checkA11y('Server-confirmed placement times');
    await expect(scheduled).toBeVisible();
    await expect(committed).toBeVisible({ timeout: 10000 });
    await expect(committed).not.toHaveAccessibleName(/Dev admin since/);
    await expect(waiting).toHaveCount(0);
    await expect(page.getByText(/Saved times for revision/)).toBeFocused();
    await checkObserver(
      other,
      testInfo,
      'Another planner sees the committed placement without a reload',
    );
  } finally {
    await observer.close();
  }
  await page.reload();
  await expect(scheduled).toBeVisible();
  await expect(open).toHaveCount(0);
  await checkA11y('Committed job after reload');
  const actions = page.getByRole('button', { name: 'Actions for LIVE-42.10' });
  const changeLock = async (label: 'Lock' | 'Unlock') => {
    await scheduled.press('Enter');
    await actions.press('Enter');
    if (label === 'Unlock') {
      await expect(page.getByRole('menuitem', { name: 'Move', exact: true })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
    }
    await page.getByRole('menuitem', { name: label, exact: true }).press('Enter');
    const confirmation = page.getByRole('alertdialog');
    await expect(confirmation).toContainText('LIVE-42.10');
    await expect(confirmation).toHaveCSS('opacity', '1');
    await checkA11y(`${label} a released operation`);
    await confirmation.getByRole('button', { name: `${label} operation` }).press('Enter');
    await expect(confirmation).toBeHidden();
    await expect(actions).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(actions).toBeHidden();
    await page.reload();
    await expect(scheduled).toBeVisible();
    // Reloading the selected order opens Details again.
    const details = page.getByRole('dialog').filter({ has: actions });
    await expect(details).toHaveCSS('opacity', '1');
    await checkA11y(`${label} result in restored Details`);
    await details.press('Escape');
    await expect(details).toBeHidden();
  };
  await changeLock('Lock');
  await expect(scheduled).toHaveAccessibleName(/locked/i);
  await expect(page.getByRole('tooltip')).toHaveCSS('opacity', '1');
  await checkA11y('Hard lock after reload');
  const lockedBoard = planningLinks.board({ plant }, { source: 'plant' }).href;
  await page.goto(jobsUrl);
  await page.getByRole('searchbox', { name: 'Search job orders' }).fill('LIVE-42');
  await expect(listedJob).toContainText('Hard lock');
  await expect(listedJob.getByRole('link', { name: 'Move LIVE-42.10' })).toHaveCount(0);
  await checkA11y('Hard lock in the job list');
  await page.goto(lockedBoard);
  await expect(scheduled).toHaveAccessibleName(/locked/i);
  await changeLock('Unlock');
  await expect(scheduled).not.toHaveAccessibleName(/locked/i);
  await scheduled.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Open order' }).click();
  await expect(page.getByRole('heading', { name: 'Order LIVE-42', exact: true })).toBeVisible();
  await expect(page.getByText('On time', { exact: true })).toBeVisible();
  const savedJob = page
    .getByRole('table', { name: 'Released jobs' })
    .getByRole('row')
    .filter({ hasText: 'LIVE-42.10' });
  await expect(savedJob.getByRole('cell', { name: 'Placed', exact: true })).toBeVisible();
  await expect(savedJob.getByRole('cell', { name: 'planned', exact: true })).toHaveCount(2);
  await checkA11y('Saved placement opened from the board');
  const savedOrderUrl = page.url();
  await page.getByRole('link', { name: 'Open on Gantt' }).click();
  await expect(page.getByRole('button', { name: 'Actions for order LIVE-42' })).toBeVisible();
  await expect(filter).toHaveValue('LIVE-42');
  await checkA11y('Saved order opened on its Gantt row');
  await page.goto(savedOrderUrl);
  const originalViewport = page.viewportSize();
  await page.setViewportSize({ width: 480, height: 800 });
  const navigation = page.getByRole('button', { name: 'Open navigation' });
  await expect(navigation).toBeInViewport({ ratio: 1 });
  for (const name of ['Open on Gantt', 'Show on board', 'Settings', 'Back to Release orders']) {
    await expect(page.getByRole('link', { name, exact: true })).toBeInViewport({ ratio: 1 });
  }
  await checkA11y('Saved order with timeline links at 480 px');
  await navigation.click();
  const sheet = page.getByRole('dialog', { name: 'Navigation' });
  await expect(sheet).toHaveCSS('opacity', '1');
  await expect(sheet.getByRole('button', { name: 'Help' })).toBeInViewport({ ratio: 1 });
  await checkA11y('Navigation from the saved order at 480 px');
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Show on board' }).click();
  await expect(scheduled).toBeInViewport();
  await expect(page).toHaveURL(/source=plant/);
  const savedDetails = page.getByRole('dialog').filter({ hasText: 'LIVE-42' });
  await expect(savedDetails).toHaveCSS('opacity', '1');
  await checkA11y('Saved order opened on the planning board');
  if (originalViewport) await page.setViewportSize(originalViewport);
  await page.goto(savedOrderUrl);
  await page.getByRole('link', { name: 'Back to Release orders' }).click();
  const editDeadline = row.getByRole('button', { name: 'Edit deadline for order LIVE-42' });
  await editDeadline.click();
  await page.getByLabel('Deadline date', { exact: true }).fill('2020-01-01');
  await page.getByRole('button', { name: 'Save deadline' }).click();
  await expect(row).toContainText('2020-01-01');
  await expect(editDeadline).toBeFocused();
  await expect(page.getByRole('dialog', { includeHidden: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Plant job orders' }).click();
  await expect(page).toHaveURL(/job-orders/);
  await lateOnly.click();
  await expect(page).toHaveURL(/late=1/);
  await expect(listedJob).toContainText('Late by');
  await expect(listedJob).toContainText('2020-01-01 00:00');
  const whyLate = listedJob.getByRole('button', { name: 'Late facts for LIVE-42.10' });
  await expect(whyLate).toHaveText('Late facts', { useInnerText: true });
  await expect(whyLate).toHaveAttribute('aria-expanded', 'false');
  expect(detailReads).toBe(0);
  await whyLate.press('Enter');
  await expect(whyLate).toHaveAttribute('aria-expanded', 'true');
  await expect(whyLate).toBeFocused();
  const facts = page.getByRole('region', { name: 'Late facts for LIVE-42.10' });
  await expect(facts).toContainText('Loading operation times');
  await checkA11y('Loading saved operation times');
  details.resolve();
  await expect(facts).toContainText('Start of day');
  await expect(facts).toContainText('Forward scheduling fallbackNo');
  await expect(facts).toContainText('Deadline2020-01-01 00:00');
  await expect(facts).toContainText(
    /As of\d{4}-\d{2}-\d{2} \d{2}:\d{2}( \S+)? \(Europe\/Stockholm\)/,
  );
  const end = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Stockholm',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(savedEnd);
  await expect(facts).toContainText(`Planned end${end}`);
  const days = Math.floor((savedEnd - Date.parse('2020-01-01T00:00:00+01:00')) / 86_400_000);
  await expect(facts).toContainText(`Delay${days} days`);
  await expect(facts).toContainText(/Operation 10: wait \d+ .*run time \d+/);
  await expect(facts).toContainText('Fixed jobs: 0');
  expect(detailReads).toBe(1);
  await checkA11y('Saved plan late facts expanded');
  await expect(whyLate).toBeFocused();
  const refreshFacts = facts.getByRole('button', { name: 'Refresh late facts for LIVE-42.10' });
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().endsWith('/graphql') &&
        response.request().postDataJSON().operationName === 'PlantOperationFacts',
    ),
    refreshFacts.press('Enter'),
  ]);
  await expect(facts).toContainText('Fixed jobs: 0');
  expect(detailReads).toBe(2);
  await expect(refreshFacts).toBeFocused();
  await whyLate.focus();
  await page.keyboard.press('Space');
  await expect(whyLate).toBeFocused();
  await expect(whyLate).toHaveAttribute('aria-expanded', 'false');
  await expect(facts).toHaveCount(0);
  await listedJob.getByRole('button', { name: `Filter by article ${code}` }).click();
  await expect(page).toHaveURL(/article=/);
  await page.getByRole('button', { name: 'Article, 1 selected' }).click();
  await expect(page.getByRole('menuitemcheckbox').filter({ hasText: code })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(page.getByRole('menu')).toHaveCSS('opacity', '1');
  await checkA11y('Article filter open with the selected article');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Machine', exact: true })
    .and(page.locator('[aria-haspopup]'))
    .click();
  await page
    .getByRole('menuitemcheckbox')
    .filter({ hasText: `Bench (${machine})` })
    .click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.getByRole('button', { name: 'Status', exact: true }).click();
  await expect(page.getByRole('menu')).toHaveCSS('opacity', '1');
  await checkA11y('Status filter open for late jobs on a machine');
  await page.getByRole('menuitemcheckbox', { name: /^Planned / }).click();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/status=planned/);
  await page.reload();
  await expect(lateOnly).toHaveAttribute('aria-checked', 'true');
  await expect(listedJob).toContainText('Late by');
  await checkA11y('Late placed jobs filtered by machine, article and status');
  const filteredJobs = page.url();
  let failChunks = true;
  await page.route('**/graphql', async (route) => {
    if (failChunks && route.request().postDataJSON().operationName === 'TimelineChunk')
      return route.abort();
    return route.fallback();
  });
  await listedJob.getByRole('link', { name: 'Move LIVE-42.10' }).click();
  const retryChunk = page.getByRole('button', { name: 'Try again: job orders' });
  await expect(retryChunk).toBeVisible();
  await checkA11y('Retry the placement for a linked move');
  await expect(page).toHaveURL(/move=/);
  failChunks = false;
  await retryChunk.press('Enter');
  await expect(move).toBeVisible();
  await expect(page).not.toHaveURL(/move=/);
  await expect(choice.locator('option:checked')).toHaveText(`${tool}, Mould`);
  await choice.selectOption('');
  await expect(choice).toHaveValue('');
  await expect(ends).toHaveText(original, { useInnerText: true });
  await checkA11y('Cleared tool in a saved placement');
  await move.press('Escape');
  await page.goto(filteredJobs);
  await listedJob.getByRole('link', { name: 'LIVE-42.10', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Order LIVE-42', exact: true })).toBeVisible();
  await expect(page.getByText(/^Late by /)).toBeVisible();
  await checkA11y('Late order opened from the job table');
  await page.goto(machinePage);
  await confirmMachine(page, 'Archive', 'machine');
  await page.goto(planningLinks.board({ plant }, { source: 'plant' }).href);
  await expect(scheduled).toBeVisible();
  await expect(page.getByText('Bench (archived)', { exact: true })).toBeVisible();
  await checkA11y('Committed job on an archived machine');
  await page.goto(machinePage);
  await confirmMachine(page, 'Restore', 'machine');

  const signOut = async () => {
    await page.getByRole('button', { name: /, account$/ }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page.getByLabel('Email')).toBeVisible();
  };
  await page.goto(planningLinks.settings.boardFields({ plant }).href);
  const blockFields = page.getByRole('region', { name: 'Block fields' });
  const hoverFields = page.getByRole('region', { name: 'Hover fields' });
  await expect(blockFields).toBeVisible();
  await checkA11y('Plant board fields before overrides');
  await blockFields.getByRole('radio', { name: `Set for ${plant}` }).click();
  await blockFields.getByRole('button', { name: 'Move Article down' }).click();
  await hoverFields.getByRole('radio', { name: `Set for ${plant}` }).click();
  await hoverFields.getByRole('button', { name: 'Move Operation down' }).click();
  await hoverFields.getByRole('button', { name: 'Add hover fields' }).click();
  const picker = page.getByRole('dialog', { name: 'Add hover fields' });
  await expect(picker.getByRole('checkbox', { name: /^Quantity/ })).toBeVisible();
  await expect(
    picker.getByRole('checkbox', { name: /^(PACKING|ERP change|Tool life)/ }),
  ).toHaveCount(0);
  await picker.getByRole('checkbox', { name: /^Priority/ }).click();
  await picker.getByRole('searchbox').fill('LOT_CODE');
  await picker.getByRole('checkbox', { name: /LOT_CODE/ }).click();
  await checkA11y('Plant CustomData key chosen');
  await picker.getByRole('button', { name: 'Add 2 fields' }).click();
  await page.getByRole('button', { name: 'Save board fields' }).click();
  await expect(page.getByRole('textbox', { name: /Reason/ })).toBeFocused();
  await checkA11y('Plant board fields require a reason');
  await page.getByRole('textbox', { name: /Reason/ }).fill('Show quantity first');
  await page.getByRole('button', { name: 'Save board fields' }).click();
  await expect(page.getByText('Board fields saved.', { exact: true })).toBeVisible();
  await checkA11y('Saved plant board fields');
  await page.reload();
  await expect(hoverFields.getByRole('button', { name: 'Remove LOT_CODE' })).toBeVisible();
  await expect(hoverFields.getByRole('button', { name: 'Remove Priority' })).toBeVisible();
  await expect(blockFields.getByRole('listitem').first()).toContainText('Quantity');
  await checkA11y('Reloaded plant board fields');
  // An order reader gets the effective lists without access to planning settings.
  await signOut();
  await signIn(planningLinks.gantt({ plant }, { source: 'plant' }).href, devUsers.planner);
  await expect(filter).toBeVisible();
  await filter.fill('LIVE-42');
  await expect(
    page.locator('[data-block-line="1"], [data-outside-label]').filter({ hasText: 'LIVE-42.10' }),
  ).toHaveText('LIVE-42.10 120 pcs');
  await page.locator('[data-block]').first().focus();
  await expect(page.getByRole('tooltip').locator('dt').first()).toHaveText('Article');
  await expect(page.getByRole('tooltip').getByText('37', { exact: true })).toBeVisible();
  await expect(page.getByRole('tooltip')).toHaveCSS('opacity', '1');
  await checkA11y('Plant Gantt with saved hover order');
  // An hour of work can span a weekend when the move starts near the end of a shift.
  // Quarter zoom keeps the label outside the block even then.
  const board = planningLinks.board({ plant }, { source: 'plant', zoom: 'quarter' }).href;
  await page.goto(board);
  const outside = page.locator('[data-outside-label]').filter({ hasText: 'LIVE-42.10' });
  const jobName = new RegExp(`^LIVE-42\\.10 ${code} Mounting plate\\s*, 120 pcs`);
  await expect(scheduled).toHaveAccessibleName(jobName);
  await expect(outside).toHaveText('LIVE-42.10 120 pcs');
  await expect(outside).toBeInViewport({ ratio: 1 });
  expect(await outside.evaluate((label) => label.scrollWidth <= label.clientWidth)).toBe(true);
  await scheduled.focus();
  await expect(page.getByRole('tooltip').locator('dt').first()).toHaveText('Article');
  await expect(page.getByRole('tooltip').getByText('37', { exact: true })).toBeVisible();
  await expect(page.getByRole('tooltip')).toHaveCSS('opacity', '1');
  await checkA11y('Plant board with saved hover order');
  await scheduled.press('Shift+F10');
  await expect(page.getByRole('menuitem', { name: 'Break soft lock' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Move' }).click();
  await move.getByRole('button', { name: /Start .* later/ }).click();
  await move.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(open).toBeVisible();
  await expect(page.locator('main').getByText('Saving draft…', { exact: true })).toBeHidden();
  await checkA11y('Planner holding a private order reservation');
  await signOut();
  await signIn(planningLinks.settings.boardFields({ plant }).href);
  for (const list of [blockFields, hoverFields]) {
    await list.getByRole('radio', { name: 'Use the default', exact: true }).click();
  }
  await page.getByRole('textbox', { name: /Reason/ }).fill('Restore default lists');
  await page.getByRole('button', { name: 'Save board fields' }).click();
  await expect(page.getByText('Board fields saved.', { exact: true })).toBeVisible();
  for (const list of [blockFields, hoverFields]) {
    await expect(list.getByRole('radio', { name: 'Use the default', exact: true })).toBeChecked();
  }
  await checkA11y('Plant board fields restored to defaults');
  await page.goto(planningLinks.gantt({ plant }, { source: 'plant' }).href);
  await filter.fill('LIVE-42');
  const heldBy = /Alex Lund since .+ \d{2}:\d{2}/;
  await expect(page.getByRole('gridcell', { name: /Order LIVE-42,/ })).toHaveAccessibleName(heldBy);
  await page.getByRole('button', { name: 'Actions for order LIVE-42' }).click();
  await page.getByRole('menuitem', { name: 'Break soft lock' }).click();
  const transfer = page.getByRole('dialog', { name: 'Break soft lock on LIVE-42' });
  await expect(transfer).toContainText(heldBy);
  await expect(transfer).toHaveCSS('opacity', '1');
  await checkA11y('Gantt confirmation identifies the reservation holder');
  await transfer.getByLabel('Reason').fill('Do not transfer yet');
  await transfer.getByRole('button', { name: 'Cancel' }).click();
  await expect(transfer).toBeHidden();
  await page.goto(board);
  await expect(scheduled).toHaveAccessibleName(heldBy);
  await expect(scheduled).toHaveAccessibleName(jobName);
  await expect(outside).toHaveText(`LIVE-42.10 ${code} Mounting plate`);
  await expect(outside).toBeInViewport({ ratio: 1 });
  expect(await outside.evaluate((label) => label.scrollWidth <= label.clientWidth)).toBe(true);
  await scheduled.focus();
  const heldCard = page.getByRole('tooltip');
  await expect(heldCard.getByText('Soft lock', { exact: true })).toBeVisible();
  await expect(heldCard).toContainText(heldBy);
  await expect(heldCard).toHaveCSS('opacity', '1');
  await checkA11y('Board hover card with the reservation holder');
  await scheduled.press('Shift+F10');
  await expect(page.getByRole('menuitem', { name: 'Move' })).toBeDisabled();
  await page.getByRole('menuitem', { name: 'Break soft lock' }).click();
  const confirm = transfer.getByRole('button', { name: 'Transfer reservation' });
  await expect(transfer).toContainText(heldBy);
  await expect(confirm).toBeDisabled();
  await expect(transfer).toHaveCSS('opacity', '1');
  await checkA11y('Transfer an order reservation');
  const holder = await browser.newContext({
    baseURL,
    reducedMotion: 'reduce',
    extraHTTPHeaders: {
      'x-forwarded-for': `10.202.${testInfo.repeatEachIndex % 256}.${testInfo.retry + 1}`,
    },
  });
  try {
    const previous = await holder.newPage();
    await previous.goto(board);
    await previous.getByLabel('Email').fill(devUsers.planner.email);
    await previous.getByLabel('Password', { exact: true }).fill(devUsers.planner.password);
    await previous.getByRole('button', { name: 'Sign in' }).click();
    await previous.getByRole('button', { name: 'My draft, 1 change' }).click();
    const review = previous.getByRole('dialog', { name: /My draft/ });
    await expect(review).toContainText('Ready to save');
    await review.evaluate(async (element) => {
      await Promise.all(element.getAnimations().map((animation) => animation.finished));
    });
    await checkObserver(previous, testInfo, 'Planner reviewing a reserved job');
    await transfer.getByLabel('Reason').fill('Shift handover');
    await confirm.click();
    await expect(transfer).toBeHidden();
    await expect(
      previous.getByRole('alert').filter({ hasText: 'Another planner took' }),
    ).toHaveText(
      'Another planner took the reservation for LIVE-42.10. Your change is still in My draft.',
      { timeout: 10000 },
    );
    await expect(review).toContainText('LIVE-42.10');
    await expect(review.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await checkObserver(
      previous,
      testInfo,
      'Planner hears a reservation transfer while reviewing a private draft',
    );
  } finally {
    await holder.close();
  }
  await expect(open).toHaveCount(0);
  await page.reload();
  await expect(scheduled).toBeVisible();
  await scheduled.press('Shift+F10');
  await expect(page.getByRole('menuitem', { name: 'Move' })).toBeEnabled();
  await page.keyboard.press('Escape');
  await signOut();
  await signIn(board, devUsers.planner);
  await expect(open).toBeVisible();
  await expect(page.locator('main').getByText(/Another planner holds a reservation/)).toBeVisible();
  await expect(page.locator('#announcer-assertive')).toBeEmpty();
  await scheduled.press('Shift+F10');
  await expect(page.getByRole('menu')).toHaveCSS('opacity', '1');
  await expect(page.getByRole('menuitem', { name: 'Break soft lock' })).toHaveCount(0);
  await checkA11y('Original planner retains the private move after transfer');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCSS('opacity', '1');
  await expect(page.getByRole('tooltip')).toContainText(/Dev admin since .+ \d{2}:\d{2}/);
  await checkA11y('Held job details after reservation transfer');
});
