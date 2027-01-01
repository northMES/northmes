// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { CombinedGraphQLErrors } from '@apollo/client';
import { useMutation, useQuery } from '@apollo/client/react';
import {
  dateFormatHint,
  formatNumber,
  parsePlantDate,
  parsePlantTime,
  parseQuantity,
} from '@northmes/contracts/format';
import { createProductionOrder } from '@northmes/planning-contracts';
import { usePresentation } from '@northmes/ui';
import { useContext, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { SelectField } from '../../../../ui/components/select-field/index.ts';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { PlantFormatsPending } from '../../../../ui/lib/plant-formats-pending.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../../../ui/primitives/dialog.tsx';
import { PlanningCreateProductionOrder } from './create-stock-order.graphql.ts';
import { PendingStockOrder } from './pending-stock-order.graphql.ts';
import { StockArticles } from './stock-articles.graphql.ts';

const priorityError = 'Enter a whole number from 1 to 9999 for priority, or leave it empty.';
const loadingArticles = 'Loading articles…';

function useReadFeedback(message: string | undefined) {
  const previous = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (message && message !== previous.current) announce(message);
    previous.current = message;
  }, [message]);
}

function confirmation(number: string) {
  return `Order ${number} was created.`;
}

function StockOrderForm({
  id,
  saving,
  setSaving,
  close,
  created,
  remember,
  rejected,
}: {
  readonly id: string;
  readonly saving: boolean;
  readonly setSaving: (saving: boolean) => void;
  readonly close: () => void;
  readonly created: (number: string, id: string) => void;
  readonly remember: () => boolean;
  readonly rejected: () => void;
}) {
  // The form mounts on open. A reconnect must not reinterpret a draft or its retry.
  const presentation = usePresentation();
  const [formats] = useState(presentation);
  const [search, setSearch] = useState('');
  const { data, loading, error, refetch } = useQuery(StockArticles, {
    variables: { search },
    fetchPolicy: 'no-cache',
  });
  const [create] = useMutation(PlanningCreateProductionOrder);
  const [failure, setFailure] = useState<{ message: string; field?: 'priority' | 'number' }>();
  const options =
    data?.coreRoutings.edges.map(({ node }) => ({
      value: node.articleId,
      label: `${node.articleNumber}, ${node.articleName}`,
    })) ?? [];

  const articleMessage = error
    ? 'Could not load articles.'
    : loading
      ? loadingArticles
      : options.length
        ? undefined
        : search
          ? 'No matching articles. Change the search.'
          : 'Assign an article to this plant and add a routing operation first.';
  useReadFeedback(loading ? undefined : articleMessage);
  // Keep short reads and superseded searches out of the announcement queue.
  const pendingSearch = loading ? search : undefined;
  useEffect(() => {
    if (pendingSearch === undefined) return;
    const timer = setTimeout(() => announce(loadingArticles), 300);
    return () => clearTimeout(timer);
  }, [pendingSearch]);

  function fail(message: string, field?: 'priority' | 'number') {
    setFailure(field ? { message, field } : { message });
    announce(message);
  }

  async function submit(form: FormData) {
    if (saving || loading) return;
    const time = String(form.get('deadlineTime') ?? '').trim();
    const number = form.get('number');
    const priority = String(form.get('priority') ?? '');
    if (priority !== '' && !/^[1-9]\d{0,3}$/.test(priority.trim())) {
      fail(priorityError, 'priority');
      return;
    }
    let parsed: ReturnType<typeof createProductionOrder.input.safeParse>;
    try {
      parsed = createProductionOrder.input.safeParse({
        id,
        articleId: form.get('articleId'),
        quantity: parseQuantity(String(form.get('quantity')).trim(), formats),
        deadlineDate: parsePlantDate(String(form.get('deadlineDate')).trim(), formats),
        ...(time ? { deadlineTime: parsePlantTime(time, formats) } : {}),
        ...(priority ? { priority: Number(priority) } : {}),
        ...(number ? { number } : {}),
      });
    } catch (error) {
      fail(error instanceof RangeError ? error.message : 'Check the quantity and deadline.');
      return;
    }
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path[0];
      fail(
        field === 'quantity'
          ? 'Enter a positive quantity with up to 12 whole digits and 6 decimal places.'
          : field === 'number'
            ? 'Choose another number, up to 32 letters, digits, underscores or hyphens.'
            : `Enter a valid plant date as ${dateFormatHint(formats)} and an optional time.`,
      );
      return;
    }
    setFailure(undefined);
    if (!remember()) {
      fail(
        'This tab cannot remember the order ID. Enable session storage before creating an order.',
      );
      return;
    }
    setSaving(true);
    try {
      const { data } = await create({ variables: { input: parsed.data } });
      if (!data) throw new Error('Missing order confirmation');
      created(data.planningCreateProductionOrder.number, data.planningCreateProductionOrder.id);
    } catch (cause) {
      const definite =
        CombinedGraphQLErrors.is(cause) &&
        cause.errors.length > 0 &&
        cause.errors.every(
          ({ extensions }) =>
            ['BAD_USER_INPUT', 'FORBIDDEN', 'CONFLICT', 'PRECONDITION'].includes(
              String(extensions?.code),
            ) && extensions?.errorCode !== 'core.internal',
        );
      if (!definite) {
        fail('Could not confirm creation. Retry with the same entries.');
        return;
      }
      rejected();
      switch (cause.errors[0]?.extensions?.errorCode) {
        case 'planning.production_order.number_taken':
          fail(
            'This order number is already in use at this plant. Enter a different number.',
            'number',
          );
          break;
        case 'planning.production_order.id_taken':
          fail('This order ID is already in use. Check Production orders before trying again.');
          break;
        default:
          fail(cause.message);
      }
    } finally {
      setSaving(false);
    }
  }
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(new FormData(event.currentTarget));
      }}
    >
      <TextField
        label="Find an article"
        optional
        value={search}
        maxLength={100}
        disabled={saving}
        onChange={(event) => setSearch(event.target.value)}
      />
      {error ? (
        <div>
          {articleMessage}{' '}
          <Button type="button" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : articleMessage ? (
        <p aria-busy={loading || undefined}>{articleMessage}</p>
      ) : (
        <SelectField
          key={search}
          name="articleId"
          label="Article"
          placeholder="Choose an article"
          options={options}
          disabled={saving}
          required
          hint={
            data?.coreRoutings.pageInfo.hasNextPage
              ? 'Showing the first 50. Search by code or name to narrow the list.'
              : undefined
          }
        />
      )}
      <TextField
        name="quantity"
        label="Quantity"
        hint={`Use the article's stock unit. Example: ${formatNumber(1234.5, formats)}.`}
        disabled={saving}
        required
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          name="deadlineDate"
          label="Deadline date"
          hint={dateFormatHint(formats)}
          disabled={saving}
          required
        />
        <TextField
          name="deadlineTime"
          label="Deadline time"
          hint={formats.hourCycle === 'h12' ? '2:05 pm or 14:05' : 'HH:mm'}
          optional
          disabled={saving}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          name="priority"
          label="Priority"
          inputMode="numeric"
          optional
          hint="Same deadline: lower numbers first, blanks last."
          error={failure?.field === 'priority' ? failure.message : undefined}
          disabled={saving}
          onChange={() => {
            if (failure?.field === 'priority') setFailure(undefined);
          }}
        />
        <TextField
          name="number"
          label="Order number"
          optional
          placeholder={`PO-${id.slice(-12).toUpperCase()}`}
          error={failure?.field === 'number' ? failure.message : undefined}
          onChange={() => {
            if (failure?.field === 'number') setFailure(undefined);
          }}
          disabled={saving}
        />
      </div>
      {failure && !failure.field && <p className="text-sm text-destructive">{failure.message}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={close} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" disabled={loading || !!error || !options.length} loading={saving}>
          Create order
        </Button>
      </DialogFooter>
    </form>
  );
}

