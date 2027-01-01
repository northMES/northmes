// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2027 Krister Johansson trading as Flexmatic
import { useMutation } from '@apollo/client/react';
import { renamePlant } from '@northmes/core-contracts';
import { useState } from 'react';
import { ConflictSummary } from '../../../../ui/components/conflict-summary/index.ts';
import { ErrorSummary } from '../../../../ui/components/error-summary/index.ts';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { UnsavedChangesGuard } from '../../../../ui/components/unsaved-changes-guard/index.ts';
import { fieldErrorsOf, hasErrorCode, refusalMessage } from '../../../../ui/lib/graphql-errors.ts';
import {
  fieldProps,
  setServerErrors,
  summaryErrors,
  useZodForm,
} from '../../../../ui/lib/use-zod-form.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import type { PlantOverviewQuery } from './plant-overview.graphql.gen.ts';
import { CoreRenamePlant } from './rename-plant.graphql.ts';

type Plant = PlantOverviewQuery['coreCompanies'][number]['plants'][number];

export function PlantNameForm({ plant }: { plant: Plant }) {
  const [rename] = useMutation(CoreRenamePlant);
  const [conflict, setConflict] = useState(false);
  const [expectedVersion] = useState(plant.version);
  const form = useZodForm(renamePlant.fields, { defaultValues: { name: plant.name } });
  const { isDirty, isSubmitting, errors, submitCount } = form.formState;
  const submit = form.handleSubmit(async ({ name }) => {
    try {
      const { data } = await rename({
        variables: { input: { id: plant.id, expectedVersion, name } },
      });
      if (data) {
        // The shell reads its directory through a separate client.
        form.reset({ name: data.coreRenamePlant.name });
        window.location.reload();
        return;
      }
      setServerErrors(form, [{ path: [], message: 'Reload to check whether the name was saved.' }]);
    } catch (error) {
      if (hasErrorCode(error, 'core.version_conflict')) {
        setConflict(true);
        return;
      }
      const issues = fieldErrorsOf(error);
      setServerErrors(
        form,
        issues.length
          ? issues
          : [
              {
                path: [],
                message: refusalMessage(error) ?? 'Reload to check whether the name was saved.',
              },
            ],
      );
    }
  });
  return (
    <form className="grid gap-3" noValidate onSubmit={submit}>
      <UnsavedChangesGuard when={isDirty && !isSubmitting && !conflict} />
      {conflict ? (
        <ConflictSummary noun="plant" errors={[]} onReload={async () => window.location.reload()} />
      ) : (
        <ErrorSummary
          heading="Could not rename the plant"
          errors={summaryErrors(errors)}
          focusKey={submitCount}
        />
      )}
      <TextField
        label="Plant name"
        required
        maxLength={80}
        disabled={isSubmitting}
        hint="Changing the name keeps the same plant address."
        {...fieldProps(form, 'name')}
      />
      <Button
        className="justify-self-start"
        type="submit"
        loading={isSubmitting}
        disabled={!isDirty || conflict}
      >
        Save plant name
      </Button>
    </form>
  );
}
