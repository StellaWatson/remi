import {
  combineDateAndTime,
  dayKey,
  formatDue,
  groupByDay,
  isTaskOverdue,
  shiftDayKey,
} from '@/src/utils/dates';

import type { Task } from '@/src/api/types';

function makeTask(partial: Partial<Task>): Task {
  return {
    id: partial.id ?? 'task-1',
    user_id: 'u1',
    title: partial.title ?? 'Task',
    notes: null,
    due_at_utc: partial.due_at_utc ?? null,
    repeat_rule: null,
    status: partial.status ?? 'pending',
    source: 'text',
    original_utterance: null,
    parse_confidence: null,
    created_at: partial.created_at ?? '2026-12-14T00:00:00+00:00',
    updated_at: partial.updated_at ?? '2026-12-14T00:00:00+00:00',
  };
}

describe('dates', () => {
  it('computes a local day key in the user timezone', () => {
    // 23:30 UTC on Dec 14 is Dec 15 in Asia/Tashkent (+05:00).
    expect(dayKey('2026-12-14T23:30:00Z', 'Asia/Tashkent')).toBe('2026-12-15');
    expect(dayKey('2026-12-14T23:30:00Z', 'UTC')).toBe('2026-12-14');
  });

  it('shifts day keys across month boundaries', () => {
    expect(shiftDayKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDayKey('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('formats due labels relative to the user local day', () => {
    const now = new Date('2026-12-14T10:00:00Z');
    const tz = 'Asia/Tashkent';
    expect(formatDue('2026-12-14T12:00:00Z', tz, now)).toBe('Today · 5:00 PM');
    expect(formatDue('2026-12-15T04:00:00Z', tz, now)).toBe('Tomorrow · 9:00 AM');
  });

  it('marks only past pending tasks as overdue', () => {
    const now = new Date('2026-12-14T10:00:00Z');
    expect(isTaskOverdue(makeTask({ due_at_utc: '2026-12-14T09:59:00Z' }), now)).toBe(true);
    expect(isTaskOverdue(makeTask({ due_at_utc: '2026-12-14T10:01:00Z' }), now)).toBe(false);
    expect(isTaskOverdue(makeTask({ due_at_utc: '2026-12-14T09:59:00Z', status: 'done' }), now)).toBe(false);
    expect(isTaskOverdue(makeTask({ due_at_utc: null }), now)).toBe(false);
  });

  it('groups upcoming tasks by local day', () => {
    const tasks = [
      makeTask({ id: 'a', due_at_utc: '2026-12-15T12:00:00Z', title: 'A' }),
      makeTask({ id: 'b', due_at_utc: '2026-12-16T12:00:00Z', title: 'B' }),
      makeTask({ id: 'c', due_at_utc: '2026-12-15T09:00:00Z', title: 'C' }),
    ];
    const groups = groupByDay(tasks, 'UTC', new Date('2026-12-14T00:00:00Z'));
    expect(groups.map((g) => g.label)).toEqual(['Tomorrow', 'Wed, Dec 16']);
    expect(groups[0].tasks.map((task) => task.id)).toEqual(['c', 'a']);
  });

  it('combines a picked local date and time', () => {
    const date = new Date(2026, 11, 18, 8, 30);
    const time = new Date(2026, 0, 1, 17, 45);
    const combined = combineDateAndTime(date, time);
    expect(combined.getFullYear()).toBe(2026);
    expect(combined.getMonth()).toBe(11);
    expect(combined.getDate()).toBe(18);
    expect(combined.getHours()).toBe(17);
    expect(combined.getMinutes()).toBe(45);
  });
});
