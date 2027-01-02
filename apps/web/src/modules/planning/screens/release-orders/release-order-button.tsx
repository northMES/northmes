// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { CombinedGraphQLErrors, type ErrorLike } from '@apollo/client';
import { useMutation } from '@apollo/client/react';
import { stockUnitCodes, unitOf } from '@northmes/contracts';
import { useState } from 'react';
import { SelectField } from '../../../../ui/components/select-field/index.ts';
import { hasErrorCode } from '../../../../ui/lib/graphql-errors.ts';
import { useVisibleAnnouncement } from '../../../../ui/lib/use-visible-announcement.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import type { BoardOrder } from './board.graphql.ts';
import { PlanningReleaseProductionOrder } from './release.graphql.ts';

/**
 * What a failed release shows: each GraphQL error's message with the errorCode of its DomainError,
 * such as core.command_rejected with the validator's message for a veto, or the message alone of an
 * error that carries no errorCode or never reached the server.
 */
function failureText(error: ErrorLike): string {
  if (!CombinedGraphQLErrors.is(error)) return error.message;
  return error.errors
    .map(({ message, extensions }) =>
      typeof extensions?.errorCode === 'string' ? `${message} (${extensions.errorCode})` : message,
    )
    .join(' ');
}

/**
 * Release on the row of a planned order, with the order's version as the expected version. The
 * button is in its loading state while the release runs, so a double click sends one release. The
 * normalized cache merges the answer into the order, so the row shows Released without another run
 * of the board's query; a failed release leaves the order as it was and shows the failure under
 * the button. An order that is not planned gets no button.
 */
export function ReleaseOrderButton({ order }: { readonly order: BoardOrder }) {
  const [release, { error, loading }] = useMutation(PlanningReleaseProductionOrder);
  const [verifiedStockUnit, setUnit] = useState<string>();
  const verify =
    verifiedStockUnit !== undefined ||
    hasErrorCode(error, 'planning.production_order.stock_unit_unknown');
  const failure = order.status === 'planned' && error ? failureText(error) : undefined;
  useVisibleAnnouncement(failure, 'assertive');
  if (order.status !== 'planned') return null;
  return (
    <div className="flex flex-col items-start gap-1">
      {verify && (
        <SelectField
          label="Original stock unit"
          placeholder="Choose a unit"
          required
          disabled={loading}
          hint="Check the original order before selecting its unit. Release records your confirmation."
          value={verifiedStockUnit ?? ''}
          onChange={(event) => setUnit(event.target.value)}
          options={stockUnitCodes.map((value) => ({ value, label: unitOf(value).label }))}
        />
      )}
      <Button
        variant="outline"
        aria-label={`Release order ${order.number}`}
        loading={loading}
        disabled={verify && !verifiedStockUnit}
        onClick={() =>
          release({
            variables: {
              input: {
                id: order.id,
                expectedVersion: order.version,
                ...(verifiedStockUnit ? { verifiedStockUnit } : {}),
              },
            },
          })
        }
      >
        Release
      </Button>
      {failure && <p className="max-w-xs text-xs text-destructive">{failure}</p>}
    </div>
  );
}
