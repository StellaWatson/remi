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
import { fmt, plural, strings, type Strings } from '@/src/i18n';
import { dayKey, formatDay, formatTime, shiftDayKey } from '@/src/utils/dates';
import { fromDayPlan, type DayPlanDraft } from '@/src/voice/dayPlan';
import { formatDuration } from '@/src/voice/formatDuration';

export { formatDuration };

/** The short line Remi says (and shows) when it starts listening, in the app's language. */
export function listeningReply(): string {
  return strings().voice.listening;
}

/** English version, kept for callers that don't care about the language. */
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

/** "today at 5:00 PM", "tomorrow at 9:00 AM", "on Fri, Dec 18 at 3:00 PM" (in the app's language) */
export function spokenWhen(iso: string, timeZone: string, now: Date = new Date(), s: Strings = strings()): string {
  const key = dayKey(iso, timeZone);
  const today = dayKey(now, timeZone);
  const time = formatTime(iso, timeZone);
  if (key === today) {
    return fmt(s.voice.todayAt, { time });
  }
  if (key === shiftDayKey(today, 1)) {
    return fmt(s.voice.tomorrowAt, { time });
  }
  return fmt(s.voice.dayAt, { day: formatDay(iso, timeZone), time });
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
  s: Strings,
): ProposedTask {
  const title = capitalize(task.title);
  const duration = formatDuration(task.duration_minutes);
  const category = task.category ?? null;
  const notes = [task.notes, duration ? fmt(s.voice.takesAbout, { duration }) : null].filter(Boolean).join(' ');
  return {
    title,
    when: task.due_at ? spokenWhen(task.due_at, timeZone, now, s) : null,
    duration,
    // Shown on the card in the app's language; the saved category stays the key.
    category: category ? (s.categories[category as keyof Strings['categories']] ?? category) : null,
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
  s: Strings,
): RemiReply | null {
  const tasks = interpretation.tasks ?? [];
  if (tasks.length === 0) return null;
  const proposals = tasks.map((task) =>
    toProposal(task, utterance, interpretation.confidence, timeZone, now, s),
  );
  const spoken = proposals
    .slice(0, 5)
    .map((p) =>
      p.input.due_at ? fmt(s.voice.itemAt, { title: p.title, time: formatTime(p.input.due_at, timeZone) }) : p.title,
    );
  const extra =
    proposals.length > spoken.length ? fmt(s.voice.plusMore, { count: proposals.length - spoken.length }) : '';
  const intro = plural(interpretation.organized ? s.voice.plannedMany : s.voice.gotMany, proposals.length);
  return {
    say: intro + fmt(s.voice.saveThem, { list: joinNatural(spoken, s), extra }),
    proposals,
    expectsAnswer: false,
  };
}

function joinNatural(items: string[], s: Strings): string {
  if (items.length <= 1) {
    return items.join('');
  }
  return `${items.slice(0, -1).join(', ')}${s.voice.and}${items[items.length - 1]}`;
}

function agendaReply(
  interpretation: AssistantInterpretation,
  tasks: Task[],
  timeZone: string,
  s: Strings,
): string {
  const range = interpretation.agenda_query;
  if (!range) {
    return s.voice.whichDay;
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
    return s.voice.allClear;
  }
  const shown = due
    .slice(0, 5)
    .map((task) => fmt(s.voice.itemAt, { title: task.title, time: formatTime(task.due_at_utc!, timeZone) }));
  const extra = due.length > shown.length ? fmt(s.voice.plusMore, { count: due.length - shown.length }) : '';
  return plural(s.voice.youHave, due.length, { list: joinNatural(shown, s), extra });
}

/**
 * Builds Remi's spoken reply. Anything that would change data comes back as a
 * `proposal` that the user must confirm; nothing is saved here.
 */
export function buildReply(
  interpretation: AssistantInterpretation,
  utterance: string,
  context: { tasks: Task[]; timeZone: string; now?: Date; strings?: Strings },
): RemiReply {
  const now = context.now ?? new Date();
  const { timeZone } = context;
  // Remi answers in the language he listened in (the app's language).
  const s = context.strings ?? strings();

  switch (interpretation.intent) {
    case 'create_task': {
      const task = interpretation.task;
      if (!task) {
        break;
      }
      const proposal = toProposal(task, utterance, interpretation.confidence, timeZone, now, s);
      const { title, when } = proposal;
      return {
        say: when ? fmt(s.voice.gotItWhen, { title, when }) : fmt(s.voice.gotIt, { title }),
        proposals: [proposal],
        expectsAnswer: false,
      };
    }
    case 'create_tasks': {
      const dayPlan = interpretation.day_plan;
      if (dayPlan && dayPlan.blocks.length > 0) {
        return { say: dayPlan.summary_spoken, proposals: [], expectsAnswer: false, plan: fromDayPlan(dayPlan) };
      }
      const reply = manyTasksReply(interpretation, utterance, timeZone, now, s);
      if (reply) return reply;
      break;
    }
    case 'create_event': {
      const event = interpretation.event;
      if (!event) {
        break;
      }
      const title = capitalize(event.title);
      const when = spokenWhen(event.start, timeZone, now, s);
      return {
        say: fmt(s.voice.calendarNotConnected, { title, when }),
        expectsAnswer: false,
        proposals: [
          {
            title,
            when,
            duration: null,
            category: null,
            input: {
              title,
              notes: event.location ? fmt(s.voice.location, { location: event.location }) : null,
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
        say: agendaReply(interpretation, context.tasks, timeZone, s),
        proposals: [],
        expectsAnswer: false,
      };
    case 'complete':
    case 'snooze':
      return {
        say: s.voice.cantYet,
        proposals: [],
        expectsAnswer: false,
      };
    case 'unknown':
      break;
  }

  return {
    say: interpretation.clarifying_question ?? s.voice.notCaught,
    proposals: [],
    // Remi asked something (or didn't understand): listen for the answer.
    expectsAnswer: true,
  };
}
