// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useMutation } from '@apollo/client/react';
import { unitOf } from '@northmes/contracts';
import { formatNumber, parseQuantity } from '@northmes/contracts/format';
import { recordStockCount } from '@northmes/planning-contracts';
import { usePresentation } from '@northmes/ui';
import { useContext, useRef, useState } from 'react';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { TextareaField } from '../../../../ui/components/textarea-field/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { hasErrorCode, isForbidden } from '../../../../ui/lib/graphql-errors.ts';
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
import type { PlanningManualStockItemQuery } from './manual-stock-item.graphql.ts';
import { PlanningRecordStockCount } from './record-stock-count.graphql.ts';

type Item = NonNullable<PlanningManualStockItemQuery['planningManualStockItem']>;
export function CountDialog({
  item,
  warehouse,
  refreshing,
  refresh,
}: {
  item: Item;
  warehouse: string;
  refreshing: boolean;
  refresh: (confirmed: boolean) => Promise<void>;
}) {
  const presentation = usePresentation();
  const pending = useContext(PlantFormatsPending);
  const [draft, setDraft] = useState<{ formats: typeof presentation; item: Item } | null>(null);
  const [save, { loading }] = useMutation(PlanningRecordStockCount);
  const sending = useRef(false);
  const [failure, setFailure] = useState('');
  const [reload, setReload] = useState(false);
  function reportFailure(message: string) {
    setFailure(message);
    announce(message, 'assertive');
  }
  function change(open: boolean) {
    if (sending.current || (open && (pending || refreshing))) return;
    if (!reload) setFailure('');
    setDraft(open ? { formats: presentation, item } : null);
  }
  async function submit(form: FormData) {
    if (!draft || sending.current || reload || pending) return;
    const { articleId, warehouseId, version, stockUnit } = draft.item;
    let quantity: string;
    try {
      quantity = parseQuantity(String(form.get('quantity')).trim(), draft.formats);
    } catch (error) {
      reportFailure(error instanceof RangeError ? error.message : 'Check the quantity.');
      return;
    }
    const result = recordStockCount.input.safeParse({
      articleId,
      warehouseId,
      expectedVersion: version,
      stockUnit,
      quantity,
      reason: form.get('reason'),
    });
    if (!result.success) {
      reportFailure(
        quantity.startsWith('-')
          ? 'Enter zero or a positive quantity.'
          : 'Enter a reason of 1 to 500 characters.',
      );
      return;
    }
    sending.current = true;
    setFailure('');
    try {
      const response = await save({ variables: { input: result.data } });
      if (!response.data?.planningRecordStockCount) throw new Error('Unconfirmed count');
      setDraft(null);
      announce('Count saved.');
      void refresh(true).catch(() => {
        /* StockDetail shows the failed read. */
      });
    } catch (error) {
      setReload(true);
      reportFailure(
        hasErrorCode(error, 'core.version_conflict')
          ? 'The count or unit changed. Reload stock and check the new value before counting again.'
          : isForbidden(error)
            ? 'You no longer have permission to record counts.'
            : 'Save unconfirmed. Reload stock and check history before trying again.',
      );
    } finally {
      sending.current = false;
    }
  }
  return (
    <Dialog open={!!draft} onOpenChange={change}>
      <DialogTrigger aria-disabled={refreshing} disabled={pending} render={<Button />}>
        Record count
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Record count</DialogTitle>
          <DialogDescription>
            {item.articleCode} · {item.articleName} at {warehouse}. Enter the full physical
            quantity.
          </DialogDescription>
        </DialogHeader>
        {draft && (
          <form
            className="grid gap-4"
            onChange={() => {
              if (!reload) setFailure('');
            }}
            onSubmit={(event) => {
              event.preventDefault();
              void submit(new FormData(event.currentTarget));
            }}
          >
            <TextField
              name="quantity"
              label="Quantity"
              required
              inputMode="decimal"
              disabled={loading || reload}
              hint={`Unit: ${unitOf(draft.item.stockUnit).symbol}. Example: ${formatNumber('1234.5', draft.formats)}. Up to six decimal places.`}
            />
            <TextareaField
              name="reason"
              label="Reason"
              disabled={loading || reload}
              maxLength={500}
              required
            />
            {failure && <p className="text-sm text-destructive">{failure}</p>}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={loading}
                onClick={() => change(false)}
              >
                Cancel
              </Button>
              {reload ? (
                <Button
                  type="button"
                  onClick={() => {
                    change(false);
                    void refresh(false)
                      .then(() => setReload(false))
                      .catch(() => {
                        /* StockDetail shows the failed read. */
                      });
                  }}
                >
                  Reload stock
                </Button>
              ) : (
                <Button type="submit" disabled={pending} loading={loading}>
                  Save count
                </Button>
              )}
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
