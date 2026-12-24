import type { Mock } from 'vitest';

import type { Session, Transport } from '../../src/index.ts';

import { setImmediate } from 'node:timers/promises';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { createTransport, HttpError } from '../../src/index.ts';

const BASE_URL = 'https://library.invalid';
const EXPIRED = 'expired';

interface ClientFixture {
  send: Transport;
  started: PromiseWithResolvers<boolean>;
  ready: PromiseWithResolvers<boolean>;
  refresh: Mock<() => Promise<void>>;
  fetcher: Mock<typeof fetch>;
}

/** Hold credential rotation until every subscriber has seen the unauthorized read. */
function expiredSession(getSignal?: () => AbortSignal): ClientFixture {
  const started = Promise.withResolvers<boolean>();
  const ready = Promise.withResolvers<boolean>();
  let token = EXPIRED;
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(undefined, { status: 401 }));
  const refresh = vi.fn(async (): Promise<void> => {
    started.resolve(true);
    await ready.promise;
    token = 'fresh';
    fetcher.mockResolvedValue(Response.json({ title: 'Entry' }));
  });
  onTestFinished(async () => {
    ready.resolve(true);
    await Promise.allSettled(refresh.mock.results.flatMap((result) => (result.type === 'return' ? [result.value] : [])));
  });
  const session: Session = { getToken: () => token, refresh };
  if (getSignal) session.getSignal = getSignal;
  const send = createTransport({ baseUrl: BASE_URL, session, fetch: fetcher });
  return { send, started, ready, refresh, fetcher };
}

/** Abort the first read only after both requests have entered the refresh path. */
async function interruptRead(client: ClientFixture, controller: AbortController): Promise<unknown> {
  const cancelled = client.send('/first', { signal: controller.signal });
  const waiting = client.send('/second', {});
  await client.started.promise;
  controller.abort();
  await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
  client.ready.resolve(true);
  return waiting;
}

/** End the first login while its credential rotation is still outstanding. */
async function endSession(client: ClientFixture, account: AbortController): Promise<void> {
  const first = client.send('/first', {});
  await client.started.promise;
  account.abort();
  await expect(first).rejects.toMatchObject({ name: 'AbortError' });
}

describe('refresh isolation', () => {
  it('lets a caller leave a shared refresh without cancelling the other read', async () => {
    expect.assertions(5);
    const client = expiredSession();
    const controller = new AbortController();
    await expect(interruptRead(client, controller)).resolves.toMatchObject({ data: { title: 'Entry' } });
    expect(client.fetcher.mock.calls[0]?.[1]?.signal).toBe(controller.signal);
    expect(client.fetcher).toHaveBeenCalledTimes(3);
    expect(client.refresh).toHaveBeenCalledExactlyOnceWith();
  });

  it('isolates repeated credentials after replacing the session during refresh', async () => {
    expect.assertions(3);
    let account = new AbortController();
    const client = expiredSession(() => account.signal);
    await endSession(client, account);
    account = new AbortController();
    client.refresh.mockRejectedValueOnce(new Error('new session'));
    await expect(client.send('/second', {})).rejects.toThrow('new session');
    expect(client.refresh).toHaveBeenCalledTimes(2);
  });

  it('isolates identical credentials in different client instances', async () => {
    expect.assertions(2);
    const first = expiredSession();
    const second = expiredSession();
    first.ready.resolve(true);
    second.ready.resolve(true);
    await Promise.all([first.send('/me', {}), second.send('/me', {})]);
    expect(first.refresh).toHaveBeenCalledOnce();
    expect(second.refresh).toHaveBeenCalledOnce();
  });

  it('clears a failed refresh so a later read can recover', async () => {
    expect.assertions(3);
    const client = expiredSession();
    const failure = new Error('rotation failed');
    client.refresh.mockRejectedValueOnce(failure);
    await expect(client.send('/me', {})).rejects.toBe(failure);
    client.ready.resolve(true);
    await expect(client.send('/me', {})).resolves.toMatchObject({ status: 200 });
    expect(client.refresh).toHaveBeenCalledTimes(2);
  });
});

