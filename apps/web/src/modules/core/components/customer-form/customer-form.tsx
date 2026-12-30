// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { customerFields } from '@northmes/core-contracts';
import { useBlocker } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import type { z } from 'zod';
import { ConflictSummary } from '../../../../ui/components/conflict-summary/index.ts';
import { ErrorSummary } from '../../../../ui/components/error-summary/index.ts';
import { FormActions } from '../../../../ui/components/form-actions/index.ts';
import { FormSection } from '../../../../ui/components/form-section/index.ts';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { UnsavedChangesGuard } from '../../../../ui/components/unsaved-changes-guard/index.ts';
import { fieldProps, summaryErrors, type ZodForm } from '../../../../ui/lib/use-zod-form.ts';

export type CustomerValues = z.output<typeof customerFields>;
interface CustomerFormProps {
  readonly form: ZodForm<typeof customerFields>;
  readonly onSave: (values: CustomerValues) => Promise<void>;
  readonly cancelHref: string;
  readonly onReload?: (() => Promise<void>) | undefined;
}
export function CustomerForm({ form, onSave, cancelHref, onReload }: CustomerFormProps) {
  const { isDirty, isSubmitting, submitCount } = form.formState;
  const [reloading, setReloading] = useState(false);
  const busy = isSubmitting || reloading;
  const wasReloading = useRef(false);
  useEffect(() => {
    if (wasReloading.current && !reloading && !onReload) form.setFocus('code');
    wasReloading.current = reloading;
  }, [form, onReload, reloading]);
  useBlocker({ disabled: !busy, shouldBlockFn: () => true });
  const errors = summaryErrors(form.formState.errors);
  return (
    <form
      noValidate
      onSubmit={busy ? (event) => event.preventDefault() : form.handleSubmit(onSave)}
      className="flex flex-col gap-4"
    >
      {onReload ? (
        <ConflictSummary
          noun="customer"
          errors={errors}
          onReload={async () => {
            setReloading(true);
            try {
              await onReload();
            } finally {
              setReloading(false);
            }
          }}
        />
      ) : (
        <ErrorSummary
          heading="Could not save the customer"
          errors={errors}
          focusKey={submitCount}
        />
      )}
      <FormSection title="Customer">
        <p>Changes apply to every plant in the company.</p>
        <TextField
          label="Customer number"
          disabled={busy}
          hint="Use 1 to 32 characters. Archived customers keep their numbers."
          autoComplete="off"
          {...fieldProps(form, 'code')}
        />
        <TextField label="Name" autoComplete="off" disabled={busy} {...fieldProps(form, 'name')} />
      </FormSection>
      <FormActions
        saveLabel="Save customer"
        saving={busy}
        cancelDisabled={busy}
        dirty={isDirty}
        cancelHref={cancelHref}
      />
      <UnsavedChangesGuard when={isDirty && !busy} />
    </form>
  );
}
