// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { globSync, readFileSync } from 'node:fs';
import { maxAliasesRule } from '@escape.tech/graphql-armor-max-aliases';
import { maxDepthRule } from '@escape.tech/graphql-armor-max-depth';
import { GraphQLSchemaHost } from '@nestjs/graphql';
import { type GraphQLSchema, Kind, parse, specifiedRules, validate } from 'graphql';
import { beforeAll, describe, expect, it } from 'vitest';
import { withInRepoApp } from '../../src/boot/in-repo-app.ts';
import { operationCost } from '../../src/graphql/cost.ts';
import { graphqlLimits } from '../../src/graphql/limits.ts';

// The web's screens must keep loading under the limits of #477. Each operation file in apps/web
// holds one operation inside gql`...`; a screen change that crosses a limit fails here, not in the
// browser.

const webSource = new URL('../../../web/src/', import.meta.url);

/** Every web operation, by its file under apps/web/src. */
function webOperations(): { file: string; source: string }[] {
  return globSync('**/*.graphql.ts', { cwd: webSource }).map((file) => {
    const text = readFileSync(new URL(file, webSource), 'utf8');
    const blocks = [...text.matchAll(/gql`([\s\S]*?)`/g)].map((match) => match[1] ?? '');
    const [source] = blocks;
    if (blocks.length !== 1 || source === undefined) {
      throw new Error(`${file} holds ${blocks.length} gql blocks, and an operation file holds one`);
    }
    return { file, source };
  });
}

/**
 * Variables that set every first or last to 100, the largest page the list kit serves (ADR 0016),
 * so an operation is priced at the most its screen can ask for.
 */
const largestPages: Record<string, unknown> = new Proxy({}, { get: () => 100 });

