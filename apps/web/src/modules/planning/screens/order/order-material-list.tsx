// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { CombinedGraphQLErrors } from '@apollo/client';
import { useMutation, useQuery } from '@apollo/client/react';
import { type StockUnitCode, unitOf } from '@northmes/contracts';
import { formatNumber, type Presentation, parseQuantity } from '@northmes/contracts/format';
import { changeOrderMaterial } from '@northmes/planning-contracts';
import { usePresentation } from '@northmes/ui';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { SelectField } from '../../../../ui/components/select-field/index.ts';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { TextareaField } from '../../../../ui/components/textarea-field/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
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
import { orderPageSearch } from '../../order-page-search.ts';
import { usePlanningSearch } from '../../use-planning-search.ts';
import { ChangeOrderMaterial } from './change-order-material.graphql.ts';
import { MaterialChoices } from './material-choices.graphql.ts';
import {
  OrderMaterialLines,
  type OrderMaterialLinesQuery,
} from './order-material-lines.graphql.ts';
import { OrderMaterials, type OrderMaterialsQuery } from './order-materials.graphql.ts';

type Operation = OrderMaterialsQuery['planningOrderMaterials']['edges'][number]['node'];
type Line = OrderMaterialLinesQuery['planningOrderMaterialLines']['edges'][number]['node'];
type Action = {
  operation: Operation;
  line?: Line;
  retire?: boolean;
  onSaved: () => void;
};

type OpenAction = Action & { presentation: Presentation };
type Choice = { value: string; label: string; stockUnit?: StockUnitCode };
function options(
  selected: Choice | undefined,
  edges: readonly {
    node: { id: string; code: string; name: string; stockUnit?: StockUnitCode };
  }[] = [],
) {
  const choices: Choice[] = edges.map(({ node }) => ({
    value: node.id,
    ...(node.stockUnit && { stockUnit: node.stockUnit }),
    label: `${node.code}, ${node.name}`,
  }));
  if (selected && !choices.some((option) => option.value === selected.value))
    choices.unshift(selected);
  return choices;
}

function useChoiceSearch() {
  const [search, setSearch] = useState('');
  const [cursors, setCursors] = useState<string[]>([]);
  return {
    search,
    after: cursors.at(-1) ?? null,
    page: cursors.length + 1,
    filter(value: string) {
      setSearch(value);
      setCursors([]);
    },
    previous: () => setCursors(cursors.slice(0, -1)),
    next: (cursor: string) => setCursors([...cursors, cursor]),
  };
}

function MaterialStatus({ children, className }: { children: string; className?: string }) {
  useEffect(() => announce(children), [children]);
  return <p className={className}>{children}</p>;
}

function MaterialError({ message, retry }: { message: string; retry?: () => void }) {
  useEffect(() => announce(message, 'assertive'), [message]);
  return (
    <p>
      {message}{' '}
      {retry && (
        <Button data-material-retry="" onClick={retry}>
          Retry
        </Button>
      )}
    </p>
  );
}

function ChoicePages({
  noun,
  choices,
  nextCursor,
  disabled,
}: {
  noun: 'articles' | 'warehouses';
  choices: ReturnType<typeof useChoiceSearch>;
  nextCursor: string | null | undefined;
  disabled: boolean;
}) {
  const previous = useRef(choices.page);
  useEffect(() => {
    if (previous.current === choices.page) return;
    previous.current = choices.page;
    announce(`${noun === 'articles' ? 'Articles' : 'Warehouses'}, page ${choices.page}`);
  }, [choices.page, noun]);
  if (!nextCursor && choices.page === 1) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
      <Button
        type="button"
        variant="outline"
        disabled={disabled || choices.page === 1}
        onClick={choices.previous}
      >
        Previous {noun}
      </Button>
      <span>Page {choices.page}</span>
      <Button
        type="button"
        variant="outline"
        disabled={disabled || !nextCursor}
        onClick={() => nextCursor && choices.next(nextCursor)}
      >
        Next {noun}
      </Button>
    </div>
  );
}

const unknownUnitAdvice =
  'Only the note can change because the original unit is unknown. To change the quantity, article or warehouse, retire the material and add it again.';
