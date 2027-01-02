// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  planningDefaults,
  planningSettings,
  resolvePlanningSettings,
  saveSettings,
} from '@northmes/planning-contracts';
import { type SettingsEditor, SettingsForm } from '@northmes/ui';
import { useShell } from '@northmes/web-sdk';
import { Lock } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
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
import { useVisibleAnnouncement } from '../../../../ui/lib/use-visible-announcement.ts';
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
import { usePlanningSearch } from '../../use-planning-search.ts';
import { usePlanningSnapshot } from '../../use-planning-snapshot.ts';
import { BoardFieldsListCard, type BoardFieldsListText } from './board-fields-list-card.tsx';
import { BoardFieldsPreview } from './board-fields-preview.tsx';
import {
  type BoardSettings,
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
  readonly snapshot: GanttSnapshot | undefined;
  readonly plant: string;
  readonly initial: BoardSettings;
  readonly api: ReturnType<typeof useBoardSettings> | undefined;
}) {
  const store = useBoardFieldsStore();
  const [saved, setSaved] = useState(initial);
  const { company } = saved;
  const { values: inherited, sources } = resolvePlanningSettings(company, {});
  const [reloading, setReloading] = useState(false);
  const [failure, setFailure] = useState('');
  const [conflict, setConflict] = useState(false);
  const [status, setStatus] = useState('');
  const example = api ? undefined : snapshot;
  const catalog = useMemo(() => boardFieldCatalog(example), [example]);
  const optionOf = (id: string) => boardFieldOption(id, catalog);
  const plantName =
    api || !snapshot
      ? plant
      : (snapshot.plants?.find((each) => each.slug === localPlantSlug(plant))?.name ?? plant);
  function reset(next: BoardSettings) {
    setSaved(next);
    setFailure('');
    setStatus('');
  }
  async function reload(editor: SettingsEditor) {
    if (!api || reloading || editor.busy) return;
    setReloading(true);
    try {
      reset(await api.reload());
      editor.reset();
      setConflict(false);
      announce('Board fields reloaded.');
      document.querySelector<HTMLElement>('main h1')?.focus();
    } catch {
      const message = 'Could not reload board fields. Your changes are kept. Try again.';
      setFailure(message);
      announce(message);
    } finally {
      setReloading(false);
    }
  }
  async function save(editor: SettingsEditor, own: OwnLists) {
    if (!editor.changed || editor.busy || reloading || conflict) return;
    setStatus('');
    setFailure('');
    if (api) {
      await editor.submit();
      return;
    }
    store.save(plant, own);
    editor.reset();
    editor.setReason(editor.reason);
    setSaved({ ...saved, own, version: saved.version + 1 });
    setStatus('Board fields saved.');
  }
  return (
    <SettingsForm
      settingsKey="planning.settings"
      scope="plant"
      scopeKey={plant}
      definition={planningSettings}
      command={saveSettings}
      defaults={planningDefaults}
      company={company}
      plant={{
        ...(saved.own.block && { boardBlockFields: [...saved.own.block] }),
        ...(saved.own.hover && { boardHoverFields: [...saved.own.hover] }),
      }}
      version={saved.version}
      companyVersion={saved.companyVersion}
      save={async (input) => {
        if (!api) throw new Error('Preview changes stay local');
        const next = await api.save(input);
        reset(next);
        setStatus('Board fields saved.');
        return next.version;
      }}
      onSaveError={(error) => {
        if (hasErrorCode(error, 'core.version_conflict')) setConflict(true);
        else
          setFailure(
            isForbidden(error)
              ? 'You cannot change board fields at this plant.'
              : 'Could not save board fields. Your changes are kept. Try again.',
          );
      }}
    >
      {(editor) => {
        const { reason, changed: dirty, busy, error } = editor;
        const own: OwnLists = {
          block: (editor.own.boardBlockFields as string[] | undefined) ?? null,
          hover: (editor.own.boardHoverFields as string[] | undefined) ?? null,
        };
        const message =
          failure ||
          (error && error.field !== 'reason'
            ? error.field === 'changes'
              ? 'The changes exceed 4096 characters. Remove fields or save one list at a time.'
              : error.message
            : undefined);
        const errors = message ? [{ message }] : [];
        const available = (id: string) =>
          !catalog.plant || catalog.core.some((field) => field.id === id);
        const shown: BoardFieldLists = {
          block: (own.block ?? inherited.boardBlockFields).filter(available),
          hover: (own.hover ?? inherited.boardHoverFields).filter(available),
        };
        const setCount = [own.block, own.hover].filter((list) => list !== null).length;
        return (
          <form
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void save(editor, own);
            }}
          >
            <UnsavedChangesGuard when={dirty || Boolean(api && reason)} />
            {conflict ? (
              <ConflictSummary
                noun="board field list"
                errors={errors}
                onReload={() => reload(editor)}
              />
            ) : (
              <ErrorSummary heading="Board fields not saved" errors={errors} />
            )}
            <p className="max-w-[55rem] text-sm text-muted-foreground">
              {setCount === 0
                ? sources.boardBlockFields !== sources.boardHoverFields
                  ? 'One list uses the company value and the other uses its default.'
                  : sources.boardBlockFields === 'company'
                    ? 'Both lists use the company value.'
                    : 'Both lists use their defaults.'
                : `${setCount} ${setCount === 1 ? 'list is' : 'lists are'} set for ${plantName}.`}{' '}
              A changed list applies to the board and Gantt after you save.
            </p>
            <p className="text-xs text-muted-foreground">
              {api
                ? 'Plant orders do not supply customer, CustomData or module fields yet. Saved entries stay in the lists but are skipped on the plan.'
                : `Showing fixture ${snapshot?.fixture}. Example changes last until you reload this tab.`}
            </p>
            <fieldset disabled={busy || reloading} className="flex min-w-0 flex-col gap-4">
              <BoardFieldsListCard
                text={blockText}
                plantName={plantName}
                inheritedIds={inherited.boardBlockFields}
                fromCompany={sources.boardBlockFields === 'company'}
                ownIds={own.block}
                optionOf={optionOf}
                catalog={catalog}
                onChange={(block) => editor.change('boardBlockFields', block)}
              />
              <BoardFieldsListCard
                text={hoverText}
                plantName={plantName}
                inheritedIds={inherited.boardHoverFields}
                fromCompany={sources.boardHoverFields === 'company'}
                ownIds={own.hover}
                optionOf={optionOf}
                catalog={catalog}
                onChange={(hover) => editor.change('boardHoverFields', hover)}
              />
              {snapshot ? (
                <BoardFieldsPreview snapshot={snapshot} lists={shown} saved={!dirty} />
              ) : (
                <FormSection title="Preview">
                  <dl>
                    <dt>Block fields</dt>
                    <dd>{shown.block.map((id) => optionOf(id).label).join(', ') || 'None'}</dd>
                    <dt>Hover fields</dt>
                    <dd>{shown.hover.map((id) => optionOf(id).label).join(', ') || 'None'}</dd>
                  </dl>
                </FormSection>
              )}
              <FormSection title="Reason for change">
                <BoardReason editor={editor} optional={!api} />
              </FormSection>
              <SaveStatus message={dirty ? '' : status} />
              {!conflict && (
                <FormActions
                  saveLabel="Save board fields"
                  saving={busy}
                  onCancel={() => {
                    if (busy || reloading) return;
                    editor.reset();
                    reset(saved);
                  }}
                  dirty={dirty}
                  note="Nothing moves on the plan; only what blocks and hover cards show changes."
                />
              )}
            </fieldset>
          </form>
        );
      }}
    </SettingsForm>
  );
}

