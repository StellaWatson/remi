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
  /** YYYY-MM-DD; null only for accounts made before sign-up asked for it. */
  birth_date?: string | null;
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
  /** YYYY-MM-DD, required. */
  birth_date: string;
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

export type CognitiveLoad = 'high' | 'medium' | 'low';

/** One proposed time block of a day plan. A preview: nothing is saved until confirmed. */
export interface DayPlanBlock {
  /** Index of the matching task in `AssistantInterpretation.tasks`. */
  task_index: number;
  title: string;
  /** UTC ISO timestamps. */
  start_at: string;
  end_at: string;
  /** "Peak focus", "Steady work", "Light tasks", "Get moving", "Wind down". */
  phase_label: string;
  cognitive_load: CognitiveLoad;
  estimated_minutes: number;
  /** True when Remi guessed the duration (the user did not say it). */
  is_duration_estimated: boolean;
  /** True when the user gave this task a time; Remi keeps it. */
  is_time_fixed?: boolean;
  /** Short rationale for the slot. */
  reason: string;
  category?: string | null;
  repeat_rule?: string | null;
}

export interface DayPlanResult {
  blocks: DayPlanBlock[];
  /** "You're starting at 1:30 PM, so the hardest work goes first." */
  assumptions: string[];
  /** Short summary for text-to-speech. */
  summary_spoken: string;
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
  /** Proposed adaptive schedule for `tasks` (intent `create_tasks`). */
  day_plan?: DayPlanResult | null;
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
  /** YYYY-MM-DD; can be set or changed, not removed. */
  birth_date?: string;
}

export interface PasswordChangeInput {
  current_password: string;
  new_password: string;
}

/** One item id per wardrobe slot; null means nothing is worn there. */
export interface OutfitDto {
  head: string | null;
  face: string | null;
  neck: string | null;
}

export interface WardrobeResponse {
  level: number;
  carrots: number;
  /** Shop items the account owns. */
  owned: string[];
  /** The saved pick, or null when Remi wears the level look. */
  outfit: OutfitDto | null;
  items: { id: string; slot: string; tier: string; price_uzs: number | null; level: number }[];
}

export interface Surprise {
  id: string;
  /** Public link the friend opens; no account needed. */
  url: string;
  wish: string;
  style: string;
  language: string;
  /** The Remi voice it was sent with; the friend hears this one. */
  voice: string;
  play_count: number;
  thank_text: string | null;
  thanked_at: string | null;
  created_at: string;
}

export interface Birthday {
  id: string;
  name: string;
  month: number;
  day: number;
  /** YYYY-MM-DD of the next birthday in the user's timezone. */
  next_date: string;
  days_until: number;
  latest_surprise: Surprise | null;
}

export interface BirthdayInput {
  name: string;
  month: number;
  day: number;
}

export interface SurpriseInput {
  wish: string;
  style: 'simple' | 'party' | 'cake';
  language: 'uz' | 'ru' | 'en';
  /** The Remi voice picked on the Today page. */
  voice?: string;
}

export type PaymentProvider = 'payme' | 'click';

export interface PaymentProviders {
  /** Providers that take payments now; empty means "payments open soon". */
  providers: PaymentProvider[];
  /** Payments go to a test environment: no real money. */
  test_mode: boolean;
}

/** What to buy. The price is set by the server, never sent. */
export type OrderInput =
  | { kind: 'wardrobe_item'; item_id: string }
  | {
      kind: 'surprise';
      birthday_id: string;
      style: 'party' | 'cake';
      wish: string;
      language: SurpriseInput['language'];
      voice?: string;
    };

export interface Order {
  id: string;
  number: number;
  kind: OrderInput['kind'];
  provider: PaymentProvider;
  status: 'pending' | 'paid' | 'refunded' | 'expired';
  amount_uzs: number;
  item_id: string | null;
  /** The surprise made once a surprise order is paid. */
  surprise: Surprise | null;
  /** Where to pay, while the order is pending. */
  pay_url: string | null;
  expires_at: string;
  created_at: string;
}

/** Whether the server can send notifications, and the key browsers subscribe with. */
export interface PushConfig {
  enabled: boolean;
  public_key: string | null;
}

/** A browser's push address (from PushSubscription.toJSON()) plus the app language. */
export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  language: 'en' | 'ru' | 'uz';
}
