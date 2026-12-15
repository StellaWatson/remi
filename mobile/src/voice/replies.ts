/**
 * Pure helpers that turn what the user said (and what the assistant understood)
 * into what Remi says back. No I/O here, so it is easy to test.
 */
import type { AssistantInterpretation, Task, TaskCreateInput } from '@/src/api/types';
import { dayKey, formatDay, formatTime, shiftDayKey } from '@/src/utils/dates';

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
  /** Sent to the API when the user confirms. */
  input: TaskCreateInput;
};

export type RemiReply = {
  say: string;
  proposal: ProposedTask | null;
};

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
      const title = capitalize(task.title);
      const when = task.due_at ? spokenWhen(task.due_at, timeZone, now) : null;
      return {
        say: when ? `Got it. ${title}, ${when}. Should I save it?` : `Got it. ${title}. Should I save it?`,
        proposal: {
          title,
          when,
          input: {
            title,
            notes: task.notes,
            due_at: task.due_at,
            repeat_rule: task.repeat_rule,
            source: 'voice',
            original_utterance: utterance,
            parse_confidence: interpretation.confidence,
          },
        },
      };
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
        proposal: {
          title,
          when,
          input: {
            title,
            notes: event.location ? `Location: ${event.location}` : null,
            due_at: event.start,
            source: 'voice',
            original_utterance: utterance,
            parse_confidence: interpretation.confidence,
          },
        },
      };
    }
    case 'query_agenda':
      return { say: agendaReply(interpretation, context.tasks, timeZone), proposal: null };
    case 'complete':
    case 'snooze':
      return {
        say: 'I can’t do that by voice yet. Open the reminder in your list to change it.',
        proposal: null,
      };
    case 'unknown':
      break;
  }

  return {
    say:
      interpretation.clarifying_question ??
      'Sorry, I didn’t catch that. Try “remind me to call mom at 5 PM”.',
    proposal: null,
  };
}
