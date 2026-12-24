import { setImmediate } from 'node:timers/promises';
import { expect, it, onTestFinished, vi } from 'vitest';
import { createTransport, HttpError } from '../../src/index.ts';

const BASE = 'https://library.invalid';

it('rejects a closed session before reading its credential or dispatching a write', async () => {
  expect.assertions(3);
  const getToken = vi.fn<() => string>();
  const fetcher = vi.fn<typeof fetch>();
  const session = { getToken, getSignal: (): AbortSignal => AbortSignal.abort() };
  const send = createTransport({ baseUrl: BASE, fetch: fetcher, session });
  await expect(send('/entries', { method: 'POST' })).rejects.toMatchObject({ name: 'AbortError' });
  expect(getToken).not.toHaveBeenCalled();
  expect(fetcher).not.toHaveBeenCalled();
});

it.each(['caller', 'session'] as const)('propagates %s cancellation through fetch even if a late response arrives', async (source) => {
  expect.assertions(2);
  const controllers = { caller: new AbortController(), session: new AbortController() };
  const session = { getToken: (): string => 'token', getSignal: (): AbortSignal => controllers.session.signal };
  const pending = Promise.withResolvers<Response>();
  const fetcher = vi.fn<typeof fetch>().mockReturnValueOnce(pending.promise);
  const result = createTransport({ baseUrl: BASE, fetch: fetcher, session })('/entries', { signal: controllers.caller.signal });
  controllers[source].abort();
  pending.resolve(Response.json({ entries: [] }));
  expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  await expect(result).rejects.toMatchObject({ name: 'AbortError' });
});

it('does not deliver data when a session ends during decoding', async () => {
  expect.assertions(1);
  const account = new AbortController();
  const session = { getToken: (): string => 'token', getSignal: (): AbortSignal => account.signal };
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({}));
  const decode = async (response: Response): Promise<unknown> => {
    account.abort();
    return response.json();
  };
  const send = createTransport({ baseUrl: BASE, session, fetch: fetcher, decode });
  await expect(send('/entries', {})).rejects.toMatchObject({ name: 'AbortError' });
});

/** Keep the operation pending past sign-out, then reject it after the subscriber has left. */
function deferredResponse(): { started: Promise<boolean>; wait: () => Promise<Response> } {
  const started = Promise.withResolvers<boolean>();
  const pending = Promise.withResolvers<Response>();
  onTestFinished(async () => {
    pending.reject(new Error('stale account response'));
    await Promise.allSettled([pending.promise]);
  });
  return {
    started: started.promise,
    wait: async (): Promise<Response> => {
      started.resolve(true);
      return pending.promise;
    },
  };
}

it.each(['fetch', 'decode'])('settles before an uncooperative %s and absorbs its late failure', async (phase) => {
  expect.assertions(1);
  const account = new AbortController();
  const session = { getToken: (): string => 'token', getSignal: (): AbortSignal => account.signal };
  const pending = deferredResponse();
  const fetcher = phase === 'fetch' ? pending.wait : vi.fn<typeof fetch>().mockResolvedValue(Response.json({}));
  const send = createTransport({ baseUrl: BASE, session, fetch: fetcher, decode: pending.wait });
  const result = send('/entries', {});
  await pending.started;
  account.abort(new Error('signed out'));
  await expect(Promise.race([result, setImmediate()])).rejects.toBe(account.signal.reason);
});

