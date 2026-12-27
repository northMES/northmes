// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { CombinedGraphQLErrors } from '@apollo/client';
import { useMutation } from '@apollo/client/react';
import { createRoutingOperation } from '@northmes/core-contracts';
import { useState } from 'react';
import { SelectField } from '../../../../ui/components/select-field/index.ts';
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
import type { CoreCreateRoutingOperationInput } from './create-operation.graphql.gen.ts';
import { CoreCreateRoutingOperation } from './create-operation.graphql.ts';

const units = [
  { value: 'SECOND', label: 'Seconds per cycle' },
  { value: 'MINUTE', label: 'Minutes per cycle' },
  { value: 'PIECES_PER_MINUTE', label: 'Pieces per minute' },
  { value: 'PIECES_PER_HOUR', label: 'Pieces per hour' },
];

// ADR 0061: use spaceComma until the plant exposes presentation settings.
function cycleValue(text: string) {
  if (!/^(?:\d+|\d{1,3}(?:[ \u00a0]\d{3})+)(?:[,.]\d+)?$/.test(text)) return Number.NaN;
  return Number(text.replaceAll(/[ \u00a0]/g, '').replace(',', '.'));
}

interface Props {
  readonly articleId: string;
  readonly code: string;
  readonly first: boolean;
  readonly refresh: () => Promise<void>;
}

export function AddOperationDialog({ articleId, code, first, refresh }: Props) {
  const [id, setId] = useState<string | null>(null);
  const [failure, setFailure] = useState('');
  const [unit, setUnit] = useState('SECOND');
  const [retry, setRetry] = useState<CoreCreateRoutingOperationInput>();
  const [create, { loading }] = useMutation(CoreCreateRoutingOperation);
  const locked = loading || retry !== undefined;
  function report(message: string) {
    setFailure(message);
    announce(message);
  }
  async function submit(form: FormData) {
    if (!id || loading) return;
    if (retry) return save(retry);
    const number = String(form.get('operationNumber')).trim();
    const parsed = createRoutingOperation.input.safeParse({
      id,
      articleId,
      name: form.get('name'),
      operationNumber: /^\d+$/.test(number) ? Number(number) : Number.NaN,
      cycleTime: { value: cycleValue(String(form.get('cycleTime')).trim()), unit },
    });
    if (!parsed.success) {
      report(
        'Enter a name, a positive whole operation number and a positive cycle time or rate, for example 1 234,5.',
      );
      return;
    }
    await save(parsed.data);
  }
  async function save(input: CoreCreateRoutingOperationInput) {
    setFailure('');
    try {
      await create({ variables: { input } });
    } catch (error) {
      if (
        CombinedGraphQLErrors.is(error) &&
        !error.errors.some(
          ({ extensions }) =>
            extensions?.errorCode === 'core.internal' ||
            extensions?.code === 'INTERNAL_SERVER_ERROR',
        )
      ) {
        setRetry(undefined);
        report(error.message);
      } else {
        setRetry(input);
        report(
          'Could not confirm the save. Retry with the same entries or check the routing before adding another operation.',
        );
        await refresh();
      }
      return;
    }
    setId(null);
    announce(`Operation ${input.operationNumber} saved.`);
    await refresh();
  }
  return (
    <Dialog
      open={id !== null}
      onOpenChange={(open) => {
        if (loading) return;
        setRetry(undefined);
        setUnit('SECOND');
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
          key={id}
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
            disabled={locked}
          />
          <TextField
            name="name"
            label="Operation name"
            maxLength={200}
            required
            disabled={locked}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              name="cycleTime"
              label={`Cycle time or rate: ${units.find((option) => option.value === unit)?.label}`}
              inputMode="decimal"
              required
              disabled={locked}
            />
            <SelectField
              name="unit"
              label="Cycle unit"
              required
              disabled={locked}
              value={unit}
              onChange={(event) => setUnit(event.currentTarget.value)}
              options={units}
            />
          </div>
          {failure && <p className="text-sm text-destructive">{failure}</p>}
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
