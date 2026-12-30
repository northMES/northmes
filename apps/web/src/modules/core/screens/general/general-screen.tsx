// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useMutation, useQuery } from '@apollo/client/react';
import { saveDataLanguage } from '@northmes/core-contracts';
import { useEffect, useState } from 'react';
import type { z } from 'zod';
import { ConflictSummary } from '../../../../ui/components/conflict-summary/index.ts';
import { ErrorSummary } from '../../../../ui/components/error-summary/index.ts';
import { FormActions } from '../../../../ui/components/form-actions/index.ts';
import { FormSection } from '../../../../ui/components/form-section/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { SelectField } from '../../../../ui/components/select-field/index.ts';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { TextareaField } from '../../../../ui/components/textarea-field/index.ts';
import { UnsavedChangesGuard } from '../../../../ui/components/unsaved-changes-guard/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { fieldErrorsOf, hasErrorCode, isForbidden } from '../../../../ui/lib/graphql-errors.ts';
import { dataLanguages } from '../../../../ui/lib/languages.ts';
import {
  fieldProps,
  setServerErrors,
  summaryErrors,
  useZodForm,
} from '../../../../ui/lib/use-zod-form.ts';
import { noAccessState } from '../../no-access.tsx';
import { useCompanyId } from '../../use-places.ts';
import { useViewer } from '../../use-viewer.ts';
import {
  CoreDataLanguageSettings,
  type CoreDataLanguageSettingsQuery,
} from './data-language-settings.graphql.ts';
import { CoreSaveDataLanguage } from './save-data-language.graphql.ts';

const permission = saveDataLanguage.permission;
const editable = saveDataLanguage.fields.pick({ dataLanguage: true, reason: true });
const options = [...dataLanguages, { value: 'other', label: 'Other language' }];
type Settings = CoreDataLanguageSettingsQuery['coreDataLanguageSettings'];

function values({ dataLanguage }: Settings) {
  return { dataLanguage: dataLanguage ?? undefined, reason: '' };
}

function isCustom({ dataLanguage }: Settings) {
  return dataLanguage !== null && !dataLanguages.some(({ value }) => value === dataLanguage);
}