/** Extract the public HTTP response while letting unexpected transport failures fail the test. */
async function errorResponse(request: Promise<unknown>): Promise<Response> {
  try {
    await request;
  } catch (error) {
    if (error instanceof HttpError) return error.response;
    throw error;
  }
  throw new Error('Expected HTTP 401');
}

describe('response bodies', () => {
  it('releases the discarded 401 before a stalled shared refresh completes', async () => {
    expect.assertions(2);
    const account = new AbortController();
    const client = expiredSession(() => account.signal);
    const cancel = vi.fn<() => void>();
    client.fetcher.mockResolvedValueOnce(new Response(new ReadableStream({ cancel }), { status: 401 }));
    await endSession(client, account);
    await setImmediate();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it.each(['unchanged', 'cleared'])('preserves the original 401 body when the token is %s', async (outcome) => {
    expect.assertions(2);
    let token: string | undefined = EXPIRED;
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ error: 'expired' }, { status: 401 }));
    const refreshed = Promise.resolve(outcome === 'cleared' ? undefined : EXPIRED);
    const refresh = async (): Promise<void> => {
      token = await refreshed;
    };
    const send = createTransport({ baseUrl: BASE_URL, session: { getToken: () => token, refresh }, fetch: fetcher });
    const response = await errorResponse(send('/me', {}));
    await expect(response.json()).resolves.toStrictEqual({ error: 'expired' });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('accepts a successful empty response even when Fetch provides a stream', async () => {
    expect.assertions(1);
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(''));
    const send = createTransport({ baseUrl: BASE_URL, fetch: fetcher });
    await expect(send('/empty', {})).resolves.toMatchObject({ status: 200, data: undefined });
  });
});

describe('request boundaries', () => {
  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('never retries %s', async (method) => {
    expect.assertions(3);
    const client = expiredSession();
    await expect(client.send('/mutate', { method })).rejects.toBeInstanceOf(HttpError);
    expect(client.fetcher).toHaveBeenCalledOnce();
    expect(client.refresh).not.toHaveBeenCalled();
  });

  it('rejects a different authority before passing any headers to fetch', async () => {
    expect.assertions(2);
    const client = expiredSession();
    await expect(client.send('//another.invalid/me', {})).rejects.toThrow('Cross-origin');
    expect(client.fetcher).not.toHaveBeenCalled();
  });

  it('never retries a rejected credential after logout', async () => {
    expect.assertions(2);
    const client = expiredSession();
    const refresh = vi.fn<() => Promise<void>>();
    const getToken = vi.fn<() => string | undefined>().mockReturnValueOnce(EXPIRED);
    const send = createTransport({ baseUrl: BASE_URL, session: { getToken, refresh }, fetch: client.fetcher });
    await expect(send('/me', {})).rejects.toBeInstanceOf(HttpError);
    expect(client.fetcher).toHaveBeenCalledOnce();
  });
});

/** Reuse the same inputs while the first call is paused in credential rotation. */
async function reuseDuringRefresh(client: ClientFixture): Promise<void> {
  const headers = new Headers({ 'X-Entry': 'one' });
  const options: RequestInit = { method: 'GET', headers };
  const read = client.send('/entries/1', options);
  await client.started.promise;
  headers.set('X-Entry', 'two');
  options.method = 'DELETE';
  await expect(client.send('/entries/2', options)).rejects.toBeInstanceOf(HttpError);
  client.ready.resolve(true);
  await read;
}

it('replays the original read when a caller reuses options and headers for a write', async () => {
  expect.assertions(4);
  const client = expiredSession();
  await reuseDuringRefresh(client);
  const retry = client.fetcher.mock.calls.at(-1);
  if (!retry) throw new Error('Expected a retry');
  const request = new Request(...retry);
  expect(request.method).toBe('GET');
  expect(request.url).toBe(new URL('/entries/1', BASE_URL).href);
  expect(Object.fromEntries(request.headers)).toStrictEqual({ 'x-entry': 'one', authorization: 'Bearer fresh' });
});