function useStockOrderRecovery(recoveryKey: string) {
  // Persist only the command ID, scoped to this viewer and plant. An interrupted submission
  // can be reconciled by ID even when a search or page excludes the new order.
  const [pending, setPending] = useState<string | null>(() => {
    try {
      return z.uuid().safeParse(sessionStorage.getItem(recoveryKey)).data ?? null;
    } catch {
      return null;
    }
  });
  function remember(id: string) {
    try {
      sessionStorage.setItem(recoveryKey, id);
    } catch {
      return false;
    }
    setPending(id);
    return true;
  }
  function clear() {
    try {
      sessionStorage.removeItem(recoveryKey);
    } catch {
      /* The tab can still reconcile in memory. */
    }
    setPending(null);
  }
  // A rejected retry says nothing about the first request.
  function rejected() {
    if (!pending) clear();
  }
  return { pending, remember, clear, rejected };
}

export function StockOrderEntry({
  recoveryKey,
  close,
  created,
}: {
  readonly recoveryKey: string;
  readonly close: () => void;
  readonly created: (number: string, id: string) => void;
}) {
  const { pending, remember, clear, rejected } = useStockOrderRecovery(recoveryKey);
  const [original] = useState(pending);
  const [id] = useState(() => original ?? crypto.randomUUID());
  const [saving, setSaving] = useState(false);
  const formatsPending = useContext(PlantFormatsPending);
  const lookup = useQuery(PendingStockOrder, {
    skip: !original,
    variables: { id },
    fetchPolicy: 'no-cache',
  });
  const recovered = lookup.data?.planningProductionOrder;
  const [formOpened, setFormOpened] = useState(false);
  const message =
    recovered && !lookup.loading && !formatsPending ? confirmation(recovered.number) : undefined;
  useReadFeedback(message);
  if (lookup.loading) return <p>Checking the previous order…</p>;
  if (!formOpened && formatsPending) return <p>Loading plant formats…</p>;
  if (recovered)
    return (
      <>
        <p>{message}</p>
        <Button
          onClick={() => {
            clear();
            created(recovered.number, recovered.id);
          }}
        >
          Confirm and continue
        </Button>
      </>
    );
  // Wait for the first formats, then keep the draft and its captured formats on reconnect.
  if (!formOpened) setFormOpened(true);
  return (
    <>
      {original && (
        <p>
          A previous attempt is unconfirmed. Enter the original values to retry with the same order
          ID.
        </p>
      )}
      {formatsPending && <p>Loading plant formats…</p>}
      <fieldset disabled={formatsPending}>
        <StockOrderForm
          id={id}
          saving={saving}
          setSaving={setSaving}
          close={close}
          remember={() => remember(id)}
          rejected={rejected}
          created={(number, id) => {
            clear();
            announce(confirmation(number));
            created(number, id);
          }}
        />
      </fieldset>
    </>
  );
}

