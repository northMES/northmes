// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useEffect, useState } from 'react';
import { ConflictSummary } from '../../../../ui/components/conflict-summary/index.ts';
import { ErrorSummary } from '../../../../ui/components/error-summary/index.ts';
import { FormActions } from '../../../../ui/components/form-actions/index.ts';
import { FormSection } from '../../../../ui/components/form-section/index.ts';
import { TextareaField } from '../../../../ui/components/textarea-field/index.ts';
import { UnsavedChangesGuard } from '../../../../ui/components/unsaved-changes-guard/index.ts';
import { fieldId } from '../../../../ui/lib/field-id.ts';
import { hasErrorCode, isForbidden, refusalMessage } from '../../../../ui/lib/graphql-errors.ts';
import { type Changes, type Formats, PresentationFields } from './presentation-fields.tsx';

const reloaded = 'Formats reloaded.';

interface Props {
  readonly company: boolean;
  readonly place: string;
  readonly initial: Formats;
  readonly reload: () => Promise<Formats>;
  readonly save: (changes: Changes, reason: string, version: number) => Promise<Formats>;
}

export function PresentationForm({ company, place, initial, save, reload }: Props) {
  const [saved, setSaved] = useState(initial);
  const [changes, setChanges] = useState<Changes>({});
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [conflict, setConflict] = useState(false);
  const [reasonError, setReasonError] = useState('');
  const [status, setStatus] = useState('');
  const [submits, setSubmits] = useState(0);
  const changed = Object.keys(changes).length > 0;
  const dirty = changed || reason !== '';

  // Reload removes the focused conflict action. Resume at the first editable field.
  useEffect(() => {
    if (status === reloaded && !busy) document.getElementById(fieldId('dateFormat'))?.focus();
  }, [status, busy]);

  function reset(next: Formats, message: string) {
    setSaved(next);
    setChanges({});
    setReason('');
    setReasonError('');
    setFailure('');
    setConflict(false);
    setStatus(message);
  }

  async function reloadFormats() {
    if (busy) return;
    setBusy(true);
    setFailure('');
    try {
      reset(await reload(), reloaded);
    } catch {
      setFailure('Could not reload formats. Your entries are kept. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (busy || conflict) return;
    setSubmits((n) => n + 1);
    setStatus('');
    setFailure(changed ? '' : 'Change a format before saving.');
    setReasonError(reason.trim() ? '' : 'Enter a reason for changing formats.');
    if (!changed || !reason.trim()) return;
    setBusy(true);
    try {
      reset(
        await save(changes, reason.trim(), company ? saved.companyVersion : saved.plantVersion),
        'Formats saved.',
      );
    } catch (error) {
      if (hasErrorCode(error, 'core.version_conflict')) {
        setConflict(true);
        return;
      }
      setFailure(
        isForbidden(error)
          ? 'You no longer have permission to change formats here.'
          : (refusalMessage(error) ?? 'Could not save formats. Your entries are kept. Try again.'),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <UnsavedChangesGuard when={dirty} />
      {conflict ? (
        <ConflictSummary noun="format set" errors={[]} onReload={reloadFormats} />
      ) : (
        <ErrorSummary
          heading="Formats not saved"
          focusKey={submits}
          errors={[
            ...(failure ? [{ message: failure }] : []),
            ...(reasonError ? [{ name: 'reason', message: reasonError }] : []),
          ]}
        />
      )}
      {conflict && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
      <fieldset className="grid min-w-0 gap-4" disabled={busy}>
        <legend className="sr-only">Formats for {place}</legend>
        <FormSection
          title={`Formats for ${place}`}
          description={
            company
              ? 'These formats apply to plants without their own values.'
              : 'Choose a company value or default to clear a plant override.'
          }
        >
          <PresentationFields
            rules={saved.rules}
            changes={changes}
            company={company}
            onChange={(next) => {
              setChanges(next);
              setStatus('');
              setFailure('');
            }}
          />
        </FormSection>
        <FormSection title="Reason for change">
          <TextareaField
            name="reason"
            label="Reason"
            required
            maxLength={500}
            hint="Do not enter personal data. Up to 500 characters."
            error={reasonError || undefined}
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              setReasonError('');
              setStatus('');
            }}
          />
        </FormSection>
      </fieldset>
      <p role="status">{status}</p>
      {!conflict && (
        <FormActions
          saveLabel="Save formats"
          saving={busy}
          dirty={dirty}
          onCancel={() => {
            if (!busy) reset(saved, '');
          }}
          note="Reload the page to see saved formats across NorthMES."
        />
      )}
    </form>
  );
}
