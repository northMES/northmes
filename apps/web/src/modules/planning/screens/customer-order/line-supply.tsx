// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import { formatNumber, formatQuantity, parseQuantity } from '@northmes/contracts/format';
import { planningLinks, setProductionOrderDemand } from '@northmes/planning-contracts';
import { usePresentation } from '@northmes/ui';
import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { SelectField } from '../../../../ui/components/select-field/index.ts';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { useVisibleAnnouncement } from '../../../../ui/lib/use-visible-announcement.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import { SaveForm } from '../../components/customer-entry/index.ts';
import { type Cursor, OrderPager } from '../../components/order-pager/index.ts';
import { CustomerSupplyCandidates } from '../../order-candidates.graphql.ts';
import { CustomerLineSupply, type CustomerLineSupplyQuery } from '../../order-supply.graphql.ts';
import { PlanningSetProductionOrderDemand } from '../../set-supply.graphql.ts';
import { type SavedLine, useCustomerAccess } from '../../use-customer-access.ts';

type Supply = CustomerLineSupplyQuery['planningProductionOrderDemands']['edges'][number]['node'];
type Actions = {
  line: SavedLine;
  saved: () => Promise<void>;
  reload: () => Promise<void>;
  cancel: () => void;
};
// numeric(18,6) has more significant digits than a JS number.
function micros(text: string) {
  const [whole, fraction = ''] = text.split('.');
  return BigInt(`${whole}${fraction.padEnd(6, '0')}`);
}
function decimal(value: bigint) {
  const digits = value.toString().padStart(7, '0');
  return `${digits.slice(0, -6)}.${digits.slice(-6)}`;
}
type Selection = { id: string; number: string; version: number; quantity: string };
export function LineSupply({
  open,
  active,
  idle,
  ...actions
}: Actions & { open: () => void; active: boolean; idle: boolean }) {
  const { line } = actions;
  const { plant, supply } = useCustomerAccess();
  const formats = usePresentation();
  const [cursor, page] = useState<Cursor>({});
  const [remove, setRemove] = useState<Supply>();
  const [unlink] = useMutation(PlanningSetProductionOrderDemand);
  const { data, error, loading, refetch } = useQuery(CustomerLineSupply, {
    variables: { line: line.id, ...cursor },
    skip: micros(line.allocatedQuantity) === 0n,
    fetchPolicy: 'no-cache',
  });
  const links = data?.planningProductionOrderDemands;
  useVisibleAnnouncement(
    !loading && error ? 'Could not load supply. Try again.' : undefined,
    'assertive',
  );
  async function retire() {
    if (!remove) return;
    await unlink({
      variables: {
        input: {
          id: remove.productionOrderId,
          expectedVersion: remove.productionOrderVersion,
          expectedLineVersion: line.version,
          customerOrderLineId: line.id,
          unlink: true,
        },
      },
    });
    await actions.saved();
  }
  return (
    <div className="grid gap-3">
      <h3 className="font-semibold">Supply at this plant</h3>
      {loading ? (
        <p>Loading allocations…</p>
      ) : error ? (
        <div>
          Could not load supply.{' '}
          <Button variant="outline" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : links?.edges.length ? (
        links.edges.map(({ node }) => (
          <div key={node.id} className="flex flex-wrap items-center gap-3">
            <Link
              className="font-mono text-link underline"
              to={planningLinks.orders.order({ plant, orderId: node.productionOrderId }).href}
              search={{ source: 'plant' }}
            >
              {node.productionOrderNumber}
            </Link>
            <span className="tabular-nums">
              {formatQuantity(node.quantity, line.stockUnit, formats)}
            </span>
            {idle && supply && (
              <Button
                variant="outline"
                onClick={() => {
                  setRemove(node);
                  open();
                }}
              >
                Unlink {node.productionOrderNumber}
              </Button>
            )}
          </div>
        ))
      ) : (
        <p>No supply linked at this plant.</p>
      )}
      {idle && <OrderPager info={links?.pageInfo} change={page} />}
      {idle && supply && (
        <Button
          className="justify-self-start"
          variant="outline"
          onClick={() => {
            setRemove(undefined);
            open();
          }}
        >
          Allocate supply
        </Button>
      )}
      {active && remove && (
        <SaveForm
          submit={retire}
          label="Confirm unlink"
          cancel={actions.cancel}
          reload={actions.reload}
        >
          Remove the allocation from {remove.productionOrderNumber}? The production order stays
          saved.
        </SaveForm>
      )}
      {active && !remove && <Allocation {...actions} />}
    </div>
  );
}

function Allocation({ line, cancel, saved, reload }: Actions) {
  const { plant, can } = useCustomerAccess();
  const presentation = usePresentation();
  const [formats] = useState(presentation);
  const [cursor, page] = useState<Cursor>({});
  const [search, setSearch] = useState('');
  const [id, choose] = useState('');
  const candidates = useQuery(CustomerSupplyCandidates, {
    variables: { ...cursor, search },
    fetchPolicy: 'no-cache',
  });
  const orders = candidates.data?.planningProductionOrderList;
  const choices =
    orders?.edges
      .map((e) => e.node)
      .filter((o) => o.article?.id === line.articleId && o.stockUnit === line.stockUnit) ?? [];
  const selected = choices.find((o) => o.id === id);
  const limit = useCapacity(line, selected);
  useVisibleAnnouncement(
    !candidates.loading && candidates.error
      ? 'Could not load production orders. Try again.'
      : selected && limit?.error
        ? 'Could not verify available supply. Reload.'
        : undefined,
    'assertive',
  );
  const [allocate] = useMutation(PlanningSetProductionOrderDemand);
  async function save(form: FormData) {
    if (!selected || !limit || limit.error) return;
    const quantity = parseQuantity(String(form.get('allocation')).trim(), formats);
    const parsed = setProductionOrderDemand.input.safeParse({
      id: selected.id,
      expectedVersion: selected.version,
      customerOrderLineId: line.id,
      expectedLineVersion: line.version,
      quantity,
    });
    if (!parsed.success) throw new RangeError('Enter a positive allocation.');
    if (micros(quantity) > limit.maximum)
      throw new RangeError('The quantity exceeds the available production or outstanding demand.');
    await allocate({ variables: { input: parsed.data } });
    await saved();
  }
  return (
    <SaveForm
      label="Save allocation"
      submit={save}
      cancel={cancel}
      reload={reload}
      disabled={!selected || !limit || limit.error || limit.maximum === 0n}
    >
      <TextField
        label="Find a production order"
        value={search}
        maxLength={100}
        onChange={(e) => {
          setSearch(e.target.value);
          page({});
          choose('');
        }}
      />
      {candidates.loading ? (
        <p>Loading production orders…</p>
      ) : candidates.error || !choices.length ? (
        <div>
          <p>
            {candidates.error
              ? 'Could not load production orders.'
              : 'No matching production orders on this page. Search by number or try another page.'}
          </p>
          <Link className="text-link underline" to={planningLinks.release({ plant }).href}>
            {can('planning.productionOrder:create') && can('core.routing:read')
              ? 'Open production orders to create a stock order'
              : 'Open production orders'}
          </Link>{' '}
          <Button type="button" variant="outline" onClick={() => void candidates.refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <SelectField
          label="Production order"
          placeholder="Choose a production order"
          required
          value={id}
          onChange={(e) => choose(e.target.value)}
          options={choices.map((o) => ({
            value: o.id,
            label: `${o.number}, ${formatQuantity(o.quantity, line.stockUnit, formats)}`,
          }))}
        />
      )}
      <OrderPager
        info={orders?.pageInfo}
        change={(c) => {
          page(c);
          choose('');
        }}
      />
      {selected &&
        (!limit ? (
          <p>Checking available quantity…</p>
        ) : limit.error ? (
          <div>
            Could not verify available supply.{' '}
            <Button type="button" onClick={reload}>
              Reload
            </Button>
          </div>
        ) : (
          <TextField
            key={id}
            label="Allocation quantity"
            name="allocation"
            required
            inputMode="decimal"
            defaultValue={limit.current ? formatNumber(limit.current, formats) : ''}
            hint={`Maximum ${formatQuantity(decimal(limit.maximum), line.stockUnit, formats)}. This replaces any previous allocation from this order.`}
          />
        ))}
    </SaveForm>
  );
}

/** Include every active link on the selected order, even those on later pages. */
function useCapacity(line: SavedLine, order: Selection | undefined) {
  const client = useApolloClient();
  const [result, setResult] = useState<
    | { id: string; error: true }
    | { id: string; error: false; maximum: bigint; current: string | undefined }
  >();
  useEffect(() => {
    let cancelled = false;
    setResult(undefined);
    async function load(selected: Selection) {
      let after: string | undefined;
      let free = micros(selected.quantity);
      let current: string | undefined;
      do {
        const response = await client.query({
          query: CustomerLineSupply,
          variables: { order: selected.id, after },
          fetchPolicy: 'no-cache',
        });
        if (cancelled) return;
        const page: CustomerLineSupplyQuery['planningProductionOrderDemands'] | undefined =
          response.data?.planningProductionOrderDemands;
        if (!page) throw new Error();
        for (const { node } of page.edges) {
          if (node.productionOrderVersion !== selected.version) throw new Error();
          if (node.customerOrderLineId === line.id) {
            if (node.lineVersion !== line.version) throw new Error();
            current = node.quantity;
          } else free -= micros(node.quantity);
        }
        after = page.pageInfo.hasNextPage ? (page.pageInfo.endCursor ?? undefined) : undefined;
      } while (after);
      const needed =
        micros(line.quantity) - micros(line.allocatedQuantity) + micros(current ?? '0');
      setResult({ id: selected.id, error: false, maximum: free < needed ? free : needed, current });
    }
    if (order)
      void load(order).catch(() => {
        if (!cancelled) setResult({ id: order.id, error: true });
      });
    return () => {
      cancelled = true;
    };
  }, [client, line, order]);
  return result?.id === order?.id ? result : undefined;
}
