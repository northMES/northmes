// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useApolloClient, useMutation } from '@apollo/client/react';
import { formatNumber, type Presentation, parseDecimal } from '@northmes/contracts/format';
import { updateRoutingOperation } from '@northmes/core-contracts';
import { usePresentation } from '@northmes/ui';
import { useRouter } from '@tanstack/react-router';
import { useLayoutEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { ConflictSummary } from '../../../../ui/components/conflict-summary/index.ts';
import { ErrorSummary } from '../../../../ui/components/error-summary/index.ts';
import { FormActions } from '../../../../ui/components/form-actions/index.ts';
import { FormSection } from '../../../../ui/components/form-section/index.ts';
import { SelectField } from '../../../../ui/components/select-field/index.ts';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { UnsavedChangesGuard } from '../../../../ui/components/unsaved-changes-guard/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { fieldErrorsOf, hasErrorCode, isForbidden } from '../../../../ui/lib/graphql-errors.ts';
import {
  fieldProps,
  setServerErrors,
  summaryErrors,
  useZodForm,
} from '../../../../ui/lib/use-zod-form.ts';
import { readOperations } from '../../routings-api.ts';
import type { MeasuredOperation } from '../../routings-data.ts';
import { CoreUpdateRoutingOperation } from './update-routing-operation.graphql.ts';

const cycleUnits = [
  { value: 'SECOND', label: 'Seconds per cycle' },
  { value: 'MINUTE', label: 'Minutes per cycle' },
  { value: 'PIECES_PER_MINUTE', label: 'Pieces per minute' },
  { value: 'PIECES_PER_HOUR', label: 'Pieces per hour' },
];

const durations = [
  ['retoolTime', 'Retool time'],
  ['fixedTime', 'Fixed time'],
  ['leadTime', 'Lead time'],
] as const;
const timeUnits = [
  { value: 'SECOND', label: 'Seconds' },
  { value: 'MINUTE', label: 'Minutes' },
  { value: 'HOUR', label: 'Hours' },
];

function operationForm(operation: MeasuredOperation, formats: Presentation) {
  const decimal = z
    .string()
    .trim()
    .transform((text, ctx) => {
      try {
        return parseDecimal(text, formats);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        ctx.addIssue({ code: 'custom', message: error.message });
        return z.NEVER;
      }
    });
  const measure = (
    entry: MeasuredOperation['retoolTimeEntry'] | MeasuredOperation['cycleTimeEntry'],
  ) => ({
    value: entry ? formatNumber(entry.value, formats, { decimals: 20 }) : '',
    unit: entry?.unit ?? 'SECOND',
  });
  const defaults = {
    name: operation.name,
    cycleTime: measure(operation.cycleTimeEntry),
    retoolTime: measure(operation.retoolTimeEntry),
    fixedTime: measure(operation.fixedTimeEntry),
    leadTime: measure(operation.leadTimeEntry),
    piecesPerCycle: formatNumber(operation.piecesPerCycle, formats),
    cyclesPerPiece: formatNumber(operation.cyclesPerPiece, formats),
    sendAheadQuantity: formatNumber(operation.sendAheadQuantity, formats),
    oeeTargetRatio:
      operation.oeeTargetRatio === null
        ? ''
        : formatNumber(operation.oeeTargetRatio * 100, formats, { decimals: 7 }),
  };
  // Keep the original float when a name or unit alone changes.
  function amount(
    entry: MeasuredOperation['retoolTimeEntry'] | MeasuredOperation['cycleTimeEntry'],
  ) {
    const original = measure(entry);
    return z
      .object({
        value: !entry
          ? z.union([z.literal('').transform(() => undefined), decimal.transform(Number)])
          : decimal.transform((text) =>
              text === parseDecimal(original.value, formats) ? entry.value : Number(text),
            ),
        unit: z.string(),
      })
      .transform(({ value, unit }) => (value === undefined ? undefined : { value, unit }));
  }
  // The stored ratio can be more precise than the displayed percentage.
  const target = z.union([
    z.literal(defaults.oeeTargetRatio).transform(() => ({})),
    z.literal('').transform(() => ({ clearOeeTarget: true })),
    decimal.transform((value, ctx) => {
      if (!/^\d+(?:\.\d{1,7})?$/.test(value) || Number(value) <= 0 || Number(value) > 100) {
        ctx.addIssue({
          code: 'custom',
          message: 'Enter a percentage above 0 and up to 100 with at most seven decimal places.',
        });
        return z.NEVER;
      }
      return {
        oeeTargetRatio: (Number(value) / 100).toFixed(9).replace(/0+$/, '').replace(/\.$/, ''),
      };
    }),
  ]);
  const schema = z
    .object({
      name: z.string(),
      cycleTime: amount(operation.cycleTimeEntry),
      retoolTime: amount(operation.retoolTimeEntry),
      fixedTime: amount(operation.fixedTimeEntry),
      leadTime: amount(operation.leadTimeEntry),
      piecesPerCycle: decimal,
      cyclesPerPiece: decimal,
      sendAheadQuantity: decimal,
      oeeTargetRatio: target,
    })
    .transform(({ oeeTargetRatio, ...values }, ctx) => {
      const result = updateRoutingOperation.fields.safeParse({
        ...values,
        ...oeeTargetRatio,
      });
      if (result.success) return result.data;
      for (const issue of result.error.issues)
        ctx.addIssue({ code: 'custom', path: issue.path, message: issue.message });
      return z.NEVER;
    });
  return { schema, defaults };
}

export function OperationEditor({
  operation,
  back,
  articleId,
  onReload,
}: {
  operation: MeasuredOperation;
  back: string;
  articleId: string;
  onReload: (operation: MeasuredOperation) => void;
}) {
  const client = useApolloClient();
  const [formats] = useState(usePresentation());
  const [{ schema, defaults }] = useState(() => operationForm(operation, formats));
  const form = useZodForm(schema, { defaultValues: defaults });
  const { isDirty, isSubmitting, submitCount, errors } = form.formState;
  const [conflict, setConflict] = useState(false);
  const [update] = useMutation(CoreUpdateRoutingOperation);
  const router = useRouter();
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [reloading, setReloading] = useState(false);
  async function reload() {
    if (isSubmitting || reloading) return;
    setReloading(true);
    try {
      const saved = (await readOperations(client, articleId)).find(
        (row) => row.id === operation.id,
      );
      if (!saved || saved.version === operation.version)
        throw new Error('Missing updated operation');
      onReload(saved);
      announce('Operation reloaded with the saved values.');
    } catch {
      const message = 'Could not reload the operation. Your entries are kept. Try again.';
      form.setError('root.server', { type: 'server', message });
      announce(message);
    } finally {
      setReloading(false);
    }
  }
  const submit = form.handleSubmit(async (values) => {
    const origin = router.history.location.href;
    setConflict(false);
    try {
      const { data } = await update({
        variables: { input: { id: operation.id, expectedVersion: operation.version, ...values } },
      });
      if (!data) throw new Error('Missing saved operation');
      // Only the editor that submitted may bypass its own unsaved changes guard.
      if (!mounted.current || router.history.location.href !== origin) return;
      announce(`Operation ${operation.operationNumber} saved.`);
      await router.navigate({ to: back, replace: true, ignoreBlocker: true });
    } catch (error) {
      if (hasErrorCode(error, 'core.version_conflict')) {
        setConflict(true);
        return;
      }
      const issues = fieldErrorsOf(error);
      const message =
        isForbidden(error) || hasErrorCode(error, 'core.forbidden')
          ? 'You need permission to manage shared routings at the company. Your entries are kept.'
          : 'Could not confirm the save. Your entries are kept. Check the routing before trying again.';
      setServerErrors(form, issues.length ? issues : [{ path: [], message }]);
    }
  });
  return (
    <form className="grid max-w-3xl gap-5" noValidate onSubmit={submit}>
      <UnsavedChangesGuard when={isDirty} />
      {conflict ? (
        <ConflictSummary noun="operation" errors={summaryErrors(errors)} onReload={reload} />
      ) : (
        <ErrorSummary
          heading="Operation not saved"
          errors={summaryErrors(errors)}
          focusKey={submitCount}
        />
      )}
      <fieldset disabled={isSubmitting || reloading} className="grid min-w-0 gap-4">
        <FormSection
          title="Shared operation"
          description={`All plants using this article share this operation. Released orders keep their saved values. Enter numbers like ${formatNumber(1234.5, formats)}.`}
        >
          <TextField
            label="Operation name"
            required
            maxLength={200}
            {...fieldProps(form, 'name')}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Cycle time or rate"
              inputMode="decimal"
              required
              {...fieldProps(form, 'cycleTime.value')}
            />
            <SelectField
              label="Cycle unit"
              options={cycleUnits}
              {...fieldProps(form, 'cycleTime.unit')}
            />
            <TextField
              label="Pieces per cycle"
              inputMode="decimal"
              required
              {...fieldProps(form, 'piecesPerCycle')}
            />
            <TextField
              label="Cycles per piece"
              inputMode="decimal"
              required
              {...fieldProps(form, 'cyclesPerPiece')}
            />
            <TextField
              label="Send-ahead quantity"
              inputMode="decimal"
              required
              {...fieldProps(form, 'sendAheadQuantity')}
            />
            <TextField
              label="OEE target (%)"
              hint="Leave blank to inherit."
              inputMode="decimal"
              {...fieldProps(form, 'oeeTargetRatio')}
            />
          </div>
        </FormSection>
        <FormSection
          title="Times"
          description="Leave unset times blank. Enter 0 to replace a saved time with zero."
        >
          {durations.map(([key, label]) => (
            <div key={key} className="grid gap-4 sm:grid-cols-2">
              <TextField
                label={label}
                inputMode="decimal"
                required={!!defaults[key].value}
                {...fieldProps(form, `${key}.value`)}
              />
              <SelectField
                label={`${label} unit`}
                options={timeUnits}
                {...fieldProps(form, `${key}.unit`)}
              />
            </div>
          ))}
        </FormSection>
      </fieldset>
      <FormActions
        saving={isSubmitting || reloading}
        dirty={isDirty}
        saveLabel="Save operation"
        cancelHref={back}
        cancelDisabled={isSubmitting}
      />
    </form>
  );
}
