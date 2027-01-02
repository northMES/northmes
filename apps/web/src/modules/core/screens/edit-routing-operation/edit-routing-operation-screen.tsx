// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link, useLocation, useParams, useSearch } from '@tanstack/react-router';
import { cn } from 'cn';
import { Lock } from 'lucide-react';
import { useContext, useId, useState } from 'react';
import { FormSection } from '../../../../ui/components/form-section/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { ReadOnlyField } from '../../../../ui/components/read-only-field/index.ts';
import { TextField } from '../../../../ui/components/text-field/index.ts';
import { TextareaField } from '../../../../ui/components/textarea-field/index.ts';
import { PlantFormatsPending } from '../../../../ui/lib/plant-formats-pending.ts';
import { Button, buttonVariants } from '../../../../ui/primitives/button.tsx';
import { Checkbox } from '../../../../ui/primitives/checkbox.tsx';
import { Field, FieldDescription, FieldLabel } from '../../../../ui/primitives/field.tsx';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/primitives/table.tsx';
import { PreviewUnavailable } from '../../components/preview-guard/index.ts';
import { ScrollTable } from '../../components/scroll-table/index.ts';
import { SourceTag } from '../../components/source-tag/index.ts';
import { routingActionReason, secondsText, timeOrNone, timeOrZero } from '../../routing-facts.ts';
import { routingPageSearch } from '../../routing-search.ts';
import {
  type MeasuredOperation,
  type RoutingOperation,
  RoutingsForbidden,
} from '../../routings-data.ts';
import { useRoutings } from '../../routings-source-context.ts';
import { useViewer } from '../../use-viewer.ts';
import { OperationEditor } from './operation-editor.tsx';

const head = 'h-auto px-2 py-2 text-xs font-semibold text-muted-foreground';
const cell = 'px-2 py-2 whitespace-normal';

/** A number in a field: hours, minutes or a percentage, without trailing zeros. */
function shown(value: number): string {
  return String(Math.round(value * 1000) / 1000);
}

export function EditRoutingOperationScreen() {
  const { search } = useLocation();
  if (Object.hasOwn(search, 'preview') && !routingPageSearch(search).preview)
    return <PreviewUnavailable />;
  return <OperationPage />;
}

function OperationPage() {
  const { plant } = useShell();
  const { articleNumber = '', sequence = '' } = useParams({ strict: false });
  const search = routingPageSearch(useSearch({ strict: false }));
  const { snapshot, error, retry } = useRoutings(search.preview, {
    articleNumber,
    detail: 'operations',
  });
  const routing = snapshot?.persisted
    ? undefined
    : snapshot?.routings.find((each) => each.articleNumber === articleNumber);
  const operation = routing?.operations.find((each) => String(each.sequence) === sequence);
  const back = coreLinks.routings.routing({ plant, articleNumber }).href;
  const previewSearch = search.preview ? { preview: search.preview } : undefined;
  if (snapshot?.persisted && !search.preview) {
    const article = snapshot.routings.find((row) => row.articleNumber === articleNumber);
    const saved = snapshot.operations?.find((row) => String(row.operationNumber) === sequence);
    if (article && saved)
      return (
        <LiveOperation
          key={`${plant}:${saved.id}:${saved.version}`}
          back={back}
          articleName={article.articleName}
          operation={saved}
          articleId={article.articleId}
        />
      );
  }

  let state: PageState = { status: 'ready' };
  if (snapshot === undefined && error instanceof RoutingsForbidden) {
    state = {
      status: 'empty',
      icon: Lock,
      title: 'You need the permission to change routings at this plant',
      description: 'Ask your plant admin for a role that can change routings.',
    };
  } else if (snapshot === undefined && error !== undefined) {
    state = { status: 'error', title: 'Could not load the operation', error, onRetry: retry };
  } else if (snapshot === undefined) {
    state = { status: 'loading' };
  } else if (operation === undefined) {
    state = {
      status: 'empty',
      title: 'This operation does not exist or you cannot see it',
      description: 'Open the routing to see its current operations.',
      action: (
        <Link to={back} search={previewSearch} className={buttonVariants({ variant: 'outline' })}>
          Back to the routing
        </Link>
      ),
    };
  }
  return (
    <PageFrame
      title={
        operation === undefined
          ? 'Edit operation'
          : `Edit operation ${operation.sequence} ${operation.name}`
      }
      crumbs={[
        { label: 'Routings', href: coreLinks.routings({ plant }).href, search: previewSearch },
        ...(routing === undefined
          ? []
          : [{ label: routing.articleName, href: back, search: previewSearch }]),
      ]}
      state={state}
    >
      {routing !== undefined && operation !== undefined && (
        <OperationForm
          key={`${routing.articleNumber}-${operation.sequence}`}
          operation={operation}
          back={back}
          search={previewSearch}
        />
      )}
    </PageFrame>
  );
}

