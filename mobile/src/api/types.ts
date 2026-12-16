export type TaskStatus = 'pending' | 'done' | 'snoozed' | 'cancelled';
export type TaskSource = 'voice' | 'text';
export type TaskFilter = 'all' | 'today' | 'upcoming' | 'overdue' | 'done';

export interface Task {
  id: string;
  user_id: string;
  title: string;
  notes: string | null;
  /** UTC ISO timestamp; all API datetimes are UTC. */
  due_at_utc: string | null;
  repeat_rule: string | null;
  status: TaskStatus;
  source: TaskSource;
  original_utterance: string | null;
  parse_confidence: number | null;
  /** Subject group ("Math", "Languages", ...); the server fills it from the title. */
  category?: string | null;
  /** UTC ISO time the task was marked done; null while it is not done. */
  completed_at_utc?: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskCreateInput {
  title: string;
  notes?: string | null;
  due_at?: string | null;
  repeat_rule?: string | null;
  source?: TaskSource;
  original_utterance?: string | null;
  parse_confidence?: number | null;
  category?: string | null;
}

export interface TaskUpdateInput {
  title?: string;
  notes?: string | null;
  due_at?: string | null;
  repeat_rule?: string | null;
  status?: TaskStatus;
}

export interface AuthUser {
  id: string;
  email: string;
  /** Optional name shown in the app; null until the user sets one. */
  display_name?: string | null;
  timezone: string;
  created_at: string;
}

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
  token_type: string;
}

export interface AuthSession {
  user: AuthUser;
  tokens: AuthTokens;
}

export interface RegisterInput {
  email: string;
  password: string;
  timezone: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export const TEMP_ID_PREFIX = 'temp-';

export function isTempId(id: string): boolean {
  return id.startsWith(TEMP_ID_PREFIX);
}

// --- Assistant -------------------------------------------------------------

export type AssistantIntentName =
  | 'create_task'
  | 'create_tasks'
  | 'create_event'
  | 'query_agenda'
  | 'snooze'
  | 'complete'
  | 'unknown';

export interface AssistantTaskPayload {
  title: string;
  due_at: string | null;
  repeat_rule: string | null;
  notes: string | null;
  /** How long the task takes ("for 1 hour" -> 60), when the user said it. */
  duration_minutes?: number | null;
  /** Subject group such as "Math", "Languages", "Projects". */
  category?: string | null;
}

export interface AssistantInterpretation {
  intent: AssistantIntentName;
  confidence: number;
  parser_source: 'rules' | 'gemini' | string;
  task: AssistantTaskPayload | null;
  /** Several tasks from one utterance (intent `create_tasks`). */
  tasks?: AssistantTaskPayload[] | null;
  /** True when Remi ordered and timed `tasks` by energy level on request. */
  organized?: boolean;
  event: {
    title: string;
    start: string;
    end: string;
    timezone: string;
    location: string | null;
  } | null;
  agenda_query: { from_utc: string; to_utc: string } | null;
  task_action: { target_query: string | null; snooze_minutes: number | null } | null;
  clarifying_question: string | null;
}

export interface ProfileUpdate {
  /** Empty string clears the name. */
  display_name?: string;
  timezone?: string;
}

export interface PasswordChangeInput {
  current_password: string;
  new_password: string;
}
