// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  formatNumber,
  formatPlantDate,
  formatPlantDateTime,
  formatPlantTime,
  type Presentation,
  parseNumber,
} from '@northmes/contracts/format';
import { usePresentation } from '@northmes/ui';
import { useShell } from '@northmes/web-sdk';
import { useSearch } from '@tanstack/react-router';
import { Lock } from 'lucide-react';
import { useContext, useState } from 'react';
import { ConflictSummary } from '../../../../ui/components/conflict-summary/index.ts';
import { ErrorSummary } from '../../../../ui/components/error-summary/index.ts';
import { FormActions } from '../../../../ui/components/form-actions/index.ts';
import { FormSection } from '../../../../ui/components/form-section/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { TextareaField } from '../../../../ui/components/textarea-field/index.ts';
import { UnsavedChangesGuard } from '../../../../ui/components/unsaved-changes-guard/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { fieldId } from '../../../../ui/lib/field-id.ts';
import { hasErrorCode, isForbidden, refusalMessage } from '../../../../ui/lib/graphql-errors.ts';
import { localPlantSlug } from '../../../../ui/lib/plant-address.ts';
import { PlantFormatsPending } from '../../../../ui/lib/plant-formats-pending.ts';
import { Skeleton } from '../../../../ui/primitives/skeleton.tsx';
import type { GanttSnapshot } from '../../gantt-data.ts';
import {
  type EffectivePlanningRules,
  effectivePlanningRules,
  type PlanningRuleDefinition,
  type PlanningRuleKey,
  type PlanningRuleValues,
  planningRuleDefinitions,
} from '../../planning-rules.ts';
import { planningRulesSearch } from '../../planning-rules-search.ts';
import {
  type PlanningRulesChange,
  usePlanningRuleSettings,
  usePlanningRules,
  usePlanningRulesPreview,
  usePlanningRulesStore,
} from '../../planning-rules-store.ts';
import { usePlanningSnapshot } from '../../use-planning-snapshot.ts';
import { PlanningRuleCard, type RuleDraft } from './planning-rule-card.tsx';
import { formSettings, usePlanningSettings } from './use-planning-settings.ts';

type Drafts = Readonly<Record<PlanningRuleKey, RuleDraft>>;
type RuleValue = string | number | boolean;

const hour = 3_600_000;

/** A rule's value in words: an option's label, a number with its unit, or No value. */
function valueText(
  rule: PlanningRuleDefinition,
  value: RuleValue | undefined,
  formats: Presentation,
): string {
  if (value === undefined) return 'No value';
  if (rule.kind === 'choice') {
    return rule.options?.find((option) => option.value === value)?.label ?? String(value);
  }
  const shown =
    typeof value === 'number'
      ? formatNumber(value / (rule.scale ?? 1), formats, { decimals: 20 })
      : value;
  return rule.unit === undefined ? String(shown) : `${shown} ${rule.unit}`;
}

/** The value a plant takes when it does not set its own: the company's, else the recorded default. */
function inheritedValue(rule: PlanningRuleDefinition, company: PlanningRuleValues) {
  return (company[rule.key] as RuleValue | undefined) ?? rule.defaultValue;
}

/**
 * The form's start: the plant's own value where it sets one, else the company's or the recorded
 * default. A rule with neither starts on the plant's own value, which then needs one.
 */
function draftsOf(
  rules: EffectivePlanningRules,
  allowUnset: boolean,
  formats: Presentation,
): Drafts {
  return Object.fromEntries(
    planningRuleDefinitions.map((rule) => {
      const { value, from } = rules[rule.key];
      const shown =
        typeof value === 'number'
          ? formatNumber(value / (rule.scale ?? 1), formats, { decimals: 20 })
          : value;
      return [
        rule.key,
        {
          choice: from === 'plant' || (!allowUnset && from === undefined) ? 'own' : 'company',
          text: shown === undefined ? '' : String(shown),
        },
      ];
    }),
  ) as unknown as Drafts;
}

