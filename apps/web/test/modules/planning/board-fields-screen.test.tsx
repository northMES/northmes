// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type BoardFieldsStore,
  createG1BoardFieldsStore,
} from '../../../src/modules/planning/board-fields-store.ts';
import { shellModules } from '../../../src/modules.ts';
import { politeRegionId } from '../../../src/ui/lib/announce.ts';
import {
  companies,
  fakeApi,
  forbidden,
  Refusal,
  renderShellAt,
  viewer,
} from '../../settings-fixtures.tsx';
import { findGantt, plant, renderPlanningAt, renderWithBoardFormats } from './gantt-fixtures.tsx';

afterEach(cleanup);

/** Renders the board fields page of Plant A, with a page state the URL previews. */
function renderBoardFields(store: BoardFieldsStore = createG1BoardFieldsStore(), preview?: string) {
  const href = planningLinks.settings.boardFields({ plant }).href;
  const router = renderPlanningAt(
    preview === undefined ? href : `${href}?preview=${preview}`,
    undefined,
    store,
  );
  return { router, store };
}

/** The card of one list, named by its h2. */
async function findList(name: 'Block fields' | 'Hover fields'): Promise<HTMLElement> {
  return screen.findByRole('region', { name });
}

/** The field names of a list's editor, in order. */
function fieldNames(list: HTMLElement): string[] {
  const editor = within(list).getByRole('list');
  return within(editor)
    .getAllByRole('listitem')
    .map((item) => item.getAttribute('data-field-label') ?? '');
}

