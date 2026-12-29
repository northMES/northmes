// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useMutation } from '@apollo/client/react';
import { setProductionOrderDeadline } from '@northmes/planning-contracts';
import { useState } from 'react';
import { TextField } from '../../../../ui/components/text-field/index.ts';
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
import type { BoardOrder } from './board.graphql.ts';
import { PlanningSetProductionOrderDeadline } from './set-deadline.graphql.ts';

export function OrderDeadline({
  order,
  inherited,
  editable,
}: {
  readonly order: BoardOrder;
  readonly inherited: string;
  readonly editable: boolean;
}) {
  const [editing, setEditing] = useState<BoardOrder | null>(null);
  const [save, { loading }] = useMutation(PlanningSetProductionOrderDeadline);
  const [failure, setFailure] = useState('');
  const value =
    order.deadlineDate === null
      ? 'No deadline'
      : `${order.deadlineDate} ${order.deadlineTime ?? inherited}`;

  async function submit(fields: FormData | null) {
    if (!editing || loading) return;
    const date = fields?.get('deadlineDate');
    const time = fields?.get('deadlineTime');
    const parsed = setProductionOrderDeadline.fields.safeParse(
      fields === null
        ? { clear: true }
        : { deadlineDate: date, ...(time ? { deadlineTime: time } : {}) },
    );
    if (!parsed.success) {
      setFailure('Enter a date as YYYY-MM-DD and a time as HH:MM, or leave the time blank.');
      return;
    }
    setFailure('');
    try {
      await save({
        variables: { input: { id: editing.id, expectedVersion: editing.version, ...parsed.data } },
      });
      setEditing(null);
    } catch {
      setFailure(
        'Could not save the deadline. Reload the order to check for changes and try again.',
      );
    }
  }
  return (
    <div className="flex items-center gap-2">
      <span>{value}</span>
      {editable && (
        <Dialog
          open={editing !== null}
          onOpenChange={(open) => {
            if (loading) return;
            setFailure('');
            setEditing(open ? order : null);
          }}
        >
          <DialogTrigger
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
                Use plant time. Leave the time blank to follow this rule: {inherited}. Enter 00:00
                to keep midnight even if the rule changes.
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
                  defaultValue={editing.deadlineDate ?? ''}
                  placeholder="YYYY-MM-DD"
                  required
                  disabled={loading}
                />
                <TextField
                  name="deadlineTime"
                  label="Deadline time"
                  defaultValue={editing.deadlineTime ?? ''}
                  placeholder="HH:MM"
                  optional
                  disabled={loading}
                />
                {failure && (
                  <p role="alert" className="text-sm text-destructive">
                    {failure}
                  </p>
                )}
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
