// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useMutation } from '@apollo/client/react';
import { warehouses } from '@northmes/core-contracts';
import { useBlocker } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { v7 as uuidv7 } from 'uuid';
import { ErrorSummary } from '../../../../ui/components/error-summary/index.ts';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { fieldId } from '../../../../ui/lib/field-id.ts';
import { hasErrorCode } from '../../../../ui/lib/graphql-errors.ts';
import { fieldProps, summaryErrors, useZodForm } from '../../../../ui/lib/use-zod-form.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '../../../../ui/primitives/dialog.tsx';
import { Field, FieldError, FieldLabel } from '../../../../ui/primitives/field.tsx';
import { NativeSelect, NativeSelectOption } from '../../../../ui/primitives/native-select.tsx';
import { showRegisterSaveError } from '../../master-data/register-save-error.ts';
import type { PlantPlace } from '../../use-places.ts';
import { CoreCreateWarehouse } from './create-warehouse.graphql.ts';
import { CoreUpdateWarehouse } from './update-warehouse.graphql.ts';
import type { CoreWarehousesQuery } from './warehouses.graphql.ts';

export type Warehouse = CoreWarehousesQuery['coreWarehouses']['edges'][number]['node'];
const fields = warehouses.fields.pick({ code: true, name: true, plantId: true });

export function WarehouseForm({
  row,
  companyId,
  plants,
  close,
  refresh,
}: {
  row: Warehouse | null;
  companyId: string;
  plants: readonly PlantPlace[];
  close: () => void;
  refresh: () => void;
}) {
  const [id] = useState(() => row?.id ?? uuidv7());
  const updated = useRef(false);
  const [create] = useMutation(CoreCreateWarehouse);
  const [update] = useMutation(CoreUpdateWarehouse);
  const form = useZodForm(fields, {
    defaultValues: { code: row?.code ?? '', name: row?.name ?? '', plantId: row?.plantId ?? '' },
  });
  const { isSubmitting, errors, submitCount } = form.formState;
  useBlocker({ disabled: !isSubmitting, shouldBlockFn: () => true });
  const save = form.handleSubmit(async (values) => {
    try {
      if (row) {
        await update({ variables: { input: { id, ...values, expectedVersion: row.version } } });
        // The refreshed list can filter out the row that opened the dialog.
        updated.current = true;
      } else {
        const { data } = await create({ variables: { input: { id, ...values, companyId } } });
        const saved = data?.coreCreateWarehouse;
        if (!saved) throw new Error('Missing warehouse');
        // A retry with the same id can return the first save after a lost response.
        if (
          saved.code !== values.code ||
          saved.name !== values.name ||
          saved.plantId !== values.plantId
        ) {
          form.setError('root.server', {
            message: `An earlier save created ${saved.code} (${saved.name}). Your changes were not saved. Cancel and edit ${saved.code} to apply them.`,
          });
          refresh();
          return;
        }
      }
    } catch (error) {
      if (hasErrorCode(error, 'core.version_conflict')) {
        form.setError('root.server', {
          message: 'This warehouse changed. Cancel and reopen it to edit the latest version.',
        });
        refresh();
      } else
        showRegisterSaveError(form, error, values, {
          forbidden: 'You cannot save this warehouse.',
        });
      return;
    }
    close();
    announce(`Warehouse ${values.code} ${row ? 'updated' : 'created'}`);
    refresh();
  });
  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        if (isSubmitting) details.cancel();
        else close();
      }}
    >
      <DialogContent
        finalFocus={() => (updated.current ? document.querySelector<HTMLElement>('h1') : true)}
      >
        <DialogTitle>{row ? `Edit warehouse ${row.code}` : 'New warehouse'}</DialogTitle>
        <DialogDescription>
          Use a unique code in this company and choose the plant the warehouse serves.
        </DialogDescription>
        <form className="flex flex-col gap-4" onSubmit={save} noValidate>
          <ErrorSummary
            heading="Could not save the warehouse"
            errors={summaryErrors(errors)}
            focusKey={submitCount}
          />
          <TextField label="Code" disabled={isSubmitting} {...fieldProps(form, 'code')} />
          <TextField label="Name" disabled={isSubmitting} {...fieldProps(form, 'name')} />
          <Field>
            <FieldLabel htmlFor={fieldId('plantId')}>Plant</FieldLabel>
            <NativeSelect
              id={fieldId('plantId')}
              disabled={isSubmitting}
              {...form.register('plantId')}
              aria-invalid={!!errors.plantId}
              aria-describedby={errors.plantId ? 'plant-error' : undefined}
            >
              <NativeSelectOption value="">Choose a plant</NativeSelectOption>
              {plants.map((plant) => (
                <NativeSelectOption key={plant.id} value={plant.id}>
                  {plant.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            {errors.plantId && (
              <FieldError id="plant-error">Choose a plant of this company.</FieldError>
            )}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" loading={isSubmitting}>
              Save warehouse
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
