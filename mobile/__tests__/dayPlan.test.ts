import type { DayPlanResult } from '@/src/api/types';
import {
  adjustMinutes,
  canMove,
  fromDayPlan,
  moveItem,
  planDayLabel,
  planToTaskInputs,
  spokenPlanSummary,
  toggleSkip,
  totalMinutes,
  type DayPlanDraft,
} from '@/src/voice/dayPlan';

const TZ = 'UTC';

const PLAN: DayPlanResult = {
  blocks: [
    {
      task_index: 1,
      title: 'finish my ML project',
      start_at: '2030-01-02T09:00:00Z',
      end_at: '2030-01-02T10:00:00Z',
      phase_label: 'Peak focus',
      cognitive_load: 'high',
      estimated_minutes: 60,
      is_duration_estimated: true,
      reason: 'Hard focus work, so it’s in your morning peak.',
      category: 'Projects',
    },
    {
      task_index: 3,
      title: 'do my math hw',
      start_at: '2030-01-02T10:00:00Z',
      end_at: '2030-01-02T11:00:00Z',
      phase_label: 'Peak focus',
      cognitive_load: 'high',
      estimated_minutes: 60,
      is_duration_estimated: false,
      reason: 'Hard focus work, so it’s in your morning peak.',
      category: 'Math',
    },
    {
      task_index: 2,
      title: 'practice my french',
      start_at: '2030-01-02T11:00:00Z',
      end_at: '2030-01-02T13:00:00Z',
      phase_label: 'Steady work',
      cognitive_load: 'medium',
      estimated_minutes: 120,
      is_duration_estimated: false,
      reason: 'Steady practice, after the hardest work.',
      category: 'Languages',
    },
    {
      task_index: 0,
      title: 'read my book',
      start_at: '2030-01-02T19:00:00Z',
      end_at: '2030-01-02T19:30:00Z',
      phase_label: 'Wind down',
      cognitive_load: 'low',
      estimated_minutes: 30,
      is_duration_estimated: true,
      reason: 'Easy reading to wind down in the evening.',
      category: 'Reading',
    },
  ],
  assumptions: ['I guessed how long 2 tasks take. Adjust them if needed.'],
  summary_spoken: 'I planned 4 tasks from 9:00 AM to 7:30 PM.',
};

const schedule = (draft: DayPlanDraft) =>
  draft.items.map((item) => [item.title, item.startAt.slice(11, 16), item.endAt.slice(11, 16), item.skipped]);

const keyOf = (draft: DayPlanDraft, title: string) => draft.items.find((item) => item.title === title)!.key;

