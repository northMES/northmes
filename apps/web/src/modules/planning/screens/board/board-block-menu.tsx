// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import { planningLinks } from '@northmes/planning-contracts';
import { usePresentation } from '@northmes/ui';
import { useNavigate } from '@tanstack/react-router';
import { useContext, useEffect, useId, useRef } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
} from '../../../../ui/primitives/dropdown-menu.tsx';
import type { GanttSnapshot } from '../../gantt-data.ts';
import { PlantDraftContext } from '../../planning-draft.tsx';
import { reservationText } from '../../reservation-text.ts';
import { moveRefusalOf, noMachineReason, refusalMessage } from '../gantt/gantt-move.ts';

/**
 * The block menu (plan 07, Moving without dragging; design D3, IN7): Move, which opens the Move
 * dialog, and Open order, at the block that Shift+F10, the context menu key or a right click opened
 * it from; Escape returns focus to the block. A job order that cannot move keeps Move, disabled and
 * named with the reason. A planner with transfer permission can take over a held order.
 */
export function BlockMenu({
  canMove,
  menu,
  open,
  snapshot,
  plant,
  onClose,
  onMove,
}: {
  /** The job order and block of the menu, kept after it closes, so it fades out as it was. */
  readonly menu: { readonly jobOrderId: string; readonly anchor: HTMLElement } | undefined;
  readonly open: boolean;
  readonly snapshot: GanttSnapshot;
  readonly canMove: boolean;
  readonly plant: string;
  readonly onClose: () => void;
  readonly onMove: (jobOrderId: string) => void;
}) {
  const formats = usePresentation();
  const navigate = useNavigate();
  const live = useContext(PlantDraftContext);
  const order =
    menu === undefined
      ? undefined
      : snapshot.productionOrders.find((each) =>
          each.jobOrders.some((row) => row.id === menu.jobOrderId),
        );
  const row = order?.jobOrders.find((each) => each.id === menu?.jobOrderId);
  const operation = order?.operations.find((each) => each.id === row?.operationId);
  const noMachine = operation && noMachineReason(operation);
  const refused = menu === undefined ? undefined : moveRefusalOf(snapshot, menu.jobOrderId);
  const reasonId = useId();
  // Move hands focus to the Move dialog: the menu then returns none to the block when its exit
  // ends, which in a browser comes after the dialog has opened and taken focus.
  const toDialog = useRef(false);
  useEffect(() => {
    if (open) toDialog.current = false;
  }, [open, menu]);
  return (
    <DropdownMenu
      open={open && menu !== undefined}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DropdownMenuContent
        anchor={menu?.anchor}
        aria-label={`Actions for ${row?.displayNumber ?? ''}`}
        finalFocus={() => (toDialog.current ? false : (menu?.anchor ?? false))}
        className="w-56"
      >
        {/* A Move that cannot run keeps its place, named Move and described by its reason (D3). */}
        {canMove && (
          <DropdownMenuItem
            disabled={refused !== undefined || noMachine !== undefined}
            aria-describedby={refused === undefined && !noMachine ? undefined : reasonId}
            onClick={() => {
              if (menu === undefined || refused !== undefined || noMachine) return;
              toDialog.current = true;
              onMove(menu.jobOrderId);
            }}
          >
            Move
          </DropdownMenuItem>
        )}
        {canMove && (noMachine || refused !== undefined) && row !== undefined && (
          <p id={reasonId} className="px-2 pb-1 text-xs text-muted-foreground">
            {refused ? refusalMessage(row.displayNumber, refused) : noMachine}
          </p>
        )}
        {live?.requestTransfer && row?.holderId && row.reservationId && order && menu && (
          <DropdownMenuItem
            disabled={live.session?.get().phase !== 'ready'}
            onClick={() => {
              if (!row.holderId || !row.reservationId) return;
              toDialog.current = true;
              onClose();
              live.requestTransfer?.({
                productionOrderId: order.id,
                number: order.number,
                expectedHolderId: row.holderId,
                reservation: reservationText(row, snapshot.plant.timeZone, formats),
                expectedReservationId: row.reservationId,
                anchor: menu.anchor,
              });
            }}
          >
            Break soft lock
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onClick={() => {
            if (order === undefined) return;
            onClose();
            void navigate({
              href: planningLinks.orders.order(
                { plant, orderId: order.id },
                live ? { source: 'plant' } : {},
              ).href,
            });
          }}
        >
          Open order
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
