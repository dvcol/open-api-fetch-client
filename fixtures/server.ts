import type { ClientOptions, Send } from './generated/records.ts';
import type { Entry } from './generated/library.ts';

import assert from 'node:assert/strict';
import { HttpError } from '@dvcol/open-api-fetch-client';
import { createClient } from './generated/library.ts';
import { createClient as movedClient } from './generated/moved.ts';
import { createClient as values } from './generated/values.ts';
import { createClient as literal } from './generated/literal.ts';
import { createClient as records } from './generated/records.ts';

const SUCCESS = 200;
const RATE_LIMITED = 429;
const baseUrl = 'https://library.invalid';
const paths: string[] = [];
const rotated = Promise.resolve('fresh');
let token = 'expired';

const api = createClient({
  baseUrl,
  session: {
    getToken: () => token,
    async refresh() {
      token = await rotated;
    },
  },
  async fetch(input, init) {
    const request = new Request(input, init);
    paths.push(request.url);
    if (request.headers.get('authorization') === 'Bearer expired') return new Response(undefined, { status: 401 });
    if (request.method === 'POST') {
      assert.deepEqual(await request.json(), { title: 'note' });
      return new Response(undefined, { status: 204 });
    }
    return Response.json({ title: 'Entry' }, { headers: { 'X-Page': '2' } });
  },
});
const first = await api.history.list('a/b', { limit: 2 });
assert.equal(first.status, SUCCESS);
const entry: Entry = first.data;
assert.equal(entry.title, 'Entry');
assert.equal(first.headers.get('X-Page'), '2');
await api.history.list('a/b', { limit: 2 });
const history = `${baseUrl}/history/a%2Fb?limit=2`;
assert.deepEqual(paths, [history, history, history]);
const created = await api.notes.addNote({ title: 'note' });
assert.equal(created.data, undefined);

const limited = Promise.resolve(Response.json({ error: 'busy' }, { status: RATE_LIMITED, headers: { 'Retry-After': '10' } }));
const moved = movedClient({
  baseUrl,
  async fetch(input) {
    assert.equal(new Request(input).url, `${baseUrl}/new/history/me`);
    return limited;
  },
});
await assert.rejects(
  moved.history.list('me'),
  (error: unknown) => error instanceof HttpError && error.response.status === RATE_LIMITED && error.response.headers.get('Retry-After') === '10',
);

const namedResponse = Promise.resolve(Response.json({ send: { title: 'Entry' } }));
const names = records({
  baseUrl,
  async fetch(input, init) {
    const request = new Request(input, init);
    assert.equal(request.url, `${baseUrl}/records/a%2Fb/c%20d`);
    assert.equal(request.headers.get('X-Entry'), 'one');
    return namedResponse;
  },
});
const lookup = await names.records.lookup('a/b', 'c d', { headers: { 'X-Entry': 'one' } });
const model: ClientOptions = lookup.data;
const message: Send = model.send;
assert.equal(message.title, 'Entry');

const urls: string[] = [];
const capture = {
  baseUrl,
  async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const request = new Request(input, init);
    urls.push(request.url);
    assert.equal(await request.text(), '');
    return new Response(undefined, { status: 204 });
  },
};
const absent = new URLSearchParams().get('missing');
assert.ok(absent === null);
const { lookup: find } = values(capture).items;
await find('x,y', absent, undefined, { text: absent });
await find('x/y', 'a,b/#?', undefined, { text: 'null' });
await find('x', 'a');
await literal(capture).items.lookup('x', absent, undefined, { text: absent });
assert.deepEqual(urls, [
  `${baseUrl}/items/x%2Cy/exact?text=`,
  `${baseUrl}/items/x%2Fy/a,b%2F%23%3F/exact?text=null`,
  `${baseUrl}/items/x/a/exact`,
  `${baseUrl}/items/x/exact?text=null`,
]);
