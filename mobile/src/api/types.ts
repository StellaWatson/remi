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
  | 'create_event'
  | 'query_agenda'
  | 'snooze'
  | 'complete'
  | 'unknown';

export interface AssistantInterpretation {
  intent: AssistantIntentName;
  confidence: number;
  parser_source: 'rules' | 'gemini' | string;
  task: {
    title: string;
    due_at: string | null;
    repeat_rule: string | null;
    notes: string | null;
  } | null;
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
