// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { resolveSettings, type SettingSource } from '@northmes/contracts';
import { formatNumber, type Presentation, parseNumber } from '@northmes/contracts/format';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import type { z } from 'zod';
import { usePresentation } from '../../presentation.tsx';

const targetSize = {
  minWidth: 'var(--nm-target-min, 24px)',
  minHeight: 'var(--nm-target-min, 24px)',
};

function numberText(value: number, presentation: Presentation) {
  const text = formatNumber(value, presentation, { decimals: 20 });
  if (parseNumber(text, presentation) === value) return text;

  // Tiny fractions can exceed the display precision. Expand the shortest
  // round-trip digits because the input parser accepts only plain decimals.
  const [digits, places] = Math.abs(value).toExponential().split('e-');
  const separator = presentation.numberFormat === 'commaPoint' ? '.' : ',';
  return `${value < 0 ? '-' : ''}0${separator}${'0'.repeat(Number(places) - 1)}${digits.replace('.', '')}`;
}

function inputSchema(field: z.ZodType) {
  return field.type === 'optional' ? ((field as z.ZodOptional).unwrap() as z.ZodType) : field;
}

interface Draft {
  version: number;
  changes: Record<string, { value: unknown; presentation: Presentation }>;
}

export interface SettingsEditor {
  readonly own: Readonly<Record<string, unknown>>;
  /** Effective values including inherited settings and unvalidated draft input. */
  readonly values: Readonly<Record<string, unknown>>;
  readonly sources: Readonly<Partial<Record<string, SettingSource>>>;
  readonly changed: boolean;
  readonly conflict: boolean;
  readonly busy: boolean;
  readonly reason: string;
  readonly error?: { field?: string; message: string };
  /** Pass null or undefined to clear this scope's override. */
  change(name: string, value: unknown): void;
  setReason(reason: string): void;
  reset(): void;
  submit(): Promise<void>;
}

export type SettingsFormProps<S extends z.ZodObject, C extends z.ZodObject> = {
  definition: S;
  command: { fields: C };
  /** Stable definition identity, for example core.presentation. */
  settingsKey: string;
  /** Identifies the selected plant or company. Change it on explicit reload to discard edits. */
  scopeKey: string;
  defaults: Partial<z.output<S>>;
  company: Partial<z.output<S>>;
  plant: Partial<z.output<S>>;
  /** Version of the scope being edited, used for the save command. */
  version: number;
  companyId?: string;
  optionLabel?: (name: string, value: string) => string;
  /** Custom layouts own the form element, announcements and focus. */
  children?: (editor: SettingsEditor) => ReactNode;
  onSaveError?: (error: unknown) => void;
  /** Return the version committed at this scope. */
  save: (input: z.output<C>) => Promise<number>;
} & ({ scope: 'company'; companyVersion?: number } | { scope: 'plant'; companyVersion: number });

export function SettingsForm<S extends z.ZodObject, C extends z.ZodObject>(
  props: SettingsFormProps<S, C>,
) {
  const identity = [props.settingsKey, props.companyId, props.scope, props.scopeKey];
  return <Editor key={JSON.stringify(identity)} {...props} />;
}

