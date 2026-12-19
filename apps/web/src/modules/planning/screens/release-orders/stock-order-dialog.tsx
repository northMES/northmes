// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { CombinedGraphQLErrors } from '@apollo/client';
import { useMutation, useQuery } from '@apollo/client/react';
import { createProductionOrder } from '@northmes/planning-contracts';
import { useState } from 'react';
import { SelectField } from '../../../../ui/components/select-field/index.ts';
import { TextField } from '../../../../ui/components/text-field/index.ts';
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
import { StockArticles } from './stock-articles.graphql.ts';

function StockOrderForm({
  id,
  saving,
  setSaving,
  close,
  created,
}: {
  readonly id: string;
  readonly saving: boolean;
  readonly setSaving: (saving: boolean) => void;
  readonly close: () => void;
  readonly created: () => void;
}) {
  const [search, setSearch] = useState('');
  const { data, loading, error, refetch } = useQuery(StockArticles, {
    variables: { search },
    fetchPolicy: 'no-cache',
  });
  const [create] = useMutation(PlanningCreateProductionOrder);
  const [failure, setFailure] = useState('');
  const options =
    data?.coreRoutings.edges
      .filter(({ node }) => node.operationCount > 0)
      .map(({ node }) => ({
        value: node.articleId,
        label: `${node.articleNumber}, ${node.articleName}`,
      })) ?? [];

  async function submit(form: FormData) {
    if (saving || loading) return;
    const time = form.get('deadlineTime');
    const number = form.get('number');
    const parsed = createProductionOrder.input.safeParse({
      id,
      articleId: form.get('articleId'),
      quantity: form.get('quantity'),
      deadlineDate: form.get('deadlineDate'),
      ...(time ? { deadlineTime: time } : {}),
      ...(number ? { number } : {}),
    });
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path[0];
      setFailure(
        field === 'quantity'
          ? 'Enter a positive quantity with up to 12 whole digits and 6 decimal places.'
          : field === 'number'
            ? 'Choose another number, up to 32 letters, digits, underscores or hyphens.'
            : 'Enter a valid plant date as YYYY-MM-DD and an optional time as HH:MM.',
      );
      return;
    }
    setFailure('');
    setSaving(true);
    try {
      await create({ variables: { input: parsed.data } });
      created();
    } catch (cause) {
      setFailure(
        CombinedGraphQLErrors.is(cause)
          ? cause.message
          : 'Could not confirm creation. Retry with the same entries.',
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <form
      className="grid gap-4"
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
        <div role="alert">
          Could not load articles.{' '}
          <Button type="button" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : loading ? (
        <p role="status">Loading articles…</p>
      ) : options.length === 0 ? (
        <p role="status">
          {search
            ? 'No matching articles. Change the search.'
            : 'Assign an article to this plant and add a routing operation first.'}
        </p>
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
        hint="Use the article's stock unit."
        disabled={saving}
        required
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          name="deadlineDate"
          label="Deadline date"
          placeholder="YYYY-MM-DD"
          disabled={saving}
          required
        />
        <TextField
          name="deadlineTime"
          label="Deadline time"
          placeholder="HH:MM"
          optional
          disabled={saving}
        />
      </div>
      <TextField
        name="number"
        label="Order number"
        optional
        placeholder={`PO-${id.slice(-12).toUpperCase()}`}
        disabled={saving}
      />
      {failure && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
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

export function StockOrderDialog({ refresh }: { readonly refresh: () => Promise<unknown> }) {
  const [id, setId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  return (
    <>
      <Dialog
        open={id !== null}
        onOpenChange={(open) => {
          if (!saving) setId(open ? crypto.randomUUID() : null);
        }}
      >
        <DialogTrigger render={<Button />}>New stock order</DialogTrigger>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>New stock order</DialogTitle>
            <DialogDescription>
              Use plant time. Leave the time blank to follow the plant rule. Release the order from
              the list when ready.
            </DialogDescription>
          </DialogHeader>
          {id && (
            <StockOrderForm
              id={id}
              saving={saving}
              setSaving={setSaving}
              close={() => setId(null)}
              created={() => {
                setId(null);
                setFailed(false);
                void refresh().catch(() => setFailed(true));
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      {failed && <p role="alert">Order created. Reload to see it.</p>}
    </>
  );
}