function saveAdvice(error: unknown) {
  const uncertain =
    'Could not confirm the change. Reload the order to check the operation and its materials before trying again.';
  if (!CombinedGraphQLErrors.is(error) || error.errors.length !== 1) return uncertain;
  const extensions = error.errors[0]?.extensions;
  switch (extensions?.errorCode) {
    case 'core.internal':
      return uncertain;
    case 'core.article_not_assigned':
      return 'Choose an active article assigned to this plant.';
    case 'planning.material_started':
      return 'Only unstarted operations on released orders accept material changes. Check the operation status.';
    case 'planning.material_unit_unknown':
      return unknownUnitAdvice;
    case 'planning.material_unit_changed':
      return 'The article’s stock unit changed. Reload the order and confirm the quantity in the current stock unit before saving.';
    case 'core.version_conflict':
      return 'The operation changed. Reload the order before trying again.';
    case 'core.forbidden':
      return 'Ask an administrator for permission to change materials.';
  }
  switch (extensions?.code) {
    case 'BAD_USER_INPUT':
      return 'Choose an active warehouse at this plant and check the material fields.';
    case 'NOT_FOUND':
      return 'The operation, material or article is unavailable. Reload the order and check your selection.';
    case 'FORBIDDEN':
      return 'Ask an administrator for permission to change materials.';
    default:
      return uncertain;
  }
}

