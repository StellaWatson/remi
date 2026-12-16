/**
 * Progress and "Remi's garden": pure functions over the cached task list, so
 * the Progress tab works offline and is easy to test.
 *
 * Carrots reward steady days, not busy ones:
 *   +1  finish at least one task you planned (not added and ticked off at once)
 *   +1  finish half of the tasks due today
 *   +1  finish every task due today
 *   (max 3 a day) plus +5 each Mon–Sun week with 5 good days (2+ carrots).
 * Carrots never go away, so Remi never shrinks.
 */
import type { Task } from '@/src/api/types';
import { dayKey, shiftDayKey } from '@/src/utils/dates';

export type Period = 'day' | 'week' | 'month' | 'year';

export const MAX_DAILY_CARROTS = 3;
export const GOOD_DAY_CARROTS = 2;
export const GOOD_DAYS_FOR_BONUS = 5;
export const WEEKLY_BONUS = 5;
/** Tasks finished this soon after being added don't feed Remi. */
export const QUICK_TASK_MS = 10 * 60_000;

export type Level = {
  level: number;
  name: string;
  /** Carrots needed to reach this level. */
  carrots: number;
  typical: string;
  unlock: string;
};

export const LEVELS: Level[] = [
  { level: 1, name: 'Seedling', carrots: 0, typical: 'where everyone starts', unlock: 'A sprout on Remi’s head.' },
  { level: 2, name: 'Sprout Hopper', carrots: 30, typical: 'about 2 weeks', unlock: 'Remi carries its first carrot.' },
  { level: 3, name: 'Garden Hopper', carrots: 120, typical: 'about 2 months', unlock: 'A green scarf for Remi.' },
  { level: 4, name: 'Carrot Scholar', carrots: 300, typical: 'about 5 months', unlock: 'A scholar cap for Remi.' },
  { level: 5, name: 'Garden Keeper', carrots: 700, typical: 'about a year', unlock: 'A golden crown for Remi.' },
];

export type LevelInfo = {
  current: Level;
  next: Level | null;
  total: number;
  /** 0..1 progress from the current level to the next (1 at the top level). */
  fraction: number;
};

export function levelFor(total: number): LevelInfo {
  let current = LEVELS[0];
  for (const level of LEVELS) {
    if (total >= level.carrots) current = level;
  }
  const next = LEVELS.find((level) => level.carrots > total) ?? null;
  const fraction = next ? (total - current.carrots) / (next.carrots - current.carrots) : 1;
  return { current, next, total, fraction: Math.max(0, Math.min(1, fraction)) };
}

// --- time helpers -------------------------------------------------------------

const hourFormatters = new Map<string, Intl.DateTimeFormat>();

/** Local hour (0–23) of a timestamp in the given timezone. */
export function localHour(value: string | Date, timeZone: string): number {
  let formatter = hourFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hourCycle: 'h23' });
    hourFormatters.set(timeZone, formatter);
  }
  const hour = Number(formatter.formatToParts(new Date(value)).find((p) => p.type === 'hour')?.value);
  return Number.isFinite(hour) ? hour % 24 : 0;
}

/** 0 = Monday … 6 = Sunday, for a YYYY-MM-DD key. */
export function weekdayOf(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

function mondayOf(key: string): string {
  return shiftDayKey(key, -weekdayOf(key));
}

function daysBetween(fromKey: string, toKey: string): number {
  const toUtc = (key: string) => {
    const [y, m, d] = key.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(toKey) - toUtc(fromKey)) / 86_400_000);
}

export type Range = { start: string; end: string };

/** Inclusive YYYY-MM-DD range of the period containing `today`. */
export function periodRange(period: Period, today: string): Range {
  const [y, m] = today.split('-');
  switch (period) {
    case 'day':
      return { start: today, end: today };
    case 'week': {
      const start = mondayOf(today);
      return { start, end: shiftDayKey(start, 6) };
    }
    case 'month': {
      const start = `${y}-${m}-01`;
      const nextMonth = shiftDayKey(`${y}-${m}-28`, 4).slice(0, 7);
      return { start, end: shiftDayKey(`${nextMonth}-01`, -1) };
    }
    case 'year':
      return { start: `${y}-01-01`, end: `${y}-12-31` };
  }
}

const inRange = (key: string, range: Range) => key >= range.start && key <= range.end;

// --- per-task facts -----------------------------------------------------------

function completedAt(task: Task): string | null {
  if (task.status !== 'done') return null;
  return task.completed_at_utc ?? task.updated_at ?? null;
}

/** A finished task feeds Remi unless it was added and ticked off within minutes. */
export function countsForCarrots(task: Task): boolean {
  const done = completedAt(task);
  if (!done) return false;
  return new Date(done).getTime() - new Date(task.created_at).getTime() >= QUICK_TASK_MS;
}

type DayFacts = { planned: number; plannedDone: number; countedDone: number; done: number };

function emptyFacts(): DayFacts {
  return { planned: 0, plannedDone: 0, countedDone: 0, done: 0 };
}