function SaveStatus({ message }: { message: string }) {
  useVisibleAnnouncement(message);
  return <p className="text-sm text-muted-foreground">{message}</p>;
}

function BoardReason({ editor, optional }: { editor: SettingsEditor; optional: boolean }) {
  const input = useRef<HTMLTextAreaElement>(null);
  const { reason, error, busy } = editor;
  useEffect(() => {
    if (error?.field === 'reason' && !busy) input.current?.focus();
  }, [error, busy]);
  return (
    <TextareaField
      ref={input}
      label="Reason"
      optional={optional}
      error={
        error?.field === 'reason'
          ? reason.trim()
            ? 'Enter a reason of up to 500 characters.'
            : 'Enter a reason for the change.'
          : undefined
      }
      maxLength={500}
      value={reason}
      onChange={(event) => editor.setReason(event.target.value)}
      hint="Do not enter personal data. Up to 500 characters."
    />
  );
}

export function BoardFieldsScreen() {
  const { plant } = useShell();
  const { preview } = boardFieldsSearch(usePlanningSearch());
  const fixture = useBoardFieldsPreview();
  return preview || fixture ? <PreviewFields key={plant} /> : <PersistedFields key={plant} />;
}

function PreviewFields() {
  const example = usePlanningSnapshot();
  return <FieldsPage example={example} />;
}

function PersistedFields() {
  const api = useBoardSettings();
  return <FieldsPage api={api} />;
}

function FieldsPage({
  api,
  example,
}: {
  readonly api?: ReturnType<typeof useBoardSettings>;
  readonly example?: ReturnType<typeof usePlanningSnapshot>;
}) {
  const { plant } = useShell();
  const search = boardFieldsSearch(usePlanningSearch());
  const snapshot = example?.snapshot;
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
    (snapshot === undefined && example?.error !== undefined)
  ) {
    state = {
      status: 'error',
      title: 'Could not load the board fields',
      error: api?.query.error ?? example?.error ?? new Error('Previewed failure'),
      onRetry: async () => (api ? api.query.refetch() : example?.retry()),
    };
  } else if (preview === 'loading' || (api ? !api.query.data : !snapshot)) {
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
      {state.status === 'ready' && (
        <BoardFieldsForm
          // A changed preview starts the form again. Save keeps the form mounted.
          key={preview ?? 'saved'}
          snapshot={snapshot}
          plant={plant}
          api={api}
          initial={
            api?.query.data
              ? boardSettings(api.query.data.planningSettings)
              : {
                  company: {
                    boardBlockFields: [...company.block],
                    boardHoverFields: [...company.hover],
                  },
                  own: saved,
                  version: 0,
                  companyVersion: 0,
                }
          }
        />
      )}
    </PageFrame>
  );
}
