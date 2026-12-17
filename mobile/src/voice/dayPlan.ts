/**
 * Day plan draft: Remi's proposed schedule while the user reviews it.
 *
 * Pure functions, no I/O. The draft is edited locally (durations, skip, order)
 * and only turned into tasks when the user taps "Save plan".
 *
 * Re-timing rule: every flexible block has an `earliest` slot (taken from
 * Remi's proposal). Blocks run in list order, each starting at its slot or
 * when the previous block ends, whichever is later, and never overlapping a
 * block whose time the user gave. Moving a block swaps slots with its
 * neighbour, so the day keeps its shape (lunch dip, evening wind-down).
 */
import type { CognitiveLoad, DayPlanResult, TaskCreateInput } from '@/src/api/types';
import { dayKey, formatDay, formatTime, shiftDayKey } from '@/src/utils/dates';
import { formatDuration } from '@/src/voice/formatDuration';

export const DURATION_STEP = 15;
export const MIN_MINUTES = 15;
export const MAX_MINUTES = 8 * 60;

const MINUTE = 60_000;

export type PlanItem = {
  key: string;
  title: string;
  category: string | null;
  phaseLabel: string;
  load: CognitiveLoad;
  minutes: number;
  /** Remi guessed the duration; cleared once the user adjusts it. */
  estimated: boolean;
  /** The user gave this time; it never moves. */
  fixed: boolean;
  reason: string;
  repeatRule: string | null;
  /** Earliest start (UTC ms) for a flexible block. */
  earliest: number;
  /** Current schedule (UTC ISO). */
  startAt: string;
  endAt: string;
  /** Left out of the plan (can be restored). */
  skipped: boolean;
};

export type DayPlanDraft = {
  items: PlanItem[];
  assumptions: string[];
  /** Remi's summary of the plan as proposed. */
  summary: string;
  /** True once the user changed anything (the summary is then rebuilt). */
  edited: boolean;
};

function capitalize(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

export function fromDayPlan(plan: DayPlanResult): DayPlanDraft {
  const items = plan.blocks.map<PlanItem>((block) => ({
    key: `block-${block.task_index}`,
    title: capitalize(block.title),
    category: block.category ?? null,
    phaseLabel: block.phase_label,
    load: block.cognitive_load,
    minutes: block.estimated_minutes,
    estimated: block.is_duration_estimated && !block.is_time_fixed,
    fixed: Boolean(block.is_time_fixed),
    reason: block.reason,
    repeatRule: block.repeat_rule ?? null,
    earliest: new Date(block.start_at).getTime(),
    startAt: new Date(block.start_at).toISOString(),
    endAt: new Date(block.end_at).toISOString(),
    skipped: false,
  }));
  return { items: retime(items), assumptions: plan.assumptions, summary: plan.summary_spoken, edited: false };
}

/** Recomputes start/end of every included block (see the rule at the top). */
export function retime(items: PlanItem[]): PlanItem[] {
  const fixed = items
    .filter((item) => item.fixed && !item.skipped)
    .map((item) => {
      const start = new Date(item.startAt).getTime();
      return [start, start + item.minutes * MINUTE] as const;
    });
  const pastFixed = (start: number, minutes: number) => {
    let moved = true;
    while (moved) {
      moved = false;
      for (const [from, to] of fixed) {
        if (from < start + minutes * MINUTE && to > start) {
          start = to;
          moved = true;
        }
      }
    }
    return start;
  };

  let cursor = -Infinity;
  const timed = items.map((item) => {
    if (item.fixed) {
      const start = new Date(item.startAt).getTime();
      return { ...item, endAt: new Date(start + item.minutes * MINUTE).toISOString() };
    }
    if (item.skipped) {
      return item;
    }
    const start = pastFixed(Math.max(cursor, item.earliest), item.minutes);
    cursor = start + item.minutes * MINUTE;
    return {
      ...item,
      startAt: new Date(start).toISOString(),
      endAt: new Date(cursor).toISOString(),
    };
  });
  // Show the day in time order; ties keep list order (Array.sort is stable).
  return timed
    .map((item, index) => ({ item, index }))
    .sort((a, b) => a.item.startAt.localeCompare(b.item.startAt) || a.index - b.index)
    .map(({ item }) => item);
}

function edit(draft: DayPlanDraft, items: PlanItem[]): DayPlanDraft {
  return { ...draft, items: retime(items), edited: true };
}

export function adjustMinutes(draft: DayPlanDraft, key: string, delta: number): DayPlanDraft {
  return edit(
    draft,
    draft.items.map((item) =>
      item.key === key
        ? {
            ...item,
            minutes: Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, item.minutes + delta)),
            estimated: false,
          }
        : item,
    ),
  );
}

