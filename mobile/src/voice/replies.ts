/**
 * Pure helpers that turn what the user said (and what the assistant understood)
 * into what Remi says back. No I/O here, so it is easy to test.
 */
import type {
  AssistantInterpretation,
  AssistantTaskPayload,
  Task,
  TaskCreateInput,
} from '@/src/api/types';
import { dayKey, formatDay, formatTime, shiftDayKey } from '@/src/utils/dates';
import { fromDayPlan, type DayPlanDraft } from '@/src/voice/dayPlan';
import { formatDuration } from '@/src/voice/formatDuration';

export { formatDuration };

/** The short line Remi says (and shows) when it starts listening. */
export const LISTENING_REPLY = 'Remi is listening';

// "hey remi", "hi remy", "ok remi", "remi," ... at the start of the utterance.
const WAKE_PREFIX = /^\s*(?:(?:hey|hi|hello|ok|okay)[\s,]+)?(?:remi|remy|rémi|remmy|rummy|ramy)\b[\s,.!?:-]*/i;

/** Removes a leading "Hey Remi" so the assistant only sees the request. */
export function stripWakePhrase(text: string): string {
  return text.replace(WAKE_PREFIX, '').trim();
}

/** True when the user only said the wake phrase ("Hey Remi") and nothing else. */
export function isWakeOnly(text: string): boolean {
  return text.trim().length > 0 && stripWakePhrase(text).length === 0;
}

/** "today at 5:00 PM", "tomorrow at 9:00 AM", "on Fri, Dec 18 at 3:00 PM" */
export function spokenWhen(iso: string, timeZone: string, now: Date = new Date()): string {
  const key = dayKey(iso, timeZone);
  const today = dayKey(now, timeZone);
  const time = formatTime(iso, timeZone);
  if (key === today) {
    return `today at ${time}`;
  }
  if (key === shiftDayKey(today, 1)) {
    return `tomorrow at ${time}`;
  }
  return `on ${formatDay(iso, timeZone)} at ${time}`;
}

