import { ApiClient, ApiError, NetworkError } from '@/src/api/client';
import type { AuthTokens } from '@/src/api/types';

function tokenStore(initial: AuthTokens | null = null) {
  let tokens = initial;
  const store = {
    cleared: false,
    getTokens: () => tokens,
    setTokens: (next: AuthTokens) => {
      tokens = next;
    },
    clear: () => {
      tokens = null;
      store.cleared = true;
    },
  };
  return store;
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('ApiClient', () => {
  const tokens: AuthTokens = {
    access_token: 'access-1',
    refresh_token: 'refresh-1',
    token_type: 'bearer',
  };

  it('reads the Retry-After wait from a 503', async () => {
    const fetchImpl = jest.fn(
      async () =>
        new Response(JSON.stringify({ detail: 'Natural voice is unavailable right now' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json', 'Retry-After': '3600' },
        }),
    );
    const client = new ApiClient({ baseUrl: 'http://example.test', tokenStore: tokenStore(tokens), fetchImpl });
    const error = await client.speech('Hi', 'woman_cheerful').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).retryAfterSeconds).toBe(3600);
  });

  it('wakes a sleeping server without ever throwing', async () => {
    const fetchImpl = jest.fn(async () => jsonResponse(200, { status: 'ok' }));
    const client = new ApiClient({ baseUrl: 'http://example.test/', tokenStore: tokenStore(), fetchImpl });
    await expect(client.wakeServer()).resolves.toBe(true);
    expect(fetchImpl).toHaveBeenCalledWith('http://example.test/health', expect.any(Object));

    const offline = new ApiClient({
      baseUrl: 'http://example.test',
      tokenStore: tokenStore(),
      fetchImpl: jest.fn(async () => {
        throw new TypeError('Network request failed');
      }),
    });
    await expect(offline.wakeServer()).resolves.toBe(false);
  });

  it('attaches bearer auth and returns JSON', async () => {
    const fetchImpl = jest.fn(async (_url: string, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer access-1');
      return jsonResponse(200, [{ id: 't1' }]);
    });
    const client = new ApiClient({
      baseUrl: 'http://example.test',
      tokenStore: tokenStore(tokens),
      fetchImpl,
    });

    await expect(client.listTasks()).resolves.toEqual([{ id: 't1' }]);
  });

  it('refreshes once on 401 and retries the original request', async () => {
    const store = tokenStore(tokens);
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(401, { detail: 'Invalid or expired access token' }))
      .mockResolvedValueOnce(
        jsonResponse(200, { access_token: 'access-2', refresh_token: 'refresh-2', token_type: 'bearer' }),
      )
      .mockResolvedValueOnce(jsonResponse(200, [{ id: 't2' }]));

    const client = new ApiClient({
      baseUrl: 'http://example.test',
      tokenStore: store,
      fetchImpl,
    });

    await expect(client.listTasks()).resolves.toEqual([{ id: 't2' }]);

    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(String(fetchImpl.mock.calls[1][0])).toContain('/api/v1/auth/refresh');
    expect(store.getTokens()?.access_token).toBe('access-2');
    // The retried request uses the new access token.
    const retryHeaders = fetchImpl.mock.calls[2][1]?.headers as Record<string, string>;
    expect(retryHeaders.Authorization).toBe('Bearer access-2');
  });

  it('clears the session when refresh is rejected', async () => {
    const store = tokenStore(tokens);
    const expired = jest.fn();
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(401, { detail: 'Invalid or expired access token' }))
      .mockResolvedValueOnce(jsonResponse(401, { detail: 'Invalid refresh token' }));

    const client = new ApiClient({
      baseUrl: 'http://example.test',
      tokenStore: store,
      fetchImpl,
    });
    client.setSessionExpiredHandler(expired);

    await expect(client.listTasks()).rejects.toBeInstanceOf(ApiError);
    expect(store.getTokens()).toBeNull();
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it('surfaces API errors with the server detail', async () => {
    const client = new ApiClient({
      baseUrl: 'http://example.test',
      tokenStore: tokenStore(tokens),
      fetchImpl: jest.fn(async () => jsonResponse(409, { detail: 'Email is already registered' })),
    });

    await expect(client.register({ email: 'a@b.com', password: 'password123', timezone: 'UTC', birth_date: '1995-05-17' })).rejects.toMatchObject({
      name: 'ApiError',
      status: 409,
      message: 'Email is already registered',
    });
  });

  it('wraps network failures as NetworkError', async () => {
    const client = new ApiClient({
      baseUrl: 'http://example.test',
      tokenStore: tokenStore(tokens),
      fetchImpl: jest.fn(async () => {
        throw new TypeError('Network request failed');
      }),
    });

    await expect(client.listTasks()).rejects.toBeInstanceOf(NetworkError);
  });
});
