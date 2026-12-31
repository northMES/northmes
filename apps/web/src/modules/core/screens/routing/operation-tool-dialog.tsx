// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { CombinedGraphQLErrors } from '@apollo/client';
import { useMutation } from '@apollo/client/react';
import { formatNumber, parseDecimal } from '@northmes/contracts/format';
import { updateOperationTool } from '@northmes/core-contracts';
import { usePresentation } from '@northmes/ui';
import { type RefObject, useContext, useEffect, useState } from 'react';
import { SelectField } from '../../../../ui/components/select-field/index.ts';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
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
import { useEveryPage } from '../../master-data/use-every-page.ts';
import type { ToolAssignment } from '../../operation-tools.graphql.ts';
import type { MeasuredOperation } from '../../routings-data.ts';
import { CoreTools } from '../../tools.graphql.ts';
import { CoreAddOperationTool } from './add-operation-tool.graphql.ts';
import { CoreRemoveOperationTool } from './remove-operation-tool.graphql.ts';
import { CoreUpdateOperationTool } from './update-operation-tool.graphql.ts';

type Props = {
  refresh: (message: string) => Promise<void>;
  addButton?: RefObject<HTMLButtonElement | null>;
} & (
  | { action: 'Add'; operation: MeasuredOperation; links: readonly ToolAssignment[] }
  | { action: 'Edit' | 'Remove'; link: ToolAssignment }
);

function ToolPicker({
  links,
  choose,
  value,
  disabled,
}: {
  links: readonly ToolAssignment[];
  choose: (id: string) => void;
  value: string;
  disabled: boolean;
}) {
  const { data, error, pageError, loading } = useEveryPage(
    CoreTools,
    'coreTools',
    { includeArchived: false },
    'cache-and-network',
  );
  const taken = new Set(links.map((link) => link.toolId));
  const options = data?.coreTools.edges
    .filter(({ node }) => !taken.has(node.id) && node.archivedAt === null)
    .map(({ node }) => ({ value: node.id, label: `${node.code}, ${node.name}` }));
  const message =
    error || pageError
      ? 'Could not load tools. Close and reopen to try again.'
      : loading || !data || data.coreTools.pageInfo.hasNextPage
        ? 'Loading tools…'
        : !options?.length
          ? 'No more active tools are available at this plant.'
          : undefined;
  useEffect(() => announce(message ?? 'Tools loaded.'), [message]);
  if (message || !options) return <p>{message}</p>;
  return (
    <SelectField
      label="Tool"
      required
      placeholder="Choose a tool"
      options={options}
      disabled={disabled}
      value={value}
      onChange={(event) => choose(event.currentTarget.value)}
    />
  );
}

export function OperationToolDialog(props: Props) {
  const presentation = usePresentation();
  const pending = useContext(PlantFormatsPending) && props.action !== 'Remove';
  // A refresh must not change the meaning of separators in an unfinished edit.
  const [formats, setFormats] = useState<typeof presentation>();
  const open = formats !== undefined;
  const [failure, setFailure] = useState('');
  const [toolId, choose] = useState('');
  const [saving, setSaving] = useState(false);
  const [add] = useMutation(CoreAddOperationTool);
  const [edit] = useMutation(CoreUpdateOperationTool);
  const [remove] = useMutation(CoreRemoveOperationTool);
  const label =
    props.action === 'Add'
      ? `Add tool to operation ${props.operation.operationNumber}`
      : `${props.action} ${props.link.code}`;

  function change(next: boolean) {
    if (saving || (next && pending)) return;
    choose('');
    setFailure('');
    setFormats(next ? presentation : undefined);
  }
  function report(message: string) {
    setFailure(message);
    announce(message);
  }
  async function submit(form: FormData) {
    if (saving || !formats) return;
    const text = String(form.get('pieces') ?? '').trim();
    let piecesPerCycle: string | undefined;
    try {
      piecesPerCycle = text ? parseDecimal(text, formats) : undefined;
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      report(error.message);
      return;
    }
    if (!updateOperationTool.fields.safeParse({ piecesPerCycle }).success) {
      report(
        `Enter a positive count with up to six decimal places, for example ${formatNumber(7.25, formats)}, or leave it blank.`,
      );
      return;
    }
    setSaving(true);
    setFailure('');
    const removing = props.action === 'Remove';
    announce(removing ? 'Removing tool assignment…' : 'Saving tool assignment…');
    try {
      if (props.action === 'Add') {
        await add({
          variables: {
            input: {
              id: crypto.randomUUID(),
              routingOperationId: props.operation.id,
              toolId,
              piecesPerCycle,
            },
          },
        });
      } else {
        const input = { id: props.link.id, expectedVersion: props.link.version };
        if (props.action === 'Remove') await remove({ variables: { input } });
        else await edit({ variables: { input: { ...input, piecesPerCycle } } });
      }
      setFormats(undefined);
      await props.refresh(removing ? 'Tool assignment removed.' : 'Tool assignment saved.');
    } catch (error) {
      report(
        CombinedGraphQLErrors.is(error)
          ? `${error.message} Close and reload the routing to see the latest assignments.`
          : 'Could not confirm the change. Reload the routing to check the assignment.',
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger
        ref={props.action === 'Add' ? props.addButton : undefined}
        disabled={pending}
        render={<Button variant="outline" aria-label={label} aria-disabled={saving || pending} />}
      >
        {props.action === 'Add' ? 'Add tool' : props.action}
      </DialogTrigger>
      <DialogContent finalFocus={props.action === 'Remove' && saving ? props.addButton : undefined}>
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>
            {props.action === 'Remove'
              ? `Remove this tool from operation ${props.link.operationNumber} at this plant? The tool stays in the register.`
              : 'This assignment applies only at this plant. Leave pieces per cycle blank to inherit the machine or operation rate.'}
          </DialogDescription>
        </DialogHeader>
        {open && (
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void submit(new FormData(event.currentTarget));
            }}
          >
            {props.action === 'Add' && (
              <ToolPicker links={props.links} choose={choose} value={toolId} disabled={saving} />
            )}
            {props.action !== 'Remove' && (
              <TextField
                label="Pieces per cycle"
                name="pieces"
                inputMode="decimal"
                disabled={saving}
                defaultValue={
                  props.action === 'Edit' && props.link.piecesPerCycle
                    ? formatNumber(props.link.piecesPerCycle, formats)
                    : ''
                }
              />
            )}
            {failure && <p className="text-sm text-destructive">{failure}</p>}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => change(false)}
              >
                Cancel
              </Button>
              <Button type="submit" loading={saving} disabled={props.action === 'Add' && !toolId}>
                {props.action === 'Remove' ? 'Remove assignment' : 'Save assignment'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
