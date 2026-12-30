// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useMutation, useQuery } from '@apollo/client/react';
import { coreLinks, createPlant } from '@northmes/core-contracts';
import { Link, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { v7 as uuidv7 } from 'uuid';
import { ErrorSummary } from '../../../../ui/components/error-summary/index.ts';
import { PageFrame } from '../../../../ui/components/page-frame/index.ts';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { fieldId } from '../../../../ui/lib/field-id.ts';
import { fieldErrorsOf, isForbidden, refusalMessage } from '../../../../ui/lib/graphql-errors.ts';
import { landingPath } from '../../../../ui/lib/landing-link.ts';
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
import { CoreCreatePlant } from './create-plant.graphql.ts';
import { CorePlantTimeZones } from './plant-time-zones.graphql.ts';

export function PlantsScreen() {
  const { companyId = '' } = useParams({ strict: false });
  return <CompanyPlants companyId={companyId} standalone />;
}

export function CompanyPlantsScreen() {
  const companyId = useCompanyId();
  return <CompanyPlants companyId={companyId ?? ''} standalone={false} />;
}

function CompanyPlants({ companyId, standalone }: { companyId: string; standalone: boolean }) {
  const companies = useQuery(CoreCompanies, { fetchPolicy: 'network-only' });
  const company = companies.data?.coreCompanies.find((c) => c.id === companyId);
  const viewer = useQuery(CoreViewer, { variables: { companyId }, skip: !company });
  const allowed = viewer.data?.coreViewer.companyPermissions.includes('core.plant:create');
  const zones = useQuery(CorePlantTimeZones, { variables: { companyId }, skip: !allowed });
  const error = companies.error ?? viewer.error ?? zones.error;
  const loading = companies.loading || viewer.loading || zones.loading;
  const denied = isForbidden(error) || (!error && !loading && (!company || !allowed));
  const title = denied ? 'No access to Plants' : 'Plants';
  return (
    <PageFrame title={title} {...(standalone && company && { titleSection: company.name })}>
      <div className="grid max-w-xl gap-5">
        {standalone && (
          <Link to={landingPath} className="text-link underline">
            Your plants
          </Link>
        )}
        {denied ? (
          <p>Ask a company admin for permission to create plants.</p>
        ) : error ? (
          <div role="alert">
            Could not load plants.{' '}
            <Button onClick={() => window.location.reload()}>Try again</Button>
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
                      to={coreLinks.dashboard({ plant: plant.slug }).href}
                    >
                      {plant.name}
                    </Link>{' '}
                    /{plant.slug}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No plants yet.</p>
            )}
            <CreatePlantForm
              key={company.id}
              companyId={company.id}
              zones={zones.data.corePlantTimeZones}
              refresh={async () => {
                await companies.refetch();
              }}
            />
          </>
        )}
      </div>
    </PageFrame>
  );
}

function CreatePlantForm({
  companyId,
  zones,
  refresh,
}: {
  companyId: string;
  zones: readonly string[];
  refresh: () => Promise<void>;
}) {
  const [id, setId] = useState(() => uuidv7());
  const [saved, setSaved] = useState('');
  const [create] = useMutation(CoreCreatePlant);
  const form = useZodForm(createPlant.fields, {
    defaultValues: { companyId, name: '', slug: '', timeZone: '', productionDayStart: '' },
  });
  const { errors, submitCount, isSubmitting } = form.formState;
  const submit = form.handleSubmit(async (fields) => {
    setSaved('');
    try {
      const { data } = await create({ variables: { input: { id, ...fields } } });
      if (!data) return;
      setSaved(`${data.coreCreatePlant.name} created.`);
    } catch (error) {
      const issues = fieldErrorsOf(error);
      setServerErrors(
        form,
        issues.length
          ? issues
          : [
              {
                path: [],
                message: refusalMessage(error) ?? 'Could not create the plant. Try again.',
              },
            ],
      );
      return;
    }
    setId(uuidv7());
    form.reset();
    try {
      await refresh();
    } catch {
      setSaved('Plant created. Reload to see it.');
    }
  });
  return (
    <form className="grid gap-4 rounded-lg border p-5" onSubmit={submit}>
      <h2 className="text-lg font-semibold">New plant</h2>
      <p role="status">{saved}</p>
      <ErrorSummary
        heading="Could not create the plant"
        errors={summaryErrors(errors)}
        focusKey={submitCount}
      />
      <TextField label="Plant name" required maxLength={80} {...fieldProps(form, 'name')} />
      <TextField
        label="Slug"
        hint="This appears in every plant URL. Use lowercase letters, digits and single hyphens."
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
      <p className="text-sm">
        Check the local time and zone before saving. The plant clock cannot be changed later.
      </p>
      <Button type="submit" disabled={isSubmitting}>
        Create plant
      </Button>
    </form>
  );
}
