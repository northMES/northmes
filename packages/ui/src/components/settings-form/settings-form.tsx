// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { resolveSettings } from '@northmes/contracts';
import { formatNumber, parseNumber } from '@northmes/contracts/format';
import { useEffect, useId, useState } from 'react';
import type { z } from 'zod';
import { usePresentation } from '../../presentation.tsx';

function inputSchema(field: z.ZodType) {
  return field.type === 'optional' ? ((field as z.ZodOptional).unwrap() as z.ZodType) : field;
}

export interface SettingsFormProps<S extends z.ZodObject, C extends z.ZodObject> {
  definition: S;
  command: { fields: C };
  scope: 'company' | 'plant';
  /** Identifies the selected plant or company. Change it on explicit reload to discard edits. */
  scopeKey: string;
  defaults: Partial<z.output<S>>;
  company: Partial<z.output<S>>;
  plant: Partial<z.output<S>>;
  version: number;
  companyId?: string;
  optionLabel?: (name: string, value: string) => string;
  /** Return the version committed at this scope. */
  save: (input: z.output<C>) => Promise<number>;
}

export function SettingsForm<S extends z.ZodObject, C extends z.ZodObject>(
  props: SettingsFormProps<S, C>,
) {
  return <Editor key={`${props.companyId}:${props.scope}:${props.scopeKey}`} {...props} />;
}

function Editor<S extends z.ZodObject, C extends z.ZodObject>({
  definition,
  defaults,
  company,
  plant,
  scope,
  command,
  version,
  companyId,
  save,
  optionLabel,
}: SettingsFormProps<S, C>) {
  const prefix = useId();
  const presentation = usePresentation();
  const isCompany = scope === 'company';
  const [saved, setSaved] = useState({ own: isCompany ? company : plant, version });
  const [changes, setChanges] = useState<Record<string, unknown>>({});
  const [reason, setReason] = useState('');
  const [error, setError] = useState<{ name?: string; message: string }>();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const errorId = `${prefix}-error`;
  useEffect(() => {
    if (error)
      (
        document.getElementById(`${prefix}-${error.name}`) ?? document.getElementById(errorId)
      )?.focus();
  }, [error, prefix, errorId]);
  const own = { ...saved.own };
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) delete own[name];
    else Object.assign(own, { [name]: value });
  }
  const { values, sources } = resolveSettings(
    definition,
    defaults,
    isCompany ? own : company,
    isCompany ? {} : own,
  );

  function change(name: string, value: unknown) {
    const next = { ...changes, [name]: value };
    const stored = saved.own[name];
    const original =
      typeof stored === 'number' ? formatNumber(stored, presentation) : (stored ?? null);
    if (
      original === value ||
      (Array.isArray(value) && JSON.stringify(original) === JSON.stringify(value))
    )
      delete next[name];
    setChanges(next);
    setStatus('');
    setError(undefined);
  }

  async function validate<T extends z.ZodObject>(
    schema: T,
    data: unknown,
  ): Promise<z.output<T> | undefined> {
    const result = await schema['~standard'].validate(data);
    if (!result.issues) return result.value as z.output<T>;
    const issue = result.issues[0];
    const first = issue.path?.[0];
    setError({
      name: String(typeof first === 'object' ? first.key : first),
      message: issue.message,
    });
    return undefined;
  }

  async function submit() {
    if (busy || !Object.keys(changes).length) return;
    setError(undefined);
    setBusy(true);
    try {
      for (const [name, text] of Object.entries(changes)) {
        if (
          typeof text !== 'string' ||
          inputSchema(definition.shape[name] as z.ZodType).type !== 'number'
        )
          continue;
        try {
          Object.assign(own, { [name]: parseNumber(text, presentation) });
        } catch {
          setError({ name, message: `Enter a number like ${formatNumber(1234.5, presentation)}.` });
          return;
        }
      }
      const settings = await validate(definition, own);
      if (!settings) return;
      const patch = Object.fromEntries(
        Object.keys(changes).map((name) => [name, changes[name] === null ? null : settings[name]]),
      );
      const input = await validate(command.fields, {
        ...(companyId === undefined ? {} : { companyId }),
        company: isCompany,
        version: saved.version,
        changes: JSON.stringify(patch),
        reason,
      });
      if (!input) return;
      const nextVersion = await save(input);
      setSaved({ own: settings, version: nextVersion });
      setChanges({});
      setReason('');
      setStatus('Settings saved.');
    } catch {
      setError({ message: 'Could not save settings. Your entries are kept.' });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      aria-label={isCompany ? 'Company settings' : 'Plant settings'}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {error && (
        <p role="alert" id={errorId} tabIndex={-1}>
          {error.message}
        </p>
      )}
      <fieldset disabled={busy}>
        <legend>{isCompany ? 'Company settings' : 'Plant settings'}</legend>
        {Object.entries(definition.shape).map(([name, schema]) => {
          const field = schema as z.ZodType;
          const meta = field.meta();
          const id = `${prefix}-${name}`;
          const inner = inputSchema(field);
          const value = values[name];
          const invalid = error?.name === name;
          const control = {
            id,
            name,
            'aria-invalid': invalid,
            'aria-describedby': `${id}-hint${invalid ? ` ${errorId}` : ''}`,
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
                      ? formatNumber(value, presentation)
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
              <p id={`${id}-hint`}>
                {meta?.description}
                {inner.type === 'array' ? ' Enter one item per line.' : ''} Source:{' '}
                {sources[name] ?? 'unset'}.
              </p>
              {sources[name] === scope && (
                <button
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
        <label htmlFor={`${prefix}-reason`}>Reason</label>
        <textarea
          id={`${prefix}-reason`}
          required
          aria-invalid={error?.name === 'reason'}
          aria-describedby={error?.name === 'reason' ? errorId : undefined}
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            setError(undefined);
            setStatus('');
          }}
        />
        <button type="submit" disabled={!Object.keys(changes).length}>
          Save settings
        </button>
      </fieldset>
      <p role="status">{status}</p>
    </form>
  );
}
