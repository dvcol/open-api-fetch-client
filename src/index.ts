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

/** Preserve response metadata while allowing adapters to decode exact integers or non-JSON data. */
async function read(response: Response, method: string, decode: ClientOptions['decode']): Promise<HttpResponse> {
  if (!response.ok) throw new HttpError(response);
  const { headers, status } = response;
  if (method === 'HEAD' || status === EMPTY || status === RESET || !response.body) return { data: undefined, headers, status };
  const data: unknown = decode ? await decode(response) : await response.json();
  return { data, headers, status };
}

/** Isolate defaults so a retry never mutates the caller's headers. */
function requestOptions(defaults: RequestInit, init: RequestInit, token?: string): RequestInit {
  const headers = new Headers(defaults.headers);
  for (const [name, value] of new Headers(init.headers)) headers.set(name, value);
  if (token !== undefined) headers.set('Authorization', `Bearer ${token}`);
  return { ...defaults, ...init, headers };
}

/** One transport per account. No response persistence, deduplication or automatic write retries. */
function createTransport(options: ClientOptions): Transport {
  const { session, credentials, decode } = options;
  const base = new URL(options.baseUrl);
  const refresh = session?.refresh ? createRefresh(session) : undefined;
  const request = options.fetch ?? globalThis.fetch;
  const defaults = { headers: new Headers(options.headers), ...(credentials && { credentials }) };

  /** Only replay safe reads after successful rotation. */
  async function send(url: URL, init: RequestInit, method: string): Promise<Response> {
    const token = session?.getToken();
    const response = await request(url, requestOptions(defaults, init, token));
    const safeRead = method === 'GET' || method === 'HEAD';
    if (!safeRead || response.status !== UNAUTHORIZED || token === undefined || !refresh) return response;

    await response.body?.cancel();
    await refresh(token, init.signal);
    const next = session?.getToken();
    if (next === undefined || token === next) throw new HttpError(response);
    return request(url, requestOptions(defaults, init, next));
  }

  return async (path, init): Promise<HttpResponse> => {
    const url = resolveUrl(base, path);
    const method = init.method?.toUpperCase() ?? 'GET';
    return read(await send(url, init, method), method, decode);
  };
}

export { createTransport, HttpError };
export type { ClientOptions, HttpResponse, Transport };
export type { Session } from './session.ts';