export function StockOrderDialog({
  refresh,
  recoveryKey,
  listAvailable,
  focusSearch,
}: {
  readonly refresh: () => Promise<unknown>;
  recoveryKey: string;
  readonly listAvailable: boolean;
  readonly focusSearch: () => void;
}) {
  const { pending, remember, clear, rejected } = useStockOrderRecovery(recoveryKey);
  const formatsPending = useContext(PlantFormatsPending);
  const [id, setId] = useState<string | null>(null);
  const [createdNumber, setCreatedNumber] = useState('');
  const [failure, setFailure] = useState('');
  const dismiss = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const [saving, setSaving] = useState(false);
  function close() {
    setId(null);
    if (pending) restoreFocus.current = true;
  }
  const lookup = useQuery(PendingStockOrder, {
    skip: !pending || !!id,
    variables: { id: pending ?? '' },
    fetchPolicy: 'no-cache',
  });
  const recovered = pending && !id && !lookup.loading && lookup.data?.planningProductionOrder;
  const lookupMessage = recovered
    ? confirmation(recovered.number)
    : pending && !id && !lookup.loading && lookup.error
      ? 'Could not confirm creation. Retry with the original details.'
      : undefined;
  useReadFeedback(lookupMessage);
  // The list can finish before the original create commits. Refresh once the ID
  // lookup confirms it, keeping the pending ID until the planner dismisses it.
  const refreshed = useRef<string | null>(null);
  const recoveredId = recovered ? recovered.id : null;
  useEffect(() => {
    if (!recoveredId || refreshed.current === recoveredId) return;
    refreshed.current = recoveredId;
    void refresh().catch(() => {
      if (refreshed.current === recoveredId) reportRefreshFailure();
    });
  }, [recoveredId, refresh]);
  function reportRefreshFailure() {
    const message = 'Order created. Reload to see it.';
    setFailure(message);
    announce(message);
  }
  useEffect(() => {
    if (!restoreFocus.current || id || lookup.loading) return;
    restoreFocus.current = false;
    // The user may have moved on while the lookup was pending.
    if (document.activeElement !== document.body) return;
    if (recovered) dismiss.current?.focus();
    else trigger.current?.focus();
  }, [id, lookup.loading, recovered]);
  if (recovered)
    return (
      <>
        <span>{lookupMessage}</span>
        {failure && !listAvailable && <p>{failure}</p>}
        <Button
          ref={dismiss}
          variant="outline"
          onClick={() => {
            restoreFocus.current = listAvailable;
            if (!listAvailable) focusSearch();
            refreshed.current = null;
            clear();
            setFailure('');
          }}
        >
          Dismiss confirmation
        </Button>
      </>
    );
  if (!listAvailable && !createdNumber) return null;
  return (
    <>
      <Dialog
        open={id !== null}
        onOpenChange={(open) => {
          if (saving || (open && formatsPending)) return;
          if (open) {
            setCreatedNumber('');
            setId(pending ?? crypto.randomUUID());
          } else close();
        }}
      >
        <DialogTrigger
          disabled={formatsPending || !listAvailable}
          render={
            <Button
              ref={trigger}
              loading={lookup.loading}
              className="forced-colors:text-[ButtonText]"
            />
          }
        >
          {pending && !id ? 'Retry stock order' : 'New stock order'}
        </DialogTrigger>
        <DialogContent className="max-h-[calc(100vh_-_--spacing(8))] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>New stock order</DialogTitle>
            <DialogDescription>
              Use plant time. Leave the time blank to follow the plant rule. Release the order from
              the list when ready.
              {pending &&
                !saving &&
                ' A previous attempt is unconfirmed. This tab saved only the order ID. Enter the original values using the formats shown. The retry uses the same ID.'}
            </DialogDescription>
          </DialogHeader>
          {id && (
            <StockOrderForm
              id={id}
              saving={saving}
              setSaving={setSaving}
              close={close}
              remember={() => remember(id)}
              rejected={rejected}
              created={(number) => {
                setCreatedNumber(number);
                announce(confirmation(number));
                clear();
                setId(null);
                setFailure('');
                void refresh().catch(reportRefreshFailure);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      {createdNumber && <span>{confirmation(createdNumber)}</span>}
      {failure && !listAvailable && <p>{failure}</p>}
      {lookupMessage && <p>{lookupMessage}</p>}
    </>
  );
}
