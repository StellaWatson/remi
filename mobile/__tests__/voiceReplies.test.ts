import type { AssistantInterpretation, Task } from '@/src/api/types';
import { buildReply, formatDuration, isWakeOnly, spokenWhen, stripWakePhrase } from '@/src/voice/replies';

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
    expect(reply.proposals[0]?.input).toMatchObject({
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
    expect(reply.proposals[0]?.input.due_at).toBe('2026-12-18T15:00:00Z');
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
    expect(reply.proposals).toEqual([]);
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
    expect(reply).toEqual({ say: 'What should I remind you about?', proposals: [], expectsAnswer: true });
  });

  it('never proposes anything for complete or snooze', () => {
    const reply = buildReply(interpretation({ intent: 'complete' }), 'mark it done', {
      tasks: [],
      timeZone: TZ,
      now: NOW,
    });
    expect(reply.proposals).toEqual([]);
  });

  it('does not expect an answer after a proposal or the agenda', () => {
    const proposal = buildReply(
      interpretation({
        intent: 'create_task',
        task: { title: 'call mom', due_at: null, repeat_rule: null, notes: null },
      }),
      'remind me to call mom',
      { tasks: [], timeZone: TZ, now: NOW },
    );
    expect(proposal.expectsAnswer).toBe(false);
    const done = buildReply(interpretation({ intent: 'complete' }), 'mark it done', {
      tasks: [],
      timeZone: TZ,
      now: NOW,
    });
    expect(done.expectsAnswer).toBe(false);
  });

  it('proposes several tasks from one sentence, in the planned order', () => {
    const reply = buildReply(
      interpretation({
        intent: 'create_tasks',
        organized: true,
        tasks: [
          {
            title: 'math task',
            due_at: '2026-12-16T09:00:00Z',
            repeat_rule: null,
            notes: 'Needs focus.',
            duration_minutes: 60,
            category: 'Math',
          },
          { title: 'checking my email', due_at: '2026-12-16T13:00:00Z', repeat_rule: null, notes: null, duration_minutes: 30 },
          { title: 'go shopping', due_at: null, repeat_rule: null, notes: null },
        ],
      }),
      'i have a math task, i have to check my email and go shopping, organize it',
      { tasks: [], timeZone: TZ, now: NOW },
    );
    expect(reply.expectsAnswer).toBe(false);
    expect(reply.proposals.map((p) => p.title)).toEqual(['Math task', 'Checking my email', 'Go shopping']);
    expect(reply.proposals[0]).toMatchObject({ when: 'tomorrow at 9:00 AM', duration: '1 hour' });
    expect(reply.proposals[0].category).toBe('Math');
    expect(reply.proposals[0].input.notes).toBe('Needs focus. Takes about 1 hour.');
    expect(reply.proposals[0].input.category).toBe('Math');
    expect(reply.proposals[1].category).toBeNull();
    expect(reply.proposals[2].when).toBeNull();
    expect(reply.say).toBe(
      'I planned 3 tasks, hardest first while your energy is highest: Math task at 9:00 AM, ' +
        'Checking my email at 1:00 PM and Go shopping. Should I save them?',
    );
  });
});

describe('formatDuration', () => {
  it('formats minutes', () => {
    expect(formatDuration(30)).toBe('30 min');
    expect(formatDuration(60)).toBe('1 hour');
    expect(formatDuration(90)).toBe('1 hour 30 min');
    expect(formatDuration(120)).toBe('2 hours');
    expect(formatDuration(null)).toBeNull();
  });
});
