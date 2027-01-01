// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useMutation } from '@apollo/client/react';
import { useState } from 'react';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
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
import type { EditableProductionOrderQuery } from './editable-production-order.graphql.gen.ts';
import { PlanningSetProductionOrderPriority } from './set-priority.graphql.ts';

type Order = NonNullable<EditableProductionOrderQuery['planningProductionOrder']>;

export function OrderPriority({ order }: { readonly order: Order }) {
  const [editing, setEditing] = useState<Order | null>(null);
  const [failure, setFailure] = useState('');
  const [save, { loading }] = useMutation(PlanningSetProductionOrderPriority);

  function report(message: string) {
    setFailure(message);
    announce(message);
  }

  async function submit(value: string) {
    if (!editing || loading) return;
    if (value !== '' && !/^[1-9]\d{0,3}$/.test(value.trim())) {
      report('Enter a whole number from 1 to 9999 or leave priority blank.');
      return;
    }
    setFailure('');
    try {
      const { data } = await save({
        variables: {
          input: {
            id: editing.id,
            expectedVersion: editing.version,
            priority: value === '' ? null : Number(value),
          },
        },
      });
      const priority = data?.planningSetProductionOrderPriority.priority;
      if (priority === undefined) throw new Error('Missing priority confirmation.');
      setEditing(null);
      announce(priority === null ? 'Priority cleared.' : `Priority set to ${priority}.`);
    } catch {
      report('Could not save the priority. Reload the order to check for changes and try again.');
    }
  }

  return (
    <div className="flex items-center gap-2">
      <span>Priority: {order.priority ?? 'Unassigned'}</span>
      {order.manualStockOrder ? (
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
              <Button variant="outline" aria-label={`Edit priority for order ${order.number}`} />
            }
          >
            Edit
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Priority for order {order.number}</DialogTitle>
              <DialogDescription>
                For equal deadlines, lower numbers come first. Unassigned orders come last.
              </DialogDescription>
            </DialogHeader>
            {editing && (
              <form
                className="grid gap-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submit(String(new FormData(event.currentTarget).get('priority')));
                }}
              >
                <TextField
                  name="priority"
                  label="Priority"
                  inputMode="numeric"
                  optional
                  hint="Enter 1 to 9999. Leave blank to clear the priority."
                  defaultValue={editing.priority ?? ''}
                  disabled={loading}
                  {...(failure && { error: failure })}
                />
                <DialogFooter>
                  {editing.priority !== null && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={loading}
                      onClick={() => void submit('')}
                    >
                      Clear priority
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
                    Save priority
                  </Button>
                </DialogFooter>
              </form>
            )}
          </DialogContent>
        </Dialog>
      ) : (
        <span>Only manual stock orders allow priority edits.</span>
      )}
    </div>
  );
}
