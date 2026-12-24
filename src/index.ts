import type { Session } from './session.ts';

import { createRefresh } from './session.ts';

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
async function withCancellation<Result>(signal: AbortSignal | null | undefined, run: () => Promise<Result>): Promise<Result> {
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

/** An abandoned body belongs to the transport until a decoder locks it or an HTTP error returns it to the caller. */
async function withResponse<Result>(response: Response, signal: RequestInit['signal'], run: () => Promise<Result>): Promise<Result> {
  try {
    return await withCancellation(signal, run);
  } catch (error) {
    if (error instanceof HttpError && error.response === response) throw error;
    if (response.body && !response.body.locked) await response.body.cancel();
    throw error;
  }
}

/** Capture the current session once, before reading credentials. The same signal covers a retry. */
function snapshotRequest(init: RequestInit, session?: Session): RequestInit {
  const snapshot = { ...init, headers: new Headers(init.headers) };
  const lifetime = session?.getSignal?.();
  if (lifetime) snapshot.signal = init.signal ? AbortSignal.any([lifetime, init.signal]) : lifetime;
  return snapshot;
}

/** One transport per account. No response persistence, deduplication or automatic write retries. */
function createTransport(options: ClientOptions): Transport {
  const { session, credentials, decode } = options;
  const base = new URL(options.baseUrl);
  const refresh = session?.refresh ? createRefresh(session) : undefined;
  const request = options.fetch ?? globalThis.fetch;
  const defaults: RequestInit = { headers: new Headers(options.headers) };
  if (credentials) defaults.credentials = credentials;

  /** Check cancellation before dispatch and again when the next stage takes ownership of the response. */
  async function dispatch(url: URL, init: RequestInit, token?: string): Promise<Response> {
    init.signal?.throwIfAborted();
    return request(url, requestOptions(defaults, init, token));
  }

  /** Only replay safe reads after successful rotation. */
  async function send(url: URL, init: RequestInit, method: string): Promise<Response> {
    const token = session?.getToken();
    const response = await dispatch(url, init, token);
    const safeRead = method === 'GET' || method === 'HEAD';
    if (!safeRead || response.status !== UNAUTHORIZED || token === undefined || !session || !refresh) return response;

    await withResponse(response, init.signal, async () => refresh(token));
    const next = session.getToken();
    if (next === undefined || token === next) return response;
    // Keep an unreplayed 401 readable through HttpError.response.
    await response.body?.cancel();
    return dispatch(url, init, next);
  }

  return async (path, init): Promise<HttpResponse> => {
    const url = resolveUrl(base, path);
    // Callers can reuse their options as soon as the first request starts. Keep both attempts on the same method and headers.
    const snapshot = snapshotRequest(init, session);
    const method = snapshot.method?.toUpperCase() ?? 'GET';
    return withCancellation(snapshot.signal, async () => {
      const response = await send(url, snapshot, method);
      return withResponse(response, snapshot.signal, async () => read(response, method, decode));
    });
  };
}

export { createTransport, HttpError };
export type { ClientOptions, HttpResponse, Transport };
export type { Session } from './session.ts';
