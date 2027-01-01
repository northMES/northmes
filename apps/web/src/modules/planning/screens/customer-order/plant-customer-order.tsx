// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useMutation, useQuery } from '@apollo/client/react';
import { formatQuantity } from '@northmes/contracts/format';
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks, setDeliveringPlant } from '@northmes/planning-contracts';
import { usePresentation } from '@northmes/ui';
import { usePlantTime } from '@northmes/web-sdk';
import { Link, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { z } from 'zod';
import { PageFrame } from '../../../../ui/components/page-frame/index.ts';
import { SelectField } from '../../../../ui/components/select-field/index.ts';
import { useVisibleAnnouncement } from '../../../../ui/lib/use-visible-announcement.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import { PlanningSetDeliveringPlant } from '../../assign-line.graphql.ts';
import { CustomerEntry, SaveForm } from '../../components/customer-entry/index.ts';
import { OrderArticle } from '../../components/order-article/index.ts';
import { type Cursor, OrderPager } from '../../components/order-pager/index.ts';
import { PlanningCustomerOrderLines } from '../../customer-lines.graphql.ts';
import { PlanningCustomerOrder } from '../../customer-order.graphql.ts';
import { type SavedLine, useCustomerAccess } from '../../use-customer-access.ts';
import { LineSupply } from './line-supply.tsx';

type Editor = 'header' | 'add' | { action: 'edit' | 'assign' | 'supply'; line: SavedLine };
export function PlantCustomerOrder() {
  const { customerOrderId: id = '' } = useParams({ strict: false });
  const { plant, source, articles, buyers, editHeader, addLine } = useCustomerAccess();
  const [paging, setPaging] = useState<{ number: string; cursor: Cursor; previous: Cursor }>();
  const [editor, setEditor] = useState<Editor>();
  const [notice, setNotice] = useState('');
  const skip = !z.uuid().safeParse(id).success;
  const header = useQuery(PlanningCustomerOrder, {
    variables: { id, buyers },
    skip,
    fetchPolicy: 'no-cache',
  });
  const order = header.data?.planningCustomerOrder;
  // Line cursors include the order number, which another planner can change.
  const current = paging && paging.number === order?.number ? paging : undefined;
  function page(cursor: Cursor, previous = current?.cursor ?? {}) {
    setNotice('');
    if (order) setPaging({ number: order.number, cursor, previous });
  }
  const lines = useQuery(PlanningCustomerOrderLines, {
    variables: { id, ...current?.cursor, buyers: false, articles, outstanding: false },
    skip: !order,
    fetchPolicy: 'no-cache',
  });
  const rows = lines.data?.planningCustomerOrderLines;
  const cancel = () => setEditor(undefined);
  function open(editor: Editor) {
    setNotice('');
    setEditor(editor);
  }
  const refresh = async (reset: boolean) => {
    cancel();
    const changingPage = reset && (current?.cursor.after || current?.cursor.before);
    if (reset) setPaging(undefined);
    // Changing variables fetches page one. Do not refetch the old cursor.
    await Promise.allSettled([
      header.refetch(),
      ...(order && !changingPage ? [lines.refetch()] : []),
    ]);
  };
  const reload = () => {
    setNotice('');
    return refresh(false);
  };
  async function saved() {
    setNotice('Customer order saved.');
    await refresh(
      editor === 'header' ||
        editor === 'add' ||
        (typeof editor === 'object' && editor.action === 'assign'),
    );
  }
  const editing = { cancel, reload, saved };
  const error = header.error ?? lines.error;
  useVisibleAnnouncement(order && !error && !header.loading ? notice : undefined);
  const back = (
    <Link
      className="text-link underline"
      to={planningLinks.customerOrders({ plant }).href}
      search={source}
    >
      Back to customer orders
    </Link>
  );
  return (
    <PageFrame
      title={order ? `Customer order ${order.number}` : 'Customer order'}
      actions={back}
      state={
        error
          ? { status: 'error', title: 'Could not load customer order', error, onRetry: reload }
          : header.loading
            ? { status: 'loading' }
            : { status: 'ready' }
      }
    >
      {header.loading ? (
        <p>Loading customer order…</p>
      ) : !order ? (
        <p>This customer order does not exist or you cannot see it.</p>
      ) : (
        <div className="grid gap-5">
          <div className="flex flex-wrap items-center gap-4">
            {order.customer ? (
              <Link
                className="text-link underline"
                to={coreLinks.customers.customer({ plant, customerId: order.customerId }).href}
              >
                {order.customer.name} ({order.customer.code})
              </Link>
            ) : (
              <span>Customer unavailable</span>
            )}
            <span>Reference: {order.customerOwnNumber ?? 'None'}</span>
            {!editor && editHeader && (
              <Button variant="outline" onClick={() => open('header')}>
                Edit order
              </Button>
            )}
            {!editor && addLine && <Button onClick={() => open('add')}>Add line</Button>}
          </div>
          {notice && <p>{notice}</p>}
          {editor === 'header' && <CustomerEntry mode="header" header={order} {...editing} />}
          {editor === 'add' && <CustomerEntry mode="add" orderId={id} {...editing} />}
          {lines.loading ? (
            <p>Loading lines…</p>
          ) : !rows?.edges.length ? (
            <p>No lines visible at this plant.</p>
          ) : (
            rows.edges.map(({ node }) => (
              <LineCard key={node.id} line={node} editor={editor} open={open} {...editing} />
            ))
          )}
          {!editor &&
            rows &&
            (rows.edges.length === 0 &&
            current &&
            (current.cursor.after || current.cursor.before) ? (
              <Button variant="outline" onClick={() => page(current.previous, {})}>
                Previous
              </Button>
            ) : (
              <OrderPager info={rows.pageInfo} change={page} />
            ))}
        </div>
      )}
    </PageFrame>
  );
}

function LineCard({
  line,
  editor,
  open,
  cancel,
  saved,
  reload,
}: {
  line: SavedLine;
  editor: Editor | undefined;
  open: (editor: Editor) => void;
  cancel: () => void;
  saved: () => Promise<void>;
  reload: () => Promise<void>;
}) {
  const { company, plantId, companyClient, companyCan, can, articles, assign, production } =
    useCustomerAccess();
  const formats = usePresentation();
  const time = usePlantTime();
  const [move] = useMutation(PlanningSetDeliveringPlant);
  const destination = company.plants.find((p) => p.id === line.deliveringPlantId);
  const edit =
    articles && (line.deliveringPlantId ? can : companyCan)('planning.customerOrder:update');
  const active =
    typeof editor === 'object' && editor.line.id === line.id ? editor.action : undefined;
  const targets = company.plants.filter((p) =>
    p.id === plantId
      ? articles
      : companyCan('planning.customerOrder:read') && companyCan('core.article:read'),
  );
  async function assignPlant(form: FormData) {
    const next = String(form.get('destination'));
    const sibling = !!next && next !== plantId;
    const input = setDeliveringPlant.input.parse({
      id: line.id,
      expectedVersion: line.version,
      ...(next ? { deliveringPlantId: next } : { clear: true }),
      ...(sibling && { companyId: company.id }),
    });
    await move({ variables: { input }, ...(sibling && { client: companyClient }) });
    await saved();
  }
  return (
    <section
      aria-label={`Line ${line.lineNumber}`}
      className="@container grid min-w-0 gap-4 rounded-xl border border-t-4 border-t-link bg-card p-5 text-sm"
    >
      <div className="grid gap-4 @lg:grid-cols-2 @3xl:grid-cols-4">
        <h2>
          <OrderArticle article={line.article ?? null} detail />
        </h2>
        <div>
          Ordered
          <strong className="block text-xl tabular-nums wrap-anywhere">
            {formatQuantity(line.quantity, line.stockUnit, formats)}
          </strong>
        </div>
        <div>
          Allocated across plants
          <strong className="block text-xl tabular-nums wrap-anywhere">
            {formatQuantity(line.allocatedQuantity, line.stockUnit, formats)}
          </strong>
        </div>
        <div>
          Wanted date
          <strong className="block text-xl tabular-nums">
            {time.formatDate(line.expectedDeliveryDate)}
          </strong>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t pt-3">
        <strong>Line {line.lineNumber}</strong>
        <span>Delivering plant: {destination?.name ?? 'Unassigned'}</span>
        {!editor && edit && (
          <Button variant="outline" onClick={() => open({ action: 'edit', line })}>
            Edit line
          </Button>
        )}
        {!editor && assign && (line.deliveringPlantId || targets.length > 0) && (
          <Button variant="outline" onClick={() => open({ action: 'assign', line })}>
            Change delivering plant
          </Button>
        )}
      </div>
      {active === 'edit' && (
        <CustomerEntry mode="edit" line={line} cancel={cancel} reload={reload} saved={saved} />
      )}
      {active === 'assign' && (
        <SaveForm submit={assignPlant} label="Save plant" cancel={cancel} reload={reload}>
          <SelectField
            name="destination"
            label="Delivering plant"
            defaultValue={line.deliveringPlantId ?? ''}
            options={[
              { value: '', label: 'Unassigned (company)' },
              ...targets.map((p) => ({ value: p.id, label: p.name })),
            ]}
            hint="Unlink supply from other plants first. A line moved to another plant will only appear there."
          />
        </SaveForm>
      )}
      {production && (
        <LineSupply
          key={line.version}
          line={line}
          open={() => open({ action: 'supply', line })}
          idle={!editor}
          active={active === 'supply'}
          cancel={cancel}
          saved={saved}
          reload={reload}
        />
      )}
    </section>
  );
}
