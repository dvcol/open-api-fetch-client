import { expect, it, vi } from 'vitest';
import { createTransport } from '../../src/index.ts';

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
  expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  pending.resolve(Response.json({ entries: [] }));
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
