// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useMutation, useQuery } from '@apollo/client/react';
import { changeOrderMaterial } from '@northmes/planning-contracts';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { SelectField } from '../../../../ui/components/select-field/index.ts';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { TextareaField } from '../../../../ui/components/textarea-field/index.ts';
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
import { ChangeOrderMaterial } from './change-order-material.graphql.ts';
import { MaterialChoices } from './material-choices.graphql.ts';
import { OrderMaterials, type OrderMaterialsQuery } from './order-materials.graphql.ts';

type Operation = OrderMaterialsQuery['planningOrderMaterials']['edges'][number]['node'];
type Line = Operation['lines'][number];
type Action = {
  operation: Operation;
  line?: Line;
  retire?: boolean;
  onSaved: () => void;
};

type Choice = { value: string; label: string };
function options(
  selected: Choice | undefined,
  edges: readonly { node: { id: string; code: string; name: string } }[] = [],
) {
  const choices = edges.map(({ node }) => ({
    value: node.id,
    label: `${node.code}, ${node.name}`,
  }));
  if (selected && !choices.some((option) => option.value === selected.value))
    choices.unshift(selected);
  return choices;
}

function MaterialForm({
  action,
  close,
  busy,
  setBusy,
}: {
  action: Action;
  close: () => void;
  busy: boolean;
  setBusy: (value: boolean) => void;
}) {
  const { operation, line, retire, onSaved } = action;
  const [article, setArticle] = useState('');
  const [warehouse, setWarehouse] = useState('');
  const [selectedArticle, setArticleChoice] = useState<Choice | undefined>(
    line ? { value: line.articleId, label: line.articleCode ?? 'Article unavailable' } : undefined,
  );
  const [selectedWarehouse, setWarehouseChoice] = useState<Choice | undefined>(
    line
      ? { value: line.sourceWarehouseId, label: line.warehouseCode ?? 'Warehouse unavailable' }
      : undefined,
  );
  const [failure, setFailure] = useState('');
  const { data, error, loading } = useQuery(MaterialChoices, {
    variables: { article, warehouse },
    fetchPolicy: 'no-cache',
    skip: !!retire,
  });
  const [save] = useMutation(ChangeOrderMaterial);
  const articles = options(selectedArticle, data?.coreArticles.edges);
  const warehouses = options(selectedWarehouse, data?.coreWarehouses.edges);
  async function submit(form: FormData) {
    if (busy) return;
    const parsed = changeOrderMaterial.fields.safeParse(
      retire
        ? { retire: true, materialId: line?.id }
        : {
            materialId: line?.id,
            articleId: form.get('articleId'),
            sourceWarehouseId: form.get('sourceWarehouseId'),
            quantity: form.get('quantity'),
            note: form.get('note') || undefined,
          },
    );
    if (!parsed.success) {
      setFailure(
        'Choose an article and warehouse. Enter a positive total with up to 12 whole digits and six decimal places.',
      );
      return;
    }
    setBusy(true);
    setFailure('');
    try {
      await save({
        variables: {
          input: { id: operation.id, expectedVersion: operation.version, ...parsed.data },
        },
      });
    } catch {
      setFailure(
        'Could not confirm the change. Reload the order to check the operation and its materials before trying again.',
      );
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
      onSubmit={(event) => {
        event.preventDefault();
        void submit(new FormData(event.currentTarget));
      }}
    >
      {!retire && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label="Find an article"
              optional
              maxLength={100}
              value={article}
              disabled={busy}
              onChange={(event) => {
                setArticle(event.target.value);
              }}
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
              hint={
                data?.coreArticles.pageInfo.hasNextPage
                  ? 'Search to narrow the first 100 results.'
                  : undefined
              }
            />
            <TextField
              label="Find a warehouse"
              optional
              maxLength={100}
              value={warehouse}
              disabled={busy}
              onChange={(event) => {
                setWarehouse(event.target.value);
              }}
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
              hint={
                data?.coreWarehouses.pageInfo.hasNextPage
                  ? 'Search to narrow the first 100 results.'
                  : undefined
              }
            />
          </div>
          {loading && <p role="status">Loading articles and warehouses…</p>}
          {error && (
            <p role="alert">Could not load articles and warehouses. Reopen this form to retry.</p>
          )}
          {data && !data.coreWarehouses.edges.length && (
            <p role="status">
              {warehouse
                ? 'No matching warehouses.'
                : 'Ask an administrator to map a warehouse to this plant.'}
            </p>
          )}
          <TextField
            label="Total quantity"
            name="quantity"
            required
            disabled={busy}
            defaultValue={line?.quantity ?? ''}
            hint="Use the article’s stock unit and up to six decimal places."
          />
          <TextareaField
            label="Note"
            rows={3}
            optional
            name="note"
            maxLength={1000}
            disabled={busy}
            defaultValue={line?.note ?? ''}
          />
        </>
      )}
      {failure && <p role="alert">{failure}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={close}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || loading || !!error}>
          {retire ? 'Retire material' : 'Save material'}
        </Button>
      </DialogFooter>
    </form>
  );
}

function MaterialAction(props: Action) {
  const [action, setAction] = useState<Action | null>(null);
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
        if (!busy) setAction(open ? props : null);
      }}
    >
      <DialogTrigger render={<Button variant="outline" aria-label={title} />}>
        {line ? verb : 'Add material'}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {retire
              ? 'This removes the line from the operation and keeps its history.'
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
  } = orderPageSearch(useSearch({ strict: false }));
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
      setSaved(false);
      focus.current = 'first';
    }
    if (!focus.current || loading) return;
    if (error) {
      section.current?.querySelector<HTMLButtonElement>('[role="alert"] button')?.focus();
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
          <span aria-live="polite">Material operations, page {page}</span>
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
        <p role="alert">
          {saved ? 'Material saved. Could not refresh the list.' : 'Could not load materials.'}{' '}
          <Button
            onClick={() => {
              focus.current ??= 'first';
              void refresh();
            }}
          >
            Retry
          </Button>
        </p>
      ) : saved ? (
        <p role="status">Material saved. Refreshing the list…</p>
      ) : !operations || loading ? (
        <p role="status">Loading materials…</p>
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
              {!operation.lines.length ? (
                <p>No materials.</p>
              ) : (
                <ul>
                  {operation.lines.map((line) => (
                    <li key={line.id} className="flex flex-wrap items-center gap-2 py-1">
                      <span>
                        {line.articleCode ?? 'Article unavailable'}, {line.quantity} total from{' '}
                        {line.warehouseCode ?? 'warehouse unavailable'}
                      </span>
                      {line.note && (
                        <span className="whitespace-pre-wrap break-all">{line.note}</span>
                      )}
                      {edit && (
                        <>
                          <MaterialAction {...action} line={line} />
                          <MaterialAction {...action} line={line} retire />
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })
      )}
    </section>
  );
}
