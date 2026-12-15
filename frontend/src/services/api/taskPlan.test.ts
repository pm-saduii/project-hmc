import { describe, expect, it } from 'vitest';
import type { Task } from '../../types';
import {
  breakParentCycles, calcDurationFromDates, normalizeDependencyLagDays, normalizeDependencyType, normalizeEffortManday,
  recalcParents, recalcStructure,
} from './taskPlan';

/** A task with only the fields a test cares about. */
const task = (fields: Partial<Task> & { id: string }): Task => ({
  projectId: 'p1', parentId: '', sortOrder: 0, taskName: fields.id, percentComplete: 0, duration: 1,
  startDate: '', endDate: '', actualFinish: '', effortManday: 0, ...fields,
} as Task);
const byId = (list: Task[]) => new Map(list.map((t) => [t.id, t]));

describe('recalcStructure (WBS and level)', () => {
  it('numbers siblings by sort order and nests children under their parent', () => {
    const out = byId(recalcStructure([
      task({ id: 'b', sortOrder: 2 }),
      task({ id: 'a', sortOrder: 1 }),
      task({ id: 'a2', parentId: 'a', sortOrder: 20 }),
      task({ id: 'a1', parentId: 'a', sortOrder: 10 }),
      task({ id: 'a1x', parentId: 'a1', sortOrder: 1 }),
    ]));
    expect(out.get('a')).toMatchObject({ wbs: '1', level: 0 });
    expect(out.get('b')).toMatchObject({ wbs: '2', level: 0 });
    expect(out.get('a1')).toMatchObject({ wbs: '1.1', level: 1 });
    expect(out.get('a2')).toMatchObject({ wbs: '1.2', level: 1 });
    expect(out.get('a1x')).toMatchObject({ wbs: '1.1.1', level: 2 });
  });

  it('breaks sort-order ties by id, so the order is stable', () => {
    const out = byId(recalcStructure([task({ id: 'y', sortOrder: 1 }), task({ id: 'x', sortOrder: 1 })]));
    expect(out.get('x')?.wbs).toBe('1');
    expect(out.get('y')?.wbs).toBe('2');
  });

  it('keeps sort order as it was and does not change the input', () => {
    const input = [task({ id: 'a', sortOrder: 7.5 })];
    const out = recalcStructure(input);
    expect(out[0].sortOrder).toBe(7.5);
    expect(input[0].wbs).toBeUndefined();
  });
});

describe('recalcParents (roll-up to parent tasks)', () => {
  it('weights % complete by child duration', () => {
    const out = byId(recalcParents([
      task({ id: 'p' }),
      task({ id: 'c1', parentId: 'p', percentComplete: 100, duration: 1 }),
      task({ id: 'c2', parentId: 'p', percentComplete: 0, duration: 3 }),
    ]));
    expect(out.get('p')?.percentComplete).toBe(25);
  });

  it('takes the earliest child start and the latest child end', () => {
    const out = byId(recalcParents([
      task({ id: 'p', startDate: '2027-01-01', endDate: '2027-01-02' }),
      task({ id: 'c1', parentId: 'p', startDate: '2026-12-14', endDate: '2026-12-18' }),
      task({ id: 'c2', parentId: 'p', startDate: '2026-12-16', endDate: '2026-12-31' }),
    ]));
    expect(out.get('p')).toMatchObject({ startDate: '2026-12-14', endDate: '2026-12-31' });
  });

  it('gives the parent its duration in working days, like the saved value', () => {
    const out = byId(recalcParents([
      task({ id: 'p' }),
      task({ id: 'c1', parentId: 'p', startDate: '2026-12-14', endDate: '2026-12-18' }),   // Mon–Fri
      task({ id: 'c2', parentId: 'p', startDate: '2026-12-21', endDate: '2026-12-25' }),   // next Mon–Fri
    ]));
    expect(out.get('p')?.duration).toBe(10);
  });

  it('marks the parent 100% and finished on the latest child end when every child is done', () => {
    const out = byId(recalcParents([
      task({ id: 'p' }),
      task({ id: 'c1', parentId: 'p', percentComplete: 100, endDate: '2026-12-18' }),
      task({ id: 'c2', parentId: 'p', percentComplete: 100, endDate: '2026-12-22' }),
    ]));
    expect(out.get('p')).toMatchObject({ percentComplete: 100, actualFinish: '2026-12-22' });
  });

  it('sums the children man-days on the parent', () => {
    const out = byId(recalcParents([
      task({ id: 'p', effortManday: 99 }),
      task({ id: 'c1', parentId: 'p', effortManday: 1.5 }),
      task({ id: 'c2', parentId: 'p', effortManday: 0.25 }),
    ]));
    expect(out.get('p')?.effortManday).toBe(1.75);
  });

  it('rolls up through several levels', () => {
    const out = byId(recalcParents([
      task({ id: 'top' }),
      task({ id: 'mid', parentId: 'top' }),
      task({ id: 'leaf', parentId: 'mid', percentComplete: 100, effortManday: 2, startDate: '2026-12-14', endDate: '2026-12-15' }),
    ]));
    expect(out.get('mid')).toMatchObject({ percentComplete: 100, effortManday: 2, startDate: '2026-12-14', endDate: '2026-12-15' });
    expect(out.get('top')).toMatchObject({ percentComplete: 100, effortManday: 2, startDate: '2026-12-14', endDate: '2026-12-15' });
  });

  it('does not change the input', () => {
    const input = [task({ id: 'p' }), task({ id: 'c', parentId: 'p', percentComplete: 100 })];
    recalcParents(input);
    expect(input[0].percentComplete).toBe(0);
  });
});

