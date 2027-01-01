// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useMutation, useQuery } from '@apollo/client/react';
import { coreLinks, createPlant } from '@northmes/core-contracts';
import { Link, useParams } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { v7 as uuidv7 } from 'uuid';
import { ErrorSummary } from '../../../../ui/components/error-summary/index.ts';
import { PageFrame } from '../../../../ui/components/page-frame/index.ts';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { fieldId } from '../../../../ui/lib/field-id.ts';
import {
  fieldErrorsOf,
  hasErrorCode,
  isForbidden,
  refusalMessage,
} from '../../../../ui/lib/graphql-errors.ts';
import { landingPath } from '../../../../ui/lib/landing-link.ts';
import { plantAddress } from '../../../../ui/lib/plant-address.ts';
import { useVisibleAnnouncement } from '../../../../ui/lib/use-visible-announcement.ts';
import {
  fieldProps,
  setServerErrors,
  summaryErrors,
  useZodForm,
} from '../../../../ui/lib/use-zod-form.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import { Field, FieldLabel } from '../../../../ui/primitives/field.tsx';
import { Input } from '../../../../ui/primitives/input.tsx';
import { NativeSelect, NativeSelectOption } from '../../../../ui/primitives/native-select.tsx';
import { CoreCompanies } from '../../companies.graphql.ts';
import { useCompanyId } from '../../use-places.ts';
import { CoreViewer } from '../../viewer.graphql.ts';
import type { CoreCreatePlantInput } from './create-plant.graphql.gen.ts';
import { CoreCreatePlant } from './create-plant.graphql.ts';
import { CorePlantTimeZones } from './plant-time-zones.graphql.ts';

export function PlantsScreen() {
  const { companyId = '' } = useParams({ strict: false });
  return <CompanyPlants key={companyId} companyId={companyId} standalone />;
}

export function CompanyPlantsScreen() {
  const companyId = useCompanyId();
  return <CompanyPlants key={companyId ?? ''} companyId={companyId ?? ''} standalone={false} />;
}

