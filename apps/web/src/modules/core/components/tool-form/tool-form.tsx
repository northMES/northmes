// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { scopeLevel } from '@northmes/contracts';
import { tools } from '@northmes/core-contracts';
import { useId } from 'react';
import type { z } from 'zod';
import { ConflictSummary } from '../../../../ui/components/conflict-summary/index.ts';
import { ErrorSummary } from '../../../../ui/components/error-summary/index.ts';
import { FormActions } from '../../../../ui/components/form-actions/index.ts';
import { FormSection } from '../../../../ui/components/form-section/index.ts';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { UnsavedChangesGuard } from '../../../../ui/components/unsaved-changes-guard/index.ts';
import { fieldProps, summaryErrors, type ZodForm } from '../../../../ui/lib/use-zod-form.ts';
import { Field, FieldDescription } from '../../../../ui/primitives/field.tsx';
import { RadioGroup, RadioGroupItem } from '../../../../ui/primitives/radio-group.tsx';
export const toolFormFields = tools.fields
  .pick({ code: true, name: true })
  .extend({ scope: scopeLevel.optional() });

/** The values a save receives, trimmed. */
export type ToolValues = z.output<typeof toolFormFields>;

/** A scope a new tool may take: the plant or the company, by name. */
export interface ScopeChoice {
  readonly value: 'company' | 'plant';
  readonly label: string;
}

export interface ToolFormProps {
  readonly form: ZodForm<typeof toolFormFields>;
  /** Sends the values; a failure places its errors on the form before the promise settles. */
  readonly onSave: (values: ToolValues) => Promise<void>;
  /** Where Cancel leads. */
  readonly cancelHref: string;
  /** Existing tools keep their scope when the code changes. */
  readonly companyTool?: boolean;
  /** The scopes a new tool may take; none on an existing tool, whose scope stays. */
  readonly scopes?: readonly ScopeChoice[];
  /**
   * The sentences above the fields: the reach of a change to a company tool, or why the form is
   * read-only.
   */
  readonly notes?: readonly string[];
  /** Set while the last save was refused with core.version_conflict. */
  readonly conflict?: { readonly onReload: () => Promise<void> };
  /** False on a tool the user may not change or that is archived. */
  readonly editable?: boolean;
  readonly recovery?: { code: string; name: string; scope: string; href: string } | undefined;
}

export function ToolForm({
  form,
  onSave,
  cancelHref,
  companyTool = false,
  scopes,
  notes = [],
  conflict,
  editable = true,
  recovery,
}: ToolFormProps) {
  const scopeId = useId();
  const { isDirty, isSubmitting } = form.formState;
  const errors = summaryErrors(form.formState.errors);
  const fieldCount = errors.filter(({ name }) => name !== undefined).length;
  const scope = form.watch('scope');
  return (
    <form
      noValidate
      onSubmit={editable ? form.handleSubmit(onSave) : (event) => event.preventDefault()}
      className="flex flex-col gap-4"
    >
      {conflict === undefined ? (
        <ErrorSummary
          heading={
            fieldCount === 0
              ? 'Could not save the tool'
              : `Fix ${fieldCount} ${fieldCount === 1 ? 'field' : 'fields'} to save the tool`
          }
          errors={errors}
          focusKey={form.formState.submitCount}
        >
          {recovery && (
            <>
              <p>
                An earlier save created {recovery.code} ({recovery.name}) at {recovery.scope} scope.
                Your latest changes were not saved. Copy them from the fields below to edit the
                saved tool. Its scope cannot change.
              </p>
              <a
                className="text-link underline"
                href={recovery.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open saved tool {recovery.code} in a new tab
              </a>
            </>
          )}
        </ErrorSummary>
      ) : (
        <ConflictSummary noun="tool" errors={errors} onReload={conflict.onReload} />
      )}
      <FormSection title="Tool">
        {notes.map((note) => (
          <p key={note} className="text-sm">
            {note}
          </p>
        ))}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Code"
            autoComplete="off"
            readOnly={!editable || isSubmitting}
            hint={
              companyTool || scope === 'company'
                ? 'Use 1 to 32 characters. The code must be free across the whole company.'
                : 'Use 1 to 32 characters. The code must be free at this plant.'
            }
            {...fieldProps(form, 'code')}
          />
          <TextField
            label="Name"
            autoComplete="off"
            readOnly={!editable || isSubmitting}
            {...fieldProps(form, 'name')}
          />
          {scopes !== undefined && (
            <Field className="sm:col-span-2">
              <span id={scopeId} className="text-xs font-semibold">
                Scope
              </span>
              <RadioGroup
                disabled={!editable || isSubmitting}
                aria-labelledby={scopeId}
                aria-describedby={`${scopeId}-hint`}
                value={scope ?? ''}
                onValueChange={(value) =>
                  form.setValue('scope', value === 'company' ? 'company' : 'plant', {
                    shouldDirty: true,
                  })
                }
                name="scope"
                className="flex flex-col gap-2"
              >
                {scopes.map((choice) => (
                  // biome-ignore lint/a11y/noLabelWithoutControl: the radio inside is the control.
                  <label
                    key={choice.value}
                    className="flex min-h-(--nm-target-min) items-center gap-2 text-sm"
                  >
                    <RadioGroupItem value={choice.value} />
                    {choice.label}
                  </label>
                ))}
              </RadioGroup>
              <FieldDescription id={`${scopeId}-hint`}>
                A company tool is one every plant of the company may use. The scope cannot change
                later.
              </FieldDescription>
            </Field>
          )}
        </div>
      </FormSection>
      {editable && (
        <FormActions
          saveLabel="Save tool"
          saving={isSubmitting}
          cancelHref={cancelHref}
          dirty={isDirty}
        />
      )}
      <UnsavedChangesGuard when={isDirty && !isSubmitting} />
    </form>
  );
}
