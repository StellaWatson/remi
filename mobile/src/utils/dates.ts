import type { Task } from '@/src/api/types';
import { currentLocale, strings, useLanguage } from '@/src/i18n';

// Phones and browsers often lack Uzbek month and weekday names in Intl,
// so Uzbek dates are put together from these.
const UZ_MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const UZ_WEEKDAYS = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'];
const UZ_WEEKDAYS_SHORT = ['Ya', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh'];

const isUzbek = () => useLanguage.getState().language === 'uz';

/** Month (0-11), day of month and weekday (0 = Sunday) of a moment in a timezone. */
function localParts(value: string | Date, timeZone: string): { month: number; day: number; weekday: number } {
  const key = dayKey(value, timeZone);
  const [year, month, day] = key.split('-').map(Number);
  return { month: month - 1, day, weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay() };
}

const dayKeyFormatters = new Map<string, Intl.DateTimeFormat>();
const timeFormatters = new Map<string, Intl.DateTimeFormat>();
const dayLabelFormatters = new Map<string, Intl.DateTimeFormat>();
const headerFormatters = new Map<string, Intl.DateTimeFormat>();

function memo(
  cache: Map<string, Intl.DateTimeFormat>,
  timeZone: string,
  create: () => Intl.DateTimeFormat,
): Intl.DateTimeFormat {
  let formatter = cache.get(timeZone);
  if (!formatter) {
    formatter = create();
    cache.set(timeZone, formatter);
  }
  return formatter;
}

function parseDate(value: string | Date): Date {
  return typeof value === 'string' ? new Date(value) : value;
}

/** Stable YYYY-MM-DD key for a timestamp in the given IANA timezone. */
export function dayKey(value: string | Date, timeZone: string): string {
  const date = parseDate(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const formatter = memo(
    dayKeyFormatters,
    timeZone,
    () =>
      new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }),
  );
  const parts = formatter.formatToParts(date);
  const find = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${find('year')}-${find('month')}-${find('day')}`;
}

export function shiftDayKey(key: string, days: number): string {
  const [year, month, day] = key.split('-').map(Number);
  if (!year || !month || !day) {
    return key;
  }
  const shifted = new Date(Date.UTC(year, month - 1, day));
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

export function formatTime(value: string | Date, timeZone: string): string {
  // en-GB gives a 24-hour clock, which is what Uzbek uses.
  const locale = isUzbek() ? 'en-GB' : currentLocale();
  const formatter = memo(
    timeFormatters,
    `${locale}|${timeZone}`,
    () =>
      new Intl.DateTimeFormat(locale, {
        timeZone,
        hour: 'numeric',
        minute: '2-digit',
      }),
  );
  return formatter.format(parseDate(value));
}

export function formatDay(value: string | Date, timeZone: string): string {
  if (isUzbek()) {
    const { month, day, weekday } = localParts(value, timeZone);
    return `${UZ_WEEKDAYS_SHORT[weekday]}, ${day}-${UZ_MONTHS[month]}`;
  }
  const locale = currentLocale();
  const formatter = memo(
    dayLabelFormatters,
    `${locale}|${timeZone}`,
    () =>
      new Intl.DateTimeFormat(locale, {
        timeZone,
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }),
  );
  return formatter.format(parseDate(value));
}

/** "Today · 5:00 PM", "Tomorrow · 9:00 AM", "Fri, Dec 18 · 3:00 PM" */
export function formatDue(
  value: string | Date,
  timeZone: string,
  now: Date = new Date(),
): string {
  const key = dayKey(value, timeZone);
  const today = dayKey(now, timeZone);
  const time = formatTime(value, timeZone);
  const words = strings().common;
  if (key === today) {
    return `${words.today} · ${time}`;
  }
  if (key === shiftDayKey(today, 1)) {
    return `${words.tomorrow} · ${time}`;
  }
  return `${formatDay(value, timeZone)} · ${time}`;
}

export function formatHeaderDate(now: Date, timeZone: string): string {
  if (isUzbek()) {
    const { month, day, weekday } = localParts(now, timeZone);
    return `${UZ_WEEKDAYS[weekday]}, ${day}-${UZ_MONTHS[month]}`;
  }
  const locale = currentLocale();
  const formatter = memo(
    headerFormatters,
    `${locale}|${timeZone}`,
    () =>
      new Intl.DateTimeFormat(locale, {
        timeZone,
        weekday: 'long',
        month: 'long',
        day: 'numeric',
      }),
  );
  return formatter.format(now);
}

export function formatClock(date: Date): string {
  return new Intl.DateTimeFormat(isUzbek() ? 'en-GB' : currentLocale(), {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function isTaskOverdue(task: Task, now: Date = new Date()): boolean {
  if (task.status !== 'pending' && task.status !== 'snoozed') {
    return false;
  }
  if (!task.due_at_utc) {
    return false;
  }
  return new Date(task.due_at_utc).getTime() < now.getTime();
}

export function compareTasks(a: Task, b: Task): number {
  const aDue = a.due_at_utc ? new Date(a.due_at_utc).getTime() : Number.POSITIVE_INFINITY;
  const bDue = b.due_at_utc ? new Date(b.due_at_utc).getTime() : Number.POSITIVE_INFINITY;
  if (aDue !== bDue) {
    return aDue - bDue;
  }
  return a.created_at.localeCompare(b.created_at);
}

export type TaskBuckets = {
  overdue: Task[];
  today: Task[];
  anytime: Task[];
  upcoming: Task[];
  done: Task[];
};

/**
 * Split tasks for the UI. Day boundaries follow the user's IANA timezone; all
 * comparisons use the UTC timestamps returned by the API.
 */
export function partitionTasks(
  tasks: Task[],
  timeZone: string,
  now: Date = new Date(),
): TaskBuckets {
  const todayKey = dayKey(now, timeZone);
  const buckets: TaskBuckets = { overdue: [], today: [], anytime: [], upcoming: [], done: [] };

  for (const task of tasks) {
    if (task.status === 'done') {
      buckets.done.push(task);
      continue;
    }
    if (task.status !== 'pending' && task.status !== 'snoozed') {
      continue;
    }
    if (!task.due_at_utc) {
      buckets.anytime.push(task);
      continue;
    }
    const key = dayKey(task.due_at_utc, timeZone);
    if (key < todayKey) {
      buckets.overdue.push(task);
    } else if (key === todayKey) {
      buckets.today.push(task);
    } else {
      buckets.upcoming.push(task);
    }
  }

  buckets.overdue.sort(compareTasks);
  buckets.today.sort(compareTasks);
  buckets.anytime.sort(compareTasks);
  buckets.upcoming.sort(compareTasks);
  buckets.done.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  return buckets;
}

export type DayGroup = { key: string; label: string; tasks: Task[] };

export function groupByDay(
  tasks: Task[],
  timeZone: string,
  now: Date = new Date(),
): DayGroup[] {
  const groups = new Map<string, Task[]>();
  for (const task of tasks) {
    if (!task.due_at_utc) {
      continue;
    }
    const key = dayKey(task.due_at_utc, timeZone);
    const group = groups.get(key) ?? [];
    group.push(task);
    groups.set(key, group);
  }

  const todayKey = dayKey(now, timeZone);
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, grouped]) => {
      let label: string;
      if (key === todayKey) {
        label = 'Today';
      } else if (key === shiftDayKey(todayKey, 1)) {
        label = 'Tomorrow';
      } else {
        const [year, month, day] = key.split('-').map(Number);
        label = formatDay(new Date(Date.UTC(year, month - 1, day, 12)), 'UTC');
      }
      return { key, label, tasks: grouped.sort(compareTasks) };
    });
}

/** Combine a date-only picker value and a time-only picker value in local time. */
export function combineDateAndTime(date: Date, time: Date): Date {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    time.getHours(),
    time.getMinutes(),
    0,
    0,
  );
}

export function toUtcIso(date: Date): string {
  return date.toISOString();
}

export function defaultDueTime(now: Date = new Date()): Date {
  const date = new Date(now);
  date.setHours(18, 0, 0, 0);
  return date;
}