function capitalize(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

export type ProposedTask = {
  /** Shown on the confirmation card. */
  title: string;
  when: string | null;
  /** "1 hour", "30 min" when the user said how long it takes. */
  duration: string | null;
  /** "Math", "Languages", ... when Remi grouped the tasks. */
  category: string | null;
  /** Sent to the API when the user confirms. */
  input: TaskCreateInput;
};

export type RemiReply = {
  say: string;
  /** Tasks waiting for Confirm; empty when nothing would be saved. */
  proposals: ProposedTask[];
  /**
   * Remi asked a question: the app listens again right away and sends the
   * answer together with the previous utterance.
   */
  expectsAnswer: boolean;
  /**
   * Remi's proposed schedule for several tasks, shown for review instead of
   * `proposals`. Nothing is saved until the user taps "Save plan".
   */
  plan?: DayPlanDraft;
};

function toProposal(
  task: AssistantTaskPayload,
  utterance: string,
  confidence: number,
  timeZone: string,
  now: Date,
): ProposedTask {
  const title = capitalize(task.title);
  const duration = formatDuration(task.duration_minutes);
  const category = task.category ?? null;
  const notes = [task.notes, duration ? `Takes about ${duration}.` : null].filter(Boolean).join(' ');
  return {
    title,
    when: task.due_at ? spokenWhen(task.due_at, timeZone, now) : null,
    duration,
    category,
    input: {
      title,
      notes: notes || null,
      due_at: task.due_at,
      repeat_rule: task.repeat_rule,
      source: 'voice',
      original_utterance: utterance,
      parse_confidence: confidence,
      // Saved on the task; when missing the server derives it from the title.
      ...(category ? { category } : {}),
    },
  };
}

function manyTasksReply(
  interpretation: AssistantInterpretation,
  utterance: string,
  timeZone: string,
  now: Date,
): RemiReply | null {
  const tasks = interpretation.tasks ?? [];
  if (tasks.length === 0) return null;
  const proposals = tasks.map((task) =>
    toProposal(task, utterance, interpretation.confidence, timeZone, now),
  );
  const spoken = proposals
    .slice(0, 5)
    .map((p) => (p.input.due_at ? `${p.title} at ${formatTime(p.input.due_at, timeZone)}` : p.title));
  const extra = proposals.length > spoken.length ? `, plus ${proposals.length - spoken.length} more` : '';
  const intro = interpretation.organized
    ? `I planned ${proposals.length} tasks, hardest first while your energy is highest: `
    : `Got it, ${proposals.length} tasks: `;
  return {
    say: `${intro}${joinNatural(spoken)}${extra}. Should I save them?`,
    proposals,
    expectsAnswer: false,
  };
}

function joinNatural(items: string[]): string {
  if (items.length <= 1) {
    return items.join('');
  }
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function agendaReply(
  interpretation: AssistantInterpretation,
  tasks: Task[],
  timeZone: string,
): string {
  const range = interpretation.agenda_query;
  if (!range) {
    return 'Which day should I check?';
  }
  const from = new Date(range.from_utc).getTime();
  const to = new Date(range.to_utc).getTime();
  const due = tasks
    .filter((task) => task.status === 'pending' && task.due_at_utc)
    .filter((task) => {
      const at = new Date(task.due_at_utc!).getTime();
      return at >= from && at < to;
    })
    .sort((a, b) => a.due_at_utc!.localeCompare(b.due_at_utc!));

  if (due.length === 0) {
    return 'Nothing on your list for then. You’re all clear!';
  }
  const shown = due.slice(0, 5).map((task) => `${task.title} at ${formatTime(task.due_at_utc!, timeZone)}`);
  const extra = due.length > shown.length ? `, plus ${due.length - shown.length} more` : '';
  const count = due.length === 1 ? 'one thing' : `${due.length} things`;
  return `You have ${count}: ${joinNatural(shown)}${extra}.`;
}

/**
 * Builds Remi's spoken reply. Anything that would change data comes back as a
 * `proposal` that the user must confirm; nothing is saved here.
 */
export function buildReply(
  interpretation: AssistantInterpretation,
  utterance: string,
  context: { tasks: Task[]; timeZone: string; now?: Date },
): RemiReply {
  const now = context.now ?? new Date();
  const { timeZone } = context;

  switch (interpretation.intent) {
    case 'create_task': {
      const task = interpretation.task;
      if (!task) {
        break;
      }
      const proposal = toProposal(task, utterance, interpretation.confidence, timeZone, now);
      const { title, when } = proposal;
      return {
        say: when ? `Got it. ${title}, ${when}. Should I save it?` : `Got it. ${title}. Should I save it?`,
        proposals: [proposal],
        expectsAnswer: false,
      };
    }
    case 'create_tasks': {
      const dayPlan = interpretation.day_plan;
      if (dayPlan && dayPlan.blocks.length > 0) {
        return { say: dayPlan.summary_spoken, proposals: [], expectsAnswer: false, plan: fromDayPlan(dayPlan) };
      }
      const reply = manyTasksReply(interpretation, utterance, timeZone, now);
      if (reply) return reply;
      break;
    }
    case 'create_event': {
      const event = interpretation.event;
      if (!event) {
        break;
      }
      const title = capitalize(event.title);
      const when = spokenWhen(event.start, timeZone, now);
      return {
        say: `Google Calendar isn’t connected yet, so I can save ${title} ${when} as a reminder. Should I?`,
        expectsAnswer: false,
        proposals: [
          {
            title,
            when,
            duration: null,
            category: null,
            input: {
              title,
              notes: event.location ? `Location: ${event.location}` : null,
              due_at: event.start,
              source: 'voice',
              original_utterance: utterance,
              parse_confidence: interpretation.confidence,
            },
          },
        ],
      };
    }
    case 'query_agenda':
      return {
        say: agendaReply(interpretation, context.tasks, timeZone),
        proposals: [],
        expectsAnswer: false,
      };
    case 'complete':
    case 'snooze':
      return {
        say: 'I can’t do that by voice yet. Open the reminder in your list to change it.',
        proposals: [],
        expectsAnswer: false,
      };
    case 'unknown':
      break;
  }

  return {
    say:
      interpretation.clarifying_question ??
      'Sorry, I didn’t catch that. Try “remind me to call mom at 5 PM”.',
    proposals: [],
    // Remi asked something (or didn't understand): listen for the answer.
    expectsAnswer: true,
  };
}
