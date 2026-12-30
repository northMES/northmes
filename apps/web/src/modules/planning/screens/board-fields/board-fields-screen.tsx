// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import { saveSettings } from '@northmes/planning-contracts';
import { useShell } from '@northmes/web-sdk';
import { useSearch } from '@tanstack/react-router';
import { Lock } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { ConflictSummary } from '../../../../ui/components/conflict-summary/index.ts';
import { ErrorSummary } from '../../../../ui/components/error-summary/index.ts';
import { FormActions } from '../../../../ui/components/form-actions/index.ts';
import { FormSection } from '../../../../ui/components/form-section/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { TextareaField } from '../../../../ui/components/textarea-field/index.ts';
import { UnsavedChangesGuard } from '../../../../ui/components/unsaved-changes-guard/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { hasErrorCode, isForbidden } from '../../../../ui/lib/graphql-errors.ts';
import { localPlantSlug } from '../../../../ui/lib/plant-address.ts';
import { Skeleton } from '../../../../ui/primitives/skeleton.tsx';
import {
  type BoardFieldLists,
  boardFieldCatalog,
  boardFieldOption,
  maxBlockFields,
} from '../../board-fields.ts';
import { boardFieldsSearch } from '../../board-fields-search.ts';
import {
  useBoardFieldSettings,
  useBoardFieldsPreview,
  useBoardFieldsStore,
} from '../../board-fields-store.ts';
import type { GanttSnapshot } from '../../gantt-data.ts';
import { usePlanningSnapshot } from '../../use-planning-snapshot.ts';
import { BoardFieldsListCard, type BoardFieldsListText } from './board-fields-list-card.tsx';
import { BoardFieldsPreview } from './board-fields-preview.tsx';
import {
  type BoardSettings,
  boardChanges,
  boardSettings,
  type OwnLists,
  useBoardSettings,
} from './use-board-settings.ts';

const blockText: BoardFieldsListText = {
  label: 'Block fields',
  settingKey: 'boardBlockFields',
  description: `Choose up to ${maxBlockFields} fields after the job number. Full blocks show them on one line. Compact blocks show the first field. Narrow bars show the label beside the bar when space permits.`,
  defaultText: 'Article, Quantity, End',
  effect:
    'The board and Gantt show these fields on job order blocks. A module field appears at the trailing edge.',
  addLabel: 'Add block field',
  emptyTitle: 'No block fields',
  emptyText: 'Blocks show the job number and the state markers only.',
  limit: maxBlockFields,
};

const hoverText: BoardFieldsListText = {
  label: 'Hover fields',
  settingKey: 'boardHoverFields',
  description:
    'Choose the fields and their order on the hover card. The Gantt adds analysis after these fields.',
  defaultText:
    'Operation, Article, Quantity, Setup start, End, Machine, Order deadline, Status, Customer',
  effect:
    'The board and Gantt show the card on hover and keyboard focus. Details includes the same fields.',
  addLabel: 'Add hover fields',
  emptyTitle: 'No hover fields',
  emptyText:
    'The board keeps the title, state badges and any reservation holder. The Gantt keeps its analysis.',
};

