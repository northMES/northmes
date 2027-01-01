// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { CombinedGraphQLErrors } from '@apollo/client';
import { useMutation } from '@apollo/client/react';
import { addOperationEquipment } from '@northmes/core-contracts';
import { useId, useState } from 'react';
import { SelectField } from '../../../../ui/components/select-field/index.ts';
import { useVisibleAnnouncement } from '../../../../ui/lib/use-visible-announcement.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import { Checkbox } from '../../../../ui/primitives/checkbox.tsx';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../../../ui/primitives/dialog.tsx';
import type { Assignment, MeasuredOperation } from '../../routings-data.ts';
import { usePlantMachines } from '../../use-machines.ts';
import {
  CoreAddOperationEquipment,
  type CoreAddOperationEquipmentMutationVariables,
} from './add-operation-equipment.graphql.ts';

type Props = {
  operation: MeasuredOperation;
  assigned: readonly Assignment[];
  refresh: () => Promise<void>;
};

function AssignmentForm({
  operation,
  assigned,
  save,
  locked,
  loading,
  cancel,
}: Pick<Props, 'operation' | 'assigned'> & {
  save: (equipmentId: string, isDefault: boolean) => void;
  locked: boolean;
  loading: boolean;
  cancel: () => void;
}) {
  const { machines, error } = usePlantMachines();
  const [equipmentId, setEquipmentId] = useState('');
  const [isDefault, setDefault] = useState(false);
  const checkbox = useId();
  const taken = new Set(assigned.map((machine) => machine.machineCode));
  const options = machines
    ?.filter((machine) => !taken.has(machine.code))
    .map((machine) => ({
      value: machine.id,
      label: `${machine.code}, ${machine.name}${machine.isPlannable ? '' : ' (not plannable)'}`,
    }));
  const hasDefault = assigned.some((machine) => machine.isDefault);
  const notice = error
    ? 'Could not load machines. Close and reopen to try again.'
    : !options
      ? 'Loading machines…'
      : undefined;
  useVisibleAnnouncement(notice, error ? 'assertive' : 'polite');
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!loading) save(equipmentId, isDefault && !hasDefault);
      }}
    >
      {error || !options ? (
        <p>{notice}</p>
      ) : !options.length ? (
        <p>No more active machines are available at this plant.</p>
      ) : (
        <>
          <SelectField
            label="Machine"
            required
            options={options}
            placeholder="Choose a machine"
            value={equipmentId}
            disabled={locked}
            onChange={(event) => setEquipmentId(event.currentTarget.value)}
          />
          {!hasDefault && (
            <label htmlFor={checkbox} className="flex min-h-8 items-center gap-2 text-sm">
              <Checkbox
                id={checkbox}
                checked={isDefault}
                onCheckedChange={(value) => setDefault(value)}
                disabled={locked}
              />
              Use as default for operation {operation.operationNumber}
            </label>
          )}
        </>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={loading} onClick={cancel}>
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={!locked && !options?.some((option) => option.value === equipmentId)}
          loading={loading}
        >
          {locked && !loading ? 'Retry assignment' : 'Assign machine'}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function AssignMachineDialog({ operation, assigned, refresh }: Props) {
  const [open, setOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  async function reload() {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }
  const [failure, setFailure] = useState('');
  useVisibleAnnouncement(open ? failure : undefined, 'assertive');
  const [retry, setRetry] = useState<CoreAddOperationEquipmentMutationVariables['input']>();
  const [assign, { loading }] = useMutation(CoreAddOperationEquipment);
  function change(next: boolean) {
    if (loading || refreshing) return;
    setOpen(next);
    if (!next && failure) void reload();
    setFailure('');
    setRetry(undefined);
  }
  async function save(equipmentId: string, isDefault: boolean) {
    const parsed = addOperationEquipment.input.safeParse(
      retry ?? {
        id: crypto.randomUUID(),
        routingOperationId: operation.id,
        equipmentId,
        isDefault,
      },
    );
    if (!parsed.success) {
      setFailure('Choose an active machine for this operation.');
      return;
    }
    setFailure('');
    try {
      await assign({ variables: { input: parsed.data } });
    } catch (error) {
      const rejected = CombinedGraphQLErrors.is(error);
      setRetry(rejected ? undefined : parsed.data);
      setFailure(
        rejected
          ? error.message
          : 'Could not confirm the assignment. Retry or cancel to reload the routing.',
      );
      return;
    }
    setOpen(false);
    await reload();
  }
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger
        render={
          <Button
            variant="outline"
            aria-disabled={refreshing}
            aria-label={`Assign machine to operation ${operation.operationNumber}`}
          />
        }
      >
        Assign machine
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Assign machine to operation {operation.operationNumber}</DialogTitle>
          <DialogDescription>
            The machine inherits the rates for {operation.name}. This assignment applies only at
            this plant.
          </DialogDescription>
        </DialogHeader>
        {failure && <p className="text-sm text-destructive">{failure}</p>}
        {open && (
          <AssignmentForm
            operation={operation}
            assigned={assigned}
            save={save}
            loading={loading}
            locked={loading || !!retry}
            cancel={() => change(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
