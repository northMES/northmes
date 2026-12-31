// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { ApolloClient } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { usePresentation } from '@northmes/ui';
import { useShell } from '@northmes/web-sdk';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { TextField } from '../../ui/components/text-field/index.ts';
import { announce, attachAlerts } from '../../ui/lib/announce.ts';
import { Button } from '../../ui/primitives/button.tsx';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/primitives/dialog.tsx';
import { PlanningBreakSoftLock } from './break-soft-lock.graphql.ts';
import { PlanningCommitScheduleChanges } from './commit-schedule-changes.graphql.ts';
import { PlanningMyDraft } from './my-draft.graphql.ts';
import { PlantDraftContext, type ReservationTarget } from './planning-draft.tsx';
import { ReapplyJob } from './reapply-job.graphql.ts';
import { PlanningReplaceDraft } from './replace-draft.graphql.ts';
import { reservationSince } from './reservation-text.ts';
import { createServerDraft, type ServerDraft } from './server-draft.ts';
import {
  PlanningSetOperationLocked,
  type PlanningSetOperationLockedMutationVariables,
} from './set-operation-locked.graphql.ts';
import { useBoardRefresh } from './use-board-refresh.ts';

const sessions = new WeakMap<ApolloClient, Map<string, ServerDraft>>();
function sessionFor(client: ApolloClient, plant: string) {
  const plants = sessions.get(client) ?? new Map<string, ServerDraft>();
  const existing = plants.get(plant);
  if (existing) return existing;
  const session = createServerDraft(
    {
      async currentJob(orderId, jobOrderId) {
        const { data } = await client.query({
          query: ReapplyJob,
          variables: { orderId },
          fetchPolicy: 'no-cache',
        });
        return data?.planningGanttJobs.find((job) => job.id === jobOrderId);
      },
      async read() {
        const { data } = await client.query({
          query: PlanningMyDraft,
          context: { queryDeduplication: false },
          fetchPolicy: 'no-cache',
        });
        if (!data) throw new Error('Missing draft.');
        return data.planningMyDraft;
      },
      async replace(input) {
        const { data } = await client.mutate({
          mutation: PlanningReplaceDraft,
          variables: { input },
          fetchPolicy: 'no-cache',
        });
        if (!data) throw new Error('Missing replacement.');
        return data.planningReplaceDraft;
      },
      async transfer(input) {
        const { data } = await client.mutate({
          mutation: PlanningBreakSoftLock,
          variables: { input },
          fetchPolicy: 'no-cache',
        });
        if (!data) throw new Error('Missing reservation result.');
        return data.planningBreakSoftLock;
      },
      async commit(input) {
        const { data } = await client.mutate({
          mutation: PlanningCommitScheduleChanges,
          variables: { input },
          fetchPolicy: 'no-cache',
        });
        if (!data) throw new Error('Missing commit result.');
        return data.planningCommitScheduleChanges;
      },
    },
    plant,
  );
  plants.set(plant, session);
  sessions.set(client, plants);
  return session;
}

