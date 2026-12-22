import { QueryClient } from '@tanstack/query-core';
import { createClient } from './generated/library.ts';
import { createClient as records } from './generated/records.ts';

function check(value: boolean, message: string): void {
  if (!value) throw new Error(message);
}

const DIRECT_AND_HISTORY = 2;
let requests = 0;
const options = {
  baseUrl: 'https://portal.invalid',
  credentials: 'include' as const,
  async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    check(init?.credentials === 'include', 'missing session mode');
    check(!new Headers(init?.headers).has('Authorization'), 'unexpected token');
    const request = new Request(input, init);
    check((await request.text()) === '', 'unexpected request body');
    requests += 1;
    return Response.json({ id: 'one', title: 'Entry' });
  },
};
const direct = await records(options).records.find('one');
check(direct.data.id === 'one', 'ordinary call failed');
const api = createClient(options);
const cache = new QueryClient();
const account = 'one';
const queryKey = [account, 'history'];
async function load(): Promise<void> {
  await cache.query({
    queryKey,
    staleTime: Infinity,
    queryFn: async ({ signal }) => api.history.list('me', undefined, { signal }),
  });
}
await load();
await load();
check(requests === DIRECT_AND_HISTORY, 'cache miss');
await cache.invalidateQueries({ queryKey });
await load();
check(requests === DIRECT_AND_HISTORY + 1, 'stale read');
const callsBeforeLogout = requests;
cache.clear();
check(cache.getQueryData(queryKey) === undefined, 'logout retained data');
await load();
check(requests === callsBeforeLogout + 1, 'logout did not invalidate');
cache.clear();