function MaterialForm({
  action,
  close,
  busy,
  setBusy,
}: {
  action: OpenAction;
  close: () => void;
  busy: boolean;
  setBusy: (value: boolean) => void;
}) {
  const { operation, line, retire, onSaved, presentation } = action;
  const noteOnly = line?.stockUnit === null;
  const article = useChoiceSearch();
  const warehouse = useChoiceSearch();
  const [selectedArticle, setArticleChoice] = useState<Choice | undefined>(
    line ? { value: line.articleId, label: line.articleCode ?? 'Article unavailable' } : undefined,
  );
  const [selectedWarehouse, setWarehouseChoice] = useState<Choice | undefined>(
    line
      ? { value: line.sourceWarehouseId, label: line.warehouseCode ?? 'Warehouse unavailable' }
      : undefined,
  );
  const [failure, setFailure] = useState('');
  const [invalid, setInvalid] = useState('');
  const { data, error, loading } = useQuery(MaterialChoices, {
    variables: {
      article: article.search,
      warehouse: warehouse.search,
      articleAfter: article.after,
      warehouseAfter: warehouse.after,
    },
    fetchPolicy: 'no-cache',
    skip: !!retire || noteOnly,
  });
  const [save] = useMutation(ChangeOrderMaterial);
  const articles = options(selectedArticle, data?.coreArticles.edges);
  const warehouses = options(selectedWarehouse, data?.coreWarehouses.edges);
  const sameArticle = line && line.articleId === selectedArticle?.value;
  const unit = sameArticle ? line.stockUnit : selectedArticle?.stockUnit;
  async function submit(form: FormData) {
    if (busy) return;
    let quantity: string | undefined;
    if (!retire && !noteOnly) {
      try {
        quantity = parseQuantity(String(form.get('quantity')), presentation);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        setInvalid(error.message);
        return;
      }
    }
    const parsed = changeOrderMaterial.fields.safeParse(
      retire
        ? { retire: true, materialId: line?.id }
        : {
            materialId: line?.id,
            articleId: noteOnly ? line.articleId : form.get('articleId'),
            expectedStockUnit: sameArticle ? undefined : unit,
            sourceWarehouseId: noteOnly ? line.sourceWarehouseId : form.get('sourceWarehouseId'),
            quantity: noteOnly ? line.quantity : quantity,
            note: form.get('note') || undefined,
          },
    );
    if (!parsed.success) {
      setInvalid(
        'Choose an article and warehouse. Enter a positive total with up to 12 whole digits and six decimal places.',
      );
      return;
    }
    setInvalid('');
    setBusy(true);
    setFailure('');
    try {
      const result = await save({
        variables: {
          input: { id: operation.id, expectedVersion: operation.version, ...parsed.data },
        },
      });
      if (!result.data?.planningChangeOrderMaterial) {
        setFailure(saveAdvice(result.error));
        return;
      }
    } catch (cause) {
      setFailure(saveAdvice(cause));
      return;
    } finally {
      setBusy(false);
    }
    close();
    onSaved();
  }
  return (
    <form
      className="grid gap-4"
      onChange={(event) => {
        if (event.target instanceof HTMLElement && event.target.hasAttribute('name'))
          setInvalid('');
      }}
      onSubmit={(event) => {
        event.preventDefault();
        void submit(new FormData(event.currentTarget));
      }}
    >
      {!retire && noteOnly && (
        <>
          <p>
            {formatNumber(line.quantity, presentation)} (unit unknown) total from{' '}
            {line.warehouseCode ?? 'warehouse unavailable'}
          </p>
          <p>{unknownUnitAdvice}</p>
        </>
      )}
      {!retire && !noteOnly && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label="Find an article"
              optional
              maxLength={100}
              value={article.search}
              disabled={busy}
              onChange={(event) => article.filter(event.target.value)}
            />
            <SelectField
              name="articleId"
              label="Material article"
              placeholder="Choose an article"
              options={articles}
              required
              value={selectedArticle?.value ?? ''}
              disabled={busy || loading}
              onChange={(event) =>
                setArticleChoice(articles.find((option) => option.value === event.target.value))
              }
            />
            <ChoicePages
              noun="articles"
              choices={article}
              nextCursor={
                data?.coreArticles.pageInfo.hasNextPage
                  ? data.coreArticles.pageInfo.endCursor
                  : null
              }
              disabled={busy || loading}
            />
            {data && !data.coreArticles.edges.length && (
              <MaterialStatus className="sm:col-span-2">No matching articles.</MaterialStatus>
            )}
            <TextField
              label="Find a warehouse"
              optional
              maxLength={100}
              value={warehouse.search}
              disabled={busy}
              onChange={(event) => warehouse.filter(event.target.value)}
            />
            <SelectField
              name="sourceWarehouseId"
              label="Source warehouse"
              placeholder="Choose a warehouse"
              options={warehouses}
              required
              value={selectedWarehouse?.value ?? ''}
              disabled={busy || loading}
              onChange={(event) =>
                setWarehouseChoice(warehouses.find((option) => option.value === event.target.value))
              }
            />
            <ChoicePages
              noun="warehouses"
              choices={warehouse}
              nextCursor={
                data?.coreWarehouses.pageInfo.hasNextPage
                  ? data.coreWarehouses.pageInfo.endCursor
                  : null
              }
              disabled={busy || loading}
            />
          </div>
          {loading && <MaterialStatus>Loading articles and warehouses…</MaterialStatus>}
          {error && (
            <MaterialError message="Could not load articles and warehouses. Reopen this form to retry." />
          )}
          {data && !data.coreWarehouses.edges.length && (
            <MaterialStatus>
              {warehouse.search || warehouse.after
                ? 'No matching warehouses.'
                : 'Ask an administrator to map a warehouse to this plant.'}
            </MaterialStatus>
          )}
          <TextField
            label={unit ? `Total quantity (${unitOf(unit).symbol})` : 'Total quantity'}
            name="quantity"
            required
            disabled={busy}
            inputMode="decimal"
            defaultValue={line ? formatNumber(line.quantity, presentation) : ''}
            hint={`${sameArticle ? 'This line keeps its original unit. To use the current article unit, retire the line and add it again. ' : ''}Use up to six decimal places, for example ${formatNumber('1234.5', presentation)}.`}
          />
        </>
      )}
      {!retire && (
        <TextareaField
          label="Note"
          rows={3}
          optional
          name="note"
          maxLength={1000}
          disabled={busy}
          defaultValue={line?.note ?? ''}
        />
      )}
      {invalid && <MaterialError message={invalid} />}
      {failure && <MaterialError message={failure} />}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={close}>
          Cancel
        </Button>
        <Button type="submit" loading={busy} disabled={loading || !!error}>
          {retire ? 'Retire material' : 'Save material'}
        </Button>
      </DialogFooter>
    </form>
  );
}