function Editor<S extends z.ZodObject, C extends z.ZodObject>({
  definition,
  defaults,
  company,
  plant,
  scope,
  command,
  version,
  companyVersion,
  companyId,
  save,
  optionLabel,
  children,
  onSaveError,
}: SettingsFormProps<S, C>) {
  const prefix = useId();
  const presentation = usePresentation();
  const isCompany = scope === 'company';
  const [saved, setSaved] = useState({ own: isCompany ? company : plant, version });
  const [inherited, setInherited] = useState({ company, version: companyVersion ?? version });
  const [draft, setDraft] = useState<Draft>({ version, changes: {} });
  const { changes } = draft;
  const [reason, setReason] = useState('');
  const [error, setError] = useState<{ target?: string; field?: string; message: string }>();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  // Custom controls can call another editor method before the busy state renders.
  const submitting = useRef(false);
  const dirty = Object.keys(changes).length > 0;
  const conflict = dirty && draft.version !== saved.version;
  // Company overrides can change without advancing the plant version, and vice versa.
  if (scope === 'plant' && companyVersion > inherited.version) {
    setInherited({ company, version: companyVersion });
  }
  if (version > saved.version) {
    setSaved({ own: isCompany ? company : plant, version });
    setStatus('');
    setError(undefined);
  }
  const errorId = `${prefix}-error`;
  const reasonId = `${prefix}-reason`;
  const settingId = (name: string) => `${prefix}-setting-${encodeURIComponent(name)}`;
  useEffect(() => {
    if (!children && error && !conflict) document.getElementById(error.target ?? errorId)?.focus();
  }, [error, conflict, errorId, children]);
  const own = { ...saved.own };
  for (const [name, { value }] of Object.entries(changes)) {
    if (value === null) delete own[name];
    else Object.assign(own, { [name]: value });
  }
  const { values, sources } = resolveSettings(
    definition,
    defaults,
    isCompany ? own : inherited.company,
    isCompany ? {} : own,
  );

  function change(name: string, value: unknown = null) {
    if (submitting.current || !Object.hasOwn(definition.shape, name)) return;
    setDraft((current) => {
      const previous = current.changes[name];
      // Keep the decimal separator used when this edit began, even across a shell refresh.
      const format = previous?.value != null ? previous.presentation : presentation;
      const next = { ...current.changes, [name]: { value, presentation: format } };
      const stored = saved.own[name];
      const original =
        typeof stored === 'number' && typeof value === 'string'
          ? numberText(stored, format)
          : (stored ?? null);
      if (
        original === value ||
        (Array.isArray(value) && JSON.stringify(original) === JSON.stringify(value))
      )
        delete next[name];
      return {
        version: Object.keys(current.changes).length ? current.version : saved.version,
        changes: next,
      };
    });
    setStatus('');
    setError(undefined);
  }

  async function validate<T extends z.ZodObject>(
    schema: T,
    data: unknown,
    source: 'setting' | 'command',
  ): Promise<z.output<T> | undefined> {
    const result = await schema['~standard'].validate(data);
    if (!result.issues) return result.value as z.output<T>;
    const issue = result.issues[0];
    const first = issue.path?.[0];
    const name = typeof first === 'object' ? first.key : first;
    let target: string | undefined;
    if (source === 'setting' && typeof name === 'string' && Object.hasOwn(definition.shape, name))
      target = settingId(name);
    if (source === 'command' && name === 'reason') target = reasonId;
    setError({
      target,
      field: typeof name === 'string' ? name : undefined,
      message: issue.message,
    });
    return undefined;
  }

  async function submit() {
    if (submitting.current || conflict || !dirty) return;
    submitting.current = true;
    setError(undefined);
    setBusy(true);
    try {
      const effective = { ...values };
      for (const [name, { value: text, presentation: format }] of Object.entries(changes)) {
        if (
          typeof text !== 'string' ||
          inputSchema(definition.shape[name] as z.ZodType).type !== 'number'
        )
          continue;
        try {
          Object.assign(effective, { [name]: parseNumber(text, format) });
        } catch {
          setError({
            target: settingId(name),
            field: name,
            message: `Enter a number like ${formatNumber(1234.5, format)}.`,
          });
          return;
        }
      }
      const settings = await validate(definition, effective, 'setting');
      if (!settings) return;
      const patch = Object.fromEntries(
        Object.keys(definition.shape)
          .filter((name) => Object.hasOwn(changes, name))
          .map((name) => [name, changes[name].value === null ? null : settings[name]]),
      );
      const input = await validate(
        command.fields,
        {
          ...(companyId === undefined ? {} : { companyId }),
          company: isCompany,
          version: saved.version,
          changes: JSON.stringify(patch),
          reason,
        },
        'command',
      );
      if (!input) return;
      const nextVersion = await save(input);
      // Validation needs inherited values, but only explicit overrides belong to this scope.
      for (const name of Object.keys(own)) Object.assign(own, { [name]: settings[name] });
      setSaved((current) =>
        current.version >= nextVersion ? current : { own, version: nextVersion },
      );
      setDraft({ version: nextVersion, changes: {} });
      setReason('');
      setStatus('Settings saved.');
    } catch (cause) {
      setError({ message: 'Could not save settings. Your entries are kept.' });
      onSaveError?.(cause);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  function reset() {
    if (submitting.current) return;
    setDraft({ version: saved.version, changes: {} });
    setReason('');
    setError(undefined);
    setStatus('');
  }
  function editReason(value: string) {
    if (submitting.current) return;
    setReason(value);
    setError(undefined);
    setStatus('');
  }
  if (children)
    return children({
      own,
      values,
      sources,
      changed: dirty,
      conflict,
      busy,
      reason,
      error,
      change,
      setReason: editReason,
      reset,
      submit,
    });
  return (
    <form
      aria-label={isCompany ? 'Company settings' : 'Plant settings'}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {conflict && !busy && (
        <div role="alert">
          Settings changed while you were editing. Review your draft before reloading.
          <button
            style={targetSize}
            type="button"
            onClick={() => {
              reset();
              setStatus('Settings reloaded.');
            }}
          >
            Discard draft and reload
          </button>
        </div>
      )}
      {error && !conflict && (
        <p role="alert" id={errorId} tabIndex={-1}>
          {error.message}
        </p>
      )}
      <fieldset disabled={busy}>
        <legend>{isCompany ? 'Company settings' : 'Plant settings'}</legend>
        {Object.entries(definition.shape).map(([name, schema]) => {
          const field = schema as z.ZodType;
          const meta = field.meta();
          const id = settingId(name);
          const hintId = `${prefix}-hint-${encodeURIComponent(name)}`;
          const inner = inputSchema(field);
          const value = values[name];
          const invalid = !conflict && error?.target === id;
          const control = {
            id,
            name,
            style: targetSize,
            'aria-invalid': invalid,
            'aria-describedby': `${hintId}${invalid ? ` ${errorId}` : ''}`,
          };
          const label = String(meta?.label);
          return (
            <div key={name}>
              <label htmlFor={id}>{label}</label>
              {inner.type === 'enum' ? (
                <select
                  {...control}
                  value={String(value ?? '')}
                  onChange={(event) => change(name, event.target.value)}
                >
                  {value === undefined && (
                    <option value="" disabled>
                      Choose a value
                    </option>
                  )}
                  {(inner as z.ZodEnum).options.map((option) => (
                    <option key={option} value={option}>
                      {optionLabel?.(name, String(option)) ?? option}
                    </option>
                  ))}
                </select>
              ) : inner.type === 'boolean' ? (
                <input
                  {...control}
                  type="checkbox"
                  checked={value === true}
                  onChange={(event) => change(name, event.target.checked)}
                />
              ) : inner.type === 'number' ? (
                <input
                  {...control}
                  inputMode="decimal"
                  value={
                    typeof value === 'number'
                      ? numberText(value, presentation)
                      : String(value ?? '')
                  }
                  onChange={(event) => change(name, event.target.value)}
                />
              ) : inner.type === 'array' ? (
                <textarea
                  {...control}
                  value={Array.isArray(value) ? value.join('\n') : ''}
                  onChange={(event) =>
                    change(name, event.target.value ? event.target.value.split('\n') : [])
                  }
                />
              ) : (
                <input
                  {...control}
                  value={String(value ?? '')}
                  onChange={(event) => change(name, event.target.value)}
                />
              )}
              <p id={hintId}>
                {meta?.description}
                {inner.type === 'array' ? ' Enter one item per line.' : ''} Source:{' '}
                {sources[name] ?? 'unset'}.
              </p>
              {sources[name] === scope && (
                <button
                  style={targetSize}
                  type="button"
                  onClick={() => {
                    change(name, null);
                    document.getElementById(id)?.focus();
                  }}
                >
                  Clear {scope} value for {label}
                </button>
              )}
            </div>
          );
        })}
        <label htmlFor={reasonId}>Reason</label>
        <textarea
          id={reasonId}
          style={targetSize}
          required
          aria-invalid={!conflict && error?.target === reasonId}
          aria-describedby={!conflict && error?.target === reasonId ? errorId : undefined}
          value={reason}
          onChange={(event) => editReason(event.target.value)}
        />
        <button type="submit" style={targetSize} disabled={!dirty || conflict}>
          Save settings
        </button>
      </fieldset>
      <p role="status">{status}</p>
    </form>
  );
}
