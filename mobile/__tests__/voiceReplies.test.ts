import type { AssistantInterpretation, Task } from '@/src/api/types';
import { buildReply, isWakeOnly, spokenWhen, stripWakePhrase } from '@/src/voice/replies';

const NOW = new Date('2026-12-15T10:00:00Z');
const TZ = 'UTC';

function interpretation(patch: Partial<AssistantInterpretation>): AssistantInterpretation {
  return {
    intent: 'unknown',
    confidence: 0.9,
    parser_source: 'rules',
    task: null,
    event: null,
    agenda_query: null,
    task_action: null,
    clarifying_question: null,
    ...patch,
  };
}

function task(title: string, due: string | null, status: Task['status'] = 'pending'): Task {
  return {
    id: title,
    user_id: 'u',
    title,
    notes: null,
    due_at_utc: due,
    repeat_rule: null,
    status,
    source: 'text',
    original_utterance: null,
    parse_confidence: null,
    created_at: '',
    updated_at: '',
  };
}

describe('wake phrase', () => {
  it.each([
    ['Hey Remi, remind me to call mom', 'remind me to call mom'],
    ['hey remy remind me to call mom', 'remind me to call mom'],
    ['Remi: what is on today', 'what is on today'],
    ['OK Remi... buy milk', 'buy milk'],
    ['remind me to call Remi', 'remind me to call Remi'],
  ])('strips %p', (input, expected) => {
    expect(stripWakePhrase(input)).toBe(expected);
  });

  it('detects a bare wake phrase', () => {
    expect(isWakeOnly('Hey Remi')).toBe(true);
    expect(isWakeOnly('hi remy!')).toBe(true);
    expect(isWakeOnly('Hey Remi buy milk')).toBe(false);
    expect(isWakeOnly('')).toBe(false);
  });
});

describe('spokenWhen', () => {
  it('speaks today, tomorrow and later days', () => {
    expect(spokenWhen('2026-12-15T17:00:00Z', TZ, NOW)).toBe('today at 5:00 PM');
    expect(spokenWhen('2026-12-16T09:00:00Z', TZ, NOW)).toBe('tomorrow at 9:00 AM');
    expect(spokenWhen('2026-12-18T15:00:00Z', TZ, NOW)).toMatch(/^on Fri, Dec 18 at 3:00 PM$/);
  });

  it('uses the user timezone', () => {
    // 20:00 UTC is 01:00 next day in Tashkent (UTC+5).
    expect(spokenWhen('2026-12-15T20:00:00Z', 'Asia/Tashkent', NOW)).toBe('tomorrow at 1:00 AM');
  });
});

describe('buildReply', () => {
  it('proposes a task and asks before saving', () => {
    const reply = buildReply(
      interpretation({
        intent: 'create_task',
        task: { title: 'call mom', due_at: '2026-12-16T17:00:00Z', repeat_rule: null, notes: null },
      }),
      'remind me to call mom tomorrow at 5 pm',
      { tasks: [], timeZone: TZ, now: NOW },
    );
    expect(reply.say).toBe('Got it. Call mom, tomorrow at 5:00 PM. Should I save it?');
    expect(reply.proposal?.input).toMatchObject({
      title: 'Call mom',
      due_at: '2026-12-16T17:00:00Z',
      source: 'voice',
      original_utterance: 'remind me to call mom tomorrow at 5 pm',
      parse_confidence: 0.9,
    });
  });

  it('offers a calendar request as a reminder while Calendar is not connected', () => {
    const reply = buildReply(
      interpretation({
        intent: 'create_event',
        event: {
          title: 'dentist',
          start: '2026-12-18T15:00:00Z',
          end: '2026-12-18T16:00:00Z',
          timezone: TZ,
          location: null,
        },
      }),
      'put dentist on my calendar friday at 3',
      { tasks: [], timeZone: TZ, now: NOW },
    );
    expect(reply.say).toContain('Google Calendar isn’t connected yet');
    expect(reply.proposal?.input.due_at).toBe('2026-12-18T15:00:00Z');
  });

  it('reads the agenda from pending tasks in range', () => {
    const tasks = [
      task('Buy carrots', '2026-12-15T18:30:00Z'),
      task('Call mom', '2026-12-15T17:00:00Z'),
      task('Old one', '2026-12-15T12:00:00Z', 'done'),
      task('Tomorrow thing', '2026-12-16T12:00:00Z'),
    ];
    const reply = buildReply(
      interpretation({
        intent: 'query_agenda',
        agenda_query: { from_utc: '2026-12-15T00:00:00Z', to_utc: '2026-12-16T00:00:00Z' },
      }),
      'what do I have today',
      { tasks, timeZone: TZ, now: NOW },
    );
    expect(reply.say).toBe('You have 2 things: Call mom at 5:00 PM and Buy carrots at 6:30 PM.');
    expect(reply.proposal).toBeNull();
  });

  it('says when the agenda is empty', () => {
    const reply = buildReply(
      interpretation({
        intent: 'query_agenda',
        agenda_query: { from_utc: '2026-12-15T00:00:00Z', to_utc: '2026-12-16T00:00:00Z' },
      }),
      'what is on today',
      { tasks: [], timeZone: TZ, now: NOW },
    );
    expect(reply.say).toContain('all clear');
  });

  it('asks the clarifying question for unknown input', () => {
    const reply = buildReply(
      interpretation({ intent: 'unknown', confidence: 0.1, clarifying_question: 'What should I remind you about?' }),
      'hmm',
      { tasks: [], timeZone: TZ, now: NOW },
    );
    expect(reply).toEqual({ say: 'What should I remind you about?', proposal: null });
  });

  it('never proposes anything for complete or snooze', () => {
    const reply = buildReply(interpretation({ intent: 'complete' }), 'mark it done', {
      tasks: [],
      timeZone: TZ,
      now: NOW,
    });
    expect(reply.proposal).toBeNull();
  });
});