describe('normalizeEffortManday', () => {
  it('rounds to steps of 0.025 man-day', () => {
    expect(normalizeEffortManday(1.013)).toBe(1.025);
    expect(normalizeEffortManday(0.5)).toBe(0.5);
    expect(normalizeEffortManday('2.24')).toBe(2.25);
  });
  it('turns empty, negative and non-numbers into 0', () => {
    expect(normalizeEffortManday(undefined)).toBe(0);
    expect(normalizeEffortManday(-3)).toBe(0);
    expect(normalizeEffortManday('abc')).toBe(0);
  });
});

describe('dependency type and lag', () => {
  it('accepts FS / SS / FF / SF in any case, else FS', () => {
    expect(normalizeDependencyType('ss')).toBe('SS');
    expect(normalizeDependencyType(' ff ')).toBe('FF');
    expect(normalizeDependencyType('XX')).toBe('FS');
    expect(normalizeDependencyType(undefined)).toBe('FS');
  });
  it('keeps whole days of lag', () => {
    expect(normalizeDependencyLagDays('2.9')).toBe(2);
    expect(normalizeDependencyLagDays(-1.5)).toBe(-1);
    expect(normalizeDependencyLagDays('x')).toBe(0);
    expect(normalizeDependencyLagDays(null)).toBe(0);
  });
});

describe('calcDurationFromDates (working days)', () => {
  it('counts Monday to Friday', () => {
    expect(calcDurationFromDates(task({ id: 't', startDate: '2026-12-14', endDate: '2026-12-18' }))).toBe(5);
  });
  it('skips the weekend', () => {
    expect(calcDurationFromDates(task({ id: 't', startDate: '2026-12-14', endDate: '2026-12-21' }))).toBe(6);
    expect(calcDurationFromDates(task({ id: 't', startDate: '2026-12-19', endDate: '2026-12-20' }))).toBe(0);
  });
  it('gives 0 when the end is before the start, and the stored duration without dates', () => {
    expect(calcDurationFromDates(task({ id: 't', startDate: '2026-12-18', endDate: '2026-12-14' }))).toBe(0);
    expect(calcDurationFromDates(task({ id: 't', duration: 4 }))).toBe(4);
  });
});

describe('breakParentCycles', () => {
  it('detaches a task whose parents loop back to it', () => {
    const rows = [{ id: 'a', parent_id: 'b' }, { id: 'b', parent_id: 'a' }, { id: 'c', parent_id: 'a' }];
    breakParentCycles(rows);
    expect(rows.filter((r) => r.parent_id === '').length).toBe(1);
    expect(rows.find((r) => r.id === 'c')?.parent_id).toBe('a');
  });
  it('leaves a normal tree as it is', () => {
    const rows = [{ id: 'a', parent_id: '' }, { id: 'b', parent_id: 'a' }];
    breakParentCycles(rows);
    expect(rows).toEqual([{ id: 'a', parent_id: '' }, { id: 'b', parent_id: 'a' }]);
  });
});