/** Per local day: tasks due, due tasks finished that day, and finished tasks. */
function dailyFacts(tasks: Task[], timeZone: string): Map<string, DayFacts> {
  const days = new Map<string, DayFacts>();
  const get = (key: string) => {
    let facts = days.get(key);
    if (!facts) {
      facts = emptyFacts();
      days.set(key, facts);
    }
    return facts;
  };
  for (const task of tasks) {
    if (task.status === 'cancelled') continue;
    const done = completedAt(task);
    const doneKey = done ? dayKey(done, timeZone) : null;
    const counts = countsForCarrots(task);
    if (task.due_at_utc) {
      const dueKey = dayKey(task.due_at_utc, timeZone);
      const facts = get(dueKey);
      facts.planned += 1;
      // Finished on (or before) its day: it kept that day's plan.
      if (doneKey && doneKey <= dueKey && counts) facts.plannedDone += 1;
    }
    if (doneKey) {
      const facts = get(doneKey);
      facts.done += 1;
      if (counts) facts.countedDone += 1;
    }
  }
  return days;
}

export function carrotsForDay(facts: DayFacts | undefined): number {
  if (!facts || facts.countedDone === 0) return 0;
  let carrots = 1;
  if (facts.planned > 0 && facts.plannedDone * 2 >= facts.planned) carrots += 1;
  if (facts.planned > 0 && facts.plannedDone >= facts.planned) carrots += 1;
  return Math.min(carrots, MAX_DAILY_CARROTS);
}

// --- garden (all-time) ----------------------------------------------------------

export type Garden = {
  /** Carrots per local day (only days that earned any). */
  daily: Map<string, number>;
  /** Weekly golden-carrot bonuses, keyed by the week's Monday. */
  bonuses: Map<string, number>;
  total: number;
  streak: number;
  bestStreak: number;
  /** True when Remi has history but no carrot today or yesterday. */
  sleepy: boolean;
  level: LevelInfo;
};

export function buildGarden(tasks: Task[], timeZone: string, now: Date): Garden {
  const facts = dailyFacts(tasks, timeZone);
  const today = dayKey(now, timeZone);
  const daily = new Map<string, number>();
  for (const [key, dayFacts] of facts) {
    if (key > today) continue; // the future has not earned anything yet
    const carrots = carrotsForDay(dayFacts);
    if (carrots > 0) daily.set(key, carrots);
  }

  const goodDays = new Map<string, number>();
  for (const [key, carrots] of daily) {
    if (carrots >= GOOD_DAY_CARROTS) {
      const monday = mondayOf(key);
      goodDays.set(monday, (goodDays.get(monday) ?? 0) + 1);
    }
  }
  const bonuses = new Map<string, number>();
  for (const [monday, count] of goodDays) {
    if (count >= GOOD_DAYS_FOR_BONUS) bonuses.set(monday, WEEKLY_BONUS);
  }

  let total = 0;
  for (const carrots of daily.values()) total += carrots;
  for (const bonus of bonuses.values()) total += bonus;

  // Streak: consecutive days with a carrot, ending today (or yesterday, if
  // today has not earned one yet: the day is not over).
  let streak = 0;
  let cursor = daily.has(today) ? today : shiftDayKey(today, -1);
  while (daily.has(cursor)) {
    streak += 1;
    cursor = shiftDayKey(cursor, -1);
  }
  let bestStreak = 0;
  let run = 0;
  let previous: string | null = null;
  for (const key of [...daily.keys()].sort()) {
    run = previous && daysBetween(previous, key) === 1 ? run + 1 : 1;
    bestStreak = Math.max(bestStreak, run);
    previous = key;
  }

  return {
    daily,
    bonuses,
    total,
    streak,
    bestStreak,
    sleepy: daily.size > 0 && streak === 0,
    level: levelFor(total),
  };
}

// --- one period -----------------------------------------------------------------

export type Bar = { label: string; done: number; planned: number };
export type CategoryCount = { name: string; count: number };

export type PeriodStats = {
  range: Range;
  completed: number;
  planned: number;
  plannedDone: number;
  /** 0..1, or null when nothing with a due time was finished. */
  onTimeRate: number | null;
  onTime: number;
  timedDone: number;
  carrots: number;
  bars: Bar[];
  categories: CategoryCount[];
  tip: string;
};

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
// Day view buckets by local hour.
const HOUR_BINS: { label: string; from: number; to: number }[] = [
  { label: '<8a', from: 0, to: 8 },
  { label: '8a', from: 8, to: 10 },
  { label: '10a', from: 10, to: 12 },
  { label: '12p', from: 12, to: 14 },
  { label: '2p', from: 14, to: 16 },
  { label: '4p', from: 16, to: 18 },
  { label: '6p+', from: 18, to: 24 },
];