function LiveOperation({
  back,
  articleName,
  operation: initial,
  articleId,
}: {
  back: string;
  articleName: string;
  operation: MeasuredOperation;
  articleId: string;
}) {
  const { plant } = useShell();
  const [operation, setOperation] = useState(initial);
  const pending = useContext(PlantFormatsPending);
  const viewer = useViewer();
  const state: PageState = viewer.error
    ? {
        status: 'error',
        title: 'Could not load permissions',
        error: viewer.error,
        onRetry: viewer.retry,
      }
    : !viewer.loaded || pending
      ? { status: 'loading' }
      : !viewer.canAtCompany('core.routing:manage') ||
          !viewer.can('core.routing:read') ||
          !viewer.can('core.article:read')
        ? {
            status: 'empty',
            title: 'Routing operations are read-only here',
            description: 'Ask your company admin for permission to manage shared routings.',
            action: (
              <Link
                to={back}
                className={cn(buttonVariants({ variant: 'outline' }), 'min-h-(--nm-target-min)')}
              >
                Back to the routing
              </Link>
            ),
          }
        : { status: 'ready' };
  return (
    <PageFrame
      title={`Edit operation ${operation.operationNumber} ${operation.name}`}
      crumbs={[
        { label: 'Routings', href: coreLinks.routings({ plant }).href },
        { label: articleName, href: back },
      ]}
      state={state}
    >
      {state.status === 'ready' && (
        <OperationEditor
          key={operation.version}
          operation={operation}
          back={back}
          articleId={articleId}
          onReload={setOperation}
        />
      )}
    </PageFrame>
  );
}

