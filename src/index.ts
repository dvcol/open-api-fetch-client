import type { Session } from './session.ts';

import { createRefresh } from './session.ts';

const SAFE_READS = new Set(['GET', 'HEAD']);
const UNAUTHORIZED = 401;
const EMPTY = 204;
const RESET = 205;

interface ClientOptions {
  baseUrl: string;
  session?: Session;
  credentials?: RequestCredentials;
  headers?: HeadersInit;
  fetch?: typeof globalThis.fetch;
  decode?: (response: Response) => Promise<unknown>;
}

interface HttpResponse {
  data: unknown;
  status: number;
  headers: Headers;
}

type Transport = (path: string, init: RequestInit) => Promise<HttpResponse>;

class HttpError extends Error {
  public readonly response: Response;

  public constructor(response: Response) {
    super(`HTTP ${response.status}`);
    this.name = 'HttpError';
    this.response = response;
  }
}

/** Disallow authority changes, including protocol-relative URLs, before attaching headers. */
function resolveUrl(base: URL, path: string): URL {
  const url = new URL(path, base);
  if (url.origin !== base.origin) throw new TypeError('Cross-origin operation');
  return url;
}

/** Successful responses can have zero bytes even when Fetch supplies a body stream. */
async function decodeJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text === '') return undefined;
  const data: unknown = JSON.parse(text);
  return data;
}

/** Preserve response metadata while allowing adapters to decode exact integers or non-JSON data. */
async function read(response: Response, method: string, decode: ClientOptions['decode']): Promise<HttpResponse> {
  if (!response.ok) throw new HttpError(response);
  const { headers, status } = response;
  if (method === 'HEAD' || status === EMPTY || status === RESET || !response.body) return { data: undefined, headers, status };
  const data = await (decode ?? decodeJson)(response);
  return { data, headers, status };
}

/** Isolate defaults so a retry never mutates the caller's headers. */
function requestOptions(defaults: RequestInit, init: RequestInit, token?: string): RequestInit {
  const headers = new Headers(defaults.headers);
  for (const [name, value] of new Headers(init.headers)) headers.set(name, value);
  if (token !== undefined) headers.set('Authorization', `Bearer ${token}`);
  // A 307 or 308 would otherwise replay a write and could forward custom headers to another origin.
  return { ...defaults, ...init, headers, redirect: 'error' };
}

/** A caller can stop waiting even when a custom fetcher or decoder ignores cancellation. */
async function withCancellation(signal: RequestInit['signal'], run: () => Promise<HttpResponse>): Promise<HttpResponse> {
  if (!signal) return run();
  signal.throwIfAborted();
  const cancelled = Promise.withResolvers<never>();
  const onAbort = (): void => {
    cancelled.reject(signal.reason);
  };
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    return await Promise.race([cancelled.promise, run()]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

/** An abandoned stream may reject or stall during cleanup. Neither can delay or replace the original request failure. */
function discard(response?: Response): void {
  // A decoder may have read only the prefix. An unlocked stream can still have bytes left.
  if (!response?.body || response.body.locked) return;
  // oxlint-disable-next-line no-void -- A custom stream can stall forever. Observe its rejection without blocking this caller's abort or retry.
  void Promise.allSettled([response.body.cancel()]);
}

type Dispatch = (token?: string) => Promise<Response>;

/** Capture the current session once, before reading credentials. The same signal covers a retry. */
function snapshotRequest(init: RequestInit, session?: Session): RequestInit {
  const snapshot = { ...init, headers: new Headers(init.headers) };
  const lifetime = session?.getSignal?.();
  if (lifetime) snapshot.signal = init.signal ? AbortSignal.any([lifetime, init.signal]) : lifetime;
  return snapshot;
}

/** Share credential rotation across this account's requests. Only safe reads may be replayed. */
function createSender(session?: Session): (dispatch: Dispatch, method: string, signal: RequestInit['signal']) => Promise<Response> {
  const refresh = session?.refresh ? createRefresh(session) : undefined;
  return async (dispatch, method, signal): Promise<Response> => {
    const token = session?.getToken();
    const response = await dispatch(token);
    signal?.throwIfAborted();
    if (response.status !== UNAUTHORIZED || token === undefined || !session || !refresh || !SAFE_READS.has(method)) return response;

    await refresh(token);
    signal?.throwIfAborted();
    const next = session.getToken();
    if (next === undefined || token === next) return response;
    discard(response);
    return dispatch(next);
  };
}

/** One transport per account. No response persistence, deduplication or automatic write retries. */
function createTransport(options: ClientOptions): Transport {
  const { session, credentials, decode } = options;
  const base = new URL(options.baseUrl);
  const send = createSender(session);
  const request = options.fetch ?? globalThis.fetch;
  const defaults: RequestInit = { headers: new Headers(options.headers) };
  if (credentials) defaults.credentials = credentials;

  return async (path, init): Promise<HttpResponse> => {
    const url = resolveUrl(base, path);
    const snapshot = snapshotRequest(init, session);
    const { signal } = snapshot;
    const method = snapshot.method?.toUpperCase() ?? 'GET';
    let active: Response | undefined;

    /** Keep the latest response until the caller receives the outcome, including a retry or a late fetch. */
    async function dispatch(token?: string): Promise<Response> {
      signal?.throwIfAborted();
      active = await request(url, requestOptions(defaults, snapshot, token));
      if (signal?.aborted === true) discard(active);
      return active;
    }

    try {
      return await withCancellation(signal, async () => {
        const response = await send(dispatch, method, signal);
        signal?.throwIfAborted();
        return read(response, method, decode);
      });
    } catch (error) {
      // Only a delivered HttpError transfers ownership of its unread body to the caller.
      if (!(error instanceof HttpError && error.response === active)) discard(active);
      throw error;
    }
  };
}

export { createTransport, HttpError };
export type { ClientOptions, HttpResponse, Transport };
export type { Session } from './session.ts';