function TransferDialog({
  connected,
  target,
  session,
  close,
  refresh,
}: {
  connected: boolean;
  target: ReservationTarget;
  session: ServerDraft;
  close: () => void;
  refresh: () => void;
}) {
  const formats = usePresentation();
  const reservation = reservationSince(target.holder, target.takenAt, target.timeZone, formats);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const valid = connected && reason.trim().length >= 3 && reason.length <= 500;
  async function submit() {
    if (busy || !valid || failed) return;
    setBusy(true);
    const success = await session.transfer({
      productionOrderId: target.productionOrderId,
      expectedHolderId: target.expectedHolderId,
      expectedReservationId: target.expectedReservationId,
      reason,
    });
    setBusy(false);
    if (!success) {
      setFailed(true);
      announce('Could not confirm the reservation. Reload the draft and check the holder.');
      return;
    }
    close();
    refresh();
    announce(`Reservation for ${target.number} transferred to your draft.`);
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent showCloseButton={!busy} finalFocus={() => target.anchor}>
        <DialogHeader>
          <DialogTitle>Break soft lock on {target.number}</DialogTitle>
          <DialogDescription>
            Reserved by {reservation}. This reserves the entire order for you. The other planner
            keeps their private moves but loses the reservation.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <TextField
            label="Reason"
            name="reason"
            hint="Enter 3 to 500 characters. The reason is recorded."
            required
            maxLength={500}
            value={reason}
            disabled={busy || failed}
            onChange={(event) => setReason(event.target.value)}
          />
          {!connected && <p>Live updates paused. Reconnecting…</p>}
          {failed && (
            <p>Could not confirm the reservation. Reload the draft and check the holder.</p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || failed} loading={busy}>
              Transfer reservation
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function PlantDraft({
  refreshingFrame,
  initialCursor,
  permissions,
  refresh,
  loadedJobIds,
  reservations,
  isPartial,
  children,
}: {
  readonly permissions: readonly string[];
  readonly refreshingFrame: boolean;
  readonly initialCursor: string;
  readonly refresh: () => Promise<void>;
  readonly loadedJobIds: ReadonlySet<string>;
  readonly reservations: Map<string, number>;
  readonly isPartial: () => boolean;
  readonly children: ReactNode;
}) {
  const { plant } = useShell();
  const client = useApolloClient();
  // A poll can replace the frame and its placement cache while Save is in flight.
  const currentRefresh = useRef(refresh);
  useLayoutEffect(() => {
    currentRefresh.current = refresh;
  }, [refresh]);
  const lock = permissions.includes('planning.jobOrder:lock');
  const [target, setTarget] = useState<ReservationTarget>();
  const canTransfer = lock && permissions.includes('planning.jobOrder:breakLock');
  const session = useMemo(
    () => (lock ? sessionFor(client, plant) : undefined),
    [client, plant, lock],
  );
  useEffect(() => {
    const detachAlerts = attachAlerts(session);
    if (!session) return detachAlerts;
    const announceTransfers = () => {
      const jobs = session.takeTransfers();
      if (!jobs.length) return;
      announce(
        `Another planner took the reservation for ${jobs.join(', ')}. ${jobs.length === 1 ? 'Your change is' : 'Your changes are'} still in My draft.`,
        'assertive',
      );
    };
    const unsubscribe = session.subscribe(announceTransfers);
    announceTransfers();
    void session.load();
    return () => {
      unsubscribe();
      detachAlerts();
    };
  }, [session]);
  const live = useBoardRefresh(
    initialCursor,
    loadedJobIds,
    refresh,
    reservations,
    isPartial,
    () => void session?.load(),
  );
  const connected = live && !refreshingFrame;
  async function setOperationLocked(input: PlanningSetOperationLockedMutationVariables['input']) {
    try {
      const { data } = await client.mutate({
        mutation: PlanningSetOperationLocked,
        variables: { input },
        fetchPolicy: 'no-cache',
      });
      if (data?.planningSetOperationLocked.isLocked !== input.locked)
        throw new Error('Missing lock result.');
    } catch {
      throw new Error(
        'Could not confirm the lock change. Close this dialog and check the operation and its reservation before trying again.',
      );
    } finally {
      refresh();
    }
  }
  return (
    <PlantDraftContext.Provider
      value={{
        session,
        connected,
        refresh: () => currentRefresh.current(),
        canSave: permissions.includes('planning.jobOrder:schedule'),
        ...(lock && connected && { setOperationLocked }),
        ...(canTransfer && connected && { requestTransfer: setTarget }),
      }}
    >
      {children}
      {canTransfer && session && target && (
        <TransferDialog
          connected={connected}
          target={target}
          session={session}
          close={() => setTarget(undefined)}
          refresh={refresh}
        />
      )}
    </PlantDraftContext.Provider>
  );
}