describe('the board fields page in plant settings (plan 07, Board settings; #762)', () => {
  it('E08-S02 keeps unavailable settings without offering sample order or module fields on the live plant', async () => {
    const { fetch } = fakeApi({
      CoreCompanies: companies,
      CoreViewer: () => viewer(['planning.settings:manage'], []),
      PlanningSettings: () => ({
        planningSettings: {
          __typename: 'PlanningSettings',
          companyVersion: 1,
          plantVersion: 1,
          rules: [
            {
              __typename: 'PlanningRule',
              key: 'boardHoverFields',
              value: '["erp:DRAWING_REV","slot:connector.erpChange","machine"]',
              companyValue: null,
              source: 'plant',
            },
          ],
        },
      }),
    });
    renderShellAt(planningLinks.settings.boardFields({ plant }).href, shellModules, { fetch });
    const hover = await findList('Hover fields');
    expect(fieldNames(hover)).toEqual(['DRAWING_REV', 'connector.erpChange', 'Machine']);
    expect(within(hover).getAllByText('Not available')).toHaveLength(2);
    const preview = within(screen.getByRole('region', { name: 'Preview' }));
    expect(preview.getByText('Machine')).toBeTruthy();
    expect(preview.queryAllByText(/1001\.10/)).toHaveLength(0);
    expect(preview.queryByText('DRAWING_REV')).toBeNull();
    expect(preview.queryByText('ERP change')).toBeNull();
    await userEvent.click(within(hover).getByRole('button', { name: 'Add hover fields' }));
    const picker = within(await screen.findByRole('dialog'));
    expect(picker.getByRole('checkbox', { name: /^Quantity/ })).toBeTruthy();
    expect(picker.getByRole('checkbox', { name: /^Priority/ })).toBeTruthy();
    for (const name of [/^PACKING/, /^ERP change/, /^Tool life/, /^Customer/]) {
      expect(picker.queryByRole('checkbox', { name })).toBeNull();
    }
    expect(picker.getByText(/Plant orders do not supply CustomData/)).toBeTruthy();
  });
  it('E08-S02 labels missing board lists as defaults and starts a plant list from the default', async () => {
    const { fetch } = fakeApi({
      CoreCompanies: companies,
      CoreViewer: () => viewer(['planning.settings:manage'], []),
      PlanningSettings: () => ({
        planningSettings: {
          __typename: 'PlanningSettings',
          companyVersion: 3,
          plantVersion: 1,
          rules: [],
        },
      }),
    });
    renderShellAt(planningLinks.settings.boardFields({ plant }).href, shellModules, { fetch });
    const block = await findList('Block fields');
    for (const list of [block, await findList('Hover fields')]) {
      expect(
        within(list).getByRole('radio', { name: 'Use the default', checked: true }),
      ).toBeTruthy();
      expect(within(list).getByText('Default value')).toBeTruthy();
      expect(within(list).queryByText('Company value')).toBeNull();
    }
    expect(screen.getByText(/Both lists use their defaults/)).toBeTruthy();
    await userEvent.click(within(block).getByRole('radio', { name: `Set for ${plant}` }));
    expect(fieldNames(block)).toEqual(['Article', 'Quantity', 'End']);
    await userEvent.click(within(block).getByRole('radio', { name: 'Use the default' }));
    expect(screen.queryByText('Changes not saved')).toBeNull();
  });
  it('E08-S02 blocks a combined patch over 4096 characters and lets the planner save one list', async () => {
    const hoverIds = Array.from({ length: 30 }, (_, i) => `erp:${String(i).padStart(128, 'X')}`);
    const value = JSON.stringify(hoverIds);
    const settings = {
      __typename: 'PlanningSettings',
      companyVersion: 1,
      plantVersion: 1,
      rules: [
        {
          __typename: 'PlanningRule',
          key: 'boardHoverFields',
          value,
          companyValue: value,
          source: 'company',
        },
      ],
    };
    const { fetch, seen } = fakeApi({
      CoreCompanies: companies,
      CoreViewer: () => viewer(['planning.settings:manage'], []),
      PlanningSettings: () => ({ planningSettings: settings }),
      PlanningSaveSettings: forbidden,
    });
    renderShellAt(planningLinks.settings.boardFields({ plant }).href, shellModules, { fetch });
    const block = await findList('Block fields');
    const hover = await findList('Hover fields');
    expect(
      within(hover).getByRole('radio', { name: 'Use the company value', checked: true }),
    ).toBeTruthy();
    for (const list of [block, hover]) {
      await userEvent.click(within(list).getByRole('radio', { name: `Set for ${plant}` }));
    }
    await userEvent.type(screen.getByRole('textbox', { name: /Reason/ }), 'Keep fields');
    const save = screen.getByRole('button', { name: 'Save board fields' });
    await userEvent.click(save);
    expect(
      await screen.findByText(/4096 characters.*Remove fields or save one list at a time/),
    ).toBeTruthy();
    expect(seen.some((r) => r.operationName === 'PlanningSaveSettings')).toBe(false);
    await userEvent.click(within(block).getByRole('radio', { name: 'Use the default' }));
    await userEvent.click(save);
    await waitFor(() =>
      expect(seen.find((r) => r.operationName === 'PlanningSaveSettings')?.variables).toMatchObject(
        {
          input: { changes: JSON.stringify({ boardHoverFields: hoverIds }), reason: 'Keep fields' },
        },
      ),
    );
  });
  it('E08-S02 hides the editor and navigation entry from an order reader', async () => {
    const { fetch } = fakeApi({
      CoreCompanies: companies,
      CoreViewer: () => viewer(['planning.productionOrder:read', 'core.roleAssignment:manage'], []),
      PlanningSettings: forbidden,
    });
    renderShellAt(planningLinks.settings.boardFields({ plant }).href, shellModules, { fetch });
    expect(
      await screen.findByText('You need the permission to change board fields at this plant'),
    ).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Board fields' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save board fields' })).toBeNull();
  });

  it('E08-S02 announces a failed conflict reload and keeps the edits for retry', async () => {
    let reads = 0;
    const { fetch, seen } = fakeApi({
      CoreCompanies: companies,
      CoreViewer: () => viewer(['planning.settings:manage'], []),
      PlanningSettings: () =>
        ++reads === 1
          ? {
              planningSettings: {
                __typename: 'PlanningSettings',
                companyVersion: 1,
                plantVersion: 1,
                rules: [],
              },
            }
          : forbidden(),
      PlanningSaveSettings: () =>
        new Refusal({
          message: 'Changed',
          extensions: { code: 'CONFLICT', errorCode: 'core.version_conflict' },
        }),
    });
    renderShellAt(planningLinks.settings.boardFields({ plant }).href, shellModules, { fetch });
    const block = await findList('Block fields');
    await userEvent.click(within(block).getByRole('radio', { name: `Set for ${plant}` }));
    const reason = screen.getByRole('textbox', { name: /Reason/ }) as HTMLTextAreaElement;
    await userEvent.type(reason, 'Keep these fields');
    await userEvent.click(screen.getByRole('button', { name: 'Save board fields' }));
    const reload = await screen.findByRole('button', { name: 'Reload board field list' });
    expect(screen.queryByRole('button', { name: 'Save board fields' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    await userEvent.click(reload);
    const message = 'Could not reload board fields. Your changes are kept. Try again.';
    expect(await within(screen.getByRole('main')).findByText(message)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save board fields' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    if (!reason.form) throw new Error('Missing board fields form');
    fireEvent.submit(reason.form);
    expect(fieldNames(block)).toEqual(['Article', 'Quantity', 'End']);
    expect(reason.value).toBe('Keep these fields');
    await waitFor(() => expect(document.getElementById(politeRegionId)?.textContent).toBe(message));
    expect(seen.filter((r) => r.operationName === 'PlanningSaveSettings')).toHaveLength(1);
  });

  it('E08-S02 focuses the heading, announces reload and clears only the plant hover override at the new version', async () => {
    const settings = (plantVersion: number, value: string | null) => ({
      __typename: 'PlanningSettings',
      companyVersion: 1,
      plantVersion,
      rules: [
        {
          __typename: 'PlanningRule',
          key: 'boardHoverFields',
          value: value ?? '["end"]',
          companyValue: '["end"]',
          source: value === null ? 'company' : 'plant',
        },
      ],
    });
    let reads = 0;
    const reload = Promise.withResolvers<void>();
    const save = Promise.withResolvers<void>();
    const { fetch: respond, seen } = fakeApi({
      CoreCompanies: companies,
      CoreViewer: () => viewer(['planning.settings:manage'], []),
      PlanningSettings: () => ({
        planningSettings: ++reads === 1 ? settings(2, '["quantity"]') : settings(3, '["machine"]'),
      }),
      PlanningSaveSettings: ({ input }) =>
        (input as { version: number }).version === 2
          ? new Refusal({
              message: 'Changed',
              extensions: { code: 'CONFLICT', errorCode: 'core.version_conflict' },
            })
          : { planningSaveSettings: settings(4, null) },
    });
    const fetch: typeof globalThis.fetch = async (url, init) => {
      const response = await respond(url, init);
      const request = seen.at(-1);
      if (request?.operationName === 'PlanningSettings' && reads === 2) await reload.promise;
      if (request?.operationName === 'PlanningSaveSettings' && reads === 2) await save.promise;
      return response;
    };
    renderShellAt(planningLinks.settings.boardFields({ plant }).href, shellModules, { fetch });
    const hover = await findList('Hover fields');
    const clear = async () => {
      await userEvent.click(within(hover).getByRole('radio', { name: 'Use the company value' }));
      await userEvent.type(screen.getByRole('textbox', { name: /Reason/ }), 'Restore defaults');
      await userEvent.click(screen.getByRole('button', { name: 'Save board fields' }));
    };
    await clear();
    await userEvent.click(await screen.findByRole('button', { name: 'Reload board field list' }));
    await waitFor(() =>
      expect(seen.filter((r) => r.operationName === 'PlanningSettings')).toHaveLength(2),
    );
    const reason = screen.getByRole('textbox', { name: /Reason/ }) as HTMLTextAreaElement;
    await userEvent.type(reason, ' late edit');
    expect(reason.value).toBe('Restore defaults');
    await userEvent.click(within(hover).getByRole('radio', { name: `Set for ${plant}` }));
    expect(within(hover).queryByRole('list')).toBeNull();
    reload.resolve();
    await waitFor(() => expect(fieldNames(hover)).toEqual(['Machine']));
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { level: 1, name: 'Board fields' }),
    );
    await waitFor(() =>
      expect(document.getElementById(politeRegionId)?.textContent).toBe('Board fields reloaded.'),
    );
    await clear();
    await waitFor(() =>
      expect(seen.filter((r) => r.operationName === 'PlanningSaveSettings')).toHaveLength(2),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(reason.value).toBe('Restore defaults');
    expect(within(hover).queryByRole('list')).toBeNull();
    save.resolve();
    expect(await screen.findByText('Board fields saved.')).toBeTruthy();
    expect(
      seen.filter((r) => r.operationName === 'PlanningSaveSettings').at(-1)?.variables,
    ).toMatchObject({
      input: { version: 3, changes: '{"boardHoverFields":null}' },
    });
  });
  it('E08-S02 adds a 128-character CustomData key before the first matching order arrives', async () => {
    renderBoardFields();
    const block = await findList('Block fields');
    await userEvent.click(within(block).getByRole('radio', { name: 'Set for Plant A' }));
    await userEvent.click(within(block).getByRole('button', { name: 'Add block field' }));
    const picker = within(await screen.findByRole('dialog'));
    const key = 'LOT_CODE'.padEnd(128, 'X');
    const user = userEvent.setup();
    await user.click(picker.getByRole('searchbox'));
    await user.paste(key);
    await user.click(await picker.findByRole('checkbox', { name: /LOT_CODE/ }));
    await userEvent.click(picker.getByRole('button', { name: 'Add 1 field' }));
    expect(fieldNames(block)).toEqual(['Article', 'Quantity', 'End', key]);
  });
  it('E08-S02 keeps plant edits and the reason on a refused save and sends only the changed list', async () => {
    const { fetch, seen } = fakeApi({
      CoreCompanies: companies,
      CoreViewer: () => viewer(['planning.settings:manage'], []),
      PlanningSettings: () => ({
        planningSettings: {
          __typename: 'PlanningSettings',
          companyVersion: 1,
          plantVersion: 7,
          rules: [
            {
              __typename: 'PlanningRule',
              key: 'boardBlockFields',
              value: '["machine","erp:PACKING"]',
              companyValue: '["machine","erp:PACKING"]',
              source: 'company',
            },
          ],
        },
      }),
      PlanningSaveSettings: forbidden,
    });
    renderShellAt(planningLinks.settings.boardFields({ plant }).href, shellModules, { fetch });
    const block = await findList('Block fields');
    await userEvent.click(within(block).getByRole('radio', { name: `Set for ${plant}` }));
    expect(fieldNames(block)).toEqual(['Machine', 'PACKING']);
    const save = screen.getByRole('button', { name: 'Save board fields' });
    await userEvent.click(save);
    expect(await screen.findByText('Enter a reason for the change.')).toBeTruthy();
    const reason = screen.getByRole('textbox', { name: /Reason/ });
    expect(document.activeElement).toBe(reason);
    fireEvent.change(reason, { target: { value: 'x'.repeat(501) } });
    await userEvent.click(save);
    expect(await screen.findByText('Enter a reason of up to 500 characters.')).toBeTruthy();
    expect(document.activeElement).toBe(reason);
    expect(seen.some((r) => r.operationName === 'PlanningSaveSettings')).toBe(false);
    await userEvent.clear(reason);
    await userEvent.type(reason, 'Shift handover');
    await userEvent.click(save);
    expect(await screen.findByText('You cannot change board fields at this plant.')).toBeTruthy();
    expect((reason as HTMLTextAreaElement).value).toBe('Shift handover');
    expect(fieldNames(block)).toEqual(['Machine', 'PACKING']);
    expect(seen.find((r) => r.operationName === 'PlanningSaveSettings')?.variables).toEqual({
      input: {
        company: false,
        version: 7,
        reason: 'Shift handover',
        changes: '{"boardBlockFields":["machine","erp:PACKING"]}',
      },
    });
  });
  it('#762 shows both lists with the company value, which Plant A uses until it sets its own', async () => {
    renderBoardFields();

    expect(await screen.findByRole('heading', { level: 1, name: 'Board fields' })).toBeTruthy();
    const block = await findList('Block fields');
    expect(within(block).getByText('boardBlockFields')).toBeTruthy();
    expect(within(block).getByText('Article, Quantity, End', { selector: 'b' })).toBeTruthy();
    expect(
      within(block)
        .getByRole('radio', { name: 'Use the company value' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect(within(block).queryByRole('list')).toBeNull();
    const hover = await findList('Hover fields');
    expect(within(hover).getByRole('radio', { name: 'Use the company value' })).toBeTruthy();
  });

  it('#762 Set for Plant A opens the list from the company value, and Move down moves a field without dragging', async () => {
    renderBoardFields();
    const hover = await findList('Hover fields');

    await userEvent.click(within(hover).getByRole('radio', { name: 'Set for Plant A' }));
    expect(fieldNames(hover).slice(0, 3)).toEqual(['Operation', 'Article', 'Quantity']);
    expect(
      (within(hover).getByRole('button', { name: 'Move Operation up' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    await userEvent.click(within(hover).getByRole('button', { name: 'Move Article down' }));

    expect(fieldNames(hover).slice(0, 3)).toEqual(['Operation', 'Quantity', 'Article']);
    expect(document.activeElement).toBe(
      within(hover).getByRole('button', { name: 'Move Article down' }),
    );
    const message = 'Article moved to position 3 of 9.';
    within(hover).getByText(message);
    expect(within(hover).queryByRole('status')).toBeNull();
    await screen.findByText(message, { selector: '#announcer-polite' });
  });

  it('#762 Remove takes a field out and keeps focus in the list', async () => {
    renderBoardFields();
    const block = await findList('Block fields');
    await userEvent.click(within(block).getByRole('radio', { name: 'Set for Plant A' }));

    await userEvent.click(within(block).getByRole('button', { name: 'Remove Quantity' }));

    expect(fieldNames(block)).toEqual(['Article', 'End']);
    expect(document.activeElement).toBe(within(block).getByRole('button', { name: 'Remove End' }));
    const message = 'Quantity removed. 2 of 4 fields.';
    within(block).getByText(message);
    await screen.findByText(message, { selector: '#announcer-polite' });
  });

  it('#762 Add hover fields offers NorthMES, ERP and module fields, marks those added and adds the chosen ones at the end', async () => {
    renderBoardFields();
    const hover = await findList('Hover fields');
    await userEvent.click(within(hover).getByRole('radio', { name: 'Set for Plant A' }));

    await userEvent.click(within(hover).getByRole('button', { name: 'Add hover fields' }));

    const dialog = await screen.findByRole('dialog', { name: 'Add hover fields' });
    expect(within(dialog).getByRole('group', { name: 'NorthMES fields' })).toBeTruthy();
    const erp = within(dialog).getByRole('group', {
      name: 'ERP fields, found in the imported orders',
    });
    expect(within(erp).getByText('Zinc plated, in 4 of 6 orders')).toBeTruthy();
    expect(within(dialog).getByRole('group', { name: 'Module fields' })).toBeTruthy();
    const operation = within(dialog).getByRole('checkbox', { name: /^Operation/ });
    expect(operation.getAttribute('aria-checked')).toBe('true');
    expect(operation.hasAttribute('data-disabled')).toBe(true);

    await userEvent.click(within(dialog).getByRole('checkbox', { name: /^Free float/ }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /^PACKING/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add 2 fields' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(fieldNames(hover).slice(-2)).toEqual(['Free float', 'PACKING']);
  });

  it('#762 stops adding block fields at 4, so a full block never needs a third line', async () => {
    renderBoardFields();
    const block = await findList('Block fields');
    await userEvent.click(within(block).getByRole('radio', { name: 'Set for Plant A' }));
    await userEvent.click(within(block).getByRole('button', { name: 'Add block field' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add block field' });
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /^ERP change/ }));
    expect(
      within(dialog)
        .getByRole('checkbox', { name: /^Machine/ })
        .hasAttribute('data-disabled'),
    ).toBe(true);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add 1 field' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(fieldNames(block)).toEqual(['Article', 'Quantity', 'End', 'ERP change']);
    expect(
      (within(block).getByRole('button', { name: 'Add block field' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(within(block).getByText('4 of 4. Remove a field to add another.')).toBeTruthy();
  });

  it('#762 Save keeps Plant A’s lists, and the Gantt draws them on its blocks', async () => {
    const { router, store } = renderBoardFields();
    const block = await findList('Block fields');
    await userEvent.click(within(block).getByRole('radio', { name: 'Set for Plant A' }));
    await userEvent.click(within(block).getByRole('button', { name: 'Remove End' }));

    await userEvent.click(screen.getByRole('button', { name: 'Save board fields' }));

    expect(store.get().plants[plant]).toEqual({ block: ['article', 'quantity'] });
    expect(await screen.findByText('Board fields saved.')).toBeTruthy();
    await router.navigate({
      href: `${planningLinks.gantt({ plant }).href}?zoom=day&from=2026-11-03`,
    });
    const gantt = await findGantt();
    const line = gantt.querySelector('[data-block="jo-1001-10"] [data-block-line="2"]');
    expect(line?.textContent).toBe('600 pcs');
  });

  it('#762 Save keeps the page as it is, with focus on Save and the saved line shown once', async () => {
    renderBoardFields();
    const block = await findList('Block fields');
    await userEvent.click(within(block).getByRole('radio', { name: 'Set for Plant A' }));
    await userEvent.click(within(block).getByRole('button', { name: 'Remove End' }));
    await userEvent.type(screen.getByRole('textbox', { name: /^Reason/ }), 'Shorter blocks');

    const save = screen.getByRole('button', { name: 'Save board fields' });
    await userEvent.click(save);

    expect(screen.getByRole('main').textContent).toContain('Board fields saved.');
    await screen.findByText('Board fields saved.', { selector: '#announcer-polite' });
    expect(document.activeElement).toBe(save);
    expect((screen.getByRole('textbox', { name: /^Reason/ }) as HTMLTextAreaElement).value).toBe(
      'Shorter blocks',
    );
    expect(screen.queryByText('Changes not saved')).toBeNull();
  });

  it('#762 adding the field that fills the block list moves focus to its Remove button', async () => {
    renderBoardFields();
    const block = await findList('Block fields');
    await userEvent.click(within(block).getByRole('radio', { name: 'Set for Plant A' }));
    await userEvent.click(within(block).getByRole('button', { name: 'Add block field' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add block field' });
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /^ERP change/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add 1 field' }));

    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(block).getByRole('button', { name: 'Remove ERP change' }),
      ),
    );
  });

  it('#762 Use the company value again drops Plant A’s list on Save', async () => {
    const store = createG1BoardFieldsStore();
    store.save(plant, { hover: ['status'] });
    renderBoardFields(store);
    const hover = await findList('Hover fields');
    expect(fieldNames(hover)).toEqual(['Status']);

    await userEvent.click(within(hover).getByRole('radio', { name: 'Use the company value' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save board fields' }));

    expect(store.get().plants[plant]).toEqual({});
  });

  it('#762 previews job order 1001.10 with the chosen fields as the Gantt draws it', async () => {
    const store = createG1BoardFieldsStore();
    store.save(plant, { block: ['article', 'quantity', 'runStart'] });
    renderWithBoardFormats(planningLinks.settings.boardFields({ plant }).href, store);
    const preview = await screen.findByRole('region', { name: 'Preview' });

    // The first field follows the number inside both wider blocks and beside the narrow bar.
    expect(within(preview).getAllByText('1001.10 Bracket L')).toHaveLength(3);
    expect(
      within(preview).getByText(/^600 pcs, run from 03\.11\.2026 12:00 pm( CET)?$/),
    ).toBeTruthy();
    expect(
      within(preview).getByText(
        /^Board: screen readers also announce run start 03\.11\.2026 12:00 pm/,
      ),
    ).toBeTruthy();
    expect(within(preview).getByText(/^04\.11\.2026 8:00 am( CET)?$/)).toBeTruthy();
    expect(within(preview).getByText('Hallberg Verkstad AB, Svea Komponent AB')).toBeTruthy();
    expect(
      within(preview).getByText('Details lists the same 9 fields in this order.'),
    ).toBeTruthy();
  });

  it('#762 previews status as an addition only to the board block’s accessible name', async () => {
    const store = createG1BoardFieldsStore();
    store.save(plant, { block: ['status'] });
    renderBoardFields(store);
    const preview = await screen.findByRole('region', { name: 'Preview' });
    expect(
      within(preview).getByText('Board: screen readers also announce status Planned.'),
    ).toBeTruthy();
    expect(
      within(preview).getByText('Gantt: screen readers already announce all selected fields.'),
    ).toBeTruthy();
  });

  it('#762 shows the loading, could not load and no access states the URL previews', async () => {
    renderBoardFields(undefined, 'loading');
    expect(await screen.findByText('Loading the board fields')).toBeTruthy();
    cleanup();

    renderBoardFields(undefined, 'error');
    expect(await screen.findByText('Could not load the board fields')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    cleanup();

    renderBoardFields(undefined, 'forbidden');
    expect(
      await screen.findByText('You need the permission to change board fields at this plant'),
    ).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Block fields' })).toBeNull();
  });

  it('#762 shows both lists empty with what blocks and the hover card then show', async () => {
    renderBoardFields(undefined, 'empty');
    const block = await findList('Block fields');
    expect(within(block).getByText('No block fields')).toBeTruthy();
    const hover = await findList('Hover fields');
    expect(within(hover).getByText('No hover fields')).toBeTruthy();
  });
});