/** An own value as typed, parsed for its rule; undefined when it does not parse or is out of range. */
function parsedValue(
  rule: PlanningRuleDefinition,
  text: string,
  formats: Presentation,
): RuleValue | undefined {
  if (rule.kind === 'choice') {
    if (text === 'true') return true;
    if (text === 'false') return false;
    return rule.options?.some((option) => String(option.value) === text) ? text : undefined;
  }
  let number: number;
  try {
    number = parseNumber(text.trim(), formats);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return undefined;
  }
  if (number < 0) return undefined;
  if (rule.max !== undefined && number > rule.max) return undefined;
  switch (rule.key) {
    case 'planningFactor':
      return number > 0 && number <= 2 ? number : undefined;
    case 'softLockIdleExpiry':
      return Number.isInteger(number) && number >= 1 ? number * (rule.scale ?? 1) : undefined;
    default:
      return number;
  }
}

/** What a rule needs when its own value does not parse (#766, PS4). */
const valueErrors: Partial<Record<PlanningRuleKey, string>> = {
  planningFactor: 'Enter a planning factor greater than 0 and at most 2.',
  frozenHours:
    'Enter the frozen window in hours, from 0 to 720. No default is recorded, so the plant needs a value.',
  softLockIdleExpiry: 'Enter the lock expiry in whole minutes, from 1 to 1440.',
};

/**
 * The values the form stands for: the own value where it is chosen and parses, else the company's
 * or the recorded default.
 */
function formValues(drafts: Drafts, company: PlanningRuleValues, formats: Presentation) {
  const values: Partial<Record<PlanningRuleKey, RuleValue>> = {};
  for (const rule of planningRuleDefinitions) {
    const draft = drafts[rule.key];
    const value =
      draft.choice === 'own'
        ? parsedValue(rule, draft.text, formats)
        : inheritedValue(rule, company);
    if (value !== undefined) values[rule.key] = value;
  }
  return values;
}

/** What each rule does on the G1 plan, for the values in the form (PS1). */
function effectOf(
  key: PlanningRuleKey,
  values: Partial<Record<PlanningRuleKey, RuleValue>>,
  snapshot: GanttSnapshot,
  plantName: string,
): string {
  const zone = snapshot.plant.timeZone;
  switch (key) {
    case 'toolOverridesCycleTime':
      return 'The mock plan uses fixed cycle times.';
    case 'planningFactorSource':
      return values.planningFactorSource === 'none'
        ? `At ${plantName} a 45 s cycle plans as 45 s. With an OEE target of 0.75 it would plan as 60 s. The mock plan's durations are fixed, so the Gantt does not change.`
        : values.planningFactorSource === 'factor'
          ? `Run time is divided by the planning factor. The mock plan's durations are fixed, so the Gantt does not change.`
          : `A 45 s cycle at an OEE target of 0.75 plans as 60 s. The mock plan's durations are fixed, so the Gantt does not change.`;
    case 'planningFactor': {
      const factor = values.planningFactor;
      return typeof factor === 'number'
        ? `A 45 s cycle plans as ${Math.round((45 / factor) * 100) / 100} s.`
        : 'A factor of 0.8 would plan a 45 s cycle as 56.25 s.';
    }
    case 'frozenHours': {
      const hours = values.frozenHours;
      if (typeof hours !== 'number') return 'Without a value autoplan cannot run at this plant.';
      if (hours === 0)
        return 'No frozen window: autoplan may move any job order that has not started.';
      return `On the Gantt the frozen window runs from now, ${formatPlantDateTime(snapshot.nowMs, zone)}, to ${formatPlantDateTime(snapshot.nowMs + hours * hour, zone)}.`;
    }
    case 'leadTimeBasis':
      return values.leadTimeBasis === 'working'
        ? 'A 1 h lead time after an operation that ends at 14:30 waits for the next open time: it ends at 06:30 the next working day. The Gantt checks each link against it.'
        : 'A 1 h lead time after an operation that ends at 14:30 ends at 15:30, also after the shift. The Gantt checks each link against it.';
    case 'retoolOverlapsLeadTime':
      return values.retoolOverlapsLeadTime === false
        ? "On the Gantt a link breaks when the next operation's setup starts before the lead time ends."
        : 'On the Gantt a link breaks when the next run starts before the lead time ends; the setup may run during the lead time.';
    case 'deadlineRule': {
      const order = snapshot.productionOrders[0];
      if (order?.deadlineMs === undefined)
        return 'Orders whose deadline has a date only take this time.';
      const date = formatPlantDate(order.deadlineMs, zone);
      return values.deadlineRule === 'startOfDay'
        ? `A deadline date of ${date} becomes ${date} 00:00 on the Gantt.`
        : `A deadline date of ${date} becomes ${date} ${snapshot.settings.shiftEndForDeadline}, the end of shift in calendar ${snapshot.calendar.name}, on the Gantt.`;
    }
    case 'softLockIdleExpiry': {
      const seconds = values.softLockIdleExpiry;
      return typeof seconds === 'number'
        ? `A lock taken at ${formatPlantTime(snapshot.nowMs, zone)} ends at ${formatPlantTime(snapshot.nowMs + seconds * 1000, zone)} unless the planner moves a job order of the order or extends the lock. The mock data holds no locks, so the value is kept only.`
        : 'Without a value the plant cannot open.';
    }
    case 'countPurchaseRequisitions':
      return 'The material warning names the shortfall and the movement that causes it. The mock data has no material warning yet, so the value is kept only.';
  }
}