function LanguageForm({
  companyId,
  settings,
  reload,
}: {
  companyId: string;
  settings: Settings;
  reload: () => Promise<Settings | undefined>;
}) {
  const form = useZodForm(editable, {
    defaultValues: values(settings),
    // A partial tag such as "fr-" is invalid while typing. Keep focus in the input until submit.
    reValidateMode: 'onSubmit',
  });
  const [baseline, setBaseline] = useState(settings);
  const [custom, setCustom] = useState(() => isCustom(settings));
  const [message, setMessage] = useState('');
  const [conflict, setConflict] = useState(false);
  const [reloading, setReloading] = useState(false);
  const language = {
    ...form.register('dataLanguage', {
      setValueAs: (value: string) => {
        if (custom) return value;
        // A blank custom tag must fail validation. Only Not set clears the language.
        return value === 'other' ? '' : value || undefined;
      },
    }),
    error: form.formState.errors.dataLanguage?.message,
  };
  function reset(saved: Settings) {
    form.reset(values(saved));
    setBaseline(saved);
    setCustom(isCustom(saved));
    setConflict(false);
    setMessage('');
  }
  const { isDirty, isSubmitting, errors, submitCount } = form.formState;
  const [save] = useMutation(CoreSaveDataLanguage, {
    update(cache, { data }) {
      if (!data) return;
      const saved = data.coreSaveDataLanguage;
      cache.writeQuery({
        query: CoreDataLanguageSettings,
        variables: { companyId },
        data: { coreDataLanguageSettings: saved },
      });
    },
  });
  const submit = async ({ dataLanguage, reason }: z.output<typeof editable>) => {
    setMessage('');
    setConflict(false);
    try {
      const { data } = await save({
        variables: {
          input: {
            companyId,
            version: baseline.version,
            dataLanguage: dataLanguage ?? null,
            reason,
          },
        },
      });
      if (!data) return;
      const saved = data.coreSaveDataLanguage;
      reset(saved);
      const confirmation =
        saved.dataLanguage === null ? 'Data language cleared.' : 'Data language saved.';
      setMessage(confirmation);
      announce(confirmation);
    } catch (error) {
      if (hasErrorCode(error, 'core.version_conflict')) {
        setConflict(true);
        return;
      }
      const fieldErrors = fieldErrorsOf(error);
      if (fieldErrors.length) {
        setServerErrors(form, fieldErrors);
        return;
      }
      form.setError('root.server', {
        message: isForbidden(error)
          ? 'You need permission to manage settings at the company.'
          : 'Your entries are kept. Try again.',
      });
    }
  };
  const onReload = async () => {
    setReloading(true);
    const saved = await reload().catch(() => undefined);
    setReloading(false);
    if (!saved) {
      form.setError('root.server', { message: 'Could not reload the data language. Try again.' });
      return;
    }
    reset(saved);
    requestAnimationFrame(() => form.setFocus('dataLanguage'));
  };
  return (
    <form noValidate onSubmit={form.handleSubmit(submit)} className="flex max-w-190 flex-col gap-4">
      {conflict ? (
        <ConflictSummary noun="data language" errors={summaryErrors(errors)} onReload={onReload} />
      ) : (
        <ErrorSummary
          heading="Could not save the data language"
          errors={summaryErrors(errors)}
          focusKey={submitCount}
        />
      )}
      <fieldset disabled={isSubmitting || reloading} className="flex min-w-0 flex-col gap-4">
        <FormSection title="Company">
          <SelectField
            label="Data language"
            options={options}
            placeholder="Not set"
            hint="The language of article names and other master data at every plant. Choose Not set to clear it."
            {...(custom ? {} : language)}
            value={custom ? 'other' : (form.watch('dataLanguage') ?? '')}
            onChange={(event) => {
              const choice = event.target.value;
              setCustom(choice === 'other');
              form.setValue('dataLanguage', choice || undefined, {
                shouldDirty: true,
                shouldValidate: submitCount > 0,
              });
            }}
          />
          {custom && (
            <TextField
              label="Language tag"
              hint="Use a BCP 47 tag, such as zh-Hant-TW."
              {...language}
            />
          )}
          <TextareaField
            label="Reason"
            hint="Why are you changing the data language? Up to 500 characters."
            {...fieldProps(form, 'reason')}
          />
        </FormSection>
        <p>{!isDirty && message}</p>
        <FormActions
          saveLabel="Save company"
          saving={isSubmitting}
          dirty={isDirty}
          onCancel={() => reset(baseline)}
        />
      </fieldset>
      <UnsavedChangesGuard when={isDirty && !isSubmitting} />
    </form>
  );
}

export function GeneralScreen() {
  const viewer = useViewer();
  const companyId = useCompanyId() ?? '';
  const allowed = !!companyId && viewer.canAtCompany(permission);
  const { data, error, refetch, client } = useQuery(CoreDataLanguageSettings, {
    skip: !allowed,
    variables: { companyId },
    fetchPolicy: 'network-only',
  });
  // The shell and the editor share the plant-free client. Keep member reads current after
  // a save or a reload following another administrator's change.
  const language = data?.coreDataLanguageSettings.dataLanguage;
  useEffect(() => {
    if (!allowed || language === undefined) return;
    client.cache.modify({
      id: client.cache.identify({ __typename: 'Company', id: companyId }),
      fields: { dataLanguage: () => language },
    });
  }, [allowed, client, companyId, language]);
  const denied = viewer.loaded && (!allowed || isForbidden(error));
  let state: PageState = { status: 'loading' };
  if (denied) state = noAccessState('General', permission, 'the company', 'a company admin');
  else if (viewer.error)
    state = {
      status: 'error',
      title: 'Could not load permissions',
      error: viewer.error,
      onRetry: viewer.retry,
    };
  else if (data) state = { status: 'ready' };
  else if (error)
    state = {
      status: 'error',
      title: 'Could not load the data language',
      error,
      onRetry: () => refetch(),
    };
  return (
    <PageFrame title={denied ? 'No access to General' : 'General'} state={state}>
      {allowed && data && (
        <LanguageForm
          key={companyId}
          companyId={companyId}
          settings={data.coreDataLanguageSettings}
          reload={async () => (await refetch()).data?.coreDataLanguageSettings}
        />
      )}
    </PageFrame>
  );
}
