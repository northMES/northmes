// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useMutation } from '@apollo/client/react';
import {
  dateFormatHint,
  type Presentation,
  parsePlantDate,
  parsePlantTime,
} from '@northmes/contracts/format';
import { setProductionOrderDeadline } from '@northmes/planning-contracts';
import { usePresentation } from '@northmes/ui';
import { type PlantTime, usePlantTime } from '@northmes/web-sdk';
import { useContext, useState } from 'react';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { PlantFormatsPending } from '../../../../ui/lib/plant-formats-pending.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../../../ui/primitives/dialog.tsx';
import type { BoardOrder, PlanningBoardQuery } from './board.graphql.ts';
import { PlanningSetProductionOrderDeadline } from './set-deadline.graphql.ts';

type DeadlineOrder = Pick<
  BoardOrder,
  'id' | 'number' | 'version' | 'deadlineDate' | 'deadlineTime'
>;

export function OrderDeadline({
  order,
  rule,
  editable,
}: {
  readonly order: DeadlineOrder;
  readonly rule: PlanningBoardQuery['planningDeadlineRule'] | undefined;
  readonly editable: boolean;
}) {
  const presentation = usePresentation();
  const pending = useContext(PlantFormatsPending);
  const time = usePlantTime();
  const inherited = rule
    ? `${rule.value === 'startOfDay' ? `Start of day, ${time.formatTime('00:00')}` : 'End of shift'} (${rule.source})`
    : 'Deadline rule unavailable';
  // Keep the interpretation of a typed slash date stable across reconnects.
  const [editing, setEditing] = useState<
    (DeadlineOrder & { formats: Presentation; clock: PlantTime; rule: string }) | null
  >(null);
  const [save, { loading }] = useMutation(PlanningSetProductionOrderDeadline);
  const [failure, setFailure] = useState('');
  const value =
    order.deadlineDate === null
      ? 'No deadline'
      : `${time.formatDate(order.deadlineDate)} ${order.deadlineTime === null ? inherited : time.formatTime(order.deadlineTime)}`;

  function report(message: string) {
    setFailure(message);
    announce(message);
  }

  async function submit(fields: FormData | null) {
    if (!editing || loading) return;
    const clock = String(fields?.get('deadlineTime') ?? '').trim();
    let parsed: ReturnType<typeof setProductionOrderDeadline.fields.safeParse>;
    try {
      parsed = setProductionOrderDeadline.fields.safeParse(
        fields === null
          ? { clear: true }
          : {
              deadlineDate: parsePlantDate(
                String(fields.get('deadlineDate')).trim(),
                editing.formats,
              ),
              ...(clock ? { deadlineTime: parsePlantTime(clock, editing.formats) } : {}),
            },
      );
    } catch (error) {
      report(error instanceof RangeError ? error.message : 'Check the deadline date and time.');
      return;
    }
    if (!parsed.success) {
      report(
        `Enter a valid date as ${dateFormatHint(editing.formats)} and a valid time, or leave the time blank.`,
      );
      return;
    }
    setFailure('');
    try {
      await save({
        variables: { input: { id: editing.id, expectedVersion: editing.version, ...parsed.data } },
      });
      setEditing(null);
    } catch {
      report('Could not save the deadline. Reload the order to check for changes and try again.');
    }
  }
  return (
    <div className="flex items-center gap-2">
      <span>{value}</span>
      {editable && (
        <Dialog
          open={editing !== null}
          onOpenChange={(open) => {
            if (loading || (open && pending)) return;
            setFailure('');
            setEditing(
              open ? { ...order, formats: presentation, clock: time, rule: inherited } : null,
            );
          }}
        >
          <DialogTrigger
            disabled={pending}
            render={
              <Button variant="outline" aria-label={`Edit deadline for order ${order.number}`} />
            }
          >
            Edit
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Deadline for order {order.number}</DialogTitle>
              <DialogDescription>
                Use plant time. Leave the time blank to follow this rule: {editing?.rule}. Enter{' '}
                {(editing?.clock ?? time).formatTime('00:00')} to keep midnight even if the rule
                changes.
              </DialogDescription>
            </DialogHeader>
            {editing && (
              <form
                className="grid gap-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submit(new FormData(event.currentTarget));
                }}
              >
                <TextField
                  name="deadlineDate"
                  label="Deadline date"
                  defaultValue={
                    editing.deadlineDate ? editing.clock.formatDate(editing.deadlineDate) : ''
                  }
                  hint={dateFormatHint(editing.formats)}
                  required
                  disabled={loading}
                />
                <TextField
                  name="deadlineTime"
                  label="Deadline time"
                  defaultValue={
                    editing.deadlineTime ? editing.clock.formatTime(editing.deadlineTime) : ''
                  }
                  hint={editing.formats.hourCycle === 'h12' ? '2:05 pm or 14:05' : 'HH:mm'}
                  optional
                  disabled={loading}
                />
                {failure && <p className="text-sm text-destructive">{failure}</p>}
                <DialogFooter>
                  {editing.deadlineDate !== null && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={loading}
                      onClick={() => void submit(null)}
                    >
                      Clear deadline
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    disabled={loading}
                    onClick={() => setEditing(null)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" loading={loading}>
                    Save deadline
                  </Button>
                </DialogFooter>
              </form>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