/** The form of a loaded page: every rule, the reason and the Save bar. */
function PlanningRulesForm({
  snapshot,
  plant,
  initial,
  api,
}: {
  readonly snapshot?: GanttSnapshot;
  readonly plant: string;
  readonly initial: ReturnType<typeof formSettings>;
  readonly api?: Pick<ReturnType<typeof usePlanningSettings>, 'save' | 'reload'>;
}) {
  const store = usePlanningRulesStore();
  const [saved, setSaved] = useState(initial);
  const { company } = saved;
  const presentation = usePresentation();
  const [formats, setFormats] = useState(presentation);
  const savedDrafts = draftsOf(saved.rules, Boolean(api), formats);
  const [drafts, setDrafts] = useState<Drafts>(savedDrafts);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [failure, setFailure] = useState('');
  const [reasonError, setReasonError] = useState('');
  const [errors, setErrors] = useState<Partial<Record<PlanningRuleKey, string>>>({});
  const [submits, setSubmits] = useState(0);
  const [status, setStatus] = useState('');
  const [reason, setReason] = useState('');
  const plantName =
    snapshot?.plants?.find((each) => each.slug === localPlantSlug(plant))?.name ?? plant;
  const values = formValues(drafts, company, formats);
  const factorUsed = values.planningFactorSource === 'factor';
  const needsOwnFactor = Boolean(api && factorUsed && company.planningFactor === undefined);
  const dirty = JSON.stringify(drafts) !== JSON.stringify(savedDrafts) || reason !== '';
  /** Whether a rule takes a value at the plant: the planning factor only with one factor. */
  const applies = (key: PlanningRuleKey) => key !== 'planningFactor' || factorUsed;
  const ownCount = planningRuleDefinitions.filter(
    (rule) =>
      drafts[rule.key].choice === 'own' && values[rule.key] !== undefined && applies(rule.key),
  ).length;

  function reset(next: typeof saved) {
    setSaved(next);
    setFormats(presentation);
    setDrafts(draftsOf(next.rules, Boolean(api), presentation));
    setErrors({});
    setReason('');
    setReasonError('');
    setFailure('');
    setConflict(false);
    setStatus('');
  }

  async function reload() {
    if (!api || saving) return;
    setSaving(true);
    try {
      reset(await api.reload());
      announce('Planning rules reloaded.');
      document.querySelector<HTMLElement>('main h1')?.focus();
    } catch {
      const message = 'Could not reload the planning rules. Your entries are kept. Try again.';
      setFailure(message);
      announce(message);
    } finally {
      setSaving(false);
    }
  }

  const save = async () => {
    if (saving) return;
    setFailure('');
    setStatus('');
    setConflict(false);
    const found: Partial<Record<PlanningRuleKey, string>> = {};
    const change: Record<string, RuleValue | null> = {};
    for (const rule of planningRuleDefinitions) {
      const draft = drafts[rule.key];
      const previous = savedDrafts[rule.key];
      if (draft.choice === 'company') {
        if (!api || previous.choice === 'own') change[rule.key] = null;
        continue;
      }
      if (api && previous.choice === 'own' && draft.text === previous.text) continue;
      const value = parsedValue(rule, draft.text, formats);
      if (
        api &&
        previous.choice === 'own' &&
        value !== undefined &&
        value === parsedValue(rule, previous.text, formats)
      )
        continue;
      // A rule the plant does not use keeps its own value, as the page says, when it has one.
      if (!applies(rule.key)) {
        if (!api && value !== undefined) change[rule.key] = value;
        continue;
      }
      if (value === undefined)
        found[rule.key] = valueErrors[rule.key] ?? `Choose a value for ${rule.label}.`;
      else change[rule.key] = value;
    }
    setErrors(found);
    setSubmits((count) => count + 1);
    const missingReason = api && !reason.trim();
    setReasonError(missingReason ? 'Enter a reason for changing planning rules.' : '');
    if (Object.keys(found).length > 0 || missingReason) {
      return;
    }
    if (api && !Object.keys(change).length) {
      setFailure('Change a planning rule before saving.');
      return;
    }
    setSaving(true);
    try {
      if (api) reset(await api.save(change as PlanningRulesChange, reason.trim(), saved.version));
      else {
        store.save(plant, change as PlanningRulesChange);
        reset({ ...saved, rules: effectivePlanningRules(store.get(), plant) });
      }
    } catch (error) {
      if (hasErrorCode(error, 'core.version_conflict')) setConflict(true);
      else
        setFailure(
          isForbidden(error)
            ? 'You no longer have permission to change planning rules here.'
            : (refusalMessage(error) ??
                'Could not save the planning rules. Your entries are kept. Try again.'),
        );
      return;
    } finally {
      setSaving(false);
    }
    setStatus('Planning rules saved.');
    announce('Planning rules saved.');
  };

  // A rule that no longer takes its own value leaves the summary, so no link points to a field
  // that is gone.
  const summaryErrors = planningRuleDefinitions.flatMap((rule) => {
    const message = applies(rule.key) ? errors[rule.key] : undefined;
    return message === undefined
      ? []
      : [
          {
            name: `rules.${rule.key}`,
            fieldId: fieldId(`rules.${rule.key}`),
            message: `${rule.label}: ${message}`,
          },
        ];
  });
  if (reasonError)
    summaryErrors.push({ name: 'reason', fieldId: fieldId('reason'), message: reasonError });
  const saveErrors = failure ? [{ message: failure }] : [];

  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <UnsavedChangesGuard when={dirty} />
      {conflict ? (
        <ConflictSummary noun="planning rule set" errors={saveErrors} onReload={reload} />
      ) : (
        <ErrorSummary heading="Planning rules not saved" errors={saveErrors} focusKey={submits} />
      )}
      <ErrorSummary
        heading={
          reasonError
            ? 'Check the planning rules and reason'
            : `${summaryErrors.length} ${summaryErrors.length === 1 ? 'rule needs' : 'rules need'} a change`
        }
        errors={summaryErrors}
        focusKey={submits}
      />
      <p className="max-w-[55rem] text-sm text-muted-foreground">
        {plantName} takes each rule from the company unless you set it here.{' '}
        {ownCount === 0
          ? 'No plant overrides are set.'
          : `${ownCount} ${ownCount === 1 ? 'rule is' : 'rules are'} set for ${plantName}.`}{' '}
        Each default names the decision record that holds it.
      </p>
      {snapshot && (
        <p className="text-xs text-muted-foreground">
          {snapshot.fixture !== undefined && `Showing fixture ${snapshot.fixture}. `}
          On mock data the Gantt reads the frozen window, the deadline time, how lead time counts
          and whether setup may run during the lead time. What divides run time, the planning
          factor, the lock expiry and purchase requisitions are kept in this browser tab and change
          nothing on the mock plan yet. A reload starts from the fixture's rules again.
        </p>
      )}
      <fieldset disabled={saving} className="grid min-w-0 gap-4">
        <legend className="sr-only">Rules for {plantName}</legend>
        {planningRuleDefinitions.map((rule) => {
          const companyValue = company[rule.key] as RuleValue | undefined;
          return (
            <PlanningRuleCard
              key={rule.key}
              rule={rule}
              plantName={plantName}
              companyText={valueText(rule, companyValue, formats)}
              inheritLabel={
                companyValue !== undefined
                  ? 'Use the company value'
                  : rule.defaultValue !== undefined
                    ? `Use the default, ${valueText(rule, rule.defaultValue, formats)}`
                    : api
                      ? 'Leave unset'
                      : 'Use the company value, none is set'
              }
              canInherit={
                api
                  ? !(rule.key === 'planningFactor' && needsOwnFactor)
                  : inheritedValue(rule, company) !== undefined
              }
              draft={drafts[rule.key]}
              error={errors[rule.key]}
              notUsed={
                rule.key === 'planningFactor' && !factorUsed
                  ? `Not used: ${plantName} divides run time by ${
                      values.planningFactorSource === 'none'
                        ? 'nothing'
                        : "the operation's OEE target"
                    }.`
                  : undefined
              }
              effect={
                snapshot
                  ? effectOf(rule.key, values, snapshot, plantName)
                  : `Saved value: ${valueText(rule, saved.rules[rule.key].value, formats)}${saved.rules[rule.key].from ? ` (${saved.rules[rule.key].from})` : ''}.`
              }
              onChange={(draft) => {
                setDrafts((current) => {
                  const next = { ...current, [rule.key]: draft };
                  if (
                    api &&
                    company.planningFactor === undefined &&
                    rule.key === 'planningFactorSource' &&
                    draft.choice === 'own' &&
                    draft.text === 'factor'
                  ) {
                    next.planningFactor = { ...current.planningFactor, choice: 'own' };
                  }
                  return next;
                });
                setErrors(({ [rule.key]: _changed, ...others }) => others);
                setStatus('');
              }}
            />
          );
        })}
        <FormSection title="Reason for change">
          <TextareaField
            label="Reason"
            name="reason"
            optional={!api}
            required={Boolean(api)}
            error={reasonError || undefined}
            maxLength={500}
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              setReasonError('');
              setStatus('');
            }}
            hint="Do not enter personal data. Up to 500 characters."
          />
        </FormSection>
      </fieldset>
      <p className="text-sm text-muted-foreground">{status}</p>
      <FormActions
        saveLabel="Save planning rules"
        saving={saving}
        onCancel={() => {
          if (!saving) reset(saved);
        }}
        dirty={dirty}
        note={
          api
            ? 'Save changes only for this plant. The example Gantt uses its own rules.'
            : 'Nothing moves on the plan until autoplan runs or a planner moves a job order; the Gantt shows the new rules at once.'
        }
      />
    </form>
  );
}

