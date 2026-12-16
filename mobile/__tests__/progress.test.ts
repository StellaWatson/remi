import type { Task } from '@/src/api/types';
import {
  buildGarden,
  buildPeriodStats,
  carrotsForDay,
  levelFor,
  periodRange,
} from '@/src/progress/progress';

const TZ = 'UTC';
// Wednesday, Dec 16 2026, 20:00
const NOW = new Date('2026-12-16T20:00:00Z');

let seq = 0;
function task(patch: Partial<Task> & { done?: string }): Task {
  seq += 1;
  const { done, ...rest } = patch;
  return {
    id: `t${seq}`,
    user_id: 'u',
    title: `Task ${seq}`,
    notes: null,
    due_at_utc: null,
    repeat_rule: null,
    status: done ? 'done' : 'pending',
    source: 'text',
    original_utterance: null,
    parse_confidence: null,
    category: null,
    completed_at_utc: done ?? null,
    created_at: '2026-12-01T08:00:00Z',
    updated_at: done ?? '2026-12-01T08:00:00Z',
    ...rest,
  };
}

/** A day where `done` of `planned` tasks due at noon were finished at 11:00. */
function day(date: string, planned: number, done: number): Task[] {
  return Array.from({ length: planned }, (_, i) =>
    task({ due_at_utc: `${date}T12:00:00Z`, done: i < done ? `${date}T11:00:00Z` : undefined }),
  );
}

describe('daily carrots', () => {
  it('gives 1 for any finished task, +1 for half the plan, +1 for all of it', () => {
    expect(carrotsForDay({ planned: 4, plannedDone: 0, countedDone: 0, done: 0 })).toBe(0);
    expect(carrotsForDay({ planned: 4, plannedDone: 1, countedDone: 1, done: 1 })).toBe(1);
    expect(carrotsForDay({ planned: 4, plannedDone: 2, countedDone: 2, done: 2 })).toBe(2);
    expect(carrotsForDay({ planned: 4, plannedDone: 4, countedDone: 4, done: 4 })).toBe(3);
  });

  it('is capped at 3 however many tasks you finish', () => {
    const garden = buildGarden(day('2026-12-16', 40, 40), TZ, NOW);
    expect(garden.daily.get('2026-12-16')).toBe(3);
    expect(garden.total).toBe(3);
  });

  it('ignores tasks added and ticked off within 10 minutes', () => {
    const quick = task({ created_at: '2026-12-16T10:00:00Z', done: '2026-12-16T10:05:00Z' });
    expect(buildGarden([quick], TZ, NOW).total).toBe(0);
    const real = task({ created_at: '2026-12-16T10:00:00Z', done: '2026-12-16T10:30:00Z' });
    expect(buildGarden([real], TZ, NOW).total).toBe(1);
  });
});

describe('garden', () => {
  it('adds a golden carrot for a week with 5 good days', () => {
    // Mon Dec 7 .. Fri Dec 11: two of two planned tasks done each day = 3 carrots.
    const week = ['07', '08', '09', '10', '11'].flatMap((d) => day(`2026-12-${d}`, 2, 2));
    const garden = buildGarden(week, TZ, NOW);
    expect(garden.bonuses.get('2026-12-07')).toBe(5);
    expect(garden.total).toBe(5 * 3 + 5);
  });

  it('counts the streak up to today, or yesterday if today has no carrot yet', () => {
    const tasks = [...day('2026-12-14', 1, 1), ...day('2026-12-15', 1, 1)];
    const garden = buildGarden(tasks, TZ, NOW);
    expect(garden.streak).toBe(2);
    expect(garden.sleepy).toBe(false);
    const older = buildGarden(day('2026-12-10', 1, 1), TZ, NOW);
    expect(older.streak).toBe(0);
    expect(older.sleepy).toBe(true);
    expect(older.bestStreak).toBe(1);
  });

  it('levels up at 30, 120, 300 and 700 carrots', () => {
    expect(levelFor(0).current.name).toBe('Seedling');
    expect(levelFor(29).current.level).toBe(1);
    expect(levelFor(30).current.level).toBe(2);
    expect(levelFor(75)).toMatchObject({ fraction: 0.5, next: { level: 3 } });
    expect(levelFor(700)).toMatchObject({ current: { level: 5 }, next: null, fraction: 1 });
  });
});

