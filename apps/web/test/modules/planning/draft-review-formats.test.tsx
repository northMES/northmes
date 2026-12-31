// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { CombinedGraphQLErrors } from '@apollo/client';
import { PresentationProvider } from '@northmes/ui';
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import {
  applyDraft,
  draftConflicts,
  emptyDraft,
  type GanttDraft,
  moveInDraft,
} from '../../../src/modules/planning/gantt-draft.ts';
import { GanttDraftDrawer } from '../../../src/modules/planning/screens/gantt/gantt-draft-drawer.tsx';
import { g1At } from './past-fixtures.ts';

afterEach(cleanup);

function reviewDraft(draft: GanttDraft) {
  const plan = g1At('2026-11-04T09:00Z');
  const save = vi.fn(async () => true);
  const undo = vi.fn();
  const moveBack = vi.fn();
  const review = (
    <GanttDraftDrawer
      open
      onClose={vi.fn()}
      finalFocus={() => null}
      timeZone={plan.plant.timeZone}
      machineName={() => 'CNC 1'}
      draft={draft}
      conflicts={draftConflicts(applyDraft(plan, draft), draft)}
      history={{
        undo,
        redo: undefined,
        clear: vi.fn(),
        canEdit: true,
        onKeyDown: () => false,
        server: {
          phase: 'refused',
          canSave: true,
          save,
          backToDraft: vi.fn(),
          reload: vi.fn(),
          retry: vi.fn(),
          error: new CombinedGraphQLErrors({
            errors: [
              { message: 'Conflict', extensions: { errorCode: 'planning.confirm_conflicts' } },
            ],
          }),
        },
      }}
      onCascadeFromHere={vi.fn()}
      onMoveBack={moveBack}
      onDiscardChange={vi.fn()}
      onSplitRun={vi.fn()}
    />
  );
  const formats = {
    timeZone: 'UTC',
    numberFormat: 'commaPoint',
    dateFormat: 'dmyDot',
    hourCycle: 'h12',
  } as const;
  const { rerender } = render(
    <PresentationProvider value={formats}>{review}</PresentationProvider>,
  );
  const refresh = () =>
    rerender(
      <PresentationProvider value={{ ...formats, dateFormat: 'mdySlash', hourCycle: 'h23' }}>
        {review}
      </PresentationProvider>,
    );
  return { refresh, save, undo, moveBack };
}

it('#1406 distinguishes repeated hours and keeps the focused confirmation reason across a refresh', async () => {
  const { refresh, save } = reviewDraft({
    runs: [],
    changes: [
      {
        jobOrderId: 'jo-1003-10',
        orderId: 'po-1003',
        displayNumber: '1003.10',
        equipment: 'CNC 1',
        reason: 'moved',
        from: {
          setupStartMs: Date.parse('2026-10-24T23:30Z'),
          runStartMs: Date.parse('2026-10-24T23:45Z'),
          endMs: Date.parse('2026-10-25T00:30Z'),
        },
        to: {
          setupStartMs: Date.parse('2026-10-25T00:30Z'),
          runStartMs: Date.parse('2026-10-25T00:45Z'),
          endMs: Date.parse('2026-10-25T01:30Z'),
        },
      },
    ],
  });
  const reason = await screen.findByLabelText('Reason');
  await userEvent.type(reason, 'Rush order');
  const changes = screen.getByRole('list', { name: 'Changes' });
  expect(changes.textContent).toContain(
    '25.10.2026 2:30 am CEST to 25.10.2026 2:30 am CET; was 25.10.2026 1:30 am',
  );
  refresh();
  expect(changes.textContent).toContain(
    '10/25/2026 02:30 CEST to 10/25/2026 02:30 CET; was 10/25/2026 01:30',
  );
  expect(document.activeElement).toBe(reason);
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(save).toHaveBeenCalledWith('Rush order');
});

it('#1406 refreshes past starts and clearing times without moving focus or changing the conflict action', async () => {
  const { draft } = moveInDraft(
    g1Snapshot(),
    emptyDraft,
    { jobOrderId: 'jo-1003-10', setupStartMs: Date.parse('2026-11-04T08:00Z') },
    { cascade: false },
  );
  const { refresh, undo, moveBack } = reviewDraft(draft);
  const list = await screen.findByRole('list', { name: '2 conflicts in your draft' });
  const zone =
    Intl.DateTimeFormat().resolvedOptions().timeZone === 'Europe/Stockholm' ? '' : ' CET';
  expect(list.textContent).toContain(
    `1003.10 starts at 04.11.2026 9:00 am${zone}, before now (PAST)`,
  );
  expect(list.textContent).toContain(`clears at 04.11.2026 1:30 pm${zone} (LEAD_TIME)`);
  const [back] = screen.getAllByRole('button', { name: 'Move back' });
  back.focus();
  refresh();
  expect(list.textContent).toContain(`starts at 11/04/2026 09:00${zone}, before now`);
  expect(list.textContent).toContain(`clears at 11/04/2026 13:30${zone}`);
  expect(document.activeElement).toBe(back);
  expect(undo).not.toHaveBeenCalled();
  await userEvent.keyboard('{Enter}');
  expect(moveBack).toHaveBeenCalledWith(
    expect.objectContaining({ code: 'PAST', draftRow: 'jo-1003-10' }),
  );
});