export function PlanningRulesScreen() {
  const { plant } = useShell();
  const { preview } = planningRulesSearch(useSearch({ strict: false }));
  const fixture = usePlanningRulesPreview();
  return preview || fixture ? (
    <PreviewRules key={plant} />
  ) : (
    <PersistedRules key={plant} plant={plant} />
  );
}

const noAccess: PageState = {
  status: 'empty',
  icon: Lock,
  title: 'You need the permission to change planning rules at this plant',
  description: 'Ask your plant admin for a role that can change planning settings.',
};

function LoadingRules() {
  return (
    <div className="grid gap-4">
      <Skeleton className="h-40 rounded-xl" />
      <Skeleton className="h-40 rounded-xl" />
      <p className="text-sm text-muted-foreground">Loading the planning rules</p>
    </div>
  );
}

function PersistedRules({ plant }: { readonly plant: string }) {
  const pending = useContext(PlantFormatsPending);
  const api = usePlanningSettings(plant);
  const { data, error, refetch } = api.query;
  let state: PageState = { status: 'ready' };
  if (isForbidden(error)) state = noAccess;
  else if (error)
    state = {
      status: 'error',
      title: 'Could not load the planning rules',
      error,
      onRetry: () => refetch(),
    };
  else if (!data || pending) state = { status: 'loading' };
  return (
    <PageFrame title="Planning rules" state={state}>
      {state.status === 'loading' && <LoadingRules />}
      {state.status === 'ready' && data && (
        <PlanningRulesForm
          plant={plant}
          initial={formSettings(data.planningSettings, plant)}
          api={api}
        />
      )}
    </PageFrame>
  );
}

function PreviewRules() {
  const { plant } = useShell();
  const { preview } = planningRulesSearch(useSearch({ strict: false }));
  const { snapshot, error, retry } = usePlanningSnapshot();
  const rules = usePlanningRules(plant);
  const { company } = usePlanningRuleSettings();
  let state: PageState = { status: 'ready' };
  if (preview === 'forbidden') {
    state = noAccess;
  } else if (preview === 'error' || (snapshot === undefined && error !== undefined)) {
    state = {
      status: 'error',
      title: 'Could not load the planning rules',
      error: error ?? new Error('Previewed failure'),
      onRetry: retry,
    };
  } else if (preview === 'loading' || snapshot === undefined) {
    state = { status: 'loading' };
  }
  return (
    <PageFrame title="Planning rules" state={state}>
      {state.status === 'loading' && <LoadingRules />}
      {state.status === 'ready' && snapshot !== undefined && (
        <PlanningRulesForm
          snapshot={snapshot}
          plant={plant}
          initial={{ rules, company, version: 0 }}
        />
      )}
    </PageFrame>
  );
}