function CompanyPlants({ companyId, standalone }: { companyId: string; standalone: boolean }) {
  const [saved, setSaved] = useState('');
  const [reload, setReload] = useState(false);
  const companies = useQuery(CoreCompanies, { fetchPolicy: 'network-only' });
  async function created(name: string) {
    const message = `${name} created.`;
    setSaved(message);
    announce(message);
    try {
      await companies.refetch();
    } catch {
      setReload(true);
      announce('Reload to see the new plant.');
    }
  }
  const company = companies.data?.coreCompanies.find((c) => c.id === companyId);
  const viewer = useQuery(CoreViewer, { variables: { companyId }, skip: !company });
  const allowed = viewer.data?.coreViewer.companyPermissions.includes('core.plant:create');
  const zones = useQuery(CorePlantTimeZones, { variables: { companyId }, skip: !allowed });
  const error = companies.error ?? viewer.error ?? zones.error;
  const loading = companies.loading || viewer.loading || zones.loading;
  const denied = isForbidden(error) || (!error && !loading && (!company || !allowed));
  const title = denied ? 'No access to Plants' : 'Plants';
  const failure = !reload && !denied && error ? 'Could not load plants.' : undefined;
  useVisibleAnnouncement(failure, 'assertive');
  return (
    <PageFrame title={title} {...(standalone && company && { titleSection: company.name })}>
      <div className="grid max-w-xl gap-5">
        {standalone && (
          <Link to={landingPath} className="text-link underline">
            Your plants
          </Link>
        )}
        {saved && (
          <p>
            {saved}
            {reload && ' Reload to see it.'}
          </p>
        )}
        {reload ? (
          <Button onClick={() => window.location.reload()}>Reload</Button>
        ) : denied ? (
          <p>Ask a company admin for permission to create plants.</p>
        ) : failure ? (
          <div>
            {failure} <Button onClick={() => window.location.reload()}>Try again</Button>
          </div>
        ) : !company || !zones.data || !allowed ? (
          <p aria-busy="true">Loading plants…</p>
        ) : (
          <>
            <h2 className="text-lg font-semibold">{company.name}</h2>
            {company.plants.length ? (
              <ul className="grid gap-2">
                {company.plants.map((plant) => (
                  <li key={plant.id}>
                    <Link
                      className="text-link underline"
                      to={
                        coreLinks.dashboard({ plant: plantAddress(company.slug, plant.slug) }).href
                      }
                    >
                      {plant.name}
                    </Link>{' '}
                    /{plantAddress(company.slug, plant.slug)}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No plants yet.</p>
            )}
            <CreatePlantForm
              companyId={company.id}
              companySlug={company.slug}
              zones={zones.data.corePlantTimeZones}
              clearSaved={() => setSaved('')}
              created={created}
            />
          </>
        )}
      </div>
    </PageFrame>
  );
}

const unconfirmed = 'Creation is unconfirmed. Retry with the same details before making changes.';

function CreatePlantForm({
  companyId,
  companySlug,
  zones,
  clearSaved,
  created,
}: {
  companyId: string;
  companySlug: string;
  zones: readonly string[];
  clearSaved: () => void;
  created: (name: string) => Promise<void>;
}) {
  const [pending, setPending] = useState<CoreCreatePlantInput>();
  const submitting = useRef(false);
  const [create] = useMutation(CoreCreatePlant);
  const form = useZodForm(createPlant.fields, {
    defaultValues: { companyId, name: '', slug: '', timeZone: '', productionDayStart: '' },
  });
  const { errors, submitCount, isSubmitting } = form.formState;
  const submit = form.handleSubmit(async (fields) => {
    const input = pending ?? { id: uuidv7(), ...fields };
    function keepForRetry() {
      setPending(input);
      announce(unconfirmed);
    }
    clearSaved();
    let name: string;
    try {
      const { data } = await create({ variables: { input } });
      if (!data) return keepForRetry();
      name = data.coreCreatePlant.name;
    } catch (error) {
      const message = refusalMessage(error);
      if (!message || hasErrorCode(error, 'core.internal')) return keepForRetry();
      setPending(undefined);
      const issues = fieldErrorsOf(error);
      setServerErrors(form, issues.length ? issues : [{ path: [], message }]);
      return;
    }
    await created(name);
    setPending(undefined);
    form.reset();
  });
  return (
    <form
      className="grid gap-4 rounded-lg border p-5"
      onSubmit={async (event) => {
        event.preventDefault();
        if (submitting.current) return;
        submitting.current = true;
        try {
          await submit(event);
        } finally {
          submitting.current = false;
        }
      }}
    >
      <h2 className="text-lg font-semibold">New plant</h2>
      {pending && <p>{unconfirmed}</p>}
      <ErrorSummary
        heading="Could not create the plant"
        errors={summaryErrors(errors)}
        focusKey={submitCount}
      />
      <fieldset className="grid gap-4" disabled={isSubmitting || !!pending}>
        <TextField label="Plant name" required maxLength={80} {...fieldProps(form, 'name')} />
        <TextField
          label="Slug"
          hint={`The plant address starts with /${companySlug}/. Choose a slug unique in this company. Use lowercase letters, digits and single hyphens.`}
          required
          maxLength={40}
          {...fieldProps(form, 'slug')}
        />
        <Field>
          <FieldLabel htmlFor={fieldId('timeZone')}>Time zone</FieldLabel>
          <NativeSelect id={fieldId('timeZone')} required {...form.register('timeZone')}>
            <NativeSelectOption value="">Choose a time zone</NativeSelectOption>
            {zones.map((zone) => (
              <NativeSelectOption key={zone} value={zone}>
                {zone}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor={fieldId('productionDayStart')}>Production day start</FieldLabel>
          <Input
            type="time"
            required
            id={fieldId('productionDayStart')}
            {...form.register('productionDayStart')}
          />
        </Field>
      </fieldset>
      <p className="text-sm">
        Check the local time and zone before saving. The plant clock cannot be changed later.
      </p>
      <Button type="submit" disabled={isSubmitting}>
        {pending ? 'Retry creation' : 'Create plant'}
      </Button>
    </form>
  );
}
