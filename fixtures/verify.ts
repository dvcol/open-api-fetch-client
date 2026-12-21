import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { generateClient } from '@dvcol/open-api-fetch-client/generate';

for (const project of ['server', 'browser']) {
  const runtime = createRequire(new URL(`../${project}/main.ts`, import.meta.url));
  for (const name of ['orval', 'react']) assert.throws(() => runtime.resolve(name), { code: 'MODULE_NOT_FOUND' });
}

const aliases = { listHistory: { resource: 'history', method: 'list' } };

const output = 'fixtures/generated/library.ts';
const input = await readFile('test/contracts/library.json', 'utf8');
const before = await readFile(output, 'utf8');
assert.doesNotMatch(before, /orval/iu);
assert.doesNotMatch(await readFile('fixtures/generated/records.ts', 'utf8'), /orval/iu);
const duplicates = { ...aliases, addNote: aliases.listHistory };
await assert.rejects(generateClient({ input: 'test/contracts/library.json', output, aliases: duplicates }), /Ambiguous operation/u);
await assert.rejects(
  generateClient({ input: 'test/contracts/library.json', output, aliases: { addNote: { resource: 'notes', method: 'then' } } }),
  /Invalid API name/u,
);
const missingId: unknown = JSON.parse(input, (key: string, value: unknown): unknown =>
  key === 'operationId' && value === 'addNote' ? undefined : value,
);
await writeFile('invalid.json', JSON.stringify(missingId));
await assert.rejects(generateClient({ input: 'invalid.json', output }), /operationId/u);
assert.equal(await readFile(output, 'utf8'), before);
