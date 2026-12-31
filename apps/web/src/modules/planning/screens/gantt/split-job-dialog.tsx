// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { formatNumber, type Presentation, parseQuantity } from '@northmes/contracts/format';
import { createProductionOrder } from '@northmes/planning-contracts';
import { usePresentation } from '@northmes/ui';
import { useEffect, useState } from 'react';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../ui/primitives/dialog.tsx';
import { remainingQuantity } from '../../split-quantity.ts';

function splitQuantity(input: string, formats: Presentation) {
  if (!input) return {};
  try {
    const quantity = parseQuantity(input.trim(), formats);
    return { parsed: createProductionOrder.fields.shape.quantity.safeParse(quantity).data };
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return { error: error.message };
  }
}

export function SplitJobDialog({
  number,
  quantity,
  unavailable,
  onAdd,
  onClose,
}: {
  readonly number: string;
  readonly quantity: string;
  readonly unavailable?: string | undefined;
  readonly onAdd: (quantity: string) => void;
  readonly onClose: () => void;
}) {
  const presentation = usePresentation();
  const [formats] = useState(presentation);
  const [input, setInput] = useState('');
  const { parsed, error } = splitQuantity(input, formats);
  const remaining = parsed ? remainingQuantity(quantity, parsed) : undefined;
  const valid = remaining !== undefined;
  const message =
    unavailable ?? (valid ? `Remaining on ${number}: ${formatNumber(remaining, formats)}` : '');
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => announce(message), 300);
    return () => clearTimeout(timer);
  }, [message]);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Split job {number}</DialogTitle>
          <DialogDescription>
            Save creates a new unplaced job with its own setup. The original job keeps the remaining
            quantity.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (parsed && valid && !unavailable) onAdd(parsed);
          }}
        >
          <TextField
            label="Quantity for new job"
            inputMode="decimal"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            hint={`Enter more than zero and less than ${formatNumber(quantity, formats)}, with up to six decimal places.`}
            {...(input &&
              !valid && {
                error: error ?? 'Enter a valid quantity that leaves some on the original job.',
              })}
          />
          <p>{message}</p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || !!unavailable}>
              Add to draft
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