export function toggleSkip(draft: DayPlanDraft, key: string): DayPlanDraft {
  return edit(
    draft,
    draft.items.map((item) => (item.key === key ? { ...item, skipped: !item.skipped } : item)),
  );
}

/** Index of the nearest block the item can swap with (user-timed blocks stay put). */
function neighbour(items: PlanItem[], index: number, direction: -1 | 1): number {
  for (let i = index + direction; i >= 0 && i < items.length; i += direction) {
    if (!items[i].fixed) return i;
  }
  return -1;
}

export function canMove(draft: DayPlanDraft, key: string, direction: -1 | 1): boolean {
  const index = draft.items.findIndex((item) => item.key === key);
  return index >= 0 && !draft.items[index].fixed && neighbour(draft.items, index, direction) >= 0;
}

/** Moves a block up (-1) or down (+1), swapping time slots with its neighbour. */
export function moveItem(draft: DayPlanDraft, key: string, direction: -1 | 1): DayPlanDraft {
  const index = draft.items.findIndex((item) => item.key === key);
  if (!canMove(draft, key, direction)) return draft;
  const other = neighbour(draft.items, index, direction);
  const items = [...draft.items];
  const a = items[index];
  const b = items[other];
  items[index] = { ...b, earliest: a.earliest };
  items[other] = { ...a, earliest: b.earliest };
  return edit(draft, items);
}

export function activeItems(draft: DayPlanDraft): PlanItem[] {
  return draft.items.filter((item) => !item.skipped);
}

/** Tasks to create when the user taps "Save plan". */
export function planToTaskInputs(
  draft: DayPlanDraft,
  utterance: string,
  confidence: number,
): TaskCreateInput[] {
  return activeItems(draft).map((item) => {
    const duration = formatDuration(item.minutes);
    const notes = [item.reason, duration ? `Takes about ${duration}.` : null].filter(Boolean).join(' ');
    return {
      title: item.title,
      notes: notes || null,
      due_at: item.startAt,
      repeat_rule: item.repeatRule,
      source: 'voice',
      original_utterance: utterance,
      parse_confidence: confidence,
      ...(item.category ? { category: item.category } : {}),
    };
  });
}

/** "Today", "Tomorrow", or e.g. "Fri, Dec 18" for the day of `iso`. */
export function planDayLabel(iso: string, timeZone: string, now: Date = new Date()): string {
  const key = dayKey(iso, timeZone);
  const today = dayKey(now, timeZone);
  if (key === today) return 'Today';
  if (key === shiftDayKey(today, 1)) return 'Tomorrow';
  return formatDay(iso, timeZone);
}

/** What Remi reads aloud: its own summary, or a fresh one after edits. */
export function spokenPlanSummary(draft: DayPlanDraft, timeZone: string): string {
  if (!draft.edited) return draft.summary;
  const items = activeItems(draft);
  if (items.length === 0) return 'Your plan is empty. Add a task back, or cancel.';
  const first = items[0];
  const last = items.reduce((a, b) => (a.endAt > b.endAt ? a : b));
  const count = items.length === 1 ? 'one task' : `${items.length} tasks`;
  return (
    `Your plan has ${count} from ${formatTime(first.startAt, timeZone)} to ` +
    `${formatTime(last.endAt, timeZone)}. First, ${first.title}. Should I save it?`
  );
}

export function totalMinutes(draft: DayPlanDraft): number {
  return activeItems(draft).reduce((sum, item) => sum + item.minutes, 0);
}