function barIndex(period: Period, iso: string, timeZone: string): number {
  const key = dayKey(iso, timeZone);
  switch (period) {
    case 'day': {
      const hour = localHour(iso, timeZone);
      return HOUR_BINS.findIndex((bin) => hour >= bin.from && hour < bin.to);
    }
    case 'week':
      return weekdayOf(key);
    case 'month':
      return Math.floor((Number(key.slice(8, 10)) - 1) / 7);
    case 'year':
      return Number(key.slice(5, 7)) - 1;
  }
}

function emptyBars(period: Period, range: Range): Bar[] {
  const labels =
    period === 'day'
      ? HOUR_BINS.map((bin) => bin.label)
      : period === 'week'
        ? WEEKDAYS
        : period === 'year'
          ? MONTHS
          : Array.from(
              { length: Math.ceil(Number(range.end.slice(8, 10)) / 7) },
              (_, i) => `W${i + 1}`,
            );
  return labels.map((label) => ({ label, done: 0, planned: 0 }));
}

const PERIOD_WORD: Record<Period, string> = {
  day: 'today',
  week: 'this week',
  month: 'this month',
  year: 'this year',
};

export function periodWord(period: Period): string {
  return PERIOD_WORD[period];
}

function partOfDay(hour: number): string {
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}

function buildTip(
  period: Period,
  doneTasks: Task[],
  categories: CategoryCount[],
  stats: { completed: number; planned: number; plannedDone: number },
  garden: Garden,
  timeZone: string,
): string {
  const word = PERIOD_WORD[period];
  if (stats.completed === 0) {
    return period === 'day'
      ? 'Nothing finished yet today. One planned task is enough for Remi’s first carrot.'
      : `Nothing finished ${word} yet. Start small: one task a day keeps Remi growing.`;
  }
  if (period === 'day' && stats.planned > stats.plannedDone) {
    const left = stats.planned - stats.plannedDone;
    return `${left} planned ${left === 1 ? 'task is' : 'tasks are'} still open today. Finish ${
      left === 1 ? 'it' : 'them'
    } for a full 3-carrot day.`;
  }
  if (doneTasks.length >= 3) {
    const parts = new Map<string, number>();
    for (const task of doneTasks) {
      const part = partOfDay(localHour(completedAt(task)!, timeZone));
      parts.set(part, (parts.get(part) ?? 0) + 1);
    }
    const [best, count] = [...parts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (count / doneTasks.length > 0.5) {
      return `You finish most tasks in the ${best}. Plan your hardest work then.`;
    }
  }
  // Only call something the "biggest focus" when it clearly leads.
  const [top, second] = categories;
  if (top && top.name !== 'Other' && top.count >= 2 && top.count > (second?.count ?? 0)) {
    return `${top.name} was your biggest focus ${word}: ${top.count} ${top.count === 1 ? 'task' : 'tasks'} done.`;
  }
  if (garden.streak >= 2) {
    return `${garden.streak} days in a row. Keep the streak and Remi keeps hopping.`;
  }
  return 'Every planned task you finish brings Remi closer to the next level.';
}

export function buildPeriodStats(
  tasks: Task[],
  period: Period,
  timeZone: string,
  now: Date,
  garden: Garden = buildGarden(tasks, timeZone, now),
): PeriodStats {
  const today = dayKey(now, timeZone);
  const range = periodRange(period, today);
  const bars = emptyBars(period, range);
  const categoryCounts = new Map<string, number>();
  const doneTasks: Task[] = [];
  let planned = 0;
  let plannedDone = 0;
  let onTime = 0;
  let timedDone = 0;

  for (const task of tasks) {
    if (task.status === 'cancelled') continue;
    const done = completedAt(task);
    if (task.due_at_utc && inRange(dayKey(task.due_at_utc, timeZone), range)) {
      planned += 1;
      const index = barIndex(period, task.due_at_utc, timeZone);
      if (bars[index]) bars[index].planned += 1;
      if (done) plannedDone += 1;
    }
    if (done && inRange(dayKey(done, timeZone), range)) {
      doneTasks.push(task);
      const index = barIndex(period, done, timeZone);
      if (bars[index]) bars[index].done += 1;
      const name = task.category || 'Other';
      categoryCounts.set(name, (categoryCounts.get(name) ?? 0) + 1);
      if (task.due_at_utc) {
        timedDone += 1;
        if (new Date(done).getTime() <= new Date(task.due_at_utc).getTime()) onTime += 1;
      }
    }
  }

  let carrots = 0;
  for (const [key, count] of garden.daily) if (inRange(key, range)) carrots += count;
  for (const [monday, bonus] of garden.bonuses) {
    if (inRange(shiftDayKey(monday, 6), range) || inRange(monday, range)) carrots += bonus;
  }

  const categories = [...categoryCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 5);
  const counts = { completed: doneTasks.length, planned, plannedDone };

  return {
    range,
    ...counts,
    onTime,
    timedDone,
    onTimeRate: timedDone ? onTime / timedDone : null,
    carrots,
    bars,
    categories,
    tip: buildTip(period, doneTasks, categories, counts, garden, timeZone),
  };
}
