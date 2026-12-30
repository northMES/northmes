// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { createProductionOrder } from '@northmes/planning-contracts';
import { useState } from 'react';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../ui/primitives/dialog.tsx';

// Stock quantities have six decimal places. Keep the original decimal text until subtraction.
function millionths(value: string) {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(`${whole}${fraction.padEnd(6, '0')}`);
}

function stockQuantity(amount: bigint) {
  const digits = amount.toString().padStart(7, '0');
  return `${digits.slice(0, -6)}.${digits.slice(-6)}`.replace(/\.?0+$/, '');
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
  const [input, setInput] = useState('');
  const parsed = createProductionOrder.fields.shape.quantity.safeParse(input.trim());
  const remaining = parsed.success ? millionths(quantity) - millionths(parsed.data) : undefined;
  const valid = remaining !== undefined && remaining > 0n;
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
            if (parsed.success && valid && !unavailable) onAdd(parsed.data);
          }}
        >
          <TextField
            label="Quantity for new job"
            inputMode="decimal"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            hint={`Enter more than zero and less than ${quantity}, with up to six decimal places.`}
            {...(input &&
              !valid && { error: 'Enter a valid quantity that leaves some on the original job.' })}
          />
          <p role="status">
            {unavailable ?? (valid ? `Remaining on ${number}: ${stockQuantity(remaining)}` : '')}
          </p>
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