function OperationForm({
  operation,
  back,
  search,
}: {
  readonly operation: RoutingOperation;
  readonly back: string;
  readonly search?: { preview: string };
}) {
  const keepId = useId();
  const [keep, setKeep] = useState(operation.kept !== undefined);
  const [values, setValues] = useState({
    name: operation.name,
    cycle: shown(operation.cycleSeconds),
    retool: shown(operation.retoolSeconds / 60),
    fixed: shown(operation.fixedSeconds / 60),
    oee: shown(operation.oeeTarget * 100),
    pieces: shown(operation.piecesPerCycle),
    cycles: shown(operation.cyclesPerPiece),
    lead: shown(operation.leadTimeS / 3600),
    sendAhead: shown(operation.sendAheadQuantity),
    reason: operation.kept?.reason ?? '',
  });
  const set = (key: keyof typeof values) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [key]: event.target.value }));
  // While Keep is off the import owns the values, so the fields read only and look it.
  const field = (key: keyof typeof values, label: string, hint: string, numeric = true) => (
    <TextField
      label={label}
      value={values[key]}
      onChange={set(key)}
      hint={hint}
      readOnly={!keep}
      className={keep ? undefined : '[&_input]:bg-muted'}
      {...(numeric && { inputMode: 'decimal' as const })}
    />
  );
  return (
    <form
      className="grid max-w-3xl gap-4"
      onSubmit={(event) => event.preventDefault()}
      aria-describedby="edit-routing-reason"
    >
      <Field orientation="horizontal" className="items-start rounded-md border border-border p-3">
        <Checkbox id={keepId} checked={keep} onCheckedChange={setKeep} />
        <div className="grid gap-1">
          <FieldLabel htmlFor={keepId}>Keep NorthMES values for this operation</FieldLabel>
          <FieldDescription>
            While this is on, the import leaves operation {operation.sequence} and its machines
            unchanged. Turn it off to take the ERP's values again at the next import.
          </FieldDescription>
        </div>
      </Field>
      <FormSection title="Operation">
        <div className="grid gap-4 sm:grid-cols-2">
          <ReadOnlyField
            label="Operation number"
            value={String(operation.sequence)}
            tag="Always from the ERP"
            hint="The ERP's operation number identifies the operation."
          />
          {field('name', 'Name', 'The name on the board and the job order list.', false)}
          {field(
            'cycle',
            'Cycle time',
            `Seconds per cycle.${operation.cycleEntered.unit === 'piecesPerHour' ? ` Entered as ${operation.cycleEntered.value} pcs/h.` : ''}`,
          )}
          {field('retool', 'Retool', 'Minutes.')}
          {field('fixed', 'Fixed time', 'Minutes.')}
          {field(
            'oee',
            'OEE target',
            'Percent. The planning factor when the plant uses the OEE target.',
          )}
          {field('pieces', 'Pieces per cycle', 'Pieces one cycle makes.')}
          {field('cycles', 'Cycles per piece', 'Cycles one piece takes.')}
          {field(
            'lead',
            'Lead time',
            `Hours. ${operation.kept === undefined ? '' : `The ERP sends ${timeOrNone(operation.kept.erpLeadTimeS)}. `}Waiting time before this operation, elapsed.`,
          )}
          {field('sendAhead', 'Send-ahead', 'Pieces of this operation that release the next one.')}
        </div>
      </FormSection>
      <FormSection title="Allowed machines">
        <p className="text-sm text-muted-foreground">
          A blank cell inherits the operation's value. Adding a machine waits with Save for the
          routing API.
        </p>
        <ScrollTable label={`Allowed machines of operation ${operation.sequence}`}>
          <Table>
            <TableCaption className="sr-only">
              Allowed machines of operation {operation.sequence}
            </TableCaption>
            <TableHeader className="bg-muted">
              <TableRow className="hover:bg-transparent">
                {[
                  'Machine',
                  'Default',
                  'Cycle time',
                  'Pieces per cycle',
                  'Cycles per piece',
                  'Retool',
                  'Source',
                ].map((label) => (
                  <TableHead key={label} scope="col" className={head}>
                    {label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {operation.machines.map((machine) => (
                <TableRow key={machine.code}>
                  <TableCell className={cell}>
                    <span className="flex flex-col">
                      <span>{machine.name}</span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {machine.code}
                      </span>
                    </span>
                  </TableCell>
                  <TableCell className={cell}>{machine.default ? 'Default' : ''}</TableCell>
                  <TableCell className={cn(cell, 'font-mono')}>
                    {machine.cycleSeconds === undefined ? '' : secondsText(machine.cycleSeconds)}
                  </TableCell>
                  <TableCell className={cn(cell, 'font-mono')}>
                    {machine.piecesPerCycle ?? ''}
                  </TableCell>
                  <TableCell className={cn(cell, 'font-mono')}>
                    {machine.cyclesPerPiece ?? ''}
                  </TableCell>
                  <TableCell className={cn(cell, 'font-mono')}>
                    {machine.retoolSeconds === undefined ? '' : timeOrZero(machine.retoolSeconds)}
                  </TableCell>
                  <TableCell className={cell}>
                    {machine.addedBy === undefined ? (
                      <SourceTag kind={machine.source === 'northmes' ? 'northmes' : 'erp'} />
                    ) : (
                      `Added by ${machine.addedBy}`
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollTable>
      </FormSection>
      <FormSection title="Tools">
        <p className="text-sm text-muted-foreground">
          A tool's pieces per cycle wins over the machine's.
        </p>
        {operation.tools.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Operation {operation.sequence} uses no tool.
          </p>
        ) : (
          <ScrollTable label={`Tools of operation ${operation.sequence}`}>
            <Table>
              <TableCaption className="sr-only">
                Tools of operation {operation.sequence}
              </TableCaption>
              <TableHeader className="bg-muted">
                <TableRow className="hover:bg-transparent">
                  {['Tool', 'Name', 'Pieces per cycle', 'Source'].map((label) => (
                    <TableHead key={label} scope="col" className={head}>
                      {label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {operation.tools.map((tool) => (
                  <TableRow key={tool.code}>
                    <TableCell className={cn(cell, 'font-mono')}>{tool.code}</TableCell>
                    <TableCell className={cell}>{tool.name}</TableCell>
                    <TableCell className={cn(cell, 'font-mono')}>
                      {tool.piecesPerCycle ?? ''}
                    </TableCell>
                    <TableCell className={cell}>
                      <SourceTag kind={tool.source === 'northmes' ? 'northmes' : 'erp'} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollTable>
        )}
      </FormSection>
      <FormSection title="Materials">
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <SourceTag kind="erp" />
          {operation.materials.length === 0
            ? `Materials stay as the ERP sends them. Operation ${operation.sequence} consumes no material.`
            : `Materials stay as the ERP sends them: ${operation.materials
                .map((material) => `${material.perPiece} ${material.unit} ${material.name}`)
                .join(', ')} per piece.`}
        </p>
      </FormSection>
      <TextareaField
        label="Reason for the change"
        value={values.reason}
        onChange={set('reason')}
        maxLength={500}
        readOnly={!keep}
        hint={
          keep
            ? 'Shown in History. 3 to 500 characters.'
            : 'Turn on Keep NorthMES values to change the operation and give the reason.'
        }
      />
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <Button type="submit" disabled>
          Save operation
        </Button>
        <Link to={back} search={search} className={buttonVariants({ variant: 'outline' })}>
          Cancel
        </Link>
        <p id="edit-routing-reason" className="text-xs text-muted-foreground">
          {routingActionReason} Placed job orders keep their frozen rates. Free job orders take the
          new values at the next autoplan or move.
        </p>
      </div>
    </form>
  );
}