/** The form of a loaded page: both list cards, the preview, the reason and the Save bar. */
function BoardFieldsForm({
  snapshot,
  plant,
  initial,
  api,
}: {
  readonly snapshot: GanttSnapshot;
  readonly plant: string;
  readonly initial: BoardSettings;
  readonly api: ReturnType<typeof useBoardSettings> | undefined;
}) {
  const store = useBoardFieldsStore();
  const [saved, setSaved] = useState(initial);
  const { company } = saved;
  const [own, setOwn] = useState<OwnLists>(initial.own);
  const [pending, setPending] = useState<'save' | 'reload'>();
  const [failure, setFailure] = useState('');
  const [conflict, setConflict] = useState(false);
  const [reasonError, setReasonError] = useState('');
  const reasonInput = useRef<HTMLTextAreaElement>(null);
  const [status, setStatus] = useState('');
  const [reason, setReason] = useState('');
  const example = api ? undefined : snapshot;
  const catalog = useMemo(() => boardFieldCatalog(example), [example]);
  const optionOf = (id: string) => boardFieldOption(id, catalog);
  const plantName = api
    ? plant
    : (snapshot.plants?.find((each) => each.slug === localPlantSlug(plant))?.name ?? plant);
  const changes = boardChanges(saved.own, own);
  const dirty = changes !== undefined;
  function reset(next: BoardSettings) {
    setSaved(next);
    setOwn(next.own);
    setReason('');
    setConflict(false);
    setFailure('');
    setReasonError('');
    setStatus('');
  }
  async function reload() {
    if (!api || pending) return;
    setPending('reload');
    try {
      reset(await api.reload());
      announce('Board fields reloaded.');
      document.querySelector<HTMLElement>('main h1')?.focus();
    } catch {
      const message = 'Could not reload board fields. Your changes are kept. Try again.';
      setFailure(message);
      announce(message);
    } finally {
      setPending(undefined);
    }
  }
  async function save() {
    if (!dirty || pending) return;
    setStatus('');
    setFailure('');
    if (api && !reason.trim()) {
      setReasonError('Enter a reason for the change.');
      reasonInput.current?.focus();
      return;
    }
    setReasonError('');
    if (!api) {
      store.save(plant, own);
      setSaved({ ...saved, own });
    } else {
      if (!saveSettings.fields.shape.changes.safeParse(changes).success) {
        setFailure('The changes exceed 4096 characters. Remove fields or save one list at a time.');
        return;
      }
      setPending('save');
      try {
        reset(await api.save(saved.version, changes, reason.trim()));
      } catch (error) {
        if (hasErrorCode(error, 'core.version_conflict')) setConflict(true);
        else
          setFailure(
            isForbidden(error)
              ? 'You cannot change board fields at this plant.'
              : 'Could not save board fields. Your changes are kept. Try again.',
          );
        return;
      } finally {
        setPending(undefined);
      }
    }
    setStatus('Board fields saved.');
  }
  const errors = failure ? [{ message: failure }] : [];
  // The sample job illustrates layout only. It must not supply unavailable plant values.
  const available = (id: string) => !catalog.plant || catalog.core.some((field) => field.id === id);
  const shown: BoardFieldLists = {
    block: (own.block ?? company.block).filter(available),
    hover: (own.hover ?? company.hover).filter(available),
  };
  const setCount = [own.block, own.hover].filter((list) => list !== null).length;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <UnsavedChangesGuard when={dirty || Boolean(api && reason)} />
      {conflict ? (
        <ConflictSummary noun="board field list" errors={errors} onReload={reload} />
      ) : (
        <ErrorSummary heading="Board fields not saved" errors={errors} />
      )}
      <p className="max-w-[55rem] text-sm text-muted-foreground">
        {plantName} takes each list from the company unless you set it here.{' '}
        {setCount === 0
          ? 'Both lists use the company value.'
          : `${setCount} ${setCount === 1 ? 'list is' : 'lists are'} set for ${plantName}.`}{' '}
        A changed list applies to the board and Gantt after you save.
      </p>
      <p className="text-xs text-muted-foreground">
        {api
          ? 'The preview uses a sample job. Plant orders do not supply customer, priority, CustomData or module fields yet. Saved entries stay in the lists but are skipped on the plan.'
          : `Showing fixture ${snapshot.fixture}. Example changes last until you reload this tab.`}
      </p>
      <fieldset disabled={Boolean(pending)} className="flex min-w-0 flex-col gap-4">
        <BoardFieldsListCard
          text={blockText}
          plantName={plantName}
          companyIds={company.block}
          ownIds={own.block}
          optionOf={optionOf}
          catalog={catalog}
          onChange={(block) => setOwn((current) => ({ ...current, block }))}
        />
        <BoardFieldsListCard
          text={hoverText}
          plantName={plantName}
          companyIds={company.hover}
          ownIds={own.hover}
          optionOf={optionOf}
          catalog={catalog}
          onChange={(hover) => setOwn((current) => ({ ...current, hover }))}
        />
        <BoardFieldsPreview snapshot={snapshot} lists={shown} saved={!dirty} />
        <FormSection title="Reason for change">
          <TextareaField
            ref={reasonInput}
            label="Reason"
            optional={!api}
            error={reasonError || undefined}
            maxLength={500}
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              if (event.target.value.trim()) setReasonError('');
            }}
            hint="Do not enter personal data. Up to 500 characters."
          />
        </FormSection>
        <p role="status" className="text-sm text-muted-foreground">
          {!dirty && status}
        </p>
        <FormActions
          saveLabel="Save board fields"
          saving={pending === 'save'}
          onCancel={() => reset(saved)}
          dirty={dirty}
          note="Nothing moves on the plan; only what blocks and hover cards show changes."
        />
      </fieldset>
    </form>
  );
}

export function BoardFieldsScreen() {
  const { plant } = useShell();
  const { preview } = boardFieldsSearch(useSearch({ strict: false }));
  const fixture = useBoardFieldsPreview();
  return preview || fixture ? <FieldsPage key={plant} /> : <PersistedFields key={plant} />;
}

function PersistedFields() {
  const api = useBoardSettings();
  return <FieldsPage api={api} />;
}

function FieldsPage({ api }: { readonly api?: ReturnType<typeof useBoardSettings> }) {
  const { plant } = useShell();
  const search = boardFieldsSearch(useSearch({ strict: false }));
  const { snapshot, error, retry } = usePlanningSnapshot();
  const settings = useBoardFieldSettings();
  const { preview } = search;
  const company = settings.company;
  const savedOwn = settings.plants[plant];
  const saved: OwnLists =
    preview === 'empty'
      ? { block: [], hover: [] }
      : { block: savedOwn?.block ?? null, hover: savedOwn?.hover ?? null };

  let state: PageState = { status: 'ready' };
  if (preview === 'forbidden' || isForbidden(api?.query.error)) {
    state = {
      status: 'empty',
      icon: Lock,
      title: 'You need the permission to change board fields at this plant',
      description:
        'Board fields are planning settings. Ask your plant admin for a role that can change the plant settings.',
    };
  } else if (
    preview === 'error' ||
    api?.query.error ||
    (snapshot === undefined && error !== undefined)
  ) {
    state = {
      status: 'error',
      title: 'Could not load the board fields',
      error: api?.query.error ?? error ?? new Error('Previewed failure'),
      onRetry: api?.query.error ? () => api.query.refetch() : retry,
    };
  } else if (preview === 'loading' || snapshot === undefined || (api && !api.query.data)) {
    state = { status: 'loading' };
  }
  return (
    <PageFrame title="Board fields" state={state}>
      {state.status === 'loading' && (
        <div className="grid gap-4">
          <Skeleton className="h-40 rounded-xl" />
          <Skeleton className="h-72 rounded-xl" />
          <p className="text-sm text-muted-foreground">Loading the board fields</p>
        </div>
      )}
      {state.status === 'ready' && snapshot !== undefined && (
        <BoardFieldsForm
          // A changed preview starts the form again. Save keeps the form mounted.
          key={preview ?? 'saved'}
          snapshot={snapshot}
          plant={plant}
          api={api}
          initial={
            api?.query.data
              ? boardSettings(api.query.data.planningSettings)
              : { company, own: saved, version: 0 }
          }
        />
      )}
    </PageFrame>
  );
}
