import type {
  AssistantInterpretation,
  AuthSession,
  AuthTokens,
  AuthUser,
  Birthday,
  BirthdayInput,
  LoginInput,
  Order,
  OrderInput,
  OutfitDto,
  PasswordChangeInput,
  PaymentProvider,
  PaymentProviders,
  PushConfig,
  PushSubscriptionInput,
  ProfileUpdate,
  RegisterInput,
  Surprise,
  SurpriseInput,
  Task,
  TaskCreateInput,
  TaskFilter,
  TaskUpdateInput,
  WardrobeResponse,
} from '@/src/api/types';
import { isTempId } from '@/src/api/types';

export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;
  /** From a Retry-After header: how long the server asks us to wait, in seconds. */
  readonly retryAfterSeconds: number | null;

  constructor(status: number, detail: string, retryAfterSeconds: number | null = null) {
    super(detail);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class NetworkError extends Error {
  constructor(message = 'Network request failed') {
    super(message);
    this.name = 'NetworkError';
  }
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface TokenStore {
  getTokens(): AuthTokens | null;
  setTokens(tokens: AuthTokens): void | Promise<void>;
  clear(): void | Promise<void>;
}

export type TokenPairResponse = {
  access_token: string;
  refresh_token: string;
  token_type: string;
};

export type ApiClientOptions = {
  baseUrl: string;
  tokenStore: TokenStore;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
};

const DEFAULT_TIMEOUT_MS = 15_000;
/** A free host can take about a minute to start a sleeping server. */
const WAKE_TIMEOUT_MS = 90_000;

function extractDetail(payload: unknown): string {
  if (payload && typeof payload === 'object' && 'detail' in payload) {
    const detail = (payload as { detail: unknown }).detail;
    if (typeof detail === 'string') {
      return detail;
    }
    if (Array.isArray(detail)) {
      return detail
        .map((item) => {
          if (item && typeof item === 'object' && 'msg' in item) {
            return String((item as { msg: unknown }).msg);
          }
          return String(item);
        })
        .join('; ');
    }
  }
  return 'Request failed';
}

export class ApiClient {
  private readonly baseUrl: string;
  private readonly tokenStore: TokenStore;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;
  private refreshPromise: Promise<AuthTokens> | null = null;
  private sessionExpiredHandler: (() => void) | null = null;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.tokenStore = options.tokenStore;
    this.fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  /**
   * Wakes a sleeping server (free hosting stops it after ~15 idle minutes and takes
   * about a minute to start). Fired when the app opens, so the server is up by the
   * time the user speaks. Never throws.
   */
  async wakeServer(timeoutMs = WAKE_TIMEOUT_MS): Promise<boolean> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/health`, { signal: controller.signal });
      return response.ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  setSessionExpiredHandler(handler: (() => void) | null): void {
    this.sessionExpiredHandler = handler;
  }

  private async send<T>(
    path: string,
    init: Omit<RequestInit, 'body'> & { body?: unknown; binary?: boolean },
    accessToken?: string,
  ): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    const hasBody = init.body !== undefined;

    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: init.method ?? 'GET',
        signal: controller.signal,
        headers: {
          Accept: init.binary ? '*/*' : 'application/json',
          ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: hasBody ? JSON.stringify(init.body) : undefined,
      });

      if (response.status === 204) {
        return undefined as T;
      }
      if (init.binary && response.ok) {
        return (await response.arrayBuffer()) as T;
      }

      const text = await response.text();
      let payload: unknown = null;
      if (text) {
        try {
          payload = JSON.parse(text);
        } catch {
          payload = text;
        }
      }

      if (!response.ok) {
        const retryAfter = Number(response.headers?.get?.('Retry-After'));
        throw new ApiError(
          response.status,
          extractDetail(payload),
          Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
        );
      }
      return payload as T;
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new NetworkError('The request timed out.');
      }
      throw new NetworkError(error instanceof Error ? error.message : undefined);
    } finally {
      clearTimeout(timeout);
    }
  }

  private refreshTokens(refreshToken: string): Promise<AuthTokens> {
    if (!this.refreshPromise) {
      this.refreshPromise = this.send<TokenPairResponse>(
        '/api/v1/auth/refresh',
        { method: 'POST', body: { refresh_token: refreshToken } },
        undefined,
      )
        .then(async (tokens) => {
          await this.tokenStore.setTokens(tokens);
          return tokens;
        })
        .catch(async (error: unknown) => {
          // A network blip must not sign the user out; only a rejected token does.
          if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
            await this.tokenStore.clear();
            this.sessionExpiredHandler?.();
          }
          throw error;
        })
        .finally(() => {
          this.refreshPromise = null;
        });
    }
    return this.refreshPromise;
  }

  async request<T>(
    path: string,
    init: Omit<RequestInit, 'body'> & { body?: unknown; auth?: boolean; binary?: boolean } = {},
  ): Promise<T> {
    const { auth = true, ...requestInit } = init;
    const tokens = this.tokenStore.getTokens();

    try {
      return await this.send<T>(path, requestInit, auth ? tokens?.access_token : undefined);
    } catch (error) {
      const canRefresh =
        error instanceof ApiError &&
        error.status === 401 &&
        auth &&
        Boolean(tokens?.refresh_token);

      if (!canRefresh) {
        throw error;
      }

      const refreshed = await this.refreshTokens(tokens!.refresh_token);
      return this.send<T>(path, requestInit, refreshed.access_token);
    }
  }

  // --- Auth -----------------------------------------------------------------

  register(input: RegisterInput): Promise<AuthSession> {
    return this.request<AuthSession>('/api/v1/auth/register', {
      method: 'POST',
      body: input,
      auth: false,
    });
  }

  login(input: LoginInput): Promise<AuthSession> {
    return this.request<AuthSession>('/api/v1/auth/login', {
      method: 'POST',
      body: input,
      auth: false,
    });
  }

  logout(refreshToken: string): Promise<void> {
    return this.request<void>('/api/v1/auth/logout', {
      method: 'POST',
      body: { refresh_token: refreshToken },
    });
  }

  // --- Profile --------------------------------------------------------------

  getProfile(): Promise<AuthUser> {
    return this.request<AuthUser>('/api/v1/me');
  }

  updateProfile(input: ProfileUpdate): Promise<AuthUser> {
    return this.request<AuthUser>('/api/v1/me', { method: 'PATCH', body: input });
  }

  /** Permanently deletes the account, its tasks and sessions (password required). */
  deleteAccount(password: string): Promise<void> {
    return this.request<void>('/api/v1/me/delete', { method: 'POST', body: { password } });
  }

  /** Signs out every other session; returns fresh tokens for this device. */
  changePassword(input: PasswordChangeInput): Promise<AuthTokens> {
    return this.request<AuthTokens>('/api/v1/me/password', { method: 'POST', body: input });
  }

  // --- Assistant ------------------------------------------------------------

  /** Interprets an utterance into a validated intent. Never saves anything. */
  /**
   * `previousText` is set when `text` answers Remi's clarifying question, so the
   * server can combine "remind me tomorrow at 5" with the answer "call mom".
   */
  interpret(
    text: string,
    timezone: string,
    now: Date = new Date(),
    previousText?: string | null,
    language: 'en' | 'ru' | 'uz' = 'en',
  ): Promise<AssistantInterpretation> {
    return this.request<AssistantInterpretation>('/api/v1/assistant/interpret', {
      method: 'POST',
      body: {
        text,
        timezone,
        now: now.toISOString(),
        language,
        ...(previousText ? { previous_text: previousText } : {}),
      },
    });
  }

  // --- Speech ---------------------------------------------------------------

  /** Remi's reply as natural speech (WAV bytes). 503 means "use the phone's voice". */
  /** `fixed`: one of Remi's fixed phrases, saved on the server for everyone. */
  speech(text: string, voice: string, occasion?: string, fixed = false): Promise<ArrayBuffer> {
    return this.request<ArrayBuffer>('/api/v1/speech', {
      method: 'POST',
      body: { text, voice, ...(occasion ? { occasion } : {}), ...(fixed ? { fixed } : {}) },
      binary: true,
    });
  }

  // --- Tasks ----------------------------------------------------------------

  listTasks(filter: TaskFilter = 'all'): Promise<Task[]> {
    return this.request<Task[]>(`/api/v1/tasks?filter=${encodeURIComponent(filter)}`);
  }

  getTask(taskId: string): Promise<Task> {
    this.assertServerId(taskId);
    return this.request<Task>(`/api/v1/tasks/${encodeURIComponent(taskId)}`);
  }

  createTask(input: TaskCreateInput): Promise<Task> {
    return this.request<Task>('/api/v1/tasks', { method: 'POST', body: input });
  }

  updateTask(taskId: string, input: TaskUpdateInput): Promise<Task> {
    this.assertServerId(taskId);
    return this.request<Task>(`/api/v1/tasks/${encodeURIComponent(taskId)}`, {
      method: 'PATCH',
      body: input,
    });
  }

  deleteTask(taskId: string): Promise<void> {
    this.assertServerId(taskId);
    return this.request<void>(`/api/v1/tasks/${encodeURIComponent(taskId)}`, {
      method: 'DELETE',
    });
  }

  completeTask(taskId: string): Promise<Task> {
    this.assertServerId(taskId);
    return this.request<Task>(`/api/v1/tasks/${encodeURIComponent(taskId)}/complete`, {
      method: 'POST',
    });
  }

  snoozeTask(taskId: string, minutes: number): Promise<Task> {
    this.assertServerId(taskId);
    return this.request<Task>(`/api/v1/tasks/${encodeURIComponent(taskId)}/snooze`, {
      method: 'POST',
      body: { minutes },
    });
  }

  getWardrobe(): Promise<WardrobeResponse> {
    return this.request<WardrobeResponse>('/api/v1/wardrobe');
  }

  wearOutfit(outfit: OutfitDto): Promise<WardrobeResponse> {
    return this.request<WardrobeResponse>('/api/v1/wardrobe/outfit', { method: 'PUT', body: outfit });
  }

  listBirthdays(): Promise<Birthday[]> {
    return this.request<Birthday[]>('/api/v1/birthdays');
  }

  addBirthday(input: BirthdayInput): Promise<Birthday> {
    return this.request<Birthday>('/api/v1/birthdays', { method: 'POST', body: input });
  }

  deleteBirthday(id: string): Promise<void> {
    return this.request<void>(`/api/v1/birthdays/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  createSurprise(birthdayId: string, input: SurpriseInput): Promise<Surprise> {
    return this.request<Surprise>(`/api/v1/birthdays/${encodeURIComponent(birthdayId)}/surprises`, {
      method: 'POST',
      body: input,
    });
  }

  // --- Notifications (web push) ---------------------------------------------

  getPushConfig(): Promise<PushConfig> {
    return this.request<PushConfig>('/api/v1/notifications/push-config', { auth: false });
  }

  subscribePush(input: PushSubscriptionInput): Promise<void> {
    return this.request<void>('/api/v1/notifications/subscriptions', { method: 'POST', body: input });
  }

  unsubscribePush(endpoint: string): Promise<void> {
    return this.request<void>('/api/v1/notifications/subscriptions/remove', {
      method: 'POST',
      body: { endpoint },
    });
  }

  sendTestPush(): Promise<{ sent: number }> {
    return this.request<{ sent: number }>('/api/v1/notifications/test', { method: 'POST' });
  }

  getPaymentProviders(): Promise<PaymentProviders> {
    return this.request<PaymentProviders>('/api/v1/payments/providers');
  }

  createOrder(input: OrderInput & { provider: PaymentProvider; ui_language: string }): Promise<Order> {
    return this.request<Order>('/api/v1/orders', { method: 'POST', body: input });
  }

  getOrder(id: string, uiLanguage: string): Promise<Order> {
    const query = new URLSearchParams({ ui_language: uiLanguage });
    return this.request<Order>(`/api/v1/orders/${encodeURIComponent(id)}?${query.toString()}`);
  }

  private assertServerId(taskId: string): void {
    if (isTempId(taskId)) {
      throw new ApiError(400, 'This task has not synced yet.');
    }
  }
}