describe('the web operations under the request limits (B4)', () => {
  let schema: GraphQLSchema;
  beforeAll(async () => {
    // Printed SDL drops the field extensions used to price unbounded lists.
    schema = await withInRepoApp(async (app) => app.get(GraphQLSchemaHost).schema);
  });

  it('E06-S11 charges each expansion and each windows selection through aliases and fragments', () => {
    const field = 'coreAvailability(equipmentIds:$ids, from:$from, to:$to)';
    function cost(fields: string, fragments = '') {
      const document = parse(`query($ids:[ID!]!, $from:String!, $to:String!) {
        ${fields}
      } ${fragments}`);
      expect(validate(schema, document)).toEqual([]);
      return operationCost(schema, document, { defaultListSize: graphqlLimits.defaultListSize });
    }
    expect(graphqlLimits.maxCost).toBe(20_000);
    expect(cost(`${field} { revision }`)).toBe(10_001);
    expect(cost(`${field} { revision machines { equipmentId windows { from to } } }`)).toBe(19_101);
    const board = `${field} {
      __typename revision
      machines { __typename equipmentId windows { __typename from to } }
    }`;
    expect(cost(`__typename ${board}`)).toBe(19_101);
    expect(cost(`${field} { machines { windows { start:from end:to } } }`)).toBe(19_101);
    for (const endpoint of ['from', '__typename']) {
      expect(
        cost(
          `${field} { machines { windows { ...Keys } } }`,
          `fragment Keys on AvailabilityWindow { ${'k'.repeat(64)}:${endpoint} }`,
        ),
      ).toBeGreaterThan(20_000);
    }
    expect(cost(`${field} { machines { windows { from to copy:__typename } } }`)).toBe(20_601);
    expect(
      cost(
        `${field} { machines { windows { __typename from to ...More } } }`,
        'fragment More on AvailabilityWindow { a:__typename b:__typename }',
      ),
    ).toBe(22_101);
    expect(
      cost(`a:${field} { revision } ...More`, `fragment More on Query { b:${field} { revision } }`),
    ).toBeGreaterThan(20_000);
    expect(
      cost(
        `${field} { machines { a:windows { from } ...More } }`,
        'fragment More on MachineAvailability { b:windows { to } }',
      ),
    ).toBeGreaterThan(20_000);
    expect(
      cost(`${field} { machines { windows { from to ... on AvailabilityWindow { copy:from } } } }`),
    ).toBeGreaterThan(20_000);
  });

  it('#1116 budgets a full board, scrolling and a reconnect in one minute', () => {
    const documents = webOperations();
    function charge(name: string, variables: Record<string, unknown>) {
      const request = documents.find(({ file }) =>
        file.endsWith(`/${name === 'board-changes' ? name : `timeline-${name}`}.graphql.ts`),
      );
      if (!request) throw new Error(`Missing timeline ${name}`);
      return (
        graphqlLimits.operationBaseCost +
        operationCost(schema, parse(request.source), {
          variables,
          defaultListSize: graphqlLimits.defaultListSize,
        })
      );
    }
    // An overflow on the first batch raises the estimate for all later reads.
    const batch = (first: number) =>
      charge('board-rows', { first, showArticle: true, withJobsOnly: true }) +
      charge('jobs', {
        jobLimit: first * 5,
        assignmentLimit: first * 15,
        showAssignments: true,
        showTools: false,
        toolLimit: 1,
      });
    const jobs = (jobLimit: number, toolLimit: number) =>
      charge('jobs', {
        jobLimit,
        toolLimit,
        assignmentLimit: jobLimit * 3,
        showAssignments: true,
        showTools: true,
      });
    const frame =
      50 * charge('unplaced', { first: 100 }) +
      charge('frame', {}) +
      charge('deviations', {}) +
      charge('machines', {});
    const boardOpen = frame + 12 * batch(100) + batch(50);
    // The first of 100 orders has 100 operations with 51 tools each. Price the
    // subdivision trace in plant-timeline.test.ts, including unsuccessful reads.
    const half =
      [345, 220, 160, 130, 115, 105, 100, 100, 105, 110, 125, 155, 220].reduce(
        (sum, size) => sum + jobs(size, size * 3),
        0,
      ) +
      jobs(100, 5000) +
      charge('jobs', {
        jobLimit: 100,
        assignmentLimit: 300,
        showAssignments: true,
        showTools: false,
        toolLimit: 1,
      });
    const page =
      frame + charge('rows', { first: 100, showArticle: true }) + jobs(400, 400) + jobs(500, 500);
    const toolsFirst = page - jobs(500, 500) + jobs(400, 1600) + jobs(400, 5000);
    const two = Math.max(page + jobs(500, 5000), toolsFirst) + 2 * half;
    // The first seven orders reveal 52 tools per order. The remaining
    // groups on this page and all later pages use that density.
    const denseTools =
      toolsFirst +
      jobs(345, 1035) +
      jobs(220, 660) +
      jobs(160, 480) +
      jobs(130, 390) +
      jobs(24, 312) +
      jobs(48, 624) +
      jobs(100, 1300) +
      jobs(200, 2600);
    expect(2 * Math.max(denseTools, two) + 60 * charge('board-changes', {})).toBeLessThan(
      graphqlLimits.rateBudget,
    );
    // Five opening chunks twice and four additional chunks while scrolling.
    const initial = charge('jobs', {
      jobLimit: 400,
      assignmentLimit: 1200,
      showAssignments: true,
      showTools: false,
      toolLimit: 1,
    });
    const chunk = charge('chunk', { jobLimit: 50 }) + charge('chunk', { jobLimit: 250 });
    const dense = charge('chunk', { jobLimit: 5000 });
    // The order Gantt reads 20 orders at a time, including a final request
    // for 20 that returns only 10. It does not read the board's unplaced list.
    // Match the exact TimelineJobs traces in plant-timeline.test.ts.
    const gantt =
      charge('frame', {}) +
      charge('deviations', {}) +
      charge('machines', {}) +
      63 * charge('rows', { first: 20, showArticle: true, withJobsOnly: false });
    // Both even and uneven full pages reserve one additional operation with all its choices.
    const five = 62 * jobs(81, 405) + jobs(40, 200);
    // A light second page, then the third page fails once and retries with five tools.
    const bursts = 61 * jobs(81, 405) + 2 * jobs(81, 81) + jobs(40, 200);
    const ganttShared = 2 * gantt + 14 * chunk + 60 * charge('board-changes', {});
    expect(ganttShared + 2 * five).toBeLessThan(graphqlLimits.rateBudget);
    expect(ganttShared + 2 * bursts).toBeLessThan(graphqlLimits.rateBudget);
    expect(ganttShared + bursts + five).toBeLessThan(graphqlLimits.rateBudget);
    expect(
      2 * boardOpen + 14 * chunk + dense + 60 * charge('board-changes', {}) + initial,
    ).toBeLessThan(graphqlLimits.rateBudget);
    // The two-tool trace asserted in plant-timeline.test.ts. Even a fresh
    // timeline on reconnect must cover both the failed probe and its retry.
    const open =
      frame +
      12 * charge('rows', { first: 100, showArticle: true }) +
      charge('rows', { first: 50, showArticle: true });
    const remaining = open - frame - charge('rows', { first: 100, showArticle: true });
    const scroll = 14 * chunk + dense + 60 * charge('board-changes', {});
    expect(denseTools + remaining + 23 * jobs(200, 2600) + scroll).toBeLessThan(
      graphqlLimits.rateBudget,
    );
    expect(open + 25 * jobs(200, 2600) + scroll).toBeLessThan(graphqlLimits.rateBudget);
    const cold = jobs(400, 400) + jobs(400, 1600) + 11 * jobs(400, 800) + jobs(200, 400);
    const warm = 12 * jobs(400, 800) + jobs(200, 400);
    const shared =
      2 * open + 14 * charge('chunk', { jobLimit: 250 }) + 60 * charge('board-changes', {});
    expect(shared + cold + warm).toBeLessThan(graphqlLimits.rateBudget);
    expect(shared + 2 * cold).toBeLessThan(graphqlLimits.rateBudget);
    // Alternating pages start with one tool per operation. The second page
    // overflows once, then the remaining pages and the reconnect fit.
    const mixed = 2 * jobs(400, 400) + jobs(400, 1600) + 10 * jobs(400, 800) + jobs(200, 400);
    expect(shared + mixed + warm).toBeLessThan(graphqlLimits.rateBudget);
    expect(shared + 2 * mixed).toBeLessThan(graphqlLimits.rateBudget);
    // Four tools per operation need one probe. The same timeline keeps
    // the observed bound across invalidation.
    const fourWarm = 12 * jobs(400, 1600) + jobs(200, 800);
    const fourCold = jobs(400, 400) + fourWarm;
    expect(shared + fourCold + fourWarm).toBeLessThan(graphqlLimits.rateBudget);
    expect(shared + 2 * fourCold).toBeLessThan(graphqlLimits.rateBudget);
    const boardRows = (first: number) =>
      charge('board-rows', { first, showArticle: true, withJobsOnly: true });
    const fiveOpen =
      frame + 12 * boardRows(100) + boardRows(50) + 12 * jobs(400, 2000) + jobs(200, 1000);
    expect(
      2 * fiveOpen + 14 * charge('chunk', { jobLimit: 250 }) + 60 * charge('board-changes', {}),
    ).toBeLessThan(graphqlLimits.rateBudget);
  });

  function price(source: string) {
    const document = parse(source);
    expect(validate(schema, document)).toEqual([]);
    return operationCost(schema, document, { defaultListSize: 25 });
  }

  it('B4 allows sibling holder lists but rejects recursive holders through a shared fragment', () => {
    const role = (fields: string) => `{
      coreRole(id:"id") { ...People ${fields} }
    }
    fragment People on Role { people: holders { id } }`;
    expect(price(role('others: holders { id }'))).toBeLessThanOrEqual(20000);
    expect(price(role('others: holders { role { ...People } }'))).toBeGreaterThan(20000);
  });

  it('B4 allows user assignments alone but rejects recursive assignments and nested holders', () => {
    const user = (fields: string) => `{ coreUser(id:"id") { roleAssignments { ${fields} } } }`;
    expect(price(user('role { id }'))).toBeLessThanOrEqual(20000);
    expect(price(user('user { roleAssignments { id } }'))).toBeGreaterThan(20000);
    expect(price(user('role { holders { id } }'))).toBeGreaterThan(20000);
  });

  it('keeps dense job and assignment retries within the operation limit', () => {
    const requests = webOperations().filter(({ file }) =>
      /timeline-(jobs|assignments)\.graphql\.ts$/.test(file),
    );
    expect(requests).toHaveLength(2);
    for (const { file, source } of requests) {
      const variables = file.endsWith('timeline-jobs.graphql.ts')
        ? {
            jobLimit: 2000,
            assignmentLimit: 1,
            showAssignments: false,
            showTools: true,
            toolLimit: 5000,
          }
        : { assignmentLimit: 5000 };
      const cost = operationCost(schema, parse(source), {
        variables,
        defaultListSize: graphqlLimits.defaultListSize,
      });
      expect(cost).toBeLessThanOrEqual(graphqlLimits.maxCost);
    }
  });
  it.each([20, 100])(
    'can read 1,250 timeline orders in pages of %i within one rate window',
    (first) => {
      const requests = webOperations().filter(({ file }) =>
        /timeline-(rows|jobs)\.graphql\.ts$/.test(file),
      );
      expect(requests).toHaveLength(2);
      const cost = requests.reduce(
        (total, { source }) =>
          total +
          graphqlLimits.operationBaseCost +
          operationCost(schema, parse(source), {
            variables: {
              first,
              jobLimit: first * 5,
              toolLimit: first * 5,
              assignmentLimit: first * 15,
              showTools: true,
              showAssignments: true,
              showArticle: true,
            },
            defaultListSize: graphqlLimits.defaultListSize,
          }),
        0,
      );
      expect(cost * Math.ceil(1250 / first)).toBeLessThan(graphqlLimits.rateBudget);
    },
  );
  it('GT5 opens workload with a single clock object regardless of calendar count', () => {
    const clock = webOperations().find(({ file }) => file.endsWith('/workload-clock.graphql.ts'));
    if (!clock) throw new Error('Missing workload clock');
    expect(
      operationCost(schema, parse(clock.source), {
        variables: {},
        defaultListSize: graphqlLimits.defaultListSize,
      }),
    ).toBe(1);
  });

  it('charges the declared timeline bounds for aliases, variables and omitted limits', () => {
    const cost = (source: string, variables = {}) =>
      operationCost(schema, parse(source), {
        variables,
        defaultListSize: graphqlLimits.defaultListSize,
      });
    expect(cost('{ coreCalendarDeviations { id } }')).toBe(500);
    expect(cost('{ coreCalendarDeviations(first:25) { equipmentIds } }')).toBe(275);
    const workload = `planningWorkload(from:"2026-11-02T05:00:00Z",to:"2026-11-09T05:00:00Z",bucket:"productionDay"){loadedS}`;
    expect(cost(`{a:${workload} b:${workload}}`)).toBe(10000);
    expect(cost('{ a:coreCalendarTimeZones b:coreCalendarTimeZones }')).toBe(2000);
    expect(cost('{ corePlantTimeZones(companyId:"company") }')).toBe(1000);
    expect(cost('{ coreCalendarDeviations { a:equipmentIds b:equipmentIds } }')).toBe(10500);
    expect(
      cost(
        '{ a:coreCalendarDeviations { equipmentIds } b:coreCalendarDeviations { equipmentIds } }',
      ),
    ).toBe(11000);
    const board = `planningBoard(from:"2030-01-01T00:00:00Z",to:"2030-01-02T00:00:00Z"){id}`;
    expect(cost(`{a:${board} b:${board}}`)).toBe(10000);
    const materials = 'planningOrderMaterials(orderId:"id",first:100)';
    expect(cost(`{${materials}{edges{node{id}}}}`)).toBe(201);
    const pageWithLines = `${materials}{edges{node{lines{id}}}}`;
    expect(cost(`{a:${pageWithLines} b:${pageWithLines}}`)).toBe(20402);
    expect(cost(`{${materials}{edges{node{a:lines{id} b:lines{note}}}}}`)).toBe(20201);
    expect(
      cost('{planningOrderMaterials(orderId:"id",first:3){edges{node{lines(first:4){note}}}}}'),
    ).toBe(19);
    expect(
      cost('{planningOrderMaterials(orderId:"id",before:"cursor"){edges{node{lines{id}}}}}'),
    ).toBe(2551);
    const jobs = `planningGanttJobs(orderIds:["id"],first:$n){id}`;
    expect(cost(`query($n:Int){${jobs}}`, { n: 80 })).toBe(80);
    expect(cost(`query($n:Int){${jobs}}`)).toBe(5000);
    expect(cost(`query($n:Int=400){${jobs}}`)).toBe(400);
    expect(cost(`query($n:Int=400){${jobs}}`, { n: 120 })).toBe(120);
    expect(cost('{planningGanttRows(first:1,before:"cursor"){edges{node{id}}}}')).toBe(51);
    expect(cost('{planningGanttRows(last:50){edges{node{jobs{id}}}}}')).toBe(1 + 50 * 102);
    const page = cost('{planningGanttRows(first:20){edges{node{id span{endAt}}}}}');
    const batch = cost(`query($n:Int){${jobs}}`, { n: 80 });
    expect(63 * (page + batch + 2 * graphqlLimits.operationBaseCost) + 5000).toBeLessThan(
      graphqlLimits.rateBudget,
    );
  });

  it('B4 every web operation stays within the depth, alias and cost limits', () => {
    const operations = webOperations();
    const rules = [
      ...specifiedRules,
      maxDepthRule({ n: graphqlLimits.maxDepth }),
      maxAliasesRule({ n: graphqlLimits.maxAliases }),
    ];

    const overLimits = operations.flatMap(({ file, source }) => {
      const document = parse(source, { maxTokens: graphqlLimits.maxTokens });
      const errors = validate(schema, document, rules).map((error) => error.message);
      // Without an operation name, operationCost prices a document of several operations at 0.
      const definitions = document.definitions.filter(
        (definition) => definition.kind === Kind.OPERATION_DEFINITION,
      );
      if (definitions.length !== 1) errors.push(`holds ${definitions.length} operations, not one`);
      const cost = operationCost(schema, document, {
        variables: largestPages,
        defaultListSize: graphqlLimits.defaultListSize,
      });
      if (cost > graphqlLimits.maxCost) errors.push(`costs ${cost}`);
      return errors.map((error) => `${file}: ${error}`);
    });

    expect(operations.length).toBeGreaterThan(0);
    expect(overLimits).toEqual([]);
  });
});