describe('day plan draft', () => {
  it('keeps Remi’s times and capitalizes titles', () => {
    const draft = fromDayPlan(PLAN);
    expect(schedule(draft)).toEqual([
      ['Finish my ML project', '09:00', '10:00', false],
      ['Do my math hw', '10:00', '11:00', false],
      ['Practice my french', '11:00', '13:00', false],
      ['Read my book', '19:00', '19:30', false],
    ]);
    expect(draft.items.map((item) => item.estimated)).toEqual([true, false, false, true]);
    expect(totalMinutes(draft)).toBe(270);
    expect(draft.edited).toBe(false);
  });

  it('longer blocks push the next ones later; shorter ones keep the slots', () => {
    let draft = fromDayPlan(PLAN);
    draft = adjustMinutes(draft, keyOf(draft, 'Finish my ML project'), 15);
    expect(schedule(draft).slice(0, 3)).toEqual([
      ['Finish my ML project', '09:00', '10:15', false],
      ['Do my math hw', '10:15', '11:15', false],
      ['Practice my french', '11:15', '13:15', false],
    ]);
    // The user set the duration, so it is no longer an estimate.
    expect(draft.items[0].estimated).toBe(false);
    expect(draft.edited).toBe(true);

    draft = adjustMinutes(draft, keyOf(draft, 'Finish my ML project'), -30);
    expect(schedule(draft).slice(0, 2)).toEqual([
      ['Finish my ML project', '09:00', '09:45', false],
      ['Do my math hw', '10:00', '11:00', false],
    ]);
  });

  it('never goes below 15 minutes or above 8 hours', () => {
    let draft = fromDayPlan(PLAN);
    const key = keyOf(draft, 'Read my book');
    draft = adjustMinutes(adjustMinutes(draft, key, -15), key, -15);
    expect(draft.items.find((item) => item.key === key)!.minutes).toBe(15);
    draft = adjustMinutes(draft, key, 10_000);
    expect(draft.items.find((item) => item.key === key)!.minutes).toBe(480);
  });

  it('skipping a block keeps the others in place and can be undone', () => {
    let draft = fromDayPlan(PLAN);
    const key = keyOf(draft, 'Do my math hw');
    draft = toggleSkip(draft, key);
    expect(draft.items.find((item) => item.key === key)!.skipped).toBe(true);
    expect(schedule(draft).filter((row) => !row[3]).map((row) => row[1])).toEqual(['09:00', '11:00', '19:00']);
    expect(totalMinutes(draft)).toBe(210);
    draft = toggleSkip(draft, key);
    expect(schedule(draft)).toEqual(schedule(fromDayPlan(PLAN)));
  });

  it('moving a block swaps time slots with its neighbour', () => {
    let draft = fromDayPlan(PLAN);
    draft = moveItem(draft, keyOf(draft, 'Read my book'), -1);
    expect(schedule(draft)).toEqual([
      ['Finish my ML project', '09:00', '10:00', false],
      ['Do my math hw', '10:00', '11:00', false],
      ['Read my book', '11:00', '11:30', false],
      ['Practice my french', '19:00', '21:00', false],
    ]);
    draft = moveItem(draft, keyOf(draft, 'Finish my ML project'), 1);
    expect(schedule(draft).slice(0, 2)).toEqual([
      ['Do my math hw', '09:00', '10:00', false],
      ['Finish my ML project', '10:00', '11:00', false],
    ]);
    expect(canMove(draft, draft.items[0].key, -1)).toBe(false);
    expect(canMove(draft, draft.items[3].key, 1)).toBe(false);
  });

  it('keeps a time the user gave and plans the rest around it', () => {
    const plan: DayPlanResult = {
      ...PLAN,
      blocks: [
        { ...PLAN.blocks[0] },
        {
          ...PLAN.blocks[1],
          title: 'dentist',
          start_at: '2030-01-02T10:00:00Z',
          end_at: '2030-01-02T11:00:00Z',
          is_time_fixed: true,
        },
        { ...PLAN.blocks[2] },
      ],
    };
    let draft = fromDayPlan(plan);
    const dentist = keyOf(draft, 'Dentist');
    expect(canMove(draft, dentist, -1)).toBe(false);
    draft = adjustMinutes(draft, keyOf(draft, 'Finish my ML project'), 30);
    // 09:00-10:30 would overlap the 10:00 dentist, so the project moves after it.
    expect(schedule(draft)).toEqual([
      ['Dentist', '10:00', '11:00', false],
      ['Finish my ML project', '11:00', '12:30', false],
      ['Practice my french', '12:30', '14:30', false],
    ]);
  });

  it('turns only the included blocks into tasks', () => {
    let draft = fromDayPlan(PLAN);
    draft = toggleSkip(draft, keyOf(draft, 'Read my book'));
    const inputs = planToTaskInputs(draft, 'brain dump', 0.85);
    expect(inputs).toHaveLength(3);
    expect(inputs[0]).toEqual({
      title: 'Finish my ML project',
      notes: 'Hard focus work, so it’s in your morning peak. Takes about 1 hour.',
      due_at: '2030-01-02T09:00:00.000Z',
      repeat_rule: null,
      source: 'voice',
      original_utterance: 'brain dump',
      parse_confidence: 0.85,
      category: 'Projects',
    });
  });

  it('reads Remi’s summary until the plan is edited', () => {
    let draft = fromDayPlan(PLAN);
    expect(spokenPlanSummary(draft, TZ)).toBe(PLAN.summary_spoken);
    draft = toggleSkip(draft, keyOf(draft, 'Read my book'));
    expect(spokenPlanSummary(draft, TZ)).toBe(
      'Your plan has 3 tasks from 9:00 AM to 1:00 PM. First, Finish my ML project. Should I save it?',
    );
  });

  it('labels the plan day', () => {
    const now = new Date('2030-01-02T06:00:00Z');
    expect(planDayLabel('2030-01-02T09:00:00Z', TZ, now)).toBe('Today');
    expect(planDayLabel('2030-01-03T09:00:00Z', TZ, now)).toBe('Tomorrow');
  });
});
