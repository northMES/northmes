// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { describe, expect, it } from 'vitest';
import {
  jobOrdersSearch,
  plantJobsSearch,
  sortedBy,
  sortOf,
} from '../../../src/modules/planning/job-orders-search.ts';

describe('jobOrdersSearch (ADR 0091, URL keys)', () => {
  it('ADR0091 drops only an oversized field and counts Not placed toward the 2,000 choices', () => {
    const ids = Array.from({ length: 2000 }, () => crypto.randomUUID());
    const valid = { source: 'plant', late: 1, status: ['planned'] };
    const raw = { ...valid, article: ids.join(','), equipment: ['none', ...ids].join(',') };
    expect(plantJobsSearch(raw).equipment?.length).toBeUndefined();
    expect(plantJobsSearch(raw)).toEqual({ ...valid, article: ids });
    const equipment = ['none', ...ids.slice(1)];
    expect(
      plantJobsSearch({
        ...raw,
        article: [...ids, crypto.randomUUID()],
        equipment: [...equipment, 'none'],
      }),
    ).toEqual({ ...valid, equipment });
  });
  it('ADR0091 keeps saved filters and rejects conflicting page cursors', () => {
    const article = crypto.randomUUID();
    const filters = {
      source: 'plant',
      equipment: ['none'],
      article: [article],
      status: ['paused'],
      late: 1,
      sort: '-start',
      q: '1003',
    };
    expect(plantJobsSearch({ ...filters, page: 3, after: 'abc', before: 'def' })).toEqual(filters);
    const machine = crypto.randomUUID();
    expect(
      plantJobsSearch({
        equipment: machine.toUpperCase(),
        article: article.toUpperCase(),
        sort: 'start',
      }),
    ).toEqual({ source: 'plant', equipment: [machine], article: [article] });
    expect(
      plantJobsSearch({
        equipment: `none,${machine},none`,
        article: `bad,${article}`,
        status: 'paused,finished,bad',
      }),
    ).toEqual({
      source: 'plant',
      equipment: ['none', machine],
      article: [article],
      status: ['paused', 'finished'],
    });
    expect(plantJobsSearch({ ...filters, page: '3', after: 'abc' })).toEqual({
      ...filters,
      page: 3,
      after: 'abc',
    });
    expect(plantJobsSearch({ late: 1, sort: '-lateBy' })).toEqual({
      source: 'plant',
      late: 1,
      sort: '-lateBy',
    });
    expect(
      plantJobsSearch({
        source: 'plant',
        article: 'bad',
        equipment: 'bad',
        status: 'invalid',
        sort: 'bad',
      }),
    ).toEqual({ source: 'plant' });
  });
  it('ADR0091 reads the search, Late only, the filters as comma lists, the grouping and the sort', () => {
    expect(
      jobOrdersSearch({
        q: ' 1003 ',
        late: '1',
        equipment: 'CNC1,none',
        status: 'planned,finished',
        article: 'Hub 12',
        group: 'startDay',
        sort: '-deadline',
      }),
    ).toEqual({
      q: '1003',
      late: 1,
      equipment: ['CNC1', 'none'],
      status: ['planned', 'finished'],
      article: ['Hub 12'],
      group: 'startDay',
      sort: '-deadline',
    });
  });

  it('ADR0091 drops zoom and from, which mean nothing without a range', () => {
    expect(jobOrdersSearch({ zoom: 'week', from: '2026-11-02' })).toEqual({});
    expect(jobOrdersSearch({ zoom: 37.5, from: '2026-11-03T13:20', q: '1001' })).toEqual({
      q: '1001',
    });
  });

  it('ADR0091 lets each key fall back on its own (ADR 0062)', () => {
    expect(
      jobOrdersSearch({
        q: 'x'.repeat(101),
        late: 'yes',
        status: 'planned,lost',
        group: 'week',
        sort: 'quantity',
        equipment: 'CNC2',
      }),
    ).toEqual({ status: ['planned'], equipment: ['CNC2'] });
  });

  it('ADR0091 reads a filter value that the router parsed as a number, such as a numeric article (ADR 0062)', () => {
    expect(jobOrdersSearch({ article: 100234, equipment: 1001 })).toEqual({
      article: ['100234'],
      equipment: ['1001'],
    });
  });

  it('ADR0091 reads the grouping by equipment and by start day, and no other', () => {
    expect(jobOrdersSearch({ group: 'equipment' })).toEqual({ group: 'equipment' });
    expect(jobOrdersSearch({ group: 'machine' })).toEqual({});
  });

  it('ADR0091 sorts by start by default and leaves that sort out of the URL', () => {
    expect(sortOf({})).toEqual({ id: 'start', desc: false });
    expect(sortOf({ sort: '-machine' })).toEqual({ id: 'machine', desc: true });
    expect(sortedBy({ q: '1001', sort: 'deadline' }, { id: 'start', desc: false })).toEqual({
      q: '1001',
    });
    expect(sortedBy({}, { id: 'machine', desc: false })).toEqual({ sort: 'machine' });
  });
});
