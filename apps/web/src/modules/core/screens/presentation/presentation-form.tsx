// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { DEFAULT_PRESENTATION } from '@northmes/contracts/format';
import { presentationSettings, savePresentationSettings } from '@northmes/core-contracts';
import { type SettingsEditor, SettingsForm } from '@northmes/ui';
import { settingsHref, useShell } from '@northmes/web-sdk';
import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { ConflictSummary } from '../../../../ui/components/conflict-summary/index.ts';
import { ErrorSummary } from '../../../../ui/components/error-summary/index.ts';
import { FormActions } from '../../../../ui/components/form-actions/index.ts';
import { FormSection } from '../../../../ui/components/form-section/index.ts';
import { TextareaField } from '../../../../ui/components/textarea-field/index.ts';
import { UnsavedChangesGuard } from '../../../../ui/components/unsaved-changes-guard/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { fieldId } from '../../../../ui/lib/field-id.ts';
import { hasErrorCode, isForbidden, refusalMessage } from '../../../../ui/lib/graphql-errors.ts';
import { buttonVariants } from '../../../../ui/primitives/button.tsx';
import { type Formats, PresentationFields } from './presentation-fields.tsx';

const reloaded = 'Formats reloaded.';

interface Props {
  readonly companyId?: string;
  readonly place: string;
  readonly initial: Formats;
  readonly reload: () => Promise<Formats>;
  readonly save: (
    input: ReturnType<typeof savePresentationSettings.fields.parse>,
  ) => Promise<Formats>;
}

export function PresentationForm({ companyId, place, initial, save, reload }: Props) {
  const company = companyId !== undefined;
  const { plant } = useShell();
  const [revoked, setRevoked] = useState(false);
  const [saved, setSaved] = useState(initial);
  const [reloading, setReloading] = useState(false);
  const [failure, setFailure] = useState('');
  const [conflict, setConflict] = useState(false);
  const [status, setStatus] = useState('');
  const [submits, setSubmits] = useState(0);
  const [missingReason, setMissingReason] = useState(false);

  // Reload removes the focused conflict action. Resume at the first editable field.
  useEffect(() => {
    if (status === reloaded && !reloading) document.getElementById(fieldId('dateFormat'))?.focus();
  }, [status, reloading]);

  function reset(next: Formats, message: string) {
    setMissingReason(false);
    setSaved(next);
    setFailure('');
    setConflict(false);
    setStatus(message);
    if (message) announce(message);
  }

  async function reloadFormats(editor: SettingsEditor) {
    if (reloading || editor.busy) return;
    setReloading(true);
    setFailure('');
    try {
      reset(await reload(), reloaded);
      editor.reset();
    } catch (error) {
      if (isForbidden(error)) setRevoked(true);
      else {
        const message = 'Could not reload formats. Your entries are kept. Try again.';
        setFailure(message);
        announce(message);
      }
    } finally {
      setReloading(false);
    }
  }

  function saveError(error: unknown) {
    if (hasErrorCode(error, 'core.version_conflict')) {
      setConflict(true);
      return;
    }
    if (isForbidden(error)) setRevoked(true);
    else
      setFailure(
        refusalMessage(error) ?? 'Could not save formats. Your entries are kept. Try again.',
      );
  }
  if (revoked) {
    return (
      <ErrorSummary heading="Access to formats changed" errors={[]}>
        <p>
          You no longer have permission to change formats at {place}. Your changes were not saved.
        </p>
        <Link to={settingsHref(plant)} className={buttonVariants({ variant: 'outline' })}>
          Go to Settings
        </Link>
      </ErrorSummary>
    );
  }
  const inherited = presentationSettings.parse(
    Object.fromEntries(
      saved.rules
        .filter((rule) => rule.companyValue != null)
        .map((rule) => [rule.key, rule.companyValue]),
    ),
  );
  const own = presentationSettings.parse(
    Object.fromEntries(
      saved.rules.filter((rule) => rule.source === 'plant').map((rule) => [rule.key, rule.value]),
    ),
  );
  return (
    <SettingsForm
      definition={presentationSettings}
      command={savePresentationSettings}
      settingsKey="core.presentation"
      scopeKey={companyId ?? plant}
      scope={company ? 'company' : 'plant'}
      companyId={companyId}
      defaults={DEFAULT_PRESENTATION}
      company={inherited}
      plant={own}
      companyVersion={saved.companyVersion}
      version={company ? saved.companyVersion : saved.plantVersion}
      onSaveError={saveError}
      save={async (input) => {
        const next = await save(input);
        reset(next, 'Formats saved.');
        return company ? next.companyVersion : next.plantVersion;
      }}
    >
      {(editor) => {
        const busy = reloading || editor.busy;
        const dirty = editor.changed || editor.reason !== '';
        const reasonError =
          missingReason || editor.error?.field === 'reason'
            ? editor.reason.trim()
              ? 'Enter a reason of up to 500 characters.'
              : 'Enter a reason for changing formats.'
            : undefined;
        const message = failure || (!reasonError && editor.error?.message);
        return (
          <form
            className="flex flex-col gap-4"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (busy || conflict) return;
              setSubmits((n) => n + 1);
              setStatus('');
              setMissingReason(!editor.reason.trim());
              setFailure(editor.changed ? '' : 'Change a format before saving.');
              void editor.submit();
            }}
          >
            <UnsavedChangesGuard when={dirty} />
            {conflict ? (
              <ConflictSummary
                noun="format set"
                errors={[]}
                onReload={() => reloadFormats(editor)}
              />
            ) : (
              <ErrorSummary
                heading="Formats not saved"
                focusKey={submits}
                errors={[
                  ...(message ? [{ message }] : []),
                  ...(reasonError ? [{ name: 'reason', message: reasonError }] : []),
                ]}
              />
            )}
            {conflict && failure && <p className="text-sm text-destructive">{failure}</p>}
            <fieldset className="grid min-w-0 gap-4" disabled={busy}>
              <legend className="sr-only">Formats for {place}</legend>
              <FormSection
                title={`Formats for ${place}`}
                description={
                  company
                    ? 'Plants inherit each company format unless they have their own value.'
                    : 'Choose a company value or default to clear a plant override.'
                }
              >
                <PresentationFields
                  rules={saved.rules}
                  editor={editor}
                  company={company}
                  onChange={() => {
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
                  value={editor.reason}
                  onChange={(event) => {
                    editor.setReason(event.target.value);
                    setMissingReason(false);
                    setStatus('');
                  }}
                />
              </FormSection>
            </fieldset>
            {status && <p>{status}</p>}
            {!conflict && (
              <FormActions
                saveLabel="Save formats"
                saving={busy}
                cancelDisabled={busy}
                dirty={dirty}
                onCancel={() => {
                  if (!busy) {
                    editor.reset();
                    reset(saved, '');
                  }
                }}
                note="Preview the formats in each field before saving. Some screens still use the defaults."
              />
            )}
          </form>
        );
      }}
    </SettingsForm>
  );
}
