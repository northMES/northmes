// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { CombinedGraphQLErrors } from '@apollo/client';
import { useMutation } from '@apollo/client/react';
import { createRoutingOperation } from '@northmes/core-contracts';
import { useState } from 'react';
import { SelectField } from '../../../../ui/components/select-field/index.ts';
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
import { CoreCreateRoutingOperation } from './create-operation.graphql.ts';

interface Props {
  readonly articleId: string;
  readonly code: string;
  readonly first: boolean;
  readonly refresh: () => Promise<void>;
}

export function AddOperationDialog({ articleId, code, first, refresh }: Props) {
  const [id, setId] = useState<string | null>(null);
  const [failure, setFailure] = useState('');
  const [create, { loading }] = useMutation(CoreCreateRoutingOperation);
  async function submit(form: FormData) {
    if (!id || loading) return;
    const parsed = createRoutingOperation.input.safeParse({
      id,
      articleId,
      name: form.get('name'),
      operationNumber: Number(form.get('operationNumber')),
      cycleTime: { value: Number(form.get('cycleTime')), unit: form.get('unit') },
    });
    if (!parsed.success) {
      setFailure(
        'Enter a name, a positive whole operation number and a cycle time or rate greater than zero.',
      );
      return;
    }
    setFailure('');
    try {
      await create({ variables: { input: parsed.data } });
    } catch (error) {
      setFailure(
        CombinedGraphQLErrors.is(error)
          ? error.message
          : 'Could not confirm the save. Retry with the same entries.',
      );
      return;
    }
    setId(null);
    await refresh();
  }
  return (
    <Dialog
      open={id !== null}
      onOpenChange={(open) => {
        if (loading) return;
        setFailure('');
        setId(open ? crypto.randomUUID() : null);
      }}
    >
      <DialogTrigger render={<Button className="self-start" variant="outline" />}>
        Add operation
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add operation to {code}</DialogTitle>
          <DialogDescription>
            All plants using this article share the routing. Released orders keep their saved
            operations. You can assign machines later.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit(new FormData(event.currentTarget));
          }}
        >
          <TextField
            name="operationNumber"
            label="Operation number"
            inputMode="numeric"
            defaultValue={first ? '10' : ''}
            required
            disabled={loading}
          />
          <TextField
            name="name"
            label="Operation name"
            maxLength={200}
            required
            disabled={loading}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              name="cycleTime"
              label="Cycle time or rate"
              inputMode="decimal"
              required
              disabled={loading}
            />
            <SelectField
              name="unit"
              label="Cycle unit"
              required
              disabled={loading}
              options={[
                { value: 'SECOND', label: 'Seconds per cycle' },
                { value: 'MINUTE', label: 'Minutes per cycle' },
                { value: 'PIECES_PER_MINUTE', label: 'Pieces per minute' },
                { value: 'PIECES_PER_HOUR', label: 'Pieces per hour' },
              ]}
            />
          </div>
          {failure && (
            <p role="alert" className="text-sm text-destructive">
              {failure}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={loading} onClick={() => setId(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={loading}>
              Save operation
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