describe('period stats', () => {
  it('computes ranges for each period', () => {
    expect(periodRange('day', '2026-12-16')).toEqual({ start: '2026-12-16', end: '2026-12-16' });
    expect(periodRange('week', '2026-12-16')).toEqual({ start: '2026-12-14', end: '2026-12-20' });
    expect(periodRange('month', '2026-02-10')).toEqual({ start: '2026-02-01', end: '2026-02-28' });
    expect(periodRange('year', '2026-12-16')).toEqual({ start: '2026-01-01', end: '2026-12-31' });
  });

  it('counts done vs planned, on time, categories and bars for the week', () => {
    const tasks = [
      task({ category: 'Math', due_at_utc: '2026-12-14T12:00:00Z', done: '2026-12-14T11:00:00Z' }),
      task({ category: 'Math', due_at_utc: '2026-12-15T09:00:00Z', done: '2026-12-15T10:00:00Z' }),
      task({ category: 'Languages', done: '2026-12-16T09:00:00Z' }),
      task({ due_at_utc: '2026-12-18T09:00:00Z' }),
      task({ category: 'Math', due_at_utc: '2026-12-01T09:00:00Z', done: '2026-12-01T08:30:00Z' }),
    ];
    const stats = buildPeriodStats(tasks, 'week', TZ, NOW);
    expect(stats.completed).toBe(3);
    expect(stats.planned).toBe(3);
    expect(stats.plannedDone).toBe(2);
    expect(stats.onTime).toBe(1); // the Tuesday one was an hour late
    expect(stats.onTimeRate).toBe(0.5);
    expect(stats.categories).toEqual([
      { name: 'Math', count: 2 },
      { name: 'Languages', count: 1 },
    ]);
    expect(stats.bars.map((bar) => bar.label)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(stats.bars[0]).toEqual({ label: 'Mon', done: 1, planned: 1 });
    expect(stats.bars[4]).toEqual({ label: 'Fri', done: 0, planned: 1 });
  });

  it('uses the day bins and a kind tip when nothing is done yet', () => {
    const stats = buildPeriodStats([task({ due_at_utc: '2026-12-16T21:00:00Z' })], 'day', TZ, NOW);
    expect(stats.bars).toHaveLength(7);
    expect(stats.bars[6]).toMatchObject({ label: '6p+', planned: 1, done: 0 });
    expect(stats.tip).toContain('Nothing finished yet today');
  });

  it('works in the user timezone', () => {
    // NOW is 01:00 on Dec 17 in Tashkent (UTC+5). 19:30 UTC is Dec 17 there,
    // 18:00 UTC is still Dec 16 there; in UTC both are Dec 16.
    const tasks = [task({ done: '2026-12-16T19:30:00Z' }), task({ done: '2026-12-16T18:00:00Z' })];
    expect(buildPeriodStats(tasks, 'day', 'Asia/Tashkent', NOW).completed).toBe(1);
    expect(buildPeriodStats(tasks, 'day', 'UTC', NOW).completed).toBe(2);
  });

  it('names a biggest focus only when one category clearly leads', () => {
    const tie = [
      task({ category: 'Math', done: '2026-12-14T09:00:00Z' }),
      task({ category: 'Reading', done: '2026-12-15T15:00:00Z' }),
    ];
    expect(buildPeriodStats(tie, 'week', TZ, NOW).tip).not.toContain('biggest focus');
    const lead = [
      ...tie,
      task({ category: 'Math', done: '2026-12-15T19:00:00Z' }),
      task({ category: 'Math', done: '2026-12-16T13:00:00Z' }),
    ];
    expect(buildPeriodStats(lead, 'week', TZ, NOW).tip).toBe(
      'Math was your biggest focus this week: 3 tasks done.',
    );
  });
});
