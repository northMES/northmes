// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { CombinedGraphQLErrors } from '@apollo/client';
import { type ReactNode, useContext, useEffect, useState } from 'react';
import { UnsavedChangesGuard } from '../../../../ui/components/unsaved-changes-guard/index.ts';
import { announceWhileVisible } from '../../../../ui/lib/announce.ts';
import { hasErrorCode } from '../../../../ui/lib/graphql-errors.ts';
import { PlantFormatsPending } from '../../../../ui/lib/plant-formats-pending.ts';
import { Button } from '../../../../ui/primitives/button.tsx';

export function SaveForm({
  children,
  label,
  submit,
  cancel,
  disabled = false,
  reload,
  recovery,
}: {
  children: ReactNode;
  label: string;
  submit: (form: FormData) => Promise<void>;
  cancel?: () => void;
  disabled?: boolean;
  reload?: () => void;
  recovery?: string;
}) {
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<{ message: string }>();
  // A second submit can fail with the same message before React renders the busy state.
  useEffect(() => {
    if (!error) return;
    const message = recovery ? `${recovery} ${error.message}` : error.message;
    return announceWhileVisible(message, 'assertive');
  }, [error, recovery]);
  const pending = useContext(PlantFormatsPending);
  async function save(form: FormData) {
    if (pending || disabled || saving) return;
    setSaving(true);
    setError(undefined);
    try {
      await submit(form);
      setDirty(false);
    } catch (e) {
      setError({
        message: hasErrorCode(e, 'core.version_conflict')
          ? 'The order or line changed. Reload before editing again.'
          : CombinedGraphQLErrors.is(e) || e instanceof RangeError
            ? e.message
            : 'Could not confirm the save. Check the order or retry with the same values.',
      });
    } finally {
      setSaving(false);
    }
  }
  return (
    <form
      className="grid gap-4"
      onChange={() => setDirty(true)}
      onSubmit={(event) => {
        event.preventDefault();
        void save(new FormData(event.currentTarget));
      }}
    >
      <UnsavedChangesGuard when={dirty && !saving} />
      <fieldset className="grid min-w-0 gap-4" disabled={saving}>
        {children}
      </fieldset>
      {error && (
        <div className="text-sm text-destructive">
          {error.message}{' '}
          {reload && (
            <Button type="button" variant="outline" onClick={reload}>
              Reload
            </Button>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={saving} disabled={disabled || pending}>
          {label}
        </Button>
        {cancel && (
          <Button type="button" variant="outline" disabled={saving} onClick={cancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