it('releases the body of a late response after cancellation', async () => {
  expect.assertions(2);
  const caller = new AbortController();
  const pending = Promise.withResolvers<Response>();
  const cancel = vi.fn<() => void>();
  const request = createTransport({ baseUrl: BASE, fetch: vi.fn<typeof fetch>().mockReturnValue(pending.promise) })('/entries', {
    signal: caller.signal,
  });
  caller.abort();
  pending.resolve(new Response(new ReadableStream({ cancel })));
  await expect(request).rejects.toBe(caller.signal.reason);
  await setImmediate();
  expect(cancel).toHaveBeenCalledOnce();
});
it.each([200, 401])('releases a %i response when cancellation lands during handoff', async (status) => {
  expect.assertions(2);
  const caller = new AbortController();
  const pending = Promise.withResolvers<Response>();
  const result = createTransport({ baseUrl: BASE, fetch: vi.fn<typeof fetch>().mockReturnValueOnce(pending.promise) })('/entries', {
    signal: caller.signal,
  });
  const response = new Response('unread', { status });
  pending.resolve(response);
  queueMicrotask(() => {
    caller.abort();
  });
  await expect(result).rejects.toMatchObject({ name: 'AbortError' });
  await setImmediate();
  expect(response.bodyUsed).toBe(true);
});

/** Vary the cancellation point without depending on wall-clock timing. */
function abortAfter(caller: AbortController, turns: number): void {
  if (turns === 0) caller.abort();
  else {
    queueMicrotask(() => {
      abortAfter(caller, turns - 1);
    });
  }
}

/** Either the caller owns the error response or the transport must release it. */
async function checkOwnership(result: Promise<unknown>, response: Response, caller: AbortController): Promise<boolean> {
  try {
    await result;
  } catch (error) {
    await setImmediate();
    if (error === caller.signal.reason) return response.bodyUsed;
    if (error instanceof HttpError) return (await error.response.text()) === 'denied';
    throw error;
  }
  throw new Error('Expected HTTP failure or cancellation');
}

it('only transfers a forbidden response when the caller receives its HTTP error', async () => {
  expect.assertions(1);
  const schedules = Array.from({ length: 16 }, async (_value, turn): Promise<boolean> => {
    const caller = new AbortController();
    const response = new Response('denied', { status: 403 });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
    const send = createTransport({ baseUrl: BASE, fetch: fetcher });
    const result = send('/entries', { signal: caller.signal });
    abortAfter(caller, turn);
    return checkOwnership(result, response, caller);
  });
  const outcomes = await Promise.all(schedules);
  expect(outcomes).not.toContain(false);
});

it.each(['reject', 'stall'])('preserves a decoder failure when stream cancellation can %s', async (mode) => {
  expect.assertions(2);
  const cleanup = Promise.withResolvers<boolean>();
  onTestFinished(() => {
    cleanup.resolve(true);
  });
  const cancel = vi.fn(async (): Promise<void> => {
    if (mode === 'reject') throw new Error('cleanup');
    await cleanup.promise;
  });
  const response = new Response(new ReadableStream({ cancel }));
  const failure = new Error('decode');
  const decode = vi.fn<() => Promise<never>>().mockRejectedValue(failure);
  const send = createTransport({ baseUrl: BASE, fetch: vi.fn<typeof fetch>().mockResolvedValue(response), decode });
  await expect(Promise.race([send('/entries', {}), setImmediate()])).rejects.toBe(failure);
  expect(cancel).toHaveBeenCalledOnce();
});
/** A decoder may inspect a prefix and leave an unlocked, partially consumed stream. */
async function rejectPrefix(response: Response): Promise<never> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Missing stream');
  try {
    await reader.read();
    throw new Error('Unknown format');
  } finally {
    reader.releaseLock();
  }
}

it('releases the remaining bytes when a decoder rejects after reading a prefix', async () => {
  expect.assertions(2);
  const cancel = vi.fn<() => void>();
  const stream = new ReadableStream<Uint8Array>({
    start(controller): void {
      controller.enqueue(new Uint8Array([1]));
    },
    cancel,
  });
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(stream));
  const send = createTransport({ baseUrl: BASE, fetch: fetcher, decode: rejectPrefix });
  await expect(send('/entries', {})).rejects.toThrow('Unknown format');
  expect(cancel).toHaveBeenCalledOnce();
});