function MaterialLines({ operation, onSaved, edit }: Action & { edit: boolean }) {
  const presentation = usePresentation();
  const [expanded, setExpanded] = useState(false);
  const [cursor, setCursor] = useState<{ after?: string; before?: string }>({});
  const { data, loading, error, refetch } = useQuery(OrderMaterialLines, {
    skip: !expanded,
    variables: {
      operationId: operation.id,
      after: cursor.after ?? null,
      before: cursor.before ?? null,
    },
    fetchPolicy: 'no-cache',
  });
  const list = data?.planningOrderMaterialLines;
  const lines = operation.lines ?? list?.edges.map(({ node }) => node);
  const info = list?.pageInfo;
  const label = operation.displayNumber;
  const target = useRef<HTMLElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current && !loading) {
      moved.current = false;
      target.current?.focus();
    }
  }, [loading, list, error]);
  function move(next: typeof cursor) {
    moved.current = true;
    setCursor(next);
  }
  if (!expanded && !operation.lines) {
    return (
      <Button
        variant="outline"
        onClick={() => {
          moved.current = true;
          setExpanded(true);
        }}
      >
        Show materials for {label}
      </Button>
    );
  }
  return (
    <section tabIndex={-1} ref={target} aria-label={`Materials for ${label}`}>
      {error ? (
        <MaterialError
          message={`Could not load materials for ${label}.`}
          retry={() => {
            moved.current = true;
            void refetch().catch(() => undefined);
          }}
        />
      ) : loading || !lines ? (
        <MaterialStatus>{`Loading materials for ${label}…`}</MaterialStatus>
      ) : !lines.length ? (
        <p>No materials on this page.</p>
      ) : (
        <ul>
          {lines.map((line) => (
            <li key={line.id} className="flex flex-wrap items-center gap-2 py-1">
              <span>
                {line.articleCode ?? 'Article unavailable'},{' '}
                {formatNumber(line.quantity, presentation)}{' '}
                {line.stockUnit ? unitOf(line.stockUnit).symbol : '(unit unknown)'} total from{' '}
                {line.warehouseCode ?? 'warehouse unavailable'}
              </span>
              {line.note && <span className="whitespace-pre-wrap break-all">{line.note}</span>}
              {edit && (
                <>
                  <MaterialAction operation={operation} onSaved={onSaved} line={line} />
                  <MaterialAction operation={operation} onSaved={onSaved} line={line} retire />
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {!loading &&
        (info?.hasPreviousPage || info?.hasNextPage || cursor.after || cursor.before) && (
          <div className="flex flex-wrap gap-2">
            {info?.hasPreviousPage && info.startCursor ? (
              <Button
                variant="outline"
                onClick={() => move({ before: info.startCursor ?? undefined })}
              >
                Previous materials for {label}
              </Button>
            ) : (
              (error || !list?.edges.length) && (
                <Button variant="outline" onClick={() => move({})}>
                  First materials for {label}
                </Button>
              )
            )}
            {info?.hasNextPage && info.endCursor && (
              <Button
                variant="outline"
                onClick={() => move({ after: info.endCursor ?? undefined })}
              >
                Next materials for {label}
              </Button>
            )}
          </div>
        )}
    </section>
  );
}

function MaterialAction(props: Action) {
  const presentation = usePresentation();
  const [action, setAction] = useState<OpenAction | null>(null);
  const [busy, setBusy] = useState(false);
  const { line, operation, retire } = props;
  const verb = retire ? 'Retire' : line ? 'Edit' : 'Add';
  const title = line
    ? `${verb} ${line.articleCode ?? 'material'} on ${operation.displayNumber}`
    : `Add material to ${operation.displayNumber}`;
  return (
    <Dialog
      open={!!action}
      onOpenChange={(open) => {
        if (!busy) setAction(open ? { ...props, presentation } : null);
      }}
    >
      <DialogTrigger render={<Button variant="outline" aria-label={title} />}>
        {line ? verb : 'Add material'}
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100vh_-_--spacing(8))] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {retire
              ? 'This removes the line from the operation and keeps its history.'
              : line?.stockUnit === null
                ? 'Edit the instructions for this material.'
                : 'Enter the total consumed for the whole order. This does not move stock.'}
          </DialogDescription>
        </DialogHeader>
        {action && (
          <MaterialForm
            action={action}
            close={() => setAction(null)}
            busy={busy}
            setBusy={setBusy}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

export function OrderMaterialList({ orderId, writable }: { orderId: string; writable: boolean }) {
  const {
    materialPage: page = 1,
    materialAfter,
    materialBefore,
    ...orderSearch
  } = orderPageSearch(usePlanningSearch());
  const navigate = useNavigate();
  const focus = useRef<string | null>(null);
  const section = useRef<HTMLElement>(null);
  const previousPage = useRef(page);
  const [saved, setSaved] = useState(false);
  const { data, error, refetch, loading } = useQuery(OrderMaterials, {
    variables: { orderId, after: materialAfter ?? null, before: materialBefore ?? null },
    fetchPolicy: 'no-cache',
  });
  const operations = data?.planningOrderMaterials;
  const info = operations?.pageInfo;
  useEffect(() => {
    if (previousPage.current !== page) {
      previousPage.current = page;
      announce(`Material operations, page ${page}`);
      setSaved(false);
      focus.current = 'first';
    }
    if (!focus.current || loading) return;
    if (error) {
      section.current?.querySelector<HTMLButtonElement>('[data-material-retry]')?.focus();
      return;
    }
    if (saved || !operations) return;
    const headings = section.current?.querySelectorAll('h3');
    const target =
      Array.from(headings ?? []).find((heading) => heading.dataset.operation === focus.current) ??
      headings?.[0] ??
      section.current?.querySelector('h2');
    target?.focus();
    focus.current = null;
  }, [page, operations, loading, error, saved]);
  function move(next: boolean) {
    const after = info?.endCursor;
    const before = info?.startCursor;
    void navigate({
      to: '.',
      search: {
        ...orderSearch,
        source: 'plant',
        ...(next && after
          ? { materialPage: page + 1, materialAfter: after }
          : page > 2 && before && info?.hasPreviousPage
            ? { materialPage: page - 1, materialBefore: before }
            : {}),
      },
    });
  }
  async function refresh() {
    try {
      const result = await refetch();
      if (result.data && !result.error) setSaved(false);
    } catch {
      // The query error below offers a read-only retry.
    }
  }
  function onSaved(id: string) {
    focus.current = id;
    setSaved(true);
    void refresh();
  }
  return (
    <section ref={section} aria-label="Materials" className="grid gap-4">
      <h2 tabIndex={-1} className="font-semibold">
        Materials
      </h2>
      {(page > 1 || info?.hasNextPage) && (
        <nav aria-label="Material operations" className="flex flex-wrap items-center gap-3">
          <Button
            variant="outline"
            disabled={page === 1 || loading || saved}
            onClick={() => move(false)}
          >
            {page > 2 && (!info?.hasPreviousPage || !info.startCursor)
              ? 'First material operations'
              : 'Previous material operations'}
          </Button>
          <span>Material operations, page {page}</span>
          <Button
            variant="outline"
            disabled={loading || saved || !!error || !info?.hasNextPage || !info.endCursor}
            onClick={() => move(true)}
          >
            Next material operations
          </Button>
        </nav>
      )}
      {error ? (
        <MaterialError
          message={
            saved ? 'Material saved. Could not refresh the list.' : 'Could not load materials.'
          }
          retry={() => {
            focus.current ??= 'first';
            void refresh();
          }}
        />
      ) : saved ? (
        <MaterialStatus>Material saved. Refreshing the list…</MaterialStatus>
      ) : !operations || loading ? (
        <MaterialStatus>Loading materials…</MaterialStatus>
      ) : (
        operations.edges.map(({ node: operation }) => {
          const edit = writable && operation.editable;
          const action = { operation, onSaved: () => onSaved(operation.id) };
          return (
            <div key={operation.id} className="grid gap-2">
              <div className="flex items-center gap-3">
                <h3 tabIndex={-1} data-operation={operation.id}>
                  Operation {operation.displayNumber}
                </h3>
                {edit && <MaterialAction {...action} />}
              </div>
              {!operation.hasMaterials ? (
                <p>No materials.</p>
              ) : (
                <MaterialLines {...action} edit={edit} />
              )}
            </div>
          );
        })
      )}
    </section>
  );
}
