import { once } from 'node:events';
import { createServer } from 'node:http';

import { describe, expect, it } from 'vitest';

import { createTransport } from '../../src/index.ts';

// Native Fetch follows redirects inside a single call, which an intercepted Fetch mock cannot observe.
describe('native Fetch redirects', () => {
  it.each([307, 308])('refuses to forward a write on HTTP %i', async (status) => {
    expect.assertions(2);
    const received: string[] = [];
    await using server = createServer((request, response) => {
      received.push(`${request.method} ${request.url}`);
      request.resume();
      if (request.url === '/write') response.writeHead(status, { Location: '/second' });
      response.end('{}');
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('Missing local server address');
    const send = createTransport({ baseUrl: `http://127.0.0.1:${address.port}` });
    await expect(send('/write', { method: 'POST', body: '{}', redirect: 'follow' })).rejects.toThrow(TypeError);
    expect(received).toStrictEqual(['POST /write']);
  });
});
